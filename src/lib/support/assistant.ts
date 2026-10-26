import { llm, isLlmLive } from "@/lib/onboarding/llm";
import { FACTS, placesFor } from "@/lib/support/knowledge";
import type { Action, Who } from "@/lib/support/core";

type Turn = { from: string; text: string };

const HUMAN = /\b(human|person|agent|someone|real person|talk to (?:a|your)|customer success|support team|representative|call me|speak to)\b/i;
const MEET = /\b(meeting|schedule|book a call|call with|demo|zoom|google meet|catch up)\b/i;

export async function answer(who: Who, page: string, turns: Turn[]): Promise<{ text: string; actions: Action[] }> {
  const places = placesFor(who.audience);
  const last = turns[turns.length - 1]?.text || "";
  const fallback = (): { text: string; actions: Action[] } => {
    const q = last.toLowerCase();
    const hit = places.find((p) => q.includes(p.label.toLowerCase().split(" > ").pop()!.toLowerCase()));
    const acts: Action[] = [];
    if (hit) acts.push({ type: "navigate", href: hit.href, label: `Open ${hit.label}` });
    if (MEET.test(last)) acts.push({ type: "schedule", label: "Request a call" });
    acts.push({ type: "handoff", label: "Chat with our team" });
    return { text: hit ? `${hit.label}: ${hit.what}` : "I can take you to any page, explain a feature, connect you with our customer success team, or book a call.", actions: acts };
  };
  if (!isLlmLive()) return fallback();
  const system = `You are Harvin Assistant, the in-app support assistant for Harvin, a B2B sales platform. You help ${who.name} (${who.audience === "head" ? "SDR head / admin" : who.audience === "sdr" ? "SDR" : who.audience === "ae" ? "Account Executive" : "client"}${who.company ? ` at ${who.company}` : ""}). They are on page ${page || "unknown"}.

Pages this user can open (label | link | what it does):
${places.map((p) => `- ${p.label} | ${p.href} | ${p.what}`).join("\n")}

Facts:${FACTS}

Rules:
- Answer in 1-4 short sentences, plain and friendly. No markdown headings, no bullet lists longer than 4 items.
- When the user wants to go somewhere or asks where something is, include a navigate action with the exact link from the list. Never invent links.
- If you can't solve it, they ask for a person, report a bug, billing or account problem, include a handoff action.
- If they want a meeting, demo or call with the team, include a schedule action (it opens a call-request ticket; the team emails them a meeting link).
- Return ONLY JSON: {"text": "...", "actions": [{"type":"navigate","href":"...","label":"Open X"} | {"type":"handoff","label":"Chat with our team"} | {"type":"schedule","label":"Request a call"}]}`;
  const convo = turns.slice(-12).map((t) => `${t.from === "user" ? "User" : t.from === "agent" ? "Support team" : "Assistant"}: ${t.text}`).join("\n");
  const out = await llm({ model: "haiku", maxTokens: 600, jsonOnly: true, system, user: convo, mockOutput: "{}" });
  if (out.error) return fallback();
  try {
    const raw = out.text.slice(out.text.indexOf("{"), out.text.lastIndexOf("}") + 1);
    const j = JSON.parse(raw) as { text?: string; actions?: Action[] };
    const hrefs = new Set(places.map((p) => p.href));
    const actions = (j.actions || []).filter((a) => a && (a.type === "handoff" || a.type === "schedule" || (a.type === "navigate" && hrefs.has(a.href)))).slice(0, 3);
    if (HUMAN.test(last) && !actions.some((a) => a.type === "handoff")) actions.push({ type: "handoff", label: "Chat with our team" });
    if (MEET.test(last) && !actions.some((a) => a.type === "schedule")) actions.push({ type: "schedule", label: "Request a call" });
    return { text: String(j.text || "").trim() || fallback().text, actions };
  } catch {
    return fallback();
  }
}
