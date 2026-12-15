import { contentTokens, hash32 } from "@/lib/search/engine/text";
import { geminiKeys, geminiReady, noteGeminiFailure } from "@/lib/enterprise/gemini";

export type Embedder = { name: string; dim: number; batch: number; embed(texts: string[], kind: "doc" | "query"): Promise<Float32Array[]> };

function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

export function hashEmbed(text: string, dim: number): Float32Array {
  const v = new Float32Array(dim);
  const toks = contentTokens(text);
  for (let i = 0; i < toks.length; i++) {
    const grams = i + 1 < toks.length ? [toks[i], `${toks[i]}_${toks[i + 1]}`] : [toks[i]];
    for (const g of grams) {
      let h = hash32(g);
      const w = g.includes("_") ? 0.7 : 1;
      for (let k = 0; k < 6; k++) {
        h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
        v[h % dim] += (h & 0x10000 ? 1 : -1) * w;
      }
    }
  }
  return normalize(v);
}

function hashEmbedder(dim: number): Embedder {
  return { name: `hash-${dim}`, dim, batch: 512, embed: async (texts) => texts.map((t) => hashEmbed(t, dim)) };
}

function geminiEmbedder(dim: number): Embedder {
  const model = (process.env.EMBED_MODEL || "gemini-embedding-001").trim();
  if (!geminiReady()) throw new Error("EMBED_PROVIDER=gemini needs GEMINI_API_KEY or GEMINI_API_KEY_FREE");
  const slot = `embed:${model}`;
  return {
    name: `gemini:${model}:${dim}`,
    dim,
    batch: 100,
    async embed(texts, kind) {
      const body = {
        requests: texts.map((t) => ({
          model: `models/${model}`,
          content: { parts: [{ text: t.slice(0, 6000) || " " }] },
          taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
          outputDimensionality: dim,
        })),
      };
      for (let attempt = 1; ; attempt++) {
        const keys = geminiKeys(slot);
        if (!keys.length) throw new Error("Embedding failed: the free Gemini quota is used up and no paid key is set");
        const k = keys[0];
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": k.key },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60_000),
        });
        if (!r.ok && k.tier === "free" && keys.length > 1) {
          noteGeminiFailure("free", slot, r.status, await r.text());
          attempt--;
          continue;
        }
        if (r.ok) {
          const j = await r.json() as { embeddings?: Array<{ values?: number[] }> };
          return (j.embeddings || []).map((e) => normalize(Float32Array.from(e.values || new Array(dim).fill(0))));
        }
        if ((r.status === 429 || r.status >= 500) && attempt < 6) {
          await new Promise((res) => setTimeout(res, Math.min(60_000, 1000 * 2 ** attempt)));
          continue;
        }
        throw new Error(`Embedding request failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
      }
    },
  };
}

export function embedderFromEnv(): Embedder {
  const dim = Math.max(64, Math.min(1024, Number(process.env.EMBED_DIM) || 256));
  const p = (process.env.EMBED_PROVIDER || "hash").trim().toLowerCase();
  if (p === "gemini") return geminiEmbedder(dim);
  return hashEmbedder(dim);
}
