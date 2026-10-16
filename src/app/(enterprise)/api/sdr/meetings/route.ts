import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import UserModel from "@/lib/models/user";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { nextMeetingId } from "@/lib/meeting-id";
import { meetingMonthYear } from "@/lib/meeting-month";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { meetingDomainOf } from "@/lib/meeting-account-key";
import { aeConflict } from "@/lib/enterprise/ae-availability";
import { meetingStartOf } from "@/lib/enterprise/ae-meetings";

export const dynamic = "force-dynamic";

const SOURCES = ["Outbound", "LinkedIn", "Referral", "Conference", "Inbound", "Cold Call", "Event"];

type Detail = Record<string, unknown> & { projectId: string; id: string };

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function outreachFor(source: string): "coldCall" | "email" | "linkedin" {
  const s = source.toLowerCase();
  if (s.includes("linkedin")) return "linkedin";
  if (s.includes("call")) return "coldCall";
  return "email";
}

function sourceOf(d: Detail): string {
  const s = String(d.source || "").trim();
  if (s) return s;
  const o = String(d.outreachStatus || "");
  return o === "linkedin" ? "LinkedIn" : o === "coldCall" ? "Cold Call" : "Outbound";
}

function meetCode(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz";
  const pick = (n: number) => Array.from(crypto.randomBytes(n)).map((b) => abc[b % 26]).join("");
  return `https://meet.google.com/${pick(3)}-${pick(4)}-${pick(3)}`;
}

async function companyAes(companyId: string) {
  const rows = await UserModel.find({ companyId, entRole: "ae", aeInactive: { $ne: true } })
    .select("email name jobTitle verified team")
    .sort({ name: 1 })
    .lean<Array<{ email: string; name?: string; jobTitle?: string; verified?: boolean; team?: string }>>();
  return rows.map((r) => ({
    email: String(r.email || "").toLowerCase(),
    name: r.name || r.email.split("@")[0],
    title: r.jobTitle || "Account Executive",
    pending: r.verified === false,
    team: r.team || "",
  }));
}

function shape(d: Detail, clientNames: Map<string, string>) {
  const notes = Array.isArray(d.notes) ? (d.notes as Array<{ text?: string }>) : [];
  return {
    key: `${d.projectId}:${d.id}`,
    projectId: d.projectId,
    id: String(d.id),
    meetingId: String(d.meetingId || ""),
    client: clientNames.get(d.projectId) || String(d.clientName || ""),
    meetingDate: String(d.meetingDate || ""),
    meetingTime: String(d.meetingTime || ""),
    meetingAt: typeof d.meetingAt === "number" ? d.meetingAt : 0,
    durationMin: Number(d.durationMin) || 30,
    company: String(d.companyName || ""),
    prospect: String(d.contactName || ""),
    title: String(d.contactTitle || ""),
    email: String(d.contactEmail || ""),
    phone: String(d.contactNumber || ""),
    industry: String(d.industry || ""),
    source: sourceOf(d),
    campaign: String(d.campaign || d.campaignName || ""),
    aeEmail: String(d.assignedAe || "").toLowerCase(),
    aeName: String(d.assignedAeName || ""),
    status: String(d.meetingStatus || "scheduled"),
    sdrState: String(d.sdrState || ""),
    link: String(d.meetingLink || ""),
    platform: String(d.platform || ""),
    notes: String(d.remarks || d.additionalInfo || d.meetingSummary || (notes.length ? notes[notes.length - 1].text || "" : "")),
    salesRep: String(d.salesRep || ""),
    rescheduledFrom: String(d.rescheduledFrom || ""),
    createdAt: d.createdAt ? new Date(String(d.createdAt)).getTime() : 0,
  };
}

async function guard(actor: string): Promise<SdrIdentity | null> {
  return sdrIdentity(actor);
}

