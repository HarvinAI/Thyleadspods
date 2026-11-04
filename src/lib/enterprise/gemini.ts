const MODEL = () => (process.env.GEMINI_RESEARCH_MODEL || "gemini-3.5-flash-lite").trim();
const key = () => (process.env.GEMINI_API_KEY || "").trim();

export const geminiReady = () => !!key();

export async function gemini(input: { system: string; user: string; maxTokens?: number; search?: boolean; model?: string }): Promise<{ text: string; error?: string }> {
  if (!geminiReady()) return { text: "", error: "gemini not configured" };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${input.model || MODEL()}:generateContent`, {
      signal: AbortSignal.timeout(180_000),
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.user }] }],
        ...(input.search === false ? {} : { tools: [{ google_search: {} }] }),
        generationConfig: { temperature: 0, maxOutputTokens: input.maxTokens ?? 4000 },
      }),
    });
    if (!res.ok) return { text: "", error: `gemini ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    return { text };
  } catch (err) {
    return { text: "", error: err instanceof Error ? err.message : "gemini failed" };
  }
}
