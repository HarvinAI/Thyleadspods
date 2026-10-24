import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";
import { InboundActivity, InboundEnquiry, InboundProfile, InboundSource } from "@/lib/models/inbound";
import { sdrProjectId } from "@/lib/enterprise/enterprise";
import { mergeLeads } from "@/lib/enterprise/build-import";
import { normalizeDomain } from "@/lib/accounts-domain";
import { FREE_MAIL, SENSITIVE_FIELD, deriveRegion, guessTarget, seniorityOf, type Lead } from "@/lib/enterprise/inbound/fields";
import { evaluate, type Evaluation, type ProfileLike } from "@/lib/enterprise/inbound/qualify";
import { companySdrs, isCustomer, isDnc, loadSettings, routeLead, type RouteResult } from "@/lib/enterprise/inbound/route";
import { describeFilled, lookupLead } from "@/lib/enterprise/inbound/enrich";

export type Raw = Record<string, unknown>;

export type SourceDoc = {
  id: string; companyId: string; kind: "snippet" | "webhook"; name: string; platform?: string; key: string;
  allowedOrigins?: string[]; forms?: string[]; fieldMap?: Record<string, string>; seenFields?: string[]; profileId?: string; status?: string;
};

export const newId = (p: string) => `${p}_${crypto.randomBytes(6).toString("hex")}`;

export const newKey = (p: string) => `${p}_${crypto.randomBytes(16).toString("base64url")}`;

export function flatten(input: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (input === null || input === undefined) return out;
  if (Array.isArray(input)) {
    if (input.every((x) => typeof x !== "object" || x === null)) { if (prefix) out[prefix] = input.map((x) => String(x ?? "")).join(", "); return out; }
    input.forEach((x, i) => flatten(x, prefix ? `${prefix}.${i}` : String(i), out));
    return out;
  }
  if (typeof input === "object") {
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
    return out;
  }
  if (prefix) out[prefix] = String(input).slice(0, 5000);
  return out;
}

type TfAnswer = { field?: { id?: string; ref?: string }; type?: string; [k: string]: unknown };

export function normalizeKnown(raw: Raw): { body: Raw; form: string } {
  const fr = raw.form_response as { answers?: TfAnswer[]; definition?: { title?: string; fields?: Array<{ id?: string; title?: string }> }; hidden?: Record<string, unknown>; token?: string } | undefined;
  if (fr && Array.isArray(fr.answers)) {
    const titles = new Map((fr.definition?.fields || []).map((f) => [f.id, f.title]));
    const out: Raw = { ...(fr.hidden || {}) };
    for (const a of fr.answers) {
      const key = String(titles.get(a.field?.id) || a.field?.ref || a.field?.id || "answer").slice(0, 120);
      const t = a.type || "";
      const v = t === "choice" ? (a.choice as { label?: string })?.label : t === "choices" ? ((a.choices as { labels?: string[] })?.labels || []).join(", ") : a[t];
      out[key] = typeof v === "object" ? JSON.stringify(v) : v;
    }
    if (fr.token) out.submission_id = fr.token;
    return { body: out, form: String(fr.definition?.title || "") };
  }
  const wf = (raw.triggerType === "form_submission" && raw.payload && typeof raw.payload === "object" ? raw.payload : raw) as { name?: string; data?: unknown; site?: unknown; id?: string };
  if (wf.data && typeof wf.data === "object" && !Array.isArray(wf.data) && (wf.site || raw.triggerType)) {
    return { body: { ...(wf.data as Raw), ...(wf.id ? { submission_id: wf.id } : {}) }, form: String(wf.name || "") };
  }
  return { body: raw, form: "" };
}

export function sanitize(raw: Raw): { clean: Record<string, string>; dropped: string[] } {
  const flat = flatten(normalizeKnown(raw).body);
  const clean: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(flat)) {
    if (SENSITIVE_FIELD.test(k) || /^\d{13,19}$/.test(v.replace(/[\s-]/g, ""))) { dropped.push(k); continue; }
    if (k.startsWith("_hv")) continue;
    clean[k] = v;
  }
  return { clean, dropped };
}

export function effectiveMap(fields: string[], map: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f in map) { out[f] = map[f]; continue; }
    const parts = f.split(".").filter((x) => !/^\d+$/.test(x) && !/^(value|values|answer|text|data|fields|properties)$/i.test(x));
    out[f] = guessTarget(parts.pop() || f);
  }
  return out;
}

