import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import AccountNews from "@/lib/models/account-news";
import LeadsSheet from "@/lib/models/leads-sheet";
import ClientCampaign from "@/lib/models/client-campaign";
import Project from "@/lib/models/project";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import HeyreachEvent from "@/lib/models/heyreach-event";
import HeyreachLink from "@/lib/models/heyreach-link";
import ProjectDocument from "@/lib/models/project-document";
import UserModel from "@/lib/models/user";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import { SIGNAL_KEYS, SIGNAL_LABELS, type AccountSignalSet } from "@/lib/account-signals";
import { callsAcrossAccounts } from "@/lib/dialer-calls";
import { parseDialerTs, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { ownersForCalls } from "@/lib/dialer-owners";
import { getScanDb, normalizeScanDomain } from "@/lib/techscan";
import { techIconUrl } from "@/lib/techscan/tech-icons";
import type { AeIdentity } from "@/lib/enterprise/ae-scope";
import { loadAeMeeting, loadAeMeetings, type AeMeeting } from "@/lib/enterprise/ae-meetings";

export type Interaction = {
  id: string;
  kind: "email" | "call" | "linkedin" | "note" | "meeting";
  who: "sdr" | "you";
  at: number;
  title: string;
  subtitle: string;
  body: string;
  byName: string;
  durationSec: number;
  recording: string;
  notes: string;
  link: string;
};

export type Prospect = {
  name: string; title: string; email: string; phone: string; linkedin: string; location: string;
  seniority: string; department: string; headline: string; summary: string;
  attributes: Array<{ label: string; value: string }>;
  tags: string[];
};

export type AccountInfo = {
  company: string; domain: string; website: string; industry: string; size: string; location: string;
  revenue: string; description: string; departments: string; score: number | null; signalScore: number | null;
  leadCount: number; inCampaign: boolean; dnc: boolean; verified: boolean; tags: string[];
};

export type NewsRow = { title: string; url: string; source: string; publishedAt: string; category: string; snippet: string };
export type SignalRow = { key: string; label: string; evidence: string; recencyDays: number | null; strength: number };
export type TechRow = { name: string; category: string; icon: string };
export type DocRow = { id: string; name: string; category: string; size: number; mimeType: string };
export type Person = { name: string; email: string; title: string };

export type MeetingContext = {
  meeting: AeMeeting;
  raw: Record<string, unknown>;
  me: { email: string; name: string; title: string };
  sdr: Person | null;
  prospect: Prospect;
  account: AccountInfo | null;
  news: NewsRow[];
  signals: SignalRow[];
  tech: TechRow[];
  techUpdatedAt: number;
  interactions: Interaction[];
  previousMeetings: AeMeeting[];
  documents: DocRow[];
};

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

function pick(ex: Record<string, unknown>, keys: string[]): string {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(ex || {})) map.set(norm(k), v);
  for (const k of keys) {
    const v = map.get(norm(k));
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return "";
}

function escapeRx(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function flat(ex: Record<string, unknown>, skip: Set<string>): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const [k, v] of Object.entries(ex || {})) {
    if (v === null || v === undefined || typeof v === "object") continue;
    const value = String(v).trim();
    if (!value || value.length > 600 || skip.has(norm(k))) continue;
    out.push({ label: k, value });
    if (out.length >= 30) break;
  }
  return out;
}

function phoneKey(p: string): string {
  return String(p || "").replace(/[^\d+]/g, "");
}

async function settled<T>(p: Promise<T>, fallback: T, ms = 6000): Promise<T> {
  try {
    const r = await Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
    return r;
  } catch {
    return fallback;
  }
}

async function findLeadRow(projectIds: string[], email: string): Promise<Record<string, unknown> | null> {
  if (!projectIds.length || !email) return null;
  const want = email.trim().toLowerCase();
  const keys = ["email", "Email", "Email Address", "email address", "emailAddress", "work_email", "Work Email", "Business Email", "Contact Email", "contactEmail", "E-mail"];
  for (const projectId of projectIds) {
    const sheet = await LeadsSheet.findOne({ projectId }).select("rows.extras").lean<{ rows?: Array<{ extras?: Record<string, unknown> }> } | null>().catch(() => null);
    for (const r of sheet?.rows || []) {
      const x = r.extras || {};
      if (keys.some((k) => String(x[k] ?? "").trim().toLowerCase() === want)) return x;
    }
  }
  return null;
}

