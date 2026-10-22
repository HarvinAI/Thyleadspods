import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor, type EnterpriseActor } from "@/lib/enterprise/enterprise";
import { InboundActivity, InboundEnquiry, InboundProfile, InboundRule, InboundSettings, InboundSource } from "@/lib/models/inbound";
import { validateProfile, DEFAULT_CHECKS, type ProfileLike } from "@/lib/enterprise/inbound/qualify";
import { companySdrs, loadSettings, routeLead, validateRule, type RuleLike, type SettingsDto } from "@/lib/enterprise/inbound/route";
import { activity, assign, effectiveMap, ingest, mapLead, newId, newKey, pickProfile, processEnquiry, qualifyLead, rederive, sanitize, type SourceDoc } from "@/lib/enterprise/inbound/pipeline";
import { hookUrl, hostOf, snippetFor, scriptUrl } from "@/lib/enterprise/inbound/public";
import { describeGroup, type Condition, type Group, type Lead } from "@/lib/enterprise/inbound/fields";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
const DAY = 86_400_000;

async function head(email: string): Promise<EnterpriseActor | null> {
  const me = await enterpriseActor(email);
  return me && me.entRole === "ent_admin" ? me : null;
}

type ProfileDoc = { id: string; name: string; description?: string; status: string; checks?: Record<string, boolean>; criteria?: Group; thresholds?: { qualify: number; review: number }; updatedBy?: string; updatedAt?: Date; createdAt?: Date };
type EnqDoc = { id: string; sourceId: string; sourceName: string; test: boolean; lead: Lead; raw?: Record<string, unknown>; status: string; score: number; profileId?: string; profileName?: string; evaluation?: unknown; routing?: { assignedTo?: string; assignedName?: string; reason?: string; ruleName?: string; queue?: boolean; trace?: unknown[] } | null; assignedTo?: string; assignedAt?: Date | null; inQueue?: boolean; error?: string; timeline?: unknown[]; createdAt: Date; updatedAt?: Date };

const sourceDto = (s: SourceDoc & { lastPingAt?: Date | null; lastPingOrigin?: string; lastEventAt?: Date | null; lastError?: string; lastErrorAt?: Date | null; events?: number; failures?: number; lastPayload?: unknown; createdAt?: Date }, profiles: Map<string, string>) => ({
  id: s.id, kind: s.kind, name: s.name, platform: s.platform || "", key: s.key, status: s.status || "pending",
  allowedOrigins: s.allowedOrigins || [], forms: s.forms || [], fieldMap: s.fieldMap || {}, seenFields: s.seenFields || [],
  profileId: s.profileId || "", profileName: s.profileId ? profiles.get(s.profileId) || "" : "",
  lastPingAt: iso(s.lastPingAt), lastPingOrigin: s.lastPingOrigin || "", lastEventAt: iso(s.lastEventAt), lastError: s.lastError || "", lastErrorAt: iso(s.lastErrorAt),
  events: s.events || 0, failures: s.failures || 0, lastPayload: s.lastPayload || null, createdAt: iso(s.createdAt),
  snippet: s.kind === "snippet" ? snippetFor(s.key) : "", scriptUrl: s.kind === "snippet" ? scriptUrl(s.key) : "", hookUrl: s.kind === "webhook" ? hookUrl(s.key) : "",
});