export function mapLead(clean: Record<string, string>, map: Record<string, string>, sourceName: string): { lead: Lead; custom: Record<string, string> } {
  const m = effectiveMap(Object.keys(clean), map);
  const lead: Lead = {};
  const custom: Record<string, string> = {};
  let first = "", last = "";
  for (const [field, value] of Object.entries(clean)) {
    const v = String(value || "").trim();
    if (!v) continue;
    const t = m[field] || "";
    if (!t) continue;
    if (t.startsWith("custom:")) { custom[t.slice(7) || field] = v; continue; }
    if (t === "first_name") { first = v; continue; }
    if (t === "last_name") { last = v; continue; }
    if (!lead[t]) lead[t] = v;
  }
  if (!lead.name && (first || last)) lead.name = `${first} ${last}`.trim();
  if (lead.email) lead.email = lead.email.toLowerCase();
  if (lead.domain) lead.domain = normalizeDomain(lead.domain);
  if (!lead.domain && lead.email && /@/.test(lead.email) && !FREE_MAIL.test(lead.email)) lead.domain = normalizeDomain(lead.email.split("@")[1]);
  if (lead.employees) { const n = Number(lead.employees.replace(/[^\d]/g, "")); const r = lead.employees.match(/(\d[\d,]*)\s*[-–to]+\s*(\d[\d,]*)/); lead.employees = r ? String(Number(r[2].replace(/,/g, ""))) : n ? String(n) : lead.employees; }
  if (lead.title && !lead.seniority) lead.seniority = seniorityOf(lead.title);
  if (!lead.region) lead.region = deriveRegion(lead.country || "", lead.state || "");
  lead.source = sourceName;
  return { lead, custom };
}

export function rederive(lead: Lead, sourceName: string, keepRegion: boolean): Lead {
  const base: Record<string, string> = { ...lead };
  delete base.seniority; delete base.source;
  if (!keepRegion) delete base.region;
  return mapLead(base, Object.fromEntries(Object.keys(base).map((k) => [k, k])), sourceName).lead;
}

export function eventKeyFor(sourceId: string, explicit: string, clean: Record<string, string>): string {
  if (explicit) return `${sourceId}:${explicit.slice(0, 120)}`;
  const body = Object.keys(clean).sort().map((k) => `${k}=${clean[k]}`).join("&");
  return `${sourceId}:h:${crypto.createHash("sha256").update(body).digest("hex").slice(0, 32)}`;
}

type Step = { at: Date; stage: string; status: "ok" | "warn" | "error" | "info"; detail: string; actor?: string };

const step = (stage: string, status: Step["status"], detail: string, actor = ""): Step => ({ at: new Date(), stage, status, detail, actor });

export async function activity(companyId: string, kind: string, title: string, detail = "", actor = "", enquiryId = "") {
  await InboundActivity.create({ companyId, kind, title, detail, actor, enquiryId }).catch(() => null);
}

export async function pickProfile(companyId: string, profileId?: string): Promise<(ProfileLike & { id: string; name: string }) | null> {
  if (profileId) {
    const p = await InboundProfile.findOne({ companyId, id: profileId, status: "active" }).lean<ProfileLike & { id: string; name: string } | null>();
    if (p) return p;
  }
  return InboundProfile.findOne({ companyId, status: "active" }).sort({ updatedAt: -1 }).lean<ProfileLike & { id: string; name: string } | null>();
}

export async function qualifyLead(companyId: string, profile: ProfileLike, lead: Lead): Promise<Evaluation> {
  const settings = await loadSettings(companyId);
  return evaluate(profile, lead, { dnc: (l) => isDnc(companyId, l, settings), customer: (l) => isCustomer(l, settings) });
}

export type IngestResult = { ok: boolean; duplicate?: boolean; id: string; status: string; error?: string; evaluation?: Evaluation | null; routing?: RouteResult | null; lead?: Lead; custom?: Record<string, string>; dropped?: string[] };

