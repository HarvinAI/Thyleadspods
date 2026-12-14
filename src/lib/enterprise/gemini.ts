const MODEL = () => (process.env.GEMINI_RESEARCH_MODEL || "gemini-3.5-flash-lite").trim();
const key = () => (process.env.GEMINI_API_KEY || "").trim();

export const geminiReady = () => !!key();

export async function gemini(input: { system: string; user: string; maxTokens?: number; search?: boolean; model?: string; json?: boolean; timeoutMs?: number }): Promise<{ text: string; error?: string; model: string; inputTokens: number; outputTokens: number }> {
  const model = input.model || MODEL();
  if (!geminiReady()) return { text: "", error: "gemini not configured", model, inputTokens: 0, outputTokens: 0 };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      signal: AbortSignal.timeout(input.timeoutMs ?? 180_000),
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        ...(input.search === false ? {} : { tools: [{ google_search: {} }] }),
        generationConfig: { temperature: 0, maxOutputTokens: Math.max(input.maxTokens ?? 4000, 8192), ...(input.json && input.search === false ? { responseMimeType: "application/json" } : {}) },
      }),
    });
    if (!res.ok) return { text: "", error: `gemini ${res.status}: ${(await res.text()).slice(0, 200)}`, model, inputTokens: 0, outputTokens: 0 };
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