export async function GET(req: NextRequest) {
  const me = await guard(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  const accountQ = (req.nextUrl.searchParams.get("accounts") || "").trim();
  if (req.nextUrl.searchParams.has("accounts")) {
    if (!me.projectIds.length || accountQ.length < 1) return NextResponse.json({ accounts: [] });
    const rows = await ProjectAccount.find({ projectId: { $in: me.projectIds }, company: { $regex: escapeRegex(accountQ), $options: "i" }, junk: { $ne: true } })
      .select("company domain extras projectId")
      .limit(8)
      .lean<Array<{ company?: string; domain?: string; projectId: string; extras?: Record<string, unknown> }>>();
    return NextResponse.json({
      accounts: rows.map((r) => {
        const ex = r.extras || {};
        const industry = String(ex.industry || ex.Industry || ex["Company Industry"] || ex.sector || "");
        return { company: r.company || r.domain || "", domain: r.domain || "", industry, projectId: r.projectId };
      }).filter((r) => r.company),
    });
  }

  const clientNames = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const [details, aes] = await Promise.all([
    me.projectIds.length
      ? ClientDetail.find({ projectId: { $in: me.projectIds }, meetingStatus: { $ne: "pipeline" } }).lean<Detail[]>()
      : Promise.resolve([] as Detail[]),
    companyAes(me.companyId),
  ]);
  const aeNames = new Map(aes.map((a) => [a.email, a.name]));
  const meetings = details.map((d) => {
    const m = shape(d, clientNames);
    if (!m.aeName && m.aeEmail) m.aeName = aeNames.get(m.aeEmail) || m.aeEmail.split("@")[0];
    return m;
  });
  return NextResponse.json({
    meetings,
    aes,
    projects: me.projects,
    sources: SOURCES,
    me: { email: me.email, name: me.name },
  });
}

type Input = {
  projectId?: string; account?: string; industry?: string; leadName?: string; title?: string; email?: string; phone?: string;
  source?: string; campaign?: string; aeEmail?: string; date?: string; time?: string; meetingAt?: number; durationMin?: number;
  notes?: string; platform?: string; link?: string; tz?: string;
};

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function validate(b: Input): string {
  if (!clean(b.account)) return "Account name is required";
  if (!clean(b.industry)) return "Industry is required";
  if (!clean(b.leadName)) return "Lead name is required";
  if (!clean(b.title)) return "Title is required";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(b.email))) return "Enter a valid prospect email";
  if (!clean(b.source)) return "Source is required";
  if (!clean(b.aeEmail)) return "Select an AE";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean(b.date)) || !/^\d{2}:\d{2}$/.test(clean(b.time))) return "Pick a time slot";
  return "";
}

async function resolveAe(companyId: string, email: string) {
  return UserModel.findOne({ email: email.toLowerCase(), companyId, entRole: "ae", aeInactive: { $ne: true } })
    .select("email name").lean<{ email: string; name?: string } | null>();
}

