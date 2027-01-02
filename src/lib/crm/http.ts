import { CrmError } from "@/lib/crm/types";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_TRIES = 5;

export type Call = { method?: string; url: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, string>; creates?: boolean; timeoutMs?: number };
export type Reply = { status: number; body: unknown };

const nextLimits = new Map<string, number>();

export async function pace(key: string, gapMs: number): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextLimits.get(key) || 0);
  nextLimits.set(key, at + gapMs);
  if (at > now) await wait(at - now);
}

export async function call(c: Call): Promise<Reply> {
  let last = "";
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    let res: Response;
    try {
      res = await fetch(c.url, {
        method: c.method || (c.json !== undefined || c.form ? "POST" : "GET"),
        headers: { accept: "application/json", ...(c.json !== undefined ? { "content-type": "application/json" } : {}), ...(c.form ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...c.headers },
        body: c.json !== undefined ? JSON.stringify(c.json) : c.form ? new URLSearchParams(c.form).toString() : undefined,
        signal: AbortSignal.timeout(c.timeoutMs || 60_000),
        redirect: "error",
      });
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
      if (c.creates) throw new CrmError("unknown_result", "The connection dropped while records were being created.");
      await wait(500 * 2 ** attempt);
      continue;
    }
    let text: string;
    try { text = await res.text(); } catch {
      if (c.creates) throw new CrmError("unknown_result", "The connection dropped while records were being created.");
      await wait(500 * 2 ** attempt);
      continue;
    }
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text.slice(0, 500); }
    if (res.status === 429) {
      if (/DAILY/i.test(text)) throw new CrmError("limit", "The CRM's daily API limit has been reached.", 429, body, new Date(Date.now() + 60 * 60_000));
      last = "rate limit";
      await wait(Math.min(30_000, Math.max(Number(res.headers.get("retry-after")) * 1000 || 0, 1000 * 2 ** attempt)));
      continue;
    }
    if (res.status >= 500) {
      last = `HTTP ${res.status}`;
      if (c.creates) throw new CrmError("unknown_result", `The CRM answered with an error (${res.status}) while records were being created.`, res.status, body);
      await wait(700 * 2 ** attempt);
      continue;
    }
    return { status: res.status, body };
  }
  throw new CrmError("temporary", `The CRM isn't responding right now (${last}).`);
}
