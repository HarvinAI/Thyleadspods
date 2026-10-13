import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Opportunity from "@/lib/models/opportunity";
import SdrTask from "@/lib/models/sdr-task";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { loadAeMeetings } from "@/lib/enterprise/ae-meetings";
import { llm } from "@/lib/onboarding/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TYPES = ["email", "call", "meeting", "crm_update", "research", "preparation", "follow_up", "other"];
const PRIORITIES = ["high", "medium", "low"];
const DAY = 86_400_000;

type Suggestion = {
  title: string; description: string; type: string; priority: string; dueAt: string;
  relatedCompany: string; relatedDomain: string; relatedContact: string; reason: string;
};

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function at(daysFromNow: number, hour = 10): string {
  const d = new Date(Date.now() + daysFromNow * DAY);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export async function GET(req: NextRequest) {
  const me = await aeIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  await connectDB();
  const now = Date.now();
  const [meetings, opps, open] = await Promise.all([
    loadAeMeetings(me),
    Opportunity.find({ companyId: me.companyId, ownerEmail: me.email, stage: { $nin: ["closed_won", "closed_lost"] } })
      .select("name company domain stage amount closeDate lastActivityAt contacts")
      .lean<Array<{ name: string; company?: string; domain?: string; stage?: string; amount?: number; closeDate?: string; lastActivityAt?: Date; contacts?: Array<{ name?: string }> }>>(),
    SdrTask.find({ companyId: me.companyId, ownerEmail: me.email, status: { $ne: "done" } }).select("title relatedCompany").lean<Array<{ title: string; relatedCompany?: string }>>(),
  ]);
  const upcoming = meetings.filter((m) => m.status === "upcoming" && m.startAt >= now && m.startAt < now + 7 * DAY && m.source !== "internal").slice(0, 12);
  const recent = meetings.filter((m) => m.status === "completed" && m.startAt >= now - 14 * DAY).slice(-12);

  const rules: Suggestion[] = [];
  for (const m of upcoming) {
    rules.push({
      title: `Prepare for ${m.meetingType || "meeting"} with ${m.company || m.prospect}`,
      description: `Review ${m.company || "the account"} and ${m.prospect || "the prospect"}${m.prospectTitle ? ` (${m.prospectTitle})` : ""} before the call`,
      type: "preparation", priority: m.startAt - now < 2 * DAY ? "high" : "medium",
      dueAt: new Date(Math.max(now + 3600_000, m.startAt - 3 * 3600_000)).toISOString(),
      relatedCompany: m.company, relatedDomain: m.domain, relatedContact: m.prospect, reason: `Meeting on ${new Date(m.startAt).toDateString()}`,
    });
  }
  for (const m of recent) {
    if (!m.outcome) {
      rules.push({ title: `Log the outcome of the ${m.company || m.prospect} meeting`, description: "Record qualified / follow-up / disqualified and feedback for the SDR", type: "crm_update", priority: "high", dueAt: at(0, 17), relatedCompany: m.company, relatedDomain: m.domain, relatedContact: m.prospect, reason: "Meeting finished without an outcome" });
    } else if (m.outcome === "follow_up" || m.outcome === "qualified") {
      rules.push({ title: `Send follow-up email to ${m.prospect || m.company}`, description: "Recap the discussion and confirm next steps", type: "email", priority: "high", dueAt: at(1), relatedCompany: m.company, relatedDomain: m.domain, relatedContact: m.prospect, reason: `Outcome: ${m.outcome.replace("_", " ")}` });
    }
  }
  for (const o of opps) {
    const idle = o.lastActivityAt ? now - new Date(o.lastActivityAt).getTime() : 0;
    if (idle > 10 * DAY) {
      rules.push({ title: `Re-engage ${o.company || o.name}`, description: `No activity for ${Math.round(idle / DAY)} days on ${o.name}`, type: "call", priority: "medium", dueAt: at(1), relatedCompany: o.company || "", relatedDomain: o.domain || "", relatedContact: o.contacts?.[0]?.name || "", reason: "Stalled opportunity" });
    }
    if (o.closeDate && new Date(o.closeDate).getTime() < now + 14 * DAY) {
      rules.push({ title: `Confirm close plan for ${o.name}`, description: `Close date ${o.closeDate} — check the decision process and paperwork`, type: "follow_up", priority: "high", dueAt: at(2), relatedCompany: o.company || "", relatedDomain: o.domain || "", relatedContact: o.contacts?.[0]?.name || "", reason: "Close date is near" });
    }
  }
  const taken = new Set(open.map((t) => t.title.toLowerCase()));
  const fallback = rules.filter((r) => !taken.has(r.title.toLowerCase())).slice(0, 8);

  if (!upcoming.length && !recent.length && !opps.length) {
    return NextResponse.json({ suggestions: [], live: false, note: "Nothing to plan yet — once you have meetings or opportunities, AI suggests your next steps here." });
  }

  const context = {
    today: new Date().toISOString().slice(0, 10),
    upcomingMeetings: upcoming.map((m) => ({ company: m.company, domain: m.domain, prospect: m.prospect, title: m.prospectTitle, type: m.meetingType, at: new Date(m.startAt).toISOString(), sdrNotes: m.sdrNotes.slice(0, 300) })),
    recentMeetings: recent.map((m) => ({ company: m.company, domain: m.domain, prospect: m.prospect, at: new Date(m.startAt).toISOString(), outcome: m.outcome || "not logged", feedback: m.feedback.slice(0, 300) })),
    openOpportunities: opps.slice(0, 15).map((o) => ({ name: o.name, company: o.company, domain: o.domain, stage: o.stage, amount: o.amount, closeDate: o.closeDate, lastActivity: o.lastActivityAt })),
    existingOpenTasks: open.slice(0, 40).map((t) => t.title),
  };
  const out = await llm({
    system: "You are a sales operations assistant for an Account Executive. Propose concrete, specific next-step tasks grounded only in the data given. Never invent companies or people.",
    user: `Data:\n${JSON.stringify(context)}\n\nReturn a JSON array (max 8) of tasks that are not already in existingOpenTasks. Each item: {"title": string, "description": string, "type": one of ${JSON.stringify(TYPES)}, "priority": "high"|"medium"|"low", "dueInDays": integer 0-14, "relatedCompany": string, "relatedDomain": string, "relatedContact": string, "reason": short string}.`,
    jsonOnly: true,
    maxTokens: 1500,
    model: "haiku",
    mockOutput: JSON.stringify(fallback),
  });
  let parsed: unknown = [];
  try { parsed = JSON.parse(out.text.replace(/^```(?:json)?|```$/g, "").trim()); } catch { parsed = fallback; }
  const list = (Array.isArray(parsed) ? parsed : fallback) as Array<Record<string, unknown>>;
  const suggestions: Suggestion[] = list.slice(0, 8).map((s) => ({
    title: clean(s.title, 200),
    description: clean(s.description, 400),
    type: TYPES.includes(String(s.type)) ? String(s.type) : "other",
    priority: PRIORITIES.includes(String(s.priority)) ? String(s.priority) : "medium",
    dueAt: typeof s.dueAt === "string" && s.dueAt ? s.dueAt : at(Math.min(14, Math.max(0, Number(s.dueInDays) || 1))),
    relatedCompany: clean(s.relatedCompany, 160),
    relatedDomain: clean(s.relatedDomain, 160).toLowerCase(),
    relatedContact: clean(s.relatedContact, 120),
    reason: clean(s.reason, 160),
  })).filter((s) => s.title && !taken.has(s.title.toLowerCase()));
  return NextResponse.json({ suggestions, live: out.isLive });
}
