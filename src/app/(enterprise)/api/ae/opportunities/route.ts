import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import Opportunity, { OPP_STAGES, type OppStage } from "@/lib/models/opportunity";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { loadAeMeetings, updateAeMeeting } from "@/lib/enterprise/ae-meetings";
import { OPEN_STAGES, STAGE_LABEL, newActivity, shapeOpp } from "@/lib/enterprise/ae-opportunities";

export const dynamic = "force-dynamic";

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function quarterStart(d = new Date()): Date {
  return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
}

type Person = { name?: string; title?: string; email?: string; phone?: string; linkedin?: string; role?: string };

function people(raw: unknown): Array<Required<Person>> {
  if (!Array.isArray(raw)) return [];
  return (raw as Person[]).slice(0, 50).map((p) => ({
    name: clean(p.name, 120), title: clean(p.title, 120), email: clean(p.email, 200).toLowerCase(),
    phone: clean(p.phone, 40), linkedin: clean(p.linkedin, 300), role: clean(p.role, 40),
  })).filter((p) => p.name || p.email);
}

function lines(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : String(raw || "").split("\n");
  return arr.map((s) => clean(s, 300)).filter(Boolean).slice(0, 30);
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  await connectDB();

  const id = clean(sp.get("id"), 80);
  if (id) {
    const o = await Opportunity.findOne({ id, companyId: me.companyId, ownerEmail: me.email }).lean<Record<string, unknown> | null>();
    if (!o) return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
    const opp = shapeOpp(o);
    const meetings = (await loadAeMeetings(me)).filter((m) => m.opportunityId === opp.id
      || (!!opp.domain && m.domain === opp.domain)
      || (!!opp.company && m.company.toLowerCase() === opp.company.toLowerCase()));
    return NextResponse.json({ opportunity: opp, meetings, me: { email: me.email, name: me.name, title: me.title }, stages: OPP_STAGES, labels: STAGE_LABEL });
  }

  const rows = await Opportunity.find({ companyId: me.companyId, ownerEmail: me.email }).sort({ lastActivityAt: -1 }).lean<Array<Record<string, unknown>>>();
  const opps = rows.map(shapeOpp);
  const meetings = await loadAeMeetings(me);
  const now = Date.now();
  const nextByOpp = new Map<string, { at: number; title: string; key: string }>();
  for (const m of meetings) {
    if (m.status !== "upcoming" || m.startAt < now) continue;
    for (const o of opps) {
      const hit = m.opportunityId === o.id || (!!o.domain && m.domain === o.domain) || (!!o.company && m.company.toLowerCase() === o.company.toLowerCase());
      if (!hit) continue;
      const cur = nextByOpp.get(o.id);
      if (!cur || m.startAt < cur.at) nextByOpp.set(o.id, { at: m.startAt, title: m.meetingType || m.title, key: m.key });
    }
  }
  const q0 = quarterStart().getTime();
  const lastQ = quarterStart(new Date(q0 - 86_400_000)).getTime();
  const open = opps.filter((o) => OPEN_STAGES.includes(o.stage));
  const createdIn = (a: number, b: number) => opps.filter((o) => o.createdAt >= a && o.createdAt < b).length;
  const wonIn = (a: number, b: number) => opps.filter((o) => o.stage === "closed_won" && o.closedAt >= a && o.closedAt < b).length;
  const pipeIn = (a: number, b: number) => opps.filter((o) => o.createdAt >= a && o.createdAt < b && OPEN_STAGES.includes(o.stage)).reduce((s, o) => s + o.amount, 0);
  const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);
  return NextResponse.json({
    opportunities: opps.map((o) => ({ ...o, nextMeeting: nextByOpp.get(o.id) || null })),
    stats: {
      total: opps.length,
      totalDelta: pct(createdIn(q0, Infinity), createdIn(lastQ, q0)),
      pipeline: open.reduce((s, o) => s + o.amount, 0),
      pipelineDelta: pct(pipeIn(q0, Infinity), pipeIn(lastQ, q0)),
      active: open.length,
      activeDelta: pct(open.filter((o) => o.createdAt >= q0).length, opps.filter((o) => o.createdAt >= lastQ && o.createdAt < q0).length),
      wonQuarter: wonIn(q0, Infinity),
      wonDelta: pct(wonIn(q0, Infinity), wonIn(lastQ, q0)),
      closed: opps.filter((o) => o.stage === "closed_won" || o.stage === "closed_lost").length,
    },
    me: { email: me.email, name: me.name, title: me.title },
    stages: OPP_STAGES,
    labels: STAGE_LABEL,
  });
}