export async function ingest(source: SourceDoc, raw: Raw, opts: { eventId?: string; test?: boolean; form?: string; page?: string; consent?: boolean | null; actor?: string } = {}): Promise<IngestResult> {
  await connectDB();
  const { clean, dropped } = sanitize(raw);
  const { lead, custom } = mapLead(clean, source.fieldMap || {}, source.name);
  const eventKey = opts.test ? `test:${newId("t")}` : eventKeyFor(source.id, opts.eventId || "", clean);
  const id = newId("enq");
  const timeline: Step[] = [step("Received", "ok", `${source.kind === "snippet" ? "Website form" : "Webhook"} "${source.name}"${opts.form ? ` · form ${opts.form}` : ""}${opts.page ? ` · ${opts.page}` : ""}`)];
  if (dropped.length) timeline.push(step("Sensitive fields removed", "info", `${dropped.length} field${dropped.length === 1 ? " was" : "s were"} not stored (${dropped.slice(0, 4).join(", ")})`));
  if (opts.consent === false) timeline.push(step("Consent", "warn", "The visitor did not give marketing consent"));

  try {
    await InboundEnquiry.create({ id, companyId: source.companyId, sourceId: source.id, sourceName: source.name, eventKey, test: !!opts.test, raw: { fields: clean, form: opts.form || "", page: opts.page || "", custom, consent: opts.consent ?? null }, lead, status: "received", timeline });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) {
      const prev = await InboundEnquiry.findOne({ companyId: source.companyId, eventKey }).select("id status").lean<{ id: string; status: string } | null>();
      return { ok: true, duplicate: true, id: prev?.id || "", status: prev?.status || "received" };
    }
    throw e;
  }

  if (!opts.test) {
    await InboundSource.updateOne({ id: source.id }, {
      $inc: { events: 1 }, $set: { lastEventAt: new Date(), status: "connected", lastPayload: { fields: clean, form: opts.form || "", page: opts.page || "", at: new Date() } },
      $addToSet: { seenFields: { $each: Object.keys(clean).slice(0, 100) } },
    });
  } else {
    await InboundSource.updateOne({ id: source.id }, { $set: { lastPayload: { fields: clean, form: opts.form || "", page: opts.page || "", at: new Date(), test: true } }, $addToSet: { seenFields: { $each: Object.keys(clean).slice(0, 100) } } });
  }
  return processEnquiry(id, { test: !!opts.test, actor: opts.actor || "", extra: { lead, custom, dropped } });
}