async function campaignIds(me: AeIdentity): Promise<number[]> {
  const [rows, projects] = await Promise.all([
    ClientCampaign.find({ projectId: { $in: me.projectIds } }).select("smartleadCampaignId").lean<Array<{ smartleadCampaignId?: number | null }>>(),
    Project.find({ id: { $in: me.projectIds } }).select("smartleadCampaignIds").lean<Array<{ smartleadCampaignIds?: Array<string | number> }>>(),
  ]);
  const ids = new Set<number>();
  for (const r of rows) { const n = Number(r.smartleadCampaignId); if (n > 0) ids.add(n); }
  for (const p of projects) for (const raw of p.smartleadCampaignIds || []) { const n = Number(raw); if (n > 0) ids.add(n); }
  return Array.from(ids);
}

function stripHtml(s: string): string {
  return String(s || "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, "\"")
    .replace(/\n{3,}/g, "\n\n").trim();
}

async function emailInteractions(me: AeIdentity, email: string, sdrName: string): Promise<Interaction[]> {
  if (!email) return [];
  const ids = await campaignIds(me);
  if (!ids.length) return [];
  const threads = await InboxThread.find({ leadEmail: { $regex: `^${escapeRx(email)}$`, $options: "i" }, campaignId: { $in: ids } })
    .select("threadKey campaignName").limit(10).lean<Array<{ threadKey: string; campaignName?: string }>>();
  if (!threads.length) return [];
  const names = new Map(threads.map((t) => [t.threadKey, t.campaignName || ""]));
  const msgs = await InboxMessage.find({ threadKey: { $in: threads.map((t) => t.threadKey) } }).sort({ time: -1 }).limit(60)
    .lean<Array<{ messageId: string; threadKey: string; time?: Date | null; type?: string; subject?: string; body?: string; fromEmail?: string; sentBy?: string }>>();
  return msgs.map((m) => {
    const reply = m.type === "REPLY";
    const body = stripHtml(m.body || "");
    const campaign = names.get(m.threadKey) || "";
    return {
      id: `email:${m.messageId}`,
      kind: "email" as const,
      who: (m.sentBy && m.sentBy.toLowerCase() === me.email ? "you" : "sdr") as "sdr" | "you",
      at: m.time ? new Date(m.time).getTime() : 0,
      title: reply ? `Reply from ${email}` : `Email from ${m.sentBy || sdrName || "SDR"}`,
      subtitle: `${m.subject || "(no subject)"}${campaign ? ` · ${campaign}` : ""}`,
      body: body.slice(0, 6000),
      byName: reply ? email : (m.sentBy || sdrName || ""),
      durationSec: 0, recording: "", notes: "", link: "",
    };
  });
}

function tail10(p: string | null | undefined): string {
  return String(p || "").replace(/\D/g, "").slice(-10);
}