const enqRow = (e: EnqDoc, names: Map<string, string>) => ({
  id: e.id, name: e.lead?.name || "", email: e.lead?.email || "", company: e.lead?.company || e.lead?.domain || "", title: e.lead?.title || "", region: e.lead?.region || "",
  source: e.sourceName, sourceId: e.sourceId, status: e.status, score: e.score || 0, test: !!e.test, profileName: e.profileName || "",
  assignedTo: e.assignedTo || "", assignedName: e.assignedTo ? names.get(e.assignedTo) || e.assignedTo : "", inQueue: !!e.inQueue, error: e.error || "",
  createdAt: iso(e.createdAt), assignedAt: iso(e.assignedAt),
});

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  await connectDB();
  const me = await head(sp.get("actor") || "");
  if (!me) return bad("Only the SDR head can manage inbound leads.", 403);
  const companyId = me.companyId;
  const view = sp.get("view") || "overview";
  const settings = await loadSettings(companyId);
  const sdrs = await companySdrs(companyId, settings.pausedSdrs);
  const names = new Map(sdrs.map((s) => [s.email, s.name]));

  if (view === "overview") {
    const since = new Date(Date.now() - 30 * DAY);
    const [byStatus, assigned, queue, errors, sources, profiles, rules, recent, series, speed] = await Promise.all([
      InboundEnquiry.aggregate<{ _id: string; n: number }>([{ $match: { companyId, test: false, createdAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      InboundEnquiry.countDocuments({ companyId, test: false, createdAt: { $gte: since }, assignedTo: { $ne: "" } }),
      InboundEnquiry.countDocuments({ companyId, test: false, inQueue: true }),
      InboundEnquiry.countDocuments({ companyId, test: false, status: "error" }),
      InboundSource.find({ companyId }).sort({ createdAt: 1 }).lean<Array<SourceDoc & { lastEventAt?: Date; lastError?: string; lastErrorAt?: Date; events?: number; failures?: number; lastPingAt?: Date }>>(),
      InboundProfile.find({ companyId }).select("id name status").lean<Array<{ id: string; name: string; status: string }>>(),
      InboundRule.find({ companyId }).select("id name status").lean<Array<{ id: string; name: string; status: string }>>(),
      InboundEnquiry.find({ companyId, test: false }).sort({ createdAt: -1 }).limit(6).lean<EnqDoc[]>(),
      InboundEnquiry.aggregate<{ _id: string; n: number; q: number }>([
        { $match: { companyId, test: false, createdAt: { $gte: new Date(Date.now() - 14 * DAY) } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, n: { $sum: 1 }, q: { $sum: { $cond: [{ $eq: ["$status", "qualified"] }, 1, 0] } } } },
      ]),
      InboundEnquiry.aggregate<{ _id: null; avg: number }>([
        { $match: { companyId, test: false, createdAt: { $gte: since }, assignedAt: { $ne: null } } },
        { $group: { _id: null, avg: { $avg: { $subtract: ["$assignedAt", "$createdAt"] } } } },
      ]),
    ]);
    const st = Object.fromEntries(byStatus.map((r) => [r._id, r.n])) as Record<string, number>;
    const total = byStatus.reduce((s, r) => s + r.n, 0);
    const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(Date.now() - (13 - i) * DAY).toISOString().slice(0, 10); const r = series.find((x) => x._id === d); return { day: d, received: r?.n || 0, qualified: r?.q || 0 }; });
    const attention: Array<{ tone: string; title: string; detail: string; tab: string }> = [];
    if (!sources.length) attention.push({ tone: "amber", title: "No lead source connected", detail: "Connect your website form so enquiries start flowing in.", tab: "connect" });
    for (const s of sources) {
      if (s.status === "failed" || (s.lastErrorAt && (!s.lastEventAt || s.lastErrorAt > s.lastEventAt))) attention.push({ tone: "red", title: `${s.name} is reporting errors`, detail: s.lastError || "The last submission failed.", tab: "connect" });
      else if (s.status === "pending") attention.push({ tone: "amber", title: `${s.name} is not verified yet`, detail: s.kind === "snippet" ? "No page with the snippet has loaded yet." : "No submission has reached the webhook yet.", tab: "connect" });
    }
    if (!profiles.some((p) => p.status === "active")) attention.push({ tone: "amber", title: "No active qualification profile", detail: "Every enquiry will wait for a manual review until a profile is active.", tab: "qualification" });
    if (!rules.some((r) => r.status === "enabled")) attention.push({ tone: "amber", title: "No routing rule enabled", detail: "Qualified leads will go to the fallback until a rule is enabled.", tab: "routing" });
    if (queue) attention.push({ tone: "amber", title: `${queue} enquir${queue === 1 ? "y is" : "ies are"} waiting in the manager queue`, detail: "Review them or assign them to an SDR.", tab: "enquiries" });
    if (errors) attention.push({ tone: "red", title: `${errors} enquir${errors === 1 ? "y" : "ies"} failed to process`, detail: "Open them to see the reason, then retry or resolve them manually.", tab: "enquiries" });
    return NextResponse.json({
      stats: { total, qualified: st.qualified || 0, review: st.review || 0, disqualified: st.disqualified || 0, error: st.error || 0, assigned, queue, avgAssignMins: speed[0]?.avg ? Math.round(speed[0].avg / 60000) : null },
      days, attention,
      sections: {
        sources: { total: sources.length, connected: sources.filter((s) => s.status === "connected").length, failing: sources.filter((s) => s.status === "failed").length, events: sources.reduce((n, s) => n + (s.events || 0), 0) },
        profiles: { total: profiles.length, active: profiles.filter((p) => p.status === "active").length, names: profiles.filter((p) => p.status === "active").map((p) => p.name) },
        routing: { total: rules.length, enabled: rules.filter((r) => r.status === "enabled").length, sdrs: sdrs.length, paused: sdrs.filter((s) => s.paused).length, fallback: settings.fallback === "sdr" ? names.get(settings.fallbackSdr) || "SDR" : "Manager queue" },
      },
      recent: recent.map((e) => enqRow(e, names)),
    });
  }

  if (view === "enquiries") {
    const status = sp.get("status") || "";
    const source = sp.get("source") || "";
    const q = (sp.get("q") || "").trim();
    const test = sp.get("test") === "1";
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const per = 25;
    const filter: Record<string, unknown> = { companyId, test };
    if (status === "queue") filter.inQueue = true;
    else if (status === "assigned") filter.assignedTo = { $ne: "" };
    else if (status) filter.status = status;
    if (source) filter.sourceId = source;
    if (q) { const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); filter.$or = [{ "lead.name": rx }, { "lead.email": rx }, { "lead.company": rx }, { "lead.domain": rx }]; }
    const [total, items, counts, srcs] = await Promise.all([
      InboundEnquiry.countDocuments(filter),
      InboundEnquiry.find(filter).sort({ createdAt: -1 }).skip((page - 1) * per).limit(per).lean<EnqDoc[]>(),
      InboundEnquiry.aggregate<{ _id: string; n: number }>([{ $match: { companyId, test } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      InboundSource.find({ companyId }).select("id name").lean<Array<{ id: string; name: string }>>(),
    ]);
    const queueN = await InboundEnquiry.countDocuments({ companyId, test, inQueue: true });
    return NextResponse.json({ total, page, pages: Math.max(1, Math.ceil(total / per)), items: items.map((e) => enqRow(e, names)), counts: { ...Object.fromEntries(counts.map((c) => [c._id, c.n])), queue: queueN }, sources: srcs, sdrs });
  }

  if (view === "enquiry") {
    const e = await InboundEnquiry.findOne({ companyId, id: sp.get("id") || "" }).lean<EnqDoc | null>();
    if (!e) return bad("Enquiry not found", 404);
    return NextResponse.json({ enquiry: { ...enqRow(e, names), lead: e.lead, raw: e.raw, evaluation: e.evaluation, routing: e.routing, timeline: e.timeline || [] }, sdrs });
  }

  if (view === "profiles") {
    const [docs, use] = await Promise.all([
      InboundProfile.find({ companyId }).sort({ status: 1, updatedAt: -1 }).lean<ProfileDoc[]>(),
      InboundEnquiry.aggregate<{ _id: string; n: number; q: number }>([{ $match: { companyId, test: false, profileId: { $ne: "" } } }, { $group: { _id: "$profileId", n: { $sum: 1 }, q: { $sum: { $cond: [{ $eq: ["$status", "qualified"] }, 1, 0] } } } }]),
    ]);
    const by = new Map(use.map((u) => [u._id, u]));
    return NextResponse.json({
      profiles: docs.map((p) => ({ id: p.id, name: p.name, description: p.description || "", status: p.status, summary: p.criteria?.items?.length ? describeGroup(p.criteria) : "No conditions yet", conditions: countConds(p.criteria), evaluated: by.get(p.id)?.n || 0, qualified: by.get(p.id)?.q || 0, updatedBy: p.updatedBy || "", updatedAt: iso(p.updatedAt) })),
      settings: { customers: settings.customers, dnc: settings.dnc },
    });
  }

  if (view === "profile") {
    const p = await InboundProfile.findOne({ companyId, id: sp.get("id") || "" }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    return NextResponse.json({ profile: { id: p.id, name: p.name, description: p.description || "", status: p.status, checks: { ...DEFAULT_CHECKS, ...(p.checks || {}) }, criteria: p.criteria || { id: "root", logic: "AND", items: [] }, thresholds: { qualify: 80, review: 55, ...(p.thresholds || {}) }, updatedAt: iso(p.updatedAt) } });
  }

  if (view === "routing") {
    const since = new Date(Date.now() - 30 * DAY);
    const [rules, per, perSdr] = await Promise.all([
      InboundRule.find({ companyId }).sort({ order: 1, createdAt: 1 }).lean<Array<RuleLike & { updatedAt?: Date; updatedBy?: string }>>(),
      InboundEnquiry.aggregate<{ _id: string; n: number }>([{ $match: { companyId, test: false, createdAt: { $gte: since }, "routing.ruleId": { $nin: ["", null] }, assignedTo: { $ne: "" } } }, { $group: { _id: "$routing.ruleId", n: { $sum: 1 } } }]),
      InboundEnquiry.aggregate<{ _id: string; n: number }>([{ $match: { companyId, test: false, createdAt: { $gte: since }, assignedTo: { $ne: "" } } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    ]);
    const by = new Map(per.map((x) => [x._id, x.n]));
    const bySdr = new Map(perSdr.map((x) => [x._id, x.n]));
    return NextResponse.json({
      rules: rules.map((r) => ({ id: r.id, name: r.name, order: r.order, status: r.status, conditions: r.conditions || [], sdrs: r.sdrs || [], distribution: r.distribution, unavailable: r.unavailable, assigned30: by.get(r.id) || 0, updatedAt: iso(r.updatedAt), updatedBy: r.updatedBy || "" })),
      settings, sdrs: sdrs.map((s) => ({ ...s, assigned30: bySdr.get(s.email) || 0 })),
    });
  }

  if (view === "sources") {
    const [docs, profiles] = await Promise.all([
      InboundSource.find({ companyId }).sort({ createdAt: 1 }).lean<Array<Parameters<typeof sourceDto>[0]>>(),
      InboundProfile.find({ companyId }).select("id name status").lean<Array<{ id: string; name: string; status: string }>>(),
    ]);
    const pn = new Map(profiles.map((p) => [p.id, p.name]));
    return NextResponse.json({ sources: docs.map((s) => sourceDto(s, pn)), profiles });
  }

  if (view === "source") {
    const s = await InboundSource.findOne({ companyId, id: sp.get("id") || "" }).lean<Parameters<typeof sourceDto>[0] | null>();
    if (!s) return bad("Source not found", 404);
    const [profiles, recent] = await Promise.all([
      InboundProfile.find({ companyId }).select("id name status").lean<Array<{ id: string; name: string; status: string }>>(),
      InboundEnquiry.find({ companyId, sourceId: s.id }).sort({ createdAt: -1 }).limit(10).lean<EnqDoc[]>(),
    ]);
    const dto = sourceDto(s, new Map(profiles.map((p) => [p.id, p.name])));
    return NextResponse.json({ source: { ...dto, effectiveMap: effectiveMap(dto.seenFields, dto.fieldMap) }, profiles, recent: recent.map((e) => enqRow(e, names)) });
  }

  if (view === "activity") {
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const kind = sp.get("kind") || "";
    const per = 30;
    const filter: Record<string, unknown> = { companyId };
    if (kind === "config") filter.kind = { $in: ["profile", "rule", "settings", "source"] };
    else if (kind === "leads") filter.kind = { $in: ["assigned", "queue", "review", "qualified", "disqualified", "error", "retry"] };
    const [total, items] = await Promise.all([
      InboundActivity.countDocuments(filter),
      InboundActivity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * per).limit(per).lean<Array<{ _id: unknown; kind: string; title: string; detail: string; actor: string; enquiryId: string; createdAt: Date }>>(),
    ]);
    return NextResponse.json({ total, page, pages: Math.max(1, Math.ceil(total / per)), items: items.map((a) => ({ id: String(a._id), kind: a.kind, title: a.title, detail: a.detail, actor: a.actor, enquiryId: a.enquiryId, at: iso(a.createdAt) })) });
  }

  if (view === "sdrs") return NextResponse.json({ sdrs, settings });

  return bad("Unknown view");
}

function countConds(g?: Group): number {
  if (!g?.items) return 0;
  return g.items.reduce((n, x) => n + ("items" in x ? countConds(x as Group) : 1), 0);
}

function cleanGroup(g: unknown, depth = 0): Group {
  const x = (g || {}) as Partial<Group>;
  const items = Array.isArray(x.items) ? x.items : [];
  return {
    id: String(x.id || newId("g")), logic: x.logic === "OR" ? "OR" : "AND",
    items: items.slice(0, 40).map((it) => {
      const c = it as Partial<Condition> & Partial<Group>;
      if (Array.isArray(c.items) && depth < 3) return cleanGroup(c, depth + 1);
      return { id: String(c.id || newId("c")), field: String(c.field || ""), op: (c.op || "eq") as Condition["op"], value: String(c.value ?? "").slice(0, 500), weight: Math.max(0, Math.min(100, Number(c.weight) || 0)), required: !!c.required };
    }),
  };
}

function cleanLead(l: unknown): Lead {
  const out: Lead = {};
  for (const [k, v] of Object.entries((l || {}) as Record<string, unknown>)) if (v !== undefined && v !== null && String(v).trim()) out[k] = String(v).trim().slice(0, 500);
  return out;
}

const list = (v: unknown) => (Array.isArray(v) ? v : String(v || "").split(/[\n,]+/)).map((x) => String(x).trim()).filter(Boolean).slice(0, 500);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  await connectDB();
  const me = await head(String(body.actor || ""));
  if (!me) return bad("Only the SDR head can manage inbound leads.", 403);
  const companyId = me.companyId;
  const by = me.email;
  const action = String(body.action || "");
  const id = String(body.id || "");

  if (action === "saveProfile") {
    const p = (body.profile || {}) as Partial<ProfileDoc>;
    const doc: ProfileLike & { description: string } = {
      name: String(p.name || "").trim().slice(0, 120), description: String(p.description || "").slice(0, 500),
      checks: { ...DEFAULT_CHECKS, ...(p.checks || {}) }, criteria: cleanGroup(p.criteria),
      thresholds: { qualify: Number(p.thresholds?.qualify) || 80, review: Number(p.thresholds?.review ?? 55) },
    };
    if (!doc.name) return bad("Give the profile a name.");
    const activate = !!body.activate;
    if (activate) { const errs = validateProfile(doc); if (errs.length) return NextResponse.json({ error: errs[0], errors: errs }, { status: 400 }); }
    const existing = p.id ? await InboundProfile.findOne({ companyId, id: p.id }).select("status").lean<{ status: string } | null>() : null;
    if (existing && existing.status === "active" && !activate) { const errs = validateProfile(doc); if (errs.length) return NextResponse.json({ error: `This profile is live, so it must stay valid: ${errs[0]}`, errors: errs }, { status: 400 }); }
    const pid = existing ? p.id! : newId("prof");
    const status = activate ? "active" : existing?.status || "draft";
    await InboundProfile.updateOne({ companyId, id: pid }, { $set: { ...doc, status, updatedBy: by }, $setOnInsert: { id: pid, companyId } }, { upsert: true });
    await activity(companyId, "profile", `${existing ? "Updated" : "Created"} profile "${doc.name}"${activate ? " and activated it" : status === "draft" ? " as a draft" : ""}`, "", by);
    return NextResponse.json({ ok: true, id: pid, status });
  }

  if (action === "profileStatus") {
    const status = String(body.status || "");
    if (!["active", "inactive", "draft"].includes(status)) return bad("Unknown status");
    const p = await InboundProfile.findOne({ companyId, id }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    if (status === "active") { const errs = validateProfile(p as ProfileLike); if (errs.length) return NextResponse.json({ error: errs[0], errors: errs }, { status: 400 }); }
    await InboundProfile.updateOne({ companyId, id }, { $set: { status, updatedBy: by } });
    await activity(companyId, "profile", `${status === "active" ? "Activated" : status === "inactive" ? "Deactivated" : "Moved to draft"} profile "${p.name}"`, "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "duplicateProfile") {
    const p = await InboundProfile.findOne({ companyId, id }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    const nid = newId("prof");
    await InboundProfile.create({ id: nid, companyId, name: `${p.name} (copy)`, description: p.description || "", status: "draft", checks: p.checks || {}, criteria: p.criteria, thresholds: p.thresholds, updatedBy: by });
    await activity(companyId, "profile", `Duplicated profile "${p.name}"`, "", by);
    return NextResponse.json({ ok: true, id: nid });
  }

  if (action === "deleteProfile") {
    const p = await InboundProfile.findOne({ companyId, id }).select("name status").lean<{ name: string; status: string } | null>();
    if (!p) return bad("Profile not found", 404);
    if (p.status === "active") return bad("Deactivate the profile before deleting it.");
    await InboundProfile.deleteOne({ companyId, id });
    await InboundSource.updateMany({ companyId, profileId: id }, { $set: { profileId: "" } });
    await activity(companyId, "profile", `Deleted profile "${p.name}"`, "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "testProfile") {
    const p = (body.profile || {}) as Partial<ProfileDoc>;
    const prof: ProfileLike = { name: String(p.name || "Test"), checks: { ...DEFAULT_CHECKS, ...(p.checks || {}) }, criteria: cleanGroup(p.criteria), thresholds: { qualify: Number(p.thresholds?.qualify) || 80, review: Number(p.thresholds?.review ?? 55) } };
    const errs = validateProfile(prof);
    const { lead } = mapLead(cleanLead(body.lead), Object.fromEntries(Object.keys((body.lead || {}) as object).map((k) => [k, k])), "Profile test");
    const evaluation = await qualifyLead(companyId, prof, lead);
    return NextResponse.json({ evaluation, lead, warnings: errs });
  }

  if (action === "saveSettingsLists") {
    await InboundSettings.updateOne({ companyId }, { $set: { customers: list(body.customers), dnc: list(body.dnc) }, $setOnInsert: { companyId } }, { upsert: true });
    await activity(companyId, "settings", "Updated the customer and Do Not Contact lists for inbound", "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "saveRule") {
    const r = (body.rule || {}) as Partial<RuleLike>;
    const sdrs = await companySdrs(companyId);
    const conds = cleanGroup({ items: Array.isArray(r.conditions) ? r.conditions : [] }).items.filter((x): x is Condition => !("items" in x));
    const doc = { name: String(r.name || "").trim().slice(0, 120), conditions: conds, sdrs: Array.from(new Set((r.sdrs || []).map((e) => String(e).toLowerCase()))), distribution: r.distribution === "queue" ? "queue" : "round_robin", unavailable: r.unavailable === "next_rule" ? "next_rule" : "fallback" } as const;
    if (!doc.name) return bad("Give the rule a name.");
    const existing = r.id ? await InboundRule.findOne({ companyId, id: r.id }).select("status").lean<{ status: string } | null>() : null;
    const activate = !!body.activate;
    if (activate || existing?.status === "enabled") {
      const errs = validateRule({ ...doc, sdrs: [...doc.sdrs] }, sdrs);
      if (errs.length) return NextResponse.json({ error: errs[0], errors: errs }, { status: 400 });
    }
    const rid = existing ? r.id! : newId("rule");
    const order = existing ? undefined : ((await InboundRule.findOne({ companyId }).sort({ order: -1 }).select("order").lean<{ order: number } | null>())?.order || 0) + 1;
    const status = activate ? "enabled" : existing?.status || "draft";
    await InboundRule.updateOne({ companyId, id: rid }, { $set: { ...doc, status, updatedBy: by, ...(order ? { order } : {}) }, $setOnInsert: { id: rid, companyId, rrCounter: 0 } }, { upsert: true });
    await activity(companyId, "rule", `${existing ? "Updated" : "Created"} routing rule "${doc.name}"${activate ? " and enabled it" : status === "draft" ? " as a draft" : ""}`, "", by);
    return NextResponse.json({ ok: true, id: rid, status });
  }

  if (action === "ruleStatus") {
    const status = String(body.status || "");
    if (!["enabled", "disabled"].includes(status)) return bad("Unknown status");
    const r = await InboundRule.findOne({ companyId, id }).lean<RuleLike | null>();
    if (!r) return bad("Rule not found", 404);
    if (status === "enabled") { const errs = validateRule(r, await companySdrs(companyId)); if (errs.length) return NextResponse.json({ error: errs[0], errors: errs }, { status: 400 }); }
    await InboundRule.updateOne({ companyId, id }, { $set: { status, updatedBy: by } });
    await activity(companyId, "rule", `${status === "enabled" ? "Enabled" : "Disabled"} routing rule "${r.name}"`, "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "duplicateRule") {
    const r = await InboundRule.findOne({ companyId, id }).lean<RuleLike | null>();
    if (!r) return bad("Rule not found", 404);
    const max = (await InboundRule.findOne({ companyId }).sort({ order: -1 }).select("order").lean<{ order: number } | null>())?.order || 0;
    const nid = newId("rule");
    await InboundRule.create({ id: nid, companyId, name: `${r.name} (copy)`, order: max + 1, status: "draft", conditions: r.conditions, sdrs: r.sdrs, distribution: r.distribution, unavailable: r.unavailable, updatedBy: by });
    await activity(companyId, "rule", `Duplicated routing rule "${r.name}"`, "", by);
    return NextResponse.json({ ok: true, id: nid });
  }

  if (action === "deleteRule") {
    const r = await InboundRule.findOne({ companyId, id }).select("name").lean<{ name: string } | null>();
    if (!r) return bad("Rule not found", 404);
    await InboundRule.deleteOne({ companyId, id });
    const rest = await InboundRule.find({ companyId }).sort({ order: 1 }).select("id").lean<Array<{ id: string }>>();
    if (rest.length) await InboundRule.bulkWrite(rest.map((x, i) => ({ updateOne: { filter: { companyId, id: x.id }, update: { $set: { order: i + 1 } } } })));
    await activity(companyId, "rule", `Deleted routing rule "${r.name}"`, "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "reorderRules") {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String);
    const all = await InboundRule.find({ companyId }).select("id").lean<Array<{ id: string }>>();
    const known = new Set(all.map((x) => x.id));
    if (ids.length !== all.length || !ids.every((x) => known.has(x))) return bad("The rule list changed. Refresh and try again.", 409);
    await InboundRule.bulkWrite(ids.map((x, i) => ({ updateOne: { filter: { companyId, id: x }, update: { $set: { order: i + 1 } } } })));
    await activity(companyId, "rule", "Changed the routing rule order", "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "saveSettings") {
    const s = (body.settings || {}) as Partial<SettingsDto>;
    const sdrs = await companySdrs(companyId);
    const emails = new Set(sdrs.map((x) => x.email));
    const fallback = s.fallback === "sdr" ? "sdr" : "manager_queue";
    const fallbackSdr = String(s.fallbackSdr || "").toLowerCase();
    if (fallback === "sdr" && !emails.has(fallbackSdr)) return bad("Pick the SDR who should get leads no rule matches.");
    await InboundSettings.updateOne({ companyId }, {
      $set: { fallback, fallbackSdr: fallback === "sdr" ? fallbackSdr : "", ownerFirst: s.ownerFirst !== false, pausedSdrs: (s.pausedSdrs || []).map((e) => String(e).toLowerCase()).filter((e) => emails.has(e)), slaMinutes: Math.max(5, Math.min(1440, Number(s.slaMinutes) || 30)) },
      $setOnInsert: { companyId },
    }, { upsert: true });
    await activity(companyId, "settings", "Updated routing settings", fallback === "sdr" ? `Fallback: ${sdrs.find((x) => x.email === fallbackSdr)?.name}` : "Fallback: manager queue", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "testRouting") {
    const { lead } = mapLead(cleanLead(body.lead), Object.fromEntries(Object.keys((body.lead || {}) as object).map((k) => [k, k])), "Routing test");
    const raw = body.rule as Partial<RuleLike> | undefined;
    const include = raw && Array.isArray(raw.conditions) ? {
      id: String(raw.id || ""), name: String(raw.name || "Unsaved rule"), order: 0, status: "enabled",
      conditions: cleanGroup({ items: raw.conditions }).items.filter((x): x is Condition => !("items" in x)),
      sdrs: (raw.sdrs || []).map((e) => String(e).toLowerCase()), distribution: raw.distribution === "queue" ? "queue" as const : "round_robin" as const, unavailable: raw.unavailable === "next_rule" ? "next_rule" as const : "fallback" as const,
    } : null;
    const routing = await routeLead(companyId, lead, { live: false, include });
    const profile = await pickProfile(companyId);
    const evaluation = profile ? await qualifyLead(companyId, profile, lead) : null;
    return NextResponse.json({ routing, lead, evaluation, profileName: profile?.name || "" });
  }

  if (action === "createSource") {
    const kind = body.kind === "webhook" ? "webhook" : "snippet";
    const name = String(body.name || "").trim().slice(0, 120);
    if (!name) return bad("Name this lead source, for example Website contact form.");
    const origins = list(body.allowedOrigins).map(hostOf).filter(Boolean);
    if (kind === "snippet" && !origins.length) return bad("Add the website domain where the form lives, for example acme.com.");
    const sid = newId("src");
    const key = newKey(kind === "snippet" ? "hv_site" : "hv_hook");
    await InboundSource.create({ id: sid, companyId, kind, name, platform: String(body.platform || "").slice(0, 60), key, allowedOrigins: origins, forms: list(body.forms).map((f) => f.toLowerCase()), profileId: String(body.profileId || ""), status: "pending" });
    await activity(companyId, "source", `Connected a new ${kind === "snippet" ? "website form (tracking snippet)" : "form webhook"}: "${name}"`, "", by);
    return NextResponse.json({ ok: true, id: sid });
  }

  if (action === "updateSource") {
    const s = await InboundSource.findOne({ companyId, id }).lean<SourceDoc | null>();
    if (!s) return bad("Source not found", 404);
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) { const n = String(body.name).trim().slice(0, 120); if (!n) return bad("The name can't be empty."); patch.name = n; }
    if (body.platform !== undefined) patch.platform = String(body.platform).slice(0, 60);
    if (body.allowedOrigins !== undefined) { const o = list(body.allowedOrigins).map(hostOf).filter(Boolean); if (s.kind === "snippet" && !o.length) return bad("Keep at least one website domain."); patch.allowedOrigins = o; }
    if (body.forms !== undefined) patch.forms = list(body.forms).map((f) => f.toLowerCase());
    if (body.profileId !== undefined) patch.profileId = String(body.profileId);
    if (body.fieldMap !== undefined) { const m: Record<string, string> = {}; for (const [k, v] of Object.entries((body.fieldMap || {}) as Record<string, unknown>)) m[String(k).slice(0, 200)] = String(v || "").slice(0, 80); patch.fieldMap = m; }
    if (body.paused !== undefined) patch.status = body.paused ? "paused" : s.status === "paused" ? (s.kind === "snippet" ? "pending" : "connected") : s.status;
    await InboundSource.updateOne({ companyId, id }, { $set: patch });
    await activity(companyId, "source", body.paused === true ? `Paused "${s.name}"` : body.paused === false ? `Resumed "${s.name}"` : body.fieldMap !== undefined ? `Updated the field mapping for "${s.name}"` : `Updated "${s.name}"`, "", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "rotateKey") {
    const s = await InboundSource.findOne({ companyId, id }).lean<SourceDoc | null>();
    if (!s) return bad("Source not found", 404);
    await InboundSource.updateOne({ companyId, id }, { $set: { key: newKey(s.kind === "snippet" ? "hv_site" : "hv_hook"), status: "pending" } });
    await activity(companyId, "source", `Issued a new key for "${s.name}"`, "The old key stopped working immediately.", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "deleteSource") {
    const s = await InboundSource.findOne({ companyId, id }).select("name").lean<{ name: string } | null>();
    if (!s) return bad("Source not found", 404);
    await InboundSource.deleteOne({ companyId, id });
    await activity(companyId, "source", `Disconnected "${s.name}"`, "Enquiries already received are kept.", by);
    return NextResponse.json({ ok: true });
  }

  if (action === "verifySource") {
    const s = await InboundSource.findOne({ companyId, id }).lean<SourceDoc & { lastPingAt?: Date; lastPingOrigin?: string; lastEventAt?: Date } | null>();
    if (!s) return bad("Source not found", 404);
    if (s.kind === "webhook") {
      return NextResponse.json({ ok: !!s.lastEventAt, found: !!s.lastEventAt, message: s.lastEventAt ? `Working. The last submission arrived ${new Date(s.lastEventAt).toLocaleString("en-IN")}.` : "No submission has reached this webhook yet. Send a test from your form tool, or use Send test submission below." });
    }
    const url = String(body.url || "").trim() || (s.allowedOrigins?.[0] ? `https://${s.allowedOrigins[0]}` : "");
    let found = false, message = "";
    if (url) {
      const host = hostOf(url);
      if (!(s.allowedOrigins || []).some((o) => host === o || host.endsWith(`.${o}`))) return bad(`${host || url} is not one of this source's allowed domains.`);
      if (!host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":") || /(^|\.)(localhost|internal|local|lan)$/.test(host)) return bad("Enter the public address of your website, for example https://acme.com/contact.");
      try {
        const ctrl = AbortSignal.timeout(10_000);
        const r = await fetch(url.includes("://") ? url : `https://${url}`, { signal: ctrl, redirect: "follow", headers: { "User-Agent": "HarvinInboundVerifier/1.0" } });
        const html = (await r.text()).slice(0, 2_000_000);
        found = html.includes(s.key);
        message = found ? `Found the snippet on ${url}.` : r.ok ? `Loaded ${url} but the snippet isn't in the page HTML. If your site adds scripts through a tag manager, open the page in a browser and check again in a minute.` : `${url} answered with HTTP ${r.status}.`;
      } catch (e) {
        message = `Couldn't load ${url}: ${(e as Error).name === "TimeoutError" ? "it took longer than 10 seconds" : (e as Error).message}.`;
      }
    }
    const pinged = !!s.lastPingAt && Date.now() - new Date(s.lastPingAt).getTime() < 7 * DAY;
    if (pinged) message = `${message ? `${message} ` : ""}The snippet last reported in from ${s.lastPingOrigin || "your site"} at ${new Date(s.lastPingAt!).toLocaleString("en-IN")}.`;
    const ok = found || pinged;
    await InboundSource.updateOne({ companyId, id }, { $set: ok ? { status: s.status === "paused" ? "paused" : "connected", lastError: "" } : { lastError: message, lastErrorAt: new Date() } });
    return NextResponse.json({ ok, found, pinged, message: message || "Open a page on your website that has the snippet, then verify again." });
  }

  if (action === "previewMapping") {
    const s = await InboundSource.findOne({ companyId, id }).lean<SourceDoc | null>();
    if (!s) return bad("Source not found", 404);
    const payload = parsePayload(body.payload);
    if (!payload) return bad("The sample payload must be valid JSON or key=value pairs.");
    const { clean, dropped } = sanitize(payload);
    const map = { ...(s.fieldMap || {}), ...((body.fieldMap || {}) as Record<string, string>) };
    const { lead, custom } = mapLead(clean, map, s.name);
    return NextResponse.json({ fields: clean, dropped, map: effectiveMap(Object.keys(clean), map), lead, custom });
  }

  if (action === "testSubmission") {
    const s = await InboundSource.findOne({ companyId, id }).lean<SourceDoc | null>();
    if (!s) return bad("Source not found", 404);
    const payload = parsePayload(body.payload);
    if (!payload || !Object.keys(payload).length) return bad("The sample payload must be valid JSON or key=value pairs.");
    const r = await ingest(s, payload, { test: true, form: "test", actor: by });
    return NextResponse.json(r);
  }

  if (action === "assignEnquiry") {
    const e = await InboundEnquiry.findOne({ companyId, id }).select("test status").lean<{ test: boolean; status: string } | null>();
    if (!e) return bad("Enquiry not found", 404);
    if (e.test) return bad("Test enquiries are never assigned.");
    try { await assign(id, String(body.sdr || ""), by, "Assigned manually by the SDR head"); } catch (err) { return bad((err as Error).message); }
    await InboundEnquiry.updateOne({ companyId, id }, { $set: { status: "qualified", qualifiedAt: new Date(), error: "" } });
    return NextResponse.json({ ok: true });
  }

  if (action === "reviewEnquiry") {
    const decision = String(body.decision || "");
    const e = await InboundEnquiry.findOne({ companyId, id }).lean<EnqDoc | null>();
    if (!e) return bad("Enquiry not found", 404);
    if (e.test) return bad("Test enquiries can't be reviewed.");
    const note = String(body.note || "").slice(0, 300);
    if (decision === "disqualify") {
      await InboundEnquiry.updateOne({ companyId, id }, { $set: { status: "disqualified", inQueue: false }, $push: { timeline: { at: new Date(), stage: "Reviewed", status: "info", detail: `Disqualified by the SDR head${note ? `: ${note}` : ""}`, actor: by } } });
      await activity(companyId, "disqualified", "Enquiry disqualified on review", `${e.lead?.name || e.lead?.email}${note ? ` · ${note}` : ""}`, by, id);
      return NextResponse.json({ ok: true });
    }
    if (decision !== "qualify") return bad("Unknown decision");
    await InboundEnquiry.updateOne({ companyId, id }, { $set: { status: "qualified", qualifiedAt: new Date(), error: "" }, $push: { timeline: { at: new Date(), stage: "Reviewed", status: "ok", detail: `Qualified by the SDR head${note ? `: ${note}` : ""}`, actor: by } } });
    const routing = await routeLead(companyId, e.lead || {}, { live: true });
    await InboundEnquiry.updateOne({ companyId, id }, { $set: { routing, inQueue: routing.queue }, $push: { timeline: { at: new Date(), stage: "Routing", status: routing.queue ? "warn" : "ok", detail: routing.reason } } });
    if (!routing.queue) await assign(id, routing.assignedTo, by, routing.reason);
    else await activity(companyId, "queue", "Qualified on review, waiting in the manager queue", `${e.lead?.name || e.lead?.email}`, by, id);
    return NextResponse.json({ ok: true, routing });
  }

  if (action === "retryEnquiry") {
    const e = await InboundEnquiry.findOne({ companyId, id }).select("status assignedTo test lead sourceName").lean<{ status: string; assignedTo?: string; test: boolean; lead: Lead; sourceName?: string } | null>();
    if (!e) return bad("Enquiry not found", 404);
    if (e.assignedTo) return bad("This enquiry is already assigned.");
    if (body.lead) await InboundEnquiry.updateOne({ companyId, id }, { $set: { lead: rederive({ ...e.lead, ...cleanLead(body.lead) }, e.sourceName || e.lead.source || "", !!String((body.lead as Record<string, unknown>).region || "").trim()) }, $push: { timeline: { at: new Date(), stage: "Corrected", status: "info", detail: "Lead details corrected by the SDR head", actor: by } } });
    await InboundEnquiry.updateOne({ companyId, id }, { $set: { inQueue: false }, $push: { timeline: { at: new Date(), stage: "Retry", status: "info", detail: "Processing again", actor: by } } });
    if (!e.test) await activity(companyId, "retry", "Retried an enquiry", "", by, id);
    const r = await processEnquiry(id, { actor: by });
    return NextResponse.json(r);
  }

  if (action === "resolveEnquiry") {
    const e = await InboundEnquiry.findOne({ companyId, id }).select("lead").lean<{ lead: Lead } | null>();
    if (!e) return bad("Enquiry not found", 404);
    const note = String(body.note || "").slice(0, 300);
    await InboundEnquiry.updateOne({ companyId, id }, { $set: { status: "disqualified", inQueue: false, error: "" }, $push: { timeline: { at: new Date(), stage: "Resolved manually", status: "info", detail: note || "Closed by the SDR head", actor: by } } });
    await activity(companyId, "disqualified", "Closed a failed enquiry", `${e.lead?.name || e.lead?.email || ""}${note ? ` · ${note}` : ""}`, by, id);
    return NextResponse.json({ ok: true });
  }

  if (action === "clearTests") {
    const r = await InboundEnquiry.deleteMany({ companyId, test: true });
    return NextResponse.json({ ok: true, removed: r.deletedCount || 0 });
  }

  return bad("Unknown action");
}

function parsePayload(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === "object") return v as Record<string, unknown>;
  const s = String(v || "").trim();
  if (!s) return null;
  try { const j = JSON.parse(s); return j && typeof j === "object" && !Array.isArray(j) ? j : null; } catch {
    const out: Record<string, unknown> = {};
    for (const line of s.split(/[\n&]+/)) { const m = line.match(/^\s*([^=:]+?)\s*[=:]\s*(.*)$/); if (m) out[m[1]] = m[2].trim(); }
    return Object.keys(out).length ? out : null;
  }
}