function fieldsFrom(b: Input, ae: { email: string; name?: string }) {
  const platform = clean(b.platform, 40) || "Google Meet";
  return {
    companyName: clean(b.account, 160),
    industry: clean(b.industry, 80),
    contactName: clean(b.leadName, 120),
    contactTitle: clean(b.title, 120),
    contactEmail: clean(b.email, 200).toLowerCase(),
    contactNumber: clean(b.phone, 40),
    source: clean(b.source, 40),
    outreachStatus: outreachFor(clean(b.source, 40)),
    campaign: clean(b.campaign, 160),
    assignedAe: ae.email.toLowerCase(),
    assignedAeName: ae.name || ae.email.split("@")[0],
    meetingDate: clean(b.date, 10),
    meetingTime: clean(b.time, 5),
    meetingAt: Number(b.meetingAt) || 0,
    meetingTz: clean(b.tz, 60),
    durationMin: Math.min(240, Math.max(15, Number(b.durationMin) || 30)),
    remarks: clean(b.notes, 500),
    platform,
  };
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Input & { actor?: string };
  const me = await guard(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = clean(body.projectId) || me.projectIds[0] || "";
  if (!projectId || !me.projectIds.includes(projectId)) {
    return NextResponse.json({ error: "You don't have a workspace to book meetings into yet — ask your admin to assign you one" }, { status: 403 });
  }
  const problem = validate(body);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  await connectDB();
  const ae = await resolveAe(me.companyId, clean(body.aeEmail));
  if (!ae) return NextResponse.json({ error: "That AE isn't part of your company" }, { status: 400 });

  const clientName = me.projects.find((p) => p.id === projectId)?.clientName || "";
  const fields = fieldsFrom(body, ae);
  const clash = await aeConflict({
    companyId: me.companyId, aeEmail: ae.email, tz: fields.meetingTz,
    start: fields.meetingAt || meetingStartOf({ meetingDate: fields.meetingDate, meetingTime: fields.meetingTime }),
    durationMin: fields.durationMin,
  });
  if (clash) return NextResponse.json({ error: clash, conflict: true }, { status: 409 });
  const id = crypto.randomUUID();
  const meetingId = await nextMeetingId(clientName);
  const { month, year } = meetingMonthYear(fields.meetingDate, undefined, undefined);
  const doc = {
    projectId,
    id,
    meetingId,
    clientName,
    month,
    year,
    salesRep: me.name,
    sdrEmail: me.email,
    createdBy: me.actor,
    meetingStatus: "scheduled",
    sdrState: "",
    ...fields,
    meetingLink: clean(body.link, 500) || (fields.platform === "Google Meet" ? meetCode() : ""),
  };
  await ClientDetail.create(doc);
  const saved = await ClientDetail.findOne({ projectId, id }).lean<Detail | null>();
  return NextResponse.json({ ok: true, meeting: saved ? shape(saved, new Map(me.projects.map((p) => [p.id, p.clientName]))) : null });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Input & { actor?: string; id?: string; action?: string };
  const me = await guard(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = clean(body.projectId);
  const id = clean(body.id);
  if (!projectId || !id || !me.projectIds.includes(projectId)) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });

  await connectDB();
  const row = await ClientDetail.findOne({ projectId, id }).lean<Detail | null>();
  if (!row) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });

  const action = clean(body.action, 20);
  const set: Record<string, unknown> = {};
  if (action === "edit" || action === "reschedule") {
    const problem = validate(body);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const ae = await resolveAe(me.companyId, clean(body.aeEmail));
    if (!ae) return NextResponse.json({ error: "That AE isn't part of your company" }, { status: 400 });
    const next = fieldsFrom(body, ae);
    const clash = await aeConflict({
      companyId: me.companyId, aeEmail: ae.email, tz: next.meetingTz,
      start: next.meetingAt || meetingStartOf({ meetingDate: next.meetingDate, meetingTime: next.meetingTime }),
      durationMin: next.durationMin, exclude: { projectId, id },
    });
    if (clash) return NextResponse.json({ error: clash, conflict: true }, { status: 409 });
    Object.assign(set, next);
    const link = clean(body.link, 500);
    if (link) set.meetingLink = link;
    else if (!row.meetingLink && set.platform === "Google Meet") set.meetingLink = meetCode();
    const { month, year } = meetingMonthYear(String(set.meetingDate), undefined, undefined);
    if (month) { set.month = month; set.year = year; }
    const moved = row.meetingDate !== set.meetingDate || row.meetingTime !== set.meetingTime;
    if (action === "reschedule" || (moved && row.sdrState === "cancelled")) {
      if (moved) set.rescheduledFrom = `${row.meetingDate || ""} ${row.meetingTime || ""}`.trim();
      set.sdrState = "rescheduled";
      if (row.meetingStatus === "noShow") set.meetingStatus = "scheduled";
    }
  } else if (action === "complete") {
    set.meetingStatus = "done";
    if (row.sdrState === "cancelled") set.sdrState = "";
  } else if (action === "cancel") {
    set.sdrState = "cancelled";
    set.cancelledAt = new Date();
    set.cancelledBy = me.actor;
  } else if (action === "confirm") {
    set.sdrState = "confirmed";
    set.confirmedAt = new Date();
  } else if (action === "noshow") {
    set.meetingStatus = "noShow";
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  await ClientDetail.updateOne({ projectId, id }, { $set: set });
  if (set.meetingStatus === "done") {
    const domain = meetingDomainOf(String(row.contactEmail || ""));
    if (domain) await addDomainsToDnc(projectId, [domain], me.actor).catch(() => undefined);
  }
  const saved = await ClientDetail.findOne({ projectId, id }).lean<Detail | null>();
  return NextResponse.json({ ok: true, meeting: saved ? shape(saved, new Map(me.projects.map((p) => [p.id, p.clientName]))) : null });
}
