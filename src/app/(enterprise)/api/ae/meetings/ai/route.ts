import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { updateAeMeeting } from "@/lib/enterprise/ae-meetings";
import { extractJson, isLlmLive, llm } from "@/lib/onboarding/llm";
import { aiCacheOf, buildMeetingContext, type MeetingContext } from "../detail/context";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const KINDS = ["brief", "talking", "summary", "person", "interaction"] as const;
type Kind = (typeof KINDS)[number];

const SYSTEM = `You are a sales assistant inside Harvin, helping an Account Executive (AE) prepare for and follow up on B2B sales meetings.
Use ONLY the facts in the provided context. Never invent names, numbers, quotes, funding rounds, LinkedIn posts, technologies or events that are not in the context.
When the context is thin, say less and keep statements general; prefer an empty list over a made-up item.
Write in concise, professional English. Return strict JSON only, matching the requested shape exactly.`;

function day(ms: number): string {
  return ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "";
}

function contextText(ctx: MeetingContext, seller: string, opts: { interactions?: number } = {}): string {
  const m = ctx.meeting;
  const p = ctx.prospect;
  const a = ctx.account;
  const lines: string[] = [];
  lines.push(`Seller company (the AE's employer): ${seller || "unknown"}`);
  lines.push(`AE: ${ctx.me.name} (${ctx.me.title})`);
  if (ctx.sdr) lines.push(`SDR who booked the meeting: ${ctx.sdr.name}`);
  lines.push(`Meeting: "${m.title}" · type ${m.meetingType} · ${day(m.startAt)} · ${m.durationMin} min · status ${m.status}${m.outcome ? ` · outcome ${m.outcome}` : ""}${m.stage ? ` · stage ${m.stage}` : ""}`);
  if (m.channel || m.campaign) lines.push(`Sourced via: ${[m.channel, m.campaign].filter(Boolean).join(" / ")}`);
  lines.push(`Prospect: ${p.name || "unknown"}${p.title ? `, ${p.title}` : ""}${p.location ? `, ${p.location}` : ""}${p.seniority ? `, seniority ${p.seniority}` : ""}${p.department ? `, dept ${p.department}` : ""}`);
  if (p.headline) lines.push(`Prospect headline: ${p.headline}`);
  if (p.summary) lines.push(`Prospect summary: ${p.summary.slice(0, 1200)}`);
  if (a) {
    lines.push(`Account: ${a.company} (${a.domain || "no domain"})${a.industry ? ` · industry ${a.industry}` : ""}${a.size ? ` · size ${a.size}` : ""}${a.location ? ` · HQ ${a.location}` : ""}${a.revenue ? ` · revenue ${a.revenue}` : ""}`);
    if (a.description) lines.push(`Account description: ${a.description.slice(0, 1200)}`);
  }
  if (ctx.signals.length) lines.push(`Detected account signals: ${ctx.signals.map((s) => `${s.label}${s.evidence ? ` — ${s.evidence}` : ""}`).join("; ")}`);
  if (ctx.news.length) lines.push(`Recent company news:\n${ctx.news.slice(0, 6).map((n) => `- ${n.publishedAt ? `${n.publishedAt.slice(0, 10)} ` : ""}${n.title}${n.snippet ? ` — ${n.snippet.slice(0, 200)}` : ""}`).join("\n")}`);
  if (ctx.tech.length) lines.push(`Detected technology on their website: ${ctx.tech.map((t) => t.name).join(", ")}`);
  if (m.sdrNotes) lines.push(`SDR notes from booking: ${m.sdrNotes.slice(0, 1500)}`);
  if (m.feedback) lines.push(`AE feedback recorded: ${m.feedback.slice(0, 1500)}`);
  if (m.aeNotes.length) lines.push(`AE notes:\n${m.aeNotes.map((n) => `- ${day(n.at)} ${n.byName}: ${n.text.slice(0, 600)}`).join("\n")}`);
  const n = opts.interactions ?? 12;
  if (n > 0 && ctx.interactions.length) {
    lines.push(`Previous interactions (newest first):\n${ctx.interactions.slice(0, n).map((i) => `- [${i.kind}] ${day(i.at)} ${i.title}${i.subtitle ? ` (${i.subtitle})` : ""}${i.body ? `: ${i.body.slice(0, 500).replace(/\s+/g, " ")}` : ""}`).join("\n")}`);
  }
  return lines.join("\n");
}

