const MODEL = () => (process.env.GEMINI_RESEARCH_MODEL || "gemini-3.5-flash-lite").trim();
type Tier = "free" | "paid";

const paidKey = () => (process.env.GEMINI_API_KEY || "").trim();
const freeKey = () => (process.env.GEMINI_API_KEY_FREE || "").trim();
const freeBlockedUntil = new Map<string, number>();

export const geminiReady = () => !!(freeKey() || paidKey());

function nextPacificMidnight(now: number): number {
  const pt = new Date(new Date(now).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const offset = now - pt.getTime();
  const next = new Date(pt);
  next.setHours(24, 5, 0, 0);
  return next.getTime() + offset;
}

export function geminiKeys(slot: string): Array<{ key: string; tier: Tier }> {
  const out: Array<{ key: string; tier: Tier }> = [];
  if (freeKey() && (freeBlockedUntil.get(slot) || 0) < Date.now()) out.push({ key: freeKey(), tier: "free" });
  if (paidKey()) out.push({ key: paidKey(), tier: "paid" });
  return out;
}

export function noteGeminiFailure(tier: Tier, slot: string, status: number, body: string): void {
  if (tier !== "free") return;
  const now = Date.now();
  if (status === 429) {
    const daily = /per ?day|PerDay|daily/i.test(body);
    freeBlockedUntil.set(slot, daily ? nextPacificMidnight(now) : now + 60_000);
  } else if (status === 400 || status === 403) {
    freeBlockedUntil.set(slot, now + 6 * 3600_000);
  } else {
    freeBlockedUntil.set(slot, now + 60_000);
  }
}

export async function gemini(input: { system: string; user: string; maxTokens?: number; search?: boolean; model?: string; json?: boolean; timeoutMs?: number }): Promise<{ text: string; error?: string; model: string; inputTokens: number; outputTokens: number }> {
  const model = input.model || MODEL();
  if (!geminiReady()) return { text: "", error: "gemini not configured", model, inputTokens: 0, outputTokens: 0 };
  const slot = `${model}${input.search === false ? "" : ":search"}`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: input.system }] },
    contents: [{ role: "user", parts: [{ text: input.user }] }],
    ...(input.search === false ? {} : { tools: [{ google_search: {} }] }),
    generationConfig: { temperature: 0, maxOutputTokens: Math.max(input.maxTokens ?? 4000, 8192), ...(input.json && input.search === false ? { responseMimeType: "application/json" } : {}) },
  });
  try {
    let res: Response | null = null;
    let lastError = "";
    for (const k of geminiKeys(slot)) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        signal: AbortSignal.timeout(input.timeoutMs ?? 180_000),
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k.key },
        body,
      }).catch((err) => {
        if (k.tier === "free" && !(err instanceof Error && err.name === "TimeoutError")) { noteGeminiFailure("free", slot, 0, ""); return null; }
        throw err;
      });
      if (!r) continue;
      if (r.ok) { res = r; break; }
      const text = await r.text();
      lastError = `gemini ${r.status}: ${text.slice(0, 200)}`;
      if (k.tier !== "free") break;
      noteGeminiFailure("free", slot, r.status, text);
    }
    if (!res) return { text: "", error: lastError || "gemini not configured", model, inputTokens: 0, outputTokens: 0 };
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
    const joined = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
    const listKey = input.json ? /\{\s*"(\w+)"\s*:\s*\[/.exec(input.user)?.[1] : "";
    const text = listKey && joined.trim().startsWith("[") ? `{"${listKey}":${joined.trim()}}` : joined;
    const u = data.usageMetadata || {};
    return { text, model, inputTokens: u.promptTokenCount || 0, outputTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return { text: "", error: timedOut ? `gemini timed out after ${Math.round((input.timeoutMs ?? 180_000) / 1000)} s` : err instanceof Error ? err.message : "gemini failed", model, inputTokens: 0, outputTokens: 0 };
  }
}