export async function processEnquiry(id: string, opts: { test?: boolean; actor?: string; extra?: Partial<IngestResult> } = {}): Promise<IngestResult> {
  await connectDB();
  const enq = await InboundEnquiry.findOne({ id }).lean<{ id: string; companyId: string; sourceId: string; lead: Lead; test: boolean } | null>();
  if (!enq) return { ok: false, id, status: "error", error: "Enquiry not found" };
  const test = !!enq.test || !!opts.test;
  const push = (s: Step) => InboundEnquiry.updateOne({ id }, { $push: { timeline: s } });
  try {
    if (!enq.lead.email && !enq.lead.phone && !enq.lead.name) throw new Error("The submission has no name, email or phone. Check the field mapping.");
    const found = await lookupLead(enq.lead);
    if (found.filled.length) {
      enq.lead = found.lead;
      await InboundEnquiry.updateOne({ id }, { $set: { lead: found.lead }, $push: { timeline: step("Lead and company looked up", "ok", `${found.source}: filled ${describeFilled(found.filled)}`) } });
    } else {
      await push(step("Lead and company looked up", "info", found.error ? `Lookup unavailable (${found.error}); qualifying on the submitted details` : "Nothing new found; qualifying on the submitted details"));
    }
    const src = enq.sourceId ? await InboundSource.findOne({ id: enq.sourceId }).select("profileId").lean<{ profileId?: string } | null>() : null;
    const profile = await pickProfile(enq.companyId, src?.profileId);
    if (!profile) {
      await InboundEnquiry.updateOne({ id }, { $set: { status: "review", inQueue: true, error: "" }, $push: { timeline: step("Qualification", "warn", "No active qualification profile, so the enquiry waits for a manual review") } });
      if (!test) await activity(enq.companyId, "review", "Enquiry needs review", `${enq.lead.name || enq.lead.email}: no active qualification profile`, "", id);
      return { ok: true, id, status: "review", evaluation: null, routing: null, ...opts.extra };
    }
    const ev = await qualifyLead(enq.companyId, profile, enq.lead);
    const qStatus = ev.verdict === "error" ? "error" : ev.verdict;
    await InboundEnquiry.updateOne({ id }, {
      $set: { status: qStatus, score: ev.score, profileId: profile.id, profileName: profile.name, evaluation: ev, error: ev.verdict === "error" ? ev.reason : "", qualifiedAt: ev.verdict === "qualified" ? new Date() : null, inQueue: ev.verdict === "review" },
      $push: { timeline: step("Qualification", ev.verdict === "qualified" ? "ok" : ev.verdict === "review" ? "warn" : ev.verdict === "error" ? "error" : "info", `${profile.name}: ${ev.reason}`) },
    });
    if (ev.verdict !== "qualified") {
      if (!test) await activity(enq.companyId, ev.verdict, ev.verdict === "review" ? "Enquiry needs review" : ev.verdict === "error" ? "Evaluation error" : "Enquiry disqualified", `${enq.lead.name || enq.lead.email}: ${ev.reason}`, "", id);
      return { ok: true, id, status: qStatus, evaluation: ev, routing: null, ...opts.extra };
    }
    const routing = await routeLead(enq.companyId, enq.lead, { live: !test });
    await InboundEnquiry.updateOne({ id }, { $set: { routing } });
    if (test) {
      await push(step("Routing (test)", "info", routing.assignedTo ? `Would be assigned to ${routing.assignedName}: ${routing.reason}` : routing.reason));
      return { ok: true, id, status: "qualified", evaluation: ev, routing, ...opts.extra };
    }
    if (routing.queue) {
      await InboundEnquiry.updateOne({ id }, { $set: { inQueue: true }, $push: { timeline: step("Routing", "warn", routing.reason) } });
      await activity(enq.companyId, "queue", "Qualified enquiry in the manager queue", `${enq.lead.name || enq.lead.email}: ${routing.reason}`, "", id);
      return { ok: true, id, status: "qualified", evaluation: ev, routing, ...opts.extra };
    }
    await push(step("Routing", "ok", routing.reason));
    await assign(id, routing.assignedTo, opts.actor || "", routing.reason);
    return { ok: true, id, status: "qualified", evaluation: ev, routing, ...opts.extra };
  } catch (e) {
    const msg = (e as Error).message || "Processing failed";
    await InboundEnquiry.updateOne({ id }, { $set: { status: "error", error: msg }, $push: { timeline: step("Processing failed", "error", msg) } });
    if (!test) {
      if (opts.extra) await InboundSource.updateOne({ id: enq.sourceId }, { $inc: { failures: 1 }, $set: { lastError: msg, lastErrorAt: new Date() } });
      await activity(enq.companyId, "error", "Enquiry failed", msg, "", id);
    }
    return { ok: false, id, status: "error", error: msg, ...opts.extra };
  }
}

export async function assign(id: string, sdrEmail: string, actor: string, why: string): Promise<void> {
  await connectDB();
  const enq = await InboundEnquiry.findOne({ id }).lean<{ id: string; companyId: string; lead: Lead; sourceName: string; assignedTo?: string; test?: boolean } | null>();
  if (!enq) throw new Error("Enquiry not found");
  if (enq.test) throw new Error("Test enquiries can't be assigned");
  const sdr = (await companySdrs(enq.companyId)).find((s) => s.email === sdrEmail.toLowerCase());
  if (!sdr) throw new Error("That SDR is not on this team");
  const l = enq.lead;
  await mergeLeads(sdrProjectId(enq.companyId, sdr.email), [{ fields: {
    full_name: l.name || "", email: l.email || "", phone: l.phone || "", job_title: l.title || "",
    company_name: l.company || "", company_domain: l.domain || "", linkedin_url: l.linkedin || "",
  } }]);
  const now = new Date();
  await InboundEnquiry.updateOne({ id }, {
    $set: { assignedTo: sdr.email, assignedAt: now, inQueue: false, error: "" },
    $push: { timeline: step("Assigned", "ok", `${sdr.name} · added to their leads${why ? ` · ${why}` : ""}`, actor) },
  });
  await Notification.create({
    forRole: "pod", forUserEmail: sdr.email, kind: "inbound_lead", important: true,
    message: `New inbound lead: ${l.name || l.email}${l.company ? ` from ${l.company}` : ""} (${enq.sourceName})`,
    actionLabel: "Open leads", actionUrl: "/leads", meta: { enquiryId: id },
  }).catch(() => null);
  await activity(enq.companyId, "assigned", `Assigned to ${sdr.name}`, `${l.name || l.email}${l.company ? ` · ${l.company}` : ""}${why ? ` · ${why}` : ""}`, actor, id);
}
