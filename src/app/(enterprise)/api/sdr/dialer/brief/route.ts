import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import AccountNews from "@/lib/models/account-news";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import HeyReachEvent from "@/lib/models/heyreach-event";
import ClientDetail from "@/lib/models/client-detail";
import Template from "@/lib/models/template";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import { normalizeDomain } from "@/lib/accounts-domain";
import { numberKey } from "@/lib/dialer-contacts";
import { activeSignals, SIGNAL_LABELS, type AccountSignalSet } from "@/lib/account-signals";
import { DEMO_SUMMARY, DEFAULT_SCRIPT } from "@/lib/enterprise/sdr-demo-dialer";
import { companyEmailCampaignIds, companyHeyreachCampaignIds } from "@/lib/enterprise/sdr-company-campaigns";
import { sdrDialerContext, type FeedbackRow } from "../shared";

export const dynamic = "force-dynamic";

type Interaction = { kind: "email" | "reply" | "linkedin" | "call" | "meeting"; at: string | null; title: string; detail: string };

function strip(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function shortDate(d: Date | string | null | undefined): string {
  if (!d) return "";
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? t.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
}

function str(x: Record<string, unknown>, pattern: RegExp): string {
  for (const [k, v] of Object.entries(x)) if (pattern.test(k) && typeof v === "string" && v.trim()) return v.trim();
  return "";
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ctx = await sdrDialerContext(sp.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  const { me } = ctx;

  const domain = normalizeDomain(sp.get("domain") || "");
  const email = (sp.get("email") || "").trim().toLowerCase();
  const number = numberKey(sp.get("number") || "");
  const linkedin = (sp.get("linkedin") || "").trim();
  const first = (sp.get("name") || "").trim().split(/\s+/)[0] || "";

  if (ctx.demo) {
    return NextResponse.json({
      demo: true,
      account: null,
      summary: DEMO_SUMMARY,
      signals: [{ label: "Hiring", detail: "Hiring 12 revenue roles across sales and RevOps" }, { label: "Funding", detail: "Raised a Series C in the last quarter" }],
      news: [{ title: "Company announces expansion into Southeast Asia", url: "", source: "Industry news", publishedAt: "", category: "scaling" }],
      tech: ["Salesforce", "Outreach", "Gong", "HubSpot"],
      engagement: { sent: 4, opens: 3, replies: 0, lastOpenAt: null },
      interactions: [
        { kind: "email", at: new Date(Date.now() - 2 * 86_400_000).toISOString(), title: "Email sent: Quick idea for your SDR team", detail: "Opened 3 times" },
        { kind: "linkedin", at: new Date(Date.now() - 6 * 86_400_000).toISOString(), title: "LinkedIn connection accepted", detail: "" },
      ],
      script: { name: "Cold call opener", body: DEFAULT_SCRIPT.replace(/\{\{first_name\}\}/g, first || "there").replace(/\{\{sender_name\}\}/g, me.name).replace(/\{\{company_name\}\}/g, sp.get("company") || "your team"), sample: true },
    });
  }

  await connectDB();
  const account = domain
    ? await ProjectAccount.findOne({ projectId: { $in: me.projectIds }, domain })
      .select("projectId domain company score signalScore signals extras tags")
      .lean<{ projectId: string; domain: string; company?: string; score?: number | null; signalScore?: number | null; signals?: AccountSignalSet | null; extras?: Record<string, unknown>; tags?: string[] } | null>()
      .catch(() => null)
    : null;
  const inScope = !!account;
  const extras = (account?.extras || {}) as Record<string, unknown>;
  const clientNames = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const [emailCampaignIds, liCampaignIds] = await Promise.all([
    inScope && (email || domain) ? companyEmailCampaignIds(me).catch(() => [] as number[]) : Promise.resolve([] as number[]),
    linkedin ? companyHeyreachCampaignIds(me.projectIds).catch(() => [] as string[]) : Promise.resolve([] as string[]),
  ]);
  const domainRe = { $regex: `@${domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" };

  const [news, threads, calls, meetings, li, templates] = await Promise.all([
    inScope
      ? AccountNews.findOne({ projectId: account!.projectId, domain }).select("items fetchedAt").lean<{ items?: Array<{ title: string; url: string; source: string; snippet: string; publishedAt: string; category: string; score: number }> } | null>().catch(() => null)
      : Promise.resolve(null),
    inScope && (email || domain) && emailCampaignIds.length
      ? InboxThread.find({ campaignId: { $in: emailCampaignIds }, ...(email ? { $or: [{ leadEmail: email }, { leadEmail: domainRe }] } : { leadEmail: domainRe }) })
        .select("threadKey leadEmail leadFirstName leadLastName replyCount lastReplyAt lastReplyPreview campaignName category")
        .limit(40)
        .lean<Array<{ threadKey: string; leadEmail: string; leadFirstName?: string; leadLastName?: string; replyCount?: number; lastReplyAt?: Date | null; lastReplyPreview?: string; campaignName?: string; category?: string }>>()
        .catch(() => [])
      : Promise.resolve([]),
    number
      ? DialerCallFeedback.collection.find({ memberEmail: me.email, number }).sort({ at: -1 }).limit(20).toArray().then((r) => r as unknown as FeedbackRow[]).catch(() => [] as FeedbackRow[])
      : Promise.resolve([] as FeedbackRow[]),
    inScope && email && me.projectIds.length
      ? ClientDetail.find({ projectId: { $in: me.projectIds }, contactEmail: { $regex: `^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" }, meetingStatus: { $ne: "pipeline" } })
        .select("projectId meetingDate meetingStatus clientName")
        .sort({ updatedAt: -1 })
        .limit(5)
        .lean<Array<{ projectId: string; meetingDate?: string; meetingStatus?: string; clientName?: string }>>()
        .then((r) => r.map((m) => ({ ...m, clientName: clientNames.get(m.projectId) || m.clientName || "" })))
        .catch(() => [])
      : Promise.resolve([]),
    linkedin && liCampaignIds.length
      ? HeyReachEvent.find({ leadProfileUrl: linkedin, campaignId: { $in: liCampaignIds } }).select("eventType campaignName message receivedAt").sort({ receivedAt: -1 }).limit(20).lean<Array<{ eventType?: string; campaignName?: string; message?: string; receivedAt?: Date }>>().catch(() => [])
      : Promise.resolve([]),
    Template.find({ projectId: { $in: me.projectIds }, $or: [{ tags: { $regex: "call", $options: "i" } }, { name: { $regex: "call|script", $options: "i" } }] })
      .select("name body updatedAt")
      .sort({ updatedAt: -1 })
      .limit(1)
      .lean<Array<{ name: string; body?: string }>>()
      .catch(() => []),
  ]);

  const own = threads.filter((t) => (t.leadEmail || "").toLowerCase() === email);
  const colleagues = threads.filter((t) => (t.leadEmail || "").toLowerCase() !== email);
  const messages = own.length
    ? await InboxMessage.find({ threadKey: { $in: own.map((t) => t.threadKey) } })
      .select("type subject time openCount clickCount")
      .sort({ time: -1 })
      .limit(60)
      .lean<Array<{ type?: string; subject?: string; time?: Date | null; openCount?: number; clickCount?: number }>>()
      .catch(() => [])
    : [];
  const isReply = (t: string | undefined) => /REPLY|RECEIVED|INBOUND/i.test(t || "");
  const sent = messages.filter((m) => !isReply(m.type));
  const opens = sent.reduce((a, m) => a + (Number(m.openCount) || 0), 0);
  const clicks = sent.reduce((a, m) => a + (Number(m.clickCount) || 0), 0);
  const replies = own.reduce((a, t) => a + (t.replyCount || 0), 0);
  const lastOpened = sent.find((m) => (m.openCount || 0) > 0);

  const signalKeys = account?.signals ? activeSignals(account.signals) : [];
  const signals = signalKeys.map((k) => ({ label: SIGNAL_LABELS[k], detail: account?.signals?.[k]?.evidence?.[0] || `${SIGNAL_LABELS[k]} detected` }));
  const newsItems = (news?.items || []).slice(0, 6).map((n) => ({ title: n.title, url: n.url, source: n.source, publishedAt: n.publishedAt, category: n.category }));
  const techRaw = str(extras, /tech|stack|tools?$|software|platform/i);
  const tech = techRaw ? Array.from(new Set(techRaw.split(/[,;|]/).map((s) => s.trim()).filter(Boolean))).slice(0, 12) : [];

  const summary: string[] = [];
  if (opens > 0) summary.push(`Opened your emails ${opens} time${opens === 1 ? "" : "s"}${lastOpened?.time ? `, most recently on ${shortDate(lastOpened.time)}` : ""}${lastOpened?.subject ? ` ("${lastOpened.subject}")` : ""}.`);
  else if (sent.length > 0) summary.push(`Has received ${sent.length} email${sent.length === 1 ? "" : "s"} from you with no opens tracked yet.`);
  if (clicks > 0) summary.push(`Clicked a link in your emails ${clicks} time${clicks === 1 ? "" : "s"}.`);
  if (replies > 0) {
    const last = own.find((t) => t.lastReplyPreview);
    summary.push(`Replied ${replies} time${replies === 1 ? "" : "s"}${last?.lastReplyPreview ? `: "${strip(last.lastReplyPreview).slice(0, 120)}"` : ""}.`);
  }
  const engagedColleagues = colleagues.filter((t) => (t.replyCount || 0) > 0);
  if (engagedColleagues.length) {
    const names = engagedColleagues.slice(0, 2).map((t) => `${t.leadFirstName || ""} ${t.leadLastName || ""}`.trim() || t.leadEmail).join(" and ");
    summary.push(`${engagedColleagues.length} colleague${engagedColleagues.length === 1 ? "" : "s"} at ${account?.company || domain} replied to your campaigns (${names}).`);
  }
  for (const s of signals.slice(0, 2)) summary.push(`${s.label} signal: ${s.detail}.`);
  if (tech.length) summary.push(`Already uses ${tech.slice(0, 4).join(", ")}. Position the product alongside their current stack.`);
  if (calls.length) {
    const last = calls[0];
    summary.push(`You have called ${calls.length} time${calls.length === 1 ? "" : "s"} before. Last outcome: ${last.outcome || "logged"} on ${shortDate(last.at)}${last.reason ? ` (${last.reason})` : ""}.`);
    if (last.nextStep) summary.push(`Your next step from that call: ${last.nextStep}.`);
  }
  if (meetings.length) summary.push(`Has ${meetings.length} meeting${meetings.length === 1 ? "" : "s"} on record (latest: ${meetings[0].meetingStatus || "scheduled"}${meetings[0].meetingDate ? `, ${meetings[0].meetingDate}` : ""}).`);
  if (account && Number(account.score) >= 60) summary.push(`Account fit score is ${Math.round(Number(account.score))}/100.`);

  const interactions: Interaction[] = [];
  for (const m of messages) {
    const reply = isReply(m.type);
    interactions.push({
      kind: reply ? "reply" : "email",
      at: m.time ? new Date(m.time).toISOString() : null,
      title: `${reply ? "Replied" : "Email sent"}: ${m.subject || "(no subject)"}`,
      detail: reply ? "" : (m.openCount ? `Opened ${m.openCount} time${m.openCount === 1 ? "" : "s"}` : "Not opened yet"),
    });
  }
  for (const e of li) {
    interactions.push({ kind: "linkedin", at: e.receivedAt ? new Date(e.receivedAt).toISOString() : null, title: `LinkedIn: ${(e.eventType || "activity").replace(/_/g, " ").toLowerCase()}`, detail: strip(e.message || e.campaignName || "").slice(0, 160) });
  }
  for (const c of calls) {
    interactions.push({ kind: "call", at: c.at ? new Date(c.at).toISOString() : null, title: `Call: ${c.outcome || "notes logged"}${c.reason ? ` (${c.reason})` : ""}`, detail: (c.callNotes || c.notes || "").slice(0, 200) });
  }
  for (const m of meetings) {
    interactions.push({ kind: "meeting", at: m.meetingDate ? new Date(m.meetingDate).toISOString() : null, title: `Meeting ${m.meetingStatus || "scheduled"}`, detail: m.clientName || "" });
  }
  interactions.sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0));

  const tpl = templates[0];
  const company = sp.get("company") || account?.company || "your team";
  const body = (tpl ? strip(tpl.body || "") : DEFAULT_SCRIPT)
    .replace(/\{\{\s*first_?name\s*\}\}/gi, first || "there")
    .replace(/\{\{\s*sender_?name\s*\}\}|%sender-name%/gi, me.name)
    .replace(/\{\{\s*company(_?name)?\s*\}\}/gi, company);

  return NextResponse.json({
    demo: false,
    account: account ? {
      domain: account.domain, company: account.company || "", projectId: account.projectId,
      industry: str(extras, /industry|sector|vertical|^category$/i),
      employees: str(extras, /employee|headcount|company.?size/i),
      country: str(extras, /country|geography|location|hq/i),
      score: account.score ?? null, signalScore: account.signalScore ?? null,
    } : null,
    summary,
    summarySample: false,
    sampleSummary: [],
    signals,
    news: newsItems,
    tech,
    engagement: { sent: sent.length, opens, replies, lastOpenAt: lastOpened?.time ? new Date(lastOpened.time).toISOString() : null },
    interactions: interactions.slice(0, 40),
    script: { name: tpl?.name || "Cold call opener", body, sample: !tpl },
  });
}