function prompt(kind: Kind, ctx: MeetingContext, seller: string, itemId: string): { user: string; maxTokens: number } | { error: string } {
  const base = contextText(ctx, seller);
  if (kind === "brief") {
    return {
      maxTokens: 1200,
      user: `${base}

Produce a pre-meeting brief. JSON shape:
{"brief": string (3-4 sentences on why the meeting was booked and what to focus on),
 "whyNow": string (1-3 sentences on what triggered interest now, grounded in signals/news/interactions; "" if unknown),
 "painPoints": string[] (max 5, only pains stated or clearly implied in SDR notes/interactions),
 "accountReasons": string[] (max 4 reasons this account matters, grounded in the account data and signals),
 "accountSignals": string[] (max 4 short observations about engagement or intent from the context)}`,
    };
  }
  if (kind === "talking") {
    return {
      maxTokens: 1600,
      user: `${base}

Prepare talking points for the AE. JSON shape:
{"talkingPoints": string[] (5), "objections": string[] (up to 6 likely objections), "messaging": string[] (3 short quoted lines the AE can say, no invented statistics),
 "questions": string[] (6 discovery questions), "valuePoints": string[] (up to 6 value themes relevant to this prospect)}`,
    };
  }
  if (kind === "summary") {
    return {
      maxTokens: 1800,
      user: `${base}

The meeting has happened. Using ONLY the notes, feedback, outcome and interactions above, write a post-meeting summary. If there are no notes or feedback about the meeting itself, say so in "summary" and keep lists short.
JSON shape:
{"summary": string, "discussionPoints": string[] (max 6), "outcomeLabel": string (e.g. "Qualified – Opportunity Created" if outcome qualified),
 "confidence": number (0-100, how likely the deal moves forward), "quote": string (one-sentence takeaway in the AE's voice, not attributed to the prospect),
 "nextSteps": [{"title": string, "dueInDays": number}] (max 4),
 "actionItems": [{"title": string, "owner": "AE" | "Prospect" | "SDR"}] (max 6),
 "risks": string[] (max 4), "riskLevel": "Low" | "Medium" | "High",
 "followUp": string (one recommendation),
 "sentiment": {"overall": number, "interest": number, "buyingIntent": number} (each 0-100)}`,
    };
  }
  if (kind === "person") {
    const p = ctx.prospect;
    const facts = [p.headline, p.summary, ...p.attributes.map((x) => `${x.label}: ${x.value}`)].filter(Boolean);
    if (!facts.length && !p.title) return { error: "nodata" };
    return {
      maxTokens: 900,
      user: `${base}

Prospect profile fields on record:
${p.attributes.map((x) => `- ${x.label}: ${x.value}`).join("\n") || "- none beyond name and title"}

Describe this person for the AE so they can tailor the conversation. We do NOT have their LinkedIn posts; never mention posts or activity that is not listed.
JSON shape: {"about": string (2-4 sentences), "angles": string[] (max 4 conversation angles based on their role and the context)}`,
    };
  }
  const item = ctx.interactions.find((i) => i.id === itemId);
  if (!item) return { error: "That interaction is no longer available." };
  const body = item.body || item.notes;
  if (!body) return { error: "nodata" };
  return {
    maxTokens: 900,
    user: `${contextText(ctx, seller, { interactions: 0 })}

Summarise this single interaction:
[${item.kind}] ${day(item.at)} ${item.title}${item.subtitle ? ` (${item.subtitle})` : ""}
${body.slice(0, 6000)}

JSON shape: {"keyPoints": string[] (max 5), "sentiment": "Positive" | "Neutral" | "Negative", "sentimentNote": string, "nextSteps": string[] (max 4)}`,
  };
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; key?: string; kind?: string; regenerate?: boolean; itemId?: string };
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const kind = String(b.kind || "") as Kind;
  if (!KINDS.includes(kind)) return NextResponse.json({ error: "Unknown AI request" }, { status: 400 });
  const key = String(b.key || "").slice(0, 400);
  const itemId = String(b.itemId || "").slice(0, 200);

  const ctx = await buildMeetingContext(me, key, { interactions: kind !== "person" });
  if (!ctx) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });

  const cache = aiCacheOf(ctx);
  const safeId = itemId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
  const cached = kind === "interaction"
    ? ((cache.interactions || {}) as Record<string, unknown>)[safeId]
    : cache[kind];
  if (cached && !b.regenerate) return NextResponse.json({ ok: true, configured: true, cached: true, result: cached });

  if (!isLlmLive()) {
    return NextResponse.json({ ok: false, configured: false, error: "AI is not configured on this workspace yet." });
  }

  await connectDB();
  const company = await EnterpriseCompany.findOne({ companyId: me.companyId }).select("name").lean<{ name?: string } | null>().catch(() => null);
  const p = prompt(kind, ctx, company?.name || "", itemId);
  if ("error" in p) {
    if (p.error === "nodata") {
      return NextResponse.json({ ok: false, configured: true, nodata: true, error: kind === "person" ? "We don't hold any profile details for this person beyond their name and title." : "This interaction has no text to summarise." });
    }
    return NextResponse.json({ ok: false, configured: true, error: p.error }, { status: 404 });
  }

  const out = await llm({ system: SYSTEM, user: p.user, maxTokens: p.maxTokens, jsonOnly: true, mockOutput: "{}", model: "sonnet" });
  if (!out.isLive) return NextResponse.json({ ok: false, configured: true, error: "The AI service didn't respond. Try again in a moment." }, { status: 502 });
  const data = extractJson<Record<string, unknown> | null>(out.text, null);
  if (!data) return NextResponse.json({ ok: false, configured: true, error: "The AI returned an unreadable answer. Try again." }, { status: 502 });

  const result = { ...data, generatedAt: Date.now() };
  const prefix = ctx.meeting.source === "sdr" ? "aeAi" : "ai";
  const field = kind === "interaction" ? `${prefix}.interactions.${safeId}` : `${prefix}.${kind}`;
  const hasObj = ctx.meeting.source === "sdr" ? ctx.raw.aeAi && typeof ctx.raw.aeAi === "object" : ctx.raw.ai && typeof ctx.raw.ai === "object";
  const set = hasObj
    ? { [field]: result }
    : { [prefix]: kind === "interaction" ? { interactions: { [safeId]: result } } : { [kind]: result } };
  await updateAeMeeting(me, key, set).catch(() => false);
  return NextResponse.json({ ok: true, configured: true, cached: false, result });
}
