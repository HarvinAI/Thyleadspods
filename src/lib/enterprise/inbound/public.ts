import { InboundSource } from "@/lib/models/inbound";
import type { SourceDoc } from "@/lib/enterprise/inbound/pipeline";

export const appBase = () => {
  const raw = `${process.env.NEXT_PUBLIC_APP_URL || ""} ${process.env.APP_URL || ""}`;
  const hit = raw.match(/https?:\/\/[^\s|,]+/);
  return (hit ? hit[0] : "https://portal-thyleads.com").replace(/\/+$/, "");
};

export const collectUrl = () => `${appBase()}/api/inbound/collect`;

export const scriptUrl = (key: string) => `${appBase()}/api/inbound/script?k=${encodeURIComponent(key)}`;

export const hookUrl = (key: string) => `${appBase()}/api/inbound/hook/${encodeURIComponent(key)}`;

export const snippetFor = (key: string) => `<script async src="${scriptUrl(key)}"></script>`;

export function hostOf(origin: string): string {
  try { return new URL(origin.includes("://") ? origin : `https://${origin}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

export function originAllowed(source: { allowedOrigins?: string[] }, origin: string): boolean {
  const list = (source.allowedOrigins || []).map(hostOf).filter(Boolean);
  if (!list.length) return true;
  const h = hostOf(origin);
  if (!h) return false;
  return list.some((a) => h === a || h.endsWith(`.${a}`));
}

export async function sourceByKey(key: string, kind: "snippet" | "webhook"): Promise<SourceDoc | null> {
  if (!key || key.length > 80) return null;
  return InboundSource.findOne({ key, kind }).lean<SourceDoc | null>();
}

const hits = new Map<string, { n: number; at: number }>();

export function limited(id: string, max = 60): boolean {
  const now = Date.now();
  const h = hits.get(id);
  if (!h || now - h.at > 60_000) { hits.set(id, { n: 1, at: now }); if (hits.size > 5000) hits.clear(); return false; }
  h.n += 1;
  return h.n > max;
}

export function formMatches(forms: string[] | undefined, form: string): boolean {
  const list = (forms || []).map((f) => f.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  const ids = String(form || "").toLowerCase().split("|").map((x) => x.trim()).filter(Boolean);
  return ids.some((x) => list.includes(x) || list.includes(`#${x}`));
}
