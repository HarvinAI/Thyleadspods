import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import AeEvent from "@/lib/models/ae-event";
import UserModel from "@/lib/models/user";
import type { AeIdentity } from "@/lib/enterprise/ae-scope";

export const AE_OUTCOMES = ["qualified", "not_qualified", "follow_up", "disqualified", "no_show"] as const;
export type AeOutcome = (typeof AE_OUTCOMES)[number] | "";

export const DISQUALIFY_REASONS = [
  "Not a priority right now", "Already using a solution", "Wrong persona", "No budget",
  "Not the right use case", "Too small / too large", "Timing", "Other",
];

export type AeNote = { by: string; byName: string; text: string; at: number };

export type AeMeeting = {
  key: string;
  source: "sdr" | "ae" | "internal" | "google";
  projectId: string;
  id: string;
  title: string;
  meetingType: string;
  company: string;
  domain: string;
  prospect: string;
  prospectTitle: string;
  email: string;
  phone: string;
  linkedin: string;
  industry: string;
  location: string;
  startAt: number;
  durationMin: number;
  tz: string;
  platform: string;
  link: string;
  status: "upcoming" | "completed" | "cancelled" | "no_show";
  rawStatus: string;
  stage: string;
  outcome: AeOutcome;
  feedback: string;
  disqualReason: string;
  bookedByName: string;
  bookedByEmail: string;
  bookedByRole: "SDR" | "AE";
  sdrNotes: string;
  aeNotes: AeNote[];
  client: string;
  campaign: string;
  channel: string;
  opportunityId: string;
  attendees: string;
  createdAt: number;
};

type Detail = Record<string, unknown> & { projectId: string; id: string };

