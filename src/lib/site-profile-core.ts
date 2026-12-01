export const BUSINESS_MODELS = [
  "B2B SaaS", "Freemium SaaS (B2B + B2C)", "Consumer app / subscription", "D2C brand", "Omnichannel retail",
  "Online retail", "Marketplace", "B2B products", "B2B services", "Media / ad-supported", "Financial services",
  "Non-profit", "Government / public sector",
] as const;

export const APP_PRESENCE = ["iOS & Android", "iOS only", "Android only", "No app", "Unknown"] as const;

export type PageSignals = { url: string; title?: string; meta?: Record<string, string>; html?: string };

export type HarvestFacts = {
  name: string; industry: string; about: string; specialties: string[]; size: string;
  employees: number | null; country: string; city: string;
};

export type SiteFacts = {
  name: string; knownFor: string; category: string; subCategory: string; businessModel: string;
  appPresence: string; offlineStores: string; region: string;
};

const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const squash = (s: string) => decode(s).replace(/\s+/g, " ").trim();

export function pageText(sig: PageSignals): { title: string; description: string; headings: string[]; text: string } {
  const html = sig.html || "";
  const meta = sig.meta || {};
  const body = html.replace(/<(script|style|noscript|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const headings = [...body.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)]
    .map((m) => squash(m[1].replace(/<[^>]+>/g, " "))).filter((h) => h.length > 2 && h.length < 160);
  return {
    title: squash(sig.title || ""),
    description: squash(meta.description || meta["og:description"] || meta["twitter:description"] || ""),
    headings: [...new Set(headings)].slice(0, 12),
    text: squash(body.replace(/<[^>]+>/g, " ")).slice(0, 2500),
  };
}

export function appLinks(sig: PageSignals): { ios: boolean; android: boolean } {
  const html = sig.html || "";
  const meta = sig.meta || {};
  return {
    ios: /(apps|itunes)\.apple\.com\/[^"'\s]*app\//i.test(html) || !!meta["apple-itunes-app"] || !!meta["al:ios:app_store_id"] || !!meta["twitter:app:id:iphone"],
    android: /play\.google\.com\/store\/apps\/details/i.test(html) || !!meta["google-play-app"] || !!meta["al:android:package"] || !!meta["twitter:app:id:googleplay"],
  };
}

const STORE_BAND = /^(\d+(\+|-\d+)?)$/;

export function offlineStoresText(sells: string, storeCount: string, engineStores: string): string {
  const engine = String(engineStores || "").trim();
  if (sells === "no") return "None (online only)";
  if (sells === "yes") {
    if (STORE_BAND.test(engine)) return `${engine} stores`;
    if (storeCount) return `~${storeCount.replace(/\s*stores?$/i, "")} stores`;
    return "Yes";
  }
  if (STORE_BAND.test(engine)) return `${engine} stores`;
  return "Unknown";
}

export function regionText(region: string, country: string): string {
  const r = String(region || "").trim();
  if (!country) return r || "Unknown";
  if (!r || r.toLowerCase() === country.toLowerCase()) return country;
  if (/^global$/i.test(r)) return `Global (HQ ${country})`;
  return `${r} (HQ ${country})`;
}

export function pick(value: unknown, allowed: readonly string[], fallback: string): string {
  const v = String(value ?? "").trim().toLowerCase();
  return allowed.find((a) => a.toLowerCase() === v) || fallback;
}

export function parseJson(text: string): Record<string, unknown> | null {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  try { return JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t) as Record<string, unknown>; } catch { return null; }
}