async function companyCalls(me: AeIdentity, num: string): Promise<{ calls: Array<{ call: DialerCall; by: string }>; members: string[] }> {
  if (!me.companyId) return { calls: [], members: [] };
  const users = await UserModel.find({ companyId: me.companyId, accountType: "enterprise" }).select("email").lean<Array<{ email?: string }>>();
  const members = Array.from(new Set(users.map((u) => String(u.email || "").toLowerCase().trim()).filter(Boolean)));
  if (!members.length) return { calls: [], members };
  const grants = await DialerSeatGrant.find({ memberEmail: { $in: members } })
    .select("memberEmail seatEmail number")
    .lean<Array<{ memberEmail: string; seatEmail?: string; number?: string }>>()
    .catch(() => []);
  const grantBy = new Map(grants.map((g) => [String(g.memberEmail || "").toLowerCase(), g]));
  const bySeat = new Map<string, Array<{ email: string; pinned: string }>>();
  for (const email of members) {
    const g = grantBy.get(email);
    const seat = (g?.seatEmail || "").toLowerCase().trim() || email;
    const list = bySeat.get(seat) || [];
    list.push({ email, pinned: g?.seatEmail ? tail10(g.number) : "" });
    bySeat.set(seat, list);
  }
  const perSeat = await Promise.all(Array.from(bySeat.entries()).map(async ([seat, owners]) => {
    const res = await callsAcrossAccounts({ seat, number: num, maxPages: 2 }).catch(() => null);
    if (!res || !res.ok) return [] as Array<{ call: DialerCall; by: string }>;
    const borrowed = owners.some((o) => o.email !== seat);
    const ownerOf = borrowed ? await ownersForCalls(res.results).catch((): Record<string, { email: string }> => ({})) : {};
    const out: Array<{ call: DialerCall; by: string }> = [];
    for (const c of res.results) {
      const id = String(c.call_id || c.id || "");
      const vn = tail10(c.virtual_number);
      const owner = (ownerOf[id]?.email || "").toLowerCase();
      const who = owners.find((o) => (!o.pinned || o.pinned === vn) && (o.email === seat || owner === o.email));
      if (who) out.push({ call: c, by: who.email });
    }
    return out;
  }));
  const seen = new Set<string>();
  const calls: Array<{ call: DialerCall; by: string }> = [];
  for (const row of perSeat.flat()) {
    const k = `${row.call.call_id || row.call.id || ""}|${row.call.call_start_time || ""}|${row.call.candidate_number || ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    calls.push(row);
  }
  return { calls, members };
}

async function callInteractions(me: AeIdentity, phone: string, contactName: string): Promise<Interaction[]> {
  const num = phoneKey(phone);
  if (!num || num.replace(/\D/g, "").length < 7 || !dialerConfigured()) return [];
  const res = await companyCalls(me, num);
  const last10 = tail10(num);
  const calls = res.calls.filter((r) => tail10(r.call.candidate_number) === last10);
  if (!calls.length) return [];
  const feedback = await DialerCallFeedback.find({ callId: { $in: calls.map((r) => String(r.call.call_id || r.call.id || "")) }, memberEmail: { $in: res.members } })
    .lean<Array<{ callId?: string; notes?: string; callNotes?: string; outcome?: string }>>().catch(() => []);
  const fb = new Map(feedback.map((f) => [String(f.callId || ""), f]));
  return calls.map(({ call: c, by }) => {
    const id = String(c.call_id || c.id || "");
    const f = fb.get(id);
    const mins = Math.round((Number(c.call_duration) || 0) * 10) / 10;
    const raw = String(c.creator || "").toLowerCase();
    const creator = raw && res.members.includes(raw) ? raw : by;
    const note = [f?.callNotes, f?.notes, c.notes].filter(Boolean).join("\n").trim();
    return {
      id: `call:${id}`,
      kind: "call" as const,
      who: (creator === me.email ? "you" : "sdr") as "sdr" | "you",
      at: parseDialerTs(c.call_start_time)?.getTime() || 0,
      title: `Call with ${contactName || c.candidate_name || c.candidate_number}${mins ? ` (${mins < 1 ? "<1" : Math.round(mins)} min)` : ""}`,
      subtitle: [c.status, f?.outcome || c.call_outcome].filter(Boolean).join(" · "),
      body: note,
      byName: creator,
      durationSec: Math.round((Number(c.call_duration) || 0) * 60),
      recording: String(c.recording_url || "").trim(),
      notes: note,
      link: "",
    };
  });
}

async function linkedinInteractions(me: AeIdentity, linkedin: string, name: string): Promise<Interaction[]> {
  if (!linkedin && !name) return [];
  const links = await HeyreachLink.find({ projectId: { $in: me.projectIds } }).select("campaignIds").lean<Array<{ campaignIds?: number[] }>>();
  const ids = Array.from(new Set(links.flatMap((l) => (l.campaignIds || []).map(String))));
  if (!ids.length) return [];
  const slug = linkedin.toLowerCase().replace(/\/+$/, "").split("/in/")[1] || "";
  const or: Record<string, unknown>[] = [];
  if (slug) or.push({ leadProfileUrl: { $regex: escapeRx(slug), $options: "i" } });
  if (name) or.push({ leadName: { $regex: `^${escapeRx(name)}$`, $options: "i" } });
  const rows = await HeyreachEvent.find({ campaignId: { $in: ids }, $or: or }).sort({ receivedAt: -1 }).limit(30)
    .lean<Array<{ _id: unknown; eventType?: string; campaignName?: string; message?: string; receivedAt?: Date; leadProfileUrl?: string }>>();
  return rows.map((r) => {
    const type = String(r.eventType || "").toLowerCase();
    const label = type.includes("connection") ? (type.includes("accepted") ? "Connection accepted" : "Connection request")
      : type.includes("reply") ? "LinkedIn reply" : type.includes("message") ? "LinkedIn message" : "LinkedIn activity";
    return {
      id: `li:${String(r._id)}`,
      kind: "linkedin" as const,
      who: "sdr" as const,
      at: r.receivedAt ? new Date(r.receivedAt).getTime() : 0,
      title: label,
      subtitle: r.campaignName || "",
      body: String(r.message || ""),
      byName: "",
      durationSec: 0, recording: "", notes: "",
      link: r.leadProfileUrl || "",
    };
  });
}

export async function buildMeetingContext(me: AeIdentity, key: string, opts: { interactions?: boolean } = {}): Promise<MeetingContext | null> {
  const hit = await loadAeMeeting(me, key);
  if (!hit) return null;
  await connectDB();
  const m = hit.meeting;
  const raw = hit.raw;
  const projectIds = m.projectId && me.projectIds.includes(m.projectId) ? [m.projectId, ...me.projectIds.filter((p) => p !== m.projectId)] : me.projectIds;

  const [acctRows, sheetRow, sdrUser] = await Promise.all([
    m.domain || m.company
      ? ProjectAccount.find({
        projectId: { $in: projectIds },
        $or: [
          ...(m.domain ? [{ domain: m.domain }] : []),
          ...(m.company ? [{ company: { $regex: `^${escapeRx(m.company)}$`, $options: "i" } }] : []),
        ],
      }).limit(5).lean<Array<Record<string, unknown>>>()
      : Promise.resolve([] as Array<Record<string, unknown>>),
    settled((async () => (m.projectId && me.projectIds.includes(m.projectId) ? await findLeadRow([m.projectId], m.email) : null) || findLeadRow(me.projectIds, m.email))(), null, 5000),
    m.bookedByRole === "SDR" && m.bookedByEmail
      ? UserModel.findOne({ email: m.bookedByEmail }).select("name email jobTitle").lean<{ name?: string; email: string; jobTitle?: string } | null>()
      : Promise.resolve(null),
  ]);

  const acct = acctRows.sort((a, b) => (a.projectId === m.projectId ? -1 : 0) - (b.projectId === m.projectId ? -1 : 0))[0] || null;
  const ex = (acct?.extras || {}) as Record<string, unknown>;
  const domain = m.domain || String(acct?.domain || "");

  const leadEx: Record<string, unknown> = { ...(sheetRow || {}) };
  const linkedin = m.linkedin || pick(leadEx, ["linkedinUrl", "linkedin", "linkedin url", "person linkedin url", "linkedin profile", "profile url"]);
  const skip = new Set(["_id", "__v", "leadid", "createdat", "updatedat", "accountid", "id"].map(norm));
  const prospect: Prospect = {
    name: m.prospect || pick(leadEx, ["fullName", "name", "full name"]) || [pick(leadEx, ["firstName", "first name"]), pick(leadEx, ["lastName", "last name"])].filter(Boolean).join(" "),
    title: m.prospectTitle || pick(leadEx, ["jobTitle", "title", "designation", "job title"]),
    email: m.email,
    phone: m.phone || pick(leadEx, ["phone", "mobile", "phone number", "direct phone", "mobile phone"]),
    linkedin,
    location: m.location || pick(leadEx, ["location", "city", "country", "person location", "region"]),
    seniority: pick(leadEx, ["seniority", "seniority level", "level"]),
    department: pick(leadEx, ["department", "departments", "function"]),
    headline: pick(leadEx, ["headline", "linkedin headline", "bio", "about"]),
    summary: pick(leadEx, ["summary", "linkedin summary", "description", "profile summary"]),
    attributes: flat(leadEx, skip),
    tags: [],
  };
  const seniority = `${prospect.seniority} ${prospect.title}`.toLowerCase();
  if (/(chief|cxo|ceo|cto|cfo|coo|cro|founder|owner|president|vp|vice president|head|director)/.test(seniority)) prospect.tags.push("Decision Maker");
  if (/(chief|cfo|vp|vice president|head|director|founder|owner)/.test(seniority)) prospect.tags.push("Budget Owner");
  if (m.outcome === "qualified" || m.rawStatus === "done") prospect.tags.push("Engaged");
  if (prospect.linkedin) prospect.tags.push("On LinkedIn");

  const account: AccountInfo | null = acct || m.company ? {
    company: String(acct?.company || m.company || domain),
    domain,
    website: pick(ex, ["website", "url", "company website", "domain"]) || (domain ? `https://${domain}` : ""),
    industry: m.industry || pick(ex, ["industry", "category", "sector", "vertical"]),
    size: pick(ex, ["employees", "employeecount", "employee count", "companysize", "company size", "size", "headcount", "# employees"]),
    location: pick(ex, ["headquarters", "hq", "hq location", "location", "city", "country", "geography", "hq country"]),
    revenue: pick(ex, ["revenue", "annual revenue", "annualrevenue", "revenue range"]),
    description: pick(ex, ["description", "company description", "about", "short description", "summary"]),
    departments: pick(ex, ["departments", "teams", "functions"]),
    score: typeof acct?.score === "number" ? (acct.score as number) : null,
    signalScore: typeof acct?.signalScore === "number" ? (acct.signalScore as number) : null,
    leadCount: Number(acct?.leadCount) || 0,
    inCampaign: Array.isArray(acct?.campaignIds) && (acct?.campaignIds as unknown[]).length > 0,
    dnc: !!acct?.dnc,
    verified: !!acct?.verified,
    tags: Array.isArray(acct?.tags) ? (acct?.tags as string[]) : [],
  } : null;

  const signalSet = (acct?.signals || null) as AccountSignalSet | null;
  const signals: SignalRow[] = [];
  if (signalSet) {
    for (const k of SIGNAL_KEYS) {
      const s = signalSet[k];
      if (!s?.detected) continue;
      signals.push({ key: k, label: SIGNAL_LABELS[k], evidence: String(s.evidence?.[0] || ""), recencyDays: s.recencyDays ?? null, strength: Number(s.strength) || 0 });
    }
  }

  const [newsDocs, techDoc, docs, allMeetings] = await Promise.all([
    domain ? AccountNews.find({ projectId: { $in: projectIds }, domain }).lean<Array<{ items?: NewsRow[]; fetchedAt?: Date }>>() : Promise.resolve([]),
    domain ? settled((async () => (await getScanDb()).collection("tech_cache").findOne({ domain: normalizeScanDomain(domain) }))(), null, 4000) : Promise.resolve(null),
    m.projectId
      ? ProjectDocument.find({ projectId: m.projectId }).select("id name category size mimeType").sort({ createdAt: -1 }).limit(12).lean<DocRow[]>().catch(() => [] as DocRow[])
      : Promise.resolve([] as DocRow[]),
    loadAeMeetings(me),
  ]);

  const seen = new Set<string>();
  const news: NewsRow[] = [];
  for (const d of newsDocs) {
    for (const it of d.items || []) {
      const k = (it.url || it.title || "").toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      news.push({ title: it.title || "", url: it.url || "", source: it.source || "", publishedAt: it.publishedAt || "", category: it.category || "other", snippet: it.snippet || "" });
    }
  }
  news.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));

  const techList = Array.isArray((techDoc as Record<string, unknown> | null)?.technologies) ? ((techDoc as Record<string, unknown>).technologies as Array<{ name?: string; category?: string }>) : [];
  const tech: TechRow[] = techList.filter((t) => t.name).slice(0, 24).map((t) => ({ name: String(t.name), category: String(t.category || "Other"), icon: techIconUrl(String(t.name)) }));
  const techUpdatedAt = (techDoc as Record<string, unknown> | null)?.updatedAt ? new Date(String((techDoc as Record<string, unknown>).updatedAt)).getTime() : 0;

  const sameAccount = (x: AeMeeting) => x.key !== m.key && ((!!domain && x.domain === domain) || (!!m.company && x.company.toLowerCase() === m.company.toLowerCase()));
  const previousMeetings = allMeetings.filter(sameAccount).sort((a, b) => b.startAt - a.startAt);

  const sdr: Person | null = m.bookedByRole === "SDR"
    ? { name: sdrUser?.name || m.bookedByName, email: m.bookedByEmail, title: sdrUser?.jobTitle || "SDR" }
    : null;

  let interactions: Interaction[] = [];
  if (opts.interactions !== false) {
    const [emails, calls, li] = await Promise.all([
      settled(emailInteractions(me, m.email, sdr?.name || ""), [] as Interaction[]),
      settled(callInteractions(me, prospect.phone, prospect.name), [] as Interaction[], 7000),
      settled(linkedinInteractions(me, prospect.linkedin, prospect.name), [] as Interaction[]),
    ]);
    const notes: Interaction[] = [];
    if (m.sdrNotes) {
      notes.push({ id: `note:sdr:${m.key}`, kind: "note", who: "sdr", at: m.createdAt || m.startAt, title: "SDR Note", subtitle: m.bookedByName, body: m.sdrNotes, byName: m.bookedByName, durationSec: 0, recording: "", notes: "", link: "" });
    }
    m.aeNotes.forEach((n, i) => {
      notes.push({ id: `note:ae:${i}:${n.at}`, kind: "note", who: n.by === me.email ? "you" : "sdr", at: n.at, title: n.by === me.email ? "Your note" : "Note", subtitle: n.byName, body: n.text, byName: n.byName, durationSec: 0, recording: "", notes: "", link: "" });
    });
    for (const pm of previousMeetings) {
      pm.aeNotes.forEach((n, i) => {
        notes.push({ id: `note:ae:${pm.id}:${i}`, kind: "note", who: n.by === me.email ? "you" : "sdr", at: n.at, title: `Note · ${pm.title}`, subtitle: n.byName, body: n.text, byName: n.byName, durationSec: 0, recording: "", notes: "", link: "" });
      });
    }
    const meetings: Interaction[] = previousMeetings.map((pm) => ({
      id: `meeting:${pm.key}`,
      kind: "meeting",
      who: pm.bookedByRole === "AE" ? "you" : "sdr",
      at: pm.startAt,
      title: pm.title,
      subtitle: [pm.meetingType, pm.status === "completed" ? "Completed" : pm.status === "upcoming" ? "Upcoming" : pm.status === "cancelled" ? "Cancelled" : "No show"].filter(Boolean).join(" · "),
      body: [pm.feedback, pm.sdrNotes].filter(Boolean).join("\n\n"),
      byName: pm.bookedByName,
      durationSec: pm.durationMin * 60,
      recording: "",
      notes: "",
      link: `/ae/meetings/${encodeURIComponent(pm.key)}`,
    }));
    interactions = [...emails, ...calls, ...li, ...notes, ...meetings].filter((x) => x.at).sort((a, b) => b.at - a.at);
  }

  return {
    meeting: m,
    raw,
    me: { email: me.email, name: me.name, title: me.title },
    sdr,
    prospect,
    account,
    news: news.slice(0, 20),
    signals,
    tech,
    techUpdatedAt,
    interactions,
    previousMeetings: previousMeetings.slice(0, 10),
    documents: docs.map((d) => ({ id: d.id, name: d.name, category: d.category || "general", size: Number(d.size) || 0, mimeType: d.mimeType || "" })),
  };
}

export function aiCacheOf(ctx: MeetingContext): Record<string, unknown> {
  const raw = ctx.raw;
  const v = ctx.meeting.source === "sdr" ? raw.aeAi : raw.ai;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