export function meetingStartOf(d: Record<string, unknown>): number {
  const at = Number(d.meetingAt);
  if (Number.isFinite(at) && at > 0) return at;
  const date = String(d.meetingDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 0;
  const time = /^\d{2}:\d{2}$/.test(String(d.meetingTime || "")) ? String(d.meetingTime) : "10:00";
  const t = Date.parse(`${date}T${time}:00+05:30`);
  return Number.isFinite(t) ? t : 0;
}

function domainOf(d: Detail): string {
  const explicit = String(d.domain || d.website || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (explicit) return explicit;
  const email = String(d.contactEmail || "").toLowerCase();
  const at = email.split("@")[1] || "";
  return /^(gmail|yahoo|outlook|hotmail|icloud|proton|aol|live|msn)\./.test(at) ? "" : at;
}

function notesOf(raw: unknown): AeNote[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).map((n) => ({
    by: String(n.by || ""), byName: String(n.byName || ""), text: String(n.text || ""),
    at: n.at ? new Date(String(n.at)).getTime() : 0,
  })).filter((n) => n.text);
}

function statusOf(rawStatus: string, cancelled: boolean, startAt: number, durationMin: number, outcome: string): AeMeeting["status"] {
  if (cancelled) return "cancelled";
  if (rawStatus === "noShow" || outcome === "no_show") return "no_show";
  if (rawStatus === "done" || rawStatus === "notInterested" || outcome) return "completed";
  if (startAt && startAt + durationMin * 60_000 < Date.now()) return "completed";
  return "upcoming";
}

export function shapeSdrMeeting(d: Detail, clientNames: Map<string, string>, sdrNames: Map<string, string>): AeMeeting {
  const startAt = meetingStartOf(d);
  const durationMin = Number(d.durationMin) || 30;
  const outcome = String(d.aeOutcome || "") as AeOutcome;
  const rawStatus = String(d.meetingStatus || "scheduled");
  const sdrEmail = String(d.sdrEmail || d.createdBy || "").toLowerCase();
  const sdrName = sdrNames.get(sdrEmail) || String(d.salesRep || "") || sdrEmail.split("@")[0];
  const company = String(d.companyName || "");
  return {
    key: `${d.projectId}:${d.id}`,
    source: "sdr",
    projectId: d.projectId,
    id: String(d.id),
    title: String(d.aeTitle || "") || `Meeting with ${company || String(d.contactName || "prospect")}`,
    meetingType: String(d.aeMeetingType || "Discovery Call"),
    company,
    domain: domainOf(d),
    prospect: String(d.contactName || ""),
    prospectTitle: String(d.contactTitle || ""),
    email: String(d.contactEmail || ""),
    phone: String(d.contactNumber || ""),
    linkedin: String(d.contactLinkedin || d.linkedin || d.linkedinUrl || ""),
    industry: String(d.industry || ""),
    location: String(d.location || d.geo || ""),
    startAt,
    durationMin,
    tz: String(d.meetingTz || ""),
    platform: String(d.platform || "Google Meet"),
    link: String(d.meetingLink || ""),
    status: statusOf(rawStatus, d.sdrState === "cancelled", startAt, durationMin, outcome),
    rawStatus,
    stage: String(d.aeStage || "discovery"),
    outcome,
    feedback: String(d.aeFeedback || ""),
    disqualReason: String(d.aeDisqualReason || ""),
    bookedByName: sdrName,
    bookedByEmail: sdrEmail,
    bookedByRole: "SDR",
    sdrNotes: String(d.remarks || d.additionalInfo || d.meetingSummary || ""),
    aeNotes: notesOf(d.aeNotes),
    client: clientNames.get(d.projectId) || String(d.clientName || ""),
    campaign: String(d.campaign || d.campaignName || ""),
    channel: String(d.source || d.outreachStatus || ""),
    opportunityId: String(d.aeOpportunityId || ""),
    attendees: "",
    createdAt: d.createdAt ? new Date(String(d.createdAt)).getTime() : 0,
  };
}

type EventDoc = Record<string, unknown> & { id: string };

export function shapeAeEvent(e: EventDoc, me: { email: string; name: string }): AeMeeting {
  const startAt = Number(e.startAt) || 0;
  const durationMin = Number(e.durationMin) || 30;
  const outcome = String(e.outcome || "") as AeOutcome;
  const rawStatus = String(e.status || "scheduled");
  const kind = e.kind === "internal" ? "internal" : "ae";
  return {
    key: `ae:${e.id}`,
    source: kind,
    projectId: String(e.projectId || ""),
    id: e.id,
    title: String(e.title || ""),
    meetingType: String(e.meetingType || (kind === "internal" ? "Internal Meeting" : "Meeting")),
    company: String(e.company || ""),
    domain: String(e.domain || ""),
    prospect: String(e.contactName || ""),
    prospectTitle: String(e.contactTitle || ""),
    email: String(e.contactEmail || ""),
    phone: String(e.contactPhone || ""),
    linkedin: "",
    industry: "",
    location: "",
    startAt,
    durationMin,
    tz: String(e.tz || ""),
    platform: String(e.platform || "Google Meet"),
    link: String(e.link || ""),
    status: statusOf(rawStatus === "done" ? "done" : rawStatus, rawStatus === "cancelled", startAt, durationMin, outcome),
    rawStatus,
    stage: String(e.stage || ""),
    outcome,
    feedback: String(e.feedback || ""),
    disqualReason: String(e.disqualReason || ""),
    bookedByName: me.name,
    bookedByEmail: me.email,
    bookedByRole: "AE",
    sdrNotes: "",
    aeNotes: notesOf(e.aeNotes),
    client: "",
    campaign: "",
    channel: "",
    opportunityId: String(e.opportunityId || ""),
    attendees: String(e.attendees || ""),
    createdAt: e.createdAt ? new Date(String(e.createdAt)).getTime() : 0,
  };
}

export async function sdrNamesFor(companyId: string): Promise<Map<string, string>> {
  const rows = await UserModel.find({ companyId, accountType: "enterprise" })
    .select("email name").lean<Array<{ email: string; name?: string }>>();
  return new Map(rows.map((r) => [String(r.email || "").toLowerCase(), r.name || r.email.split("@")[0]]));
}

export async function loadAeMeetings(me: AeIdentity): Promise<AeMeeting[]> {
  await connectDB();
  const clientNames = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const [details, events, names] = await Promise.all([
    me.projectIds.length
      ? ClientDetail.find({ projectId: { $in: me.projectIds }, assignedAe: me.email, meetingStatus: { $ne: "pipeline" } }).lean<Detail[]>()
      : Promise.resolve([] as Detail[]),
    AeEvent.find({ companyId: me.companyId, ownerEmail: me.email }).lean<EventDoc[]>(),
    sdrNamesFor(me.companyId),
  ]);
  return [
    ...details.map((d) => shapeSdrMeeting(d, clientNames, names)),
    ...events.map((e) => shapeAeEvent(e, me)),
  ].sort((a, b) => a.startAt - b.startAt);
}

export async function loadAeMeeting(me: AeIdentity, key: string): Promise<{ meeting: AeMeeting; raw: Record<string, unknown> } | null> {
  await connectDB();
  if (key.startsWith("ae:")) {
    const e = await AeEvent.findOne({ id: key.slice(3), companyId: me.companyId, ownerEmail: me.email }).lean<EventDoc | null>();
    return e ? { meeting: shapeAeEvent(e, me), raw: e } : null;
  }
  const i = key.indexOf(":");
  if (i < 1) return null;
  const projectId = key.slice(0, i);
  const id = key.slice(i + 1);
  if (!me.projectIds.includes(projectId)) return null;
  const d = await ClientDetail.findOne({ projectId, id, assignedAe: me.email }).lean<Detail | null>();
  if (!d) return null;
  const names = await sdrNamesFor(me.companyId);
  return { meeting: shapeSdrMeeting(d, new Map(me.projects.map((p) => [p.id, p.clientName])), names), raw: d };
}

export async function updateAeMeeting(me: AeIdentity, key: string, set: Record<string, unknown>, push?: Record<string, unknown>): Promise<boolean> {
  await connectDB();
  const update: Record<string, unknown> = {};
  if (Object.keys(set).length) update.$set = set;
  if (push && Object.keys(push).length) update.$push = push;
  if (!Object.keys(update).length) return true;
  if (key.startsWith("ae:")) {
    const r = await AeEvent.updateOne({ id: key.slice(3), companyId: me.companyId, ownerEmail: me.email }, update);
    return r.matchedCount > 0;
  }
  const i = key.indexOf(":");
  const projectId = key.slice(0, i);
  if (i < 1 || !me.projectIds.includes(projectId)) return false;
  const r = await ClientDetail.updateOne({ projectId, id: key.slice(i + 1), assignedAe: me.email }, update);
  return r.matchedCount > 0;
}