type Body = Record<string, unknown> & { actor?: string; id?: string; action?: string };

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const name = clean(b.name, 160);
  const company = clean(b.company, 160);
  if (!name || !company) return NextResponse.json({ error: "Opportunity name and account are required" }, { status: 400 });
  const stage = (OPP_STAGES as readonly string[]).includes(clean(b.stage, 30)) ? clean(b.stage, 30) as OppStage : "discovery";
  await connectDB();
  const id = crypto.randomUUID();
  const meetingKey = clean(b.sourceMeetingKey, 400);
  const team = [{ email: me.email, name: me.name, title: me.title, label: "Owner" }];
  const sdrEmail = clean(b.sdrEmail, 200).toLowerCase();
  if (sdrEmail) team.push({ email: sdrEmail, name: clean(b.sdrName, 120) || sdrEmail.split("@")[0], title: "SDR", label: "Assigned" });
  await Opportunity.create({
    id, companyId: me.companyId, ownerEmail: me.email, ownerName: me.name,
    name, company,
    domain: clean(b.domain, 160).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0],
    projectId: clean(b.projectId, 80), industry: clean(b.industry, 80), companySize: clean(b.companySize, 40),
    location: clean(b.location, 120), website: clean(b.website, 200),
    stage, amount: Math.max(0, Number(b.amount) || 0), currency: clean(b.currency, 6) || "INR",
    closeDate: /^\d{4}-\d{2}-\d{2}$/.test(clean(b.closeDate, 10)) ? clean(b.closeDate, 10) : "",
    source: clean(b.source, 40) || (meetingKey ? "SDR meeting" : "AE sourced"),
    description: clean(b.description, 4000), painPoints: lines(b.painPoints), contacts: people(b.contacts),
    team, sdrEmail, sdrName: clean(b.sdrName, 120), sourceMeetingKey: meetingKey,
    activity: [newActivity("created", "Opportunity created", `${name} · ${STAGE_LABEL[stage]}`, me)],
    lastActivityAt: new Date(), lastActivityText: "Opportunity created",
  });
  if (meetingKey) await updateAeMeeting(me, meetingKey, meetingKey.startsWith("ae:") ? { opportunityId: id } : { aeOpportunityId: id }).catch(() => false);
  const o = await Opportunity.findOne({ id }).lean<Record<string, unknown> | null>();
  return NextResponse.json({ ok: true, opportunity: o ? shapeOpp(o) : null });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const id = clean(b.id, 80);
  await connectDB();
  const cur = await Opportunity.findOne({ id, companyId: me.companyId, ownerEmail: me.email }).lean<Record<string, unknown> | null>();
  if (!cur) return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  const action = clean(b.action, 30) || "update";
  const set: Record<string, unknown> = {};
  const push: Record<string, unknown[]> = {};
  const log = (title: string, detail = "", kind = "update") => {
    (push.activity ||= []).push(newActivity(kind, title, detail, me));
    set.lastActivityAt = new Date();
    set.lastActivityText = title;
  };

  if (action === "update") {
    const text: Array<[string, number]> = [["name", 160], ["company", 160], ["industry", 80], ["companySize", 40], ["location", 120], ["website", 200], ["description", 4000], ["source", 40]];
    for (const [k, max] of text) if (b[k] !== undefined) set[k] = clean(b[k], max);
    if (b.domain !== undefined) set.domain = clean(b.domain, 160).toLowerCase();
    if (b.amount !== undefined) set.amount = Math.max(0, Number(b.amount) || 0);
    if (b.closeDate !== undefined) set.closeDate = /^\d{4}-\d{2}-\d{2}$/.test(clean(b.closeDate, 10)) ? clean(b.closeDate, 10) : "";
    if (b.painPoints !== undefined) set.painPoints = lines(b.painPoints);
    if (b.contacts !== undefined) set.contacts = people(b.contacts);
    if (Array.isArray(b.team)) {
      set.team = (b.team as Array<Record<string, unknown>>).slice(0, 20).map((t) => ({ email: clean(t.email, 200).toLowerCase(), name: clean(t.name, 120), title: clean(t.title, 80), label: clean(t.label, 30) })).filter((t) => t.name || t.email);
    }
    if (b.stage !== undefined) {
      const stage = clean(b.stage, 30);
      if (!(OPP_STAGES as readonly string[]).includes(stage)) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
      set.stage = stage;
      if (stage !== cur.stage) {
        if (stage === "closed_won" || stage === "closed_lost") set.closedAt = new Date();
        else set.closedAt = null;
        log("Stage updated", `${STAGE_LABEL[cur.stage as OppStage] || cur.stage} → ${STAGE_LABEL[stage as OppStage]}`, "stage");
      }
    }
    if (!push.activity && Object.keys(set).length) log("Opportunity updated", Object.keys(set).filter((k) => !k.startsWith("last")).join(", "));
  } else if (action === "note") {
    const text = clean(b.text, 2000);
    if (!text) return NextResponse.json({ error: "Write a note first" }, { status: 400 });
    push.notes = [{ id: crypto.randomUUID(), by: me.email, byName: me.name, text, at: new Date() }];
    log("Note added", text.slice(0, 140), "note");
  } else if (action === "contact") {
    const add = people([b.contact]);
    if (!add.length) return NextResponse.json({ error: "Add a name or an email" }, { status: 400 });
    push.contacts = add;
    log("New stakeholder added", `${add[0].name}${add[0].title ? ` (${add[0].title})` : ""}`, "stakeholder");
  } else if (action.startsWith("dealroom_")) {
    const room = (cur.dealRoom || null) as Record<string, unknown> | null;
    const hasRoom = !!(room && room.platform);
    const platform = clean(b.platform, 30);
    const url = clean(b.url, 600);
    if (url && !/^https?:\/\//i.test(url)) return NextResponse.json({ error: "Paste the full room link, starting with https://" }, { status: 400 });
    const items = Array.isArray(b.items) ? (b.items as unknown[]).map((x) => clean(x, 160)).filter(Boolean).slice(0, 20) : [];
    const roomAct = (title: string, detail = "") => newActivity("dealroom", title, detail, me);
    if (action === "dealroom_create") {
      if (!["Aligned", "Highspot", "Other"].includes(platform)) return NextResponse.json({ error: "Choose a platform" }, { status: 400 });
      const name = platform === "Other" ? clean(b.platformName, 40) || "Other" : platform;
      set.dealRoom = {
        platform: name, url, title: clean(b.title, 160) || `${String(cur.company || cur.name)} × Harvin`,
        shared: items, createdAt: new Date(), createdBy: me.email, lastSyncedAt: new Date(),
        activity: [roomAct("Deal room created", `${items.length} item${items.length === 1 ? "" : "s"} prepared from Harvin`)],
      };
      log("Deal room created", `${name}${url ? "" : " · link not added yet"}`, "dealroom");
    } else if (!hasRoom) {
      return NextResponse.json({ error: "This opportunity has no deal room yet" }, { status: 400 });
    } else if (action === "dealroom_link") {
      if (!url) return NextResponse.json({ error: "Paste the room link" }, { status: 400 });
      set["dealRoom.url"] = url;
      push["dealRoom.activity"] = [roomAct("Room link added", url)];
      log("Deal room link added", url, "dealroom");
    } else if (action === "dealroom_update") {
      if (!items.length) return NextResponse.json({ error: "Pick at least one update" }, { status: 400 });
      set["dealRoom.lastSyncedAt"] = new Date();
      set["dealRoom.shared"] = Array.from(new Set([...(Array.isArray(room?.shared) ? (room?.shared as string[]) : []), ...items])).slice(0, 60);
      push["dealRoom.activity"] = items.map((it) => roomAct(it, "Prepared from Harvin"));
      log("Deal room updated", items.join(", ").slice(0, 200), "dealroom");
    } else if (action === "dealroom_sync") {
      set["dealRoom.lastSyncedAt"] = new Date();
      push["dealRoom.activity"] = [roomAct("Room brief refreshed", "Latest opportunity details prepared from Harvin")];
      set.lastActivityAt = new Date();
      set.lastActivityText = "Room brief refreshed";
    } else if (action === "dealroom_remove") {
      set.dealRoom = null;
      log("Deal room disconnected", String(room?.platform || ""), "dealroom");
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } else if (action === "delete") {
    await Opportunity.deleteOne({ id, companyId: me.companyId, ownerEmail: me.email });
    return NextResponse.json({ ok: true, deleted: true });
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(push).length) update.$push = Object.fromEntries(Object.entries(push).map(([k, v]) => [k, { $each: v }]));
  if (Object.keys(update).length) await Opportunity.updateOne({ id, companyId: me.companyId, ownerEmail: me.email }, update);
  const o = await Opportunity.findOne({ id }).lean<Record<string, unknown> | null>();
  return NextResponse.json({ ok: true, opportunity: o ? shapeOpp(o) : null });
}
