export type NewsCategory = "funding" | "hiring" | "layoff" | "scaling" | "acquisition" | "product" | "other";

export type NewsItem = {
  title: string;
  url: string;
  source: string;
  snippet: string;
  publishedAt: string;
  category: NewsCategory;
  score: number;
};

export function isSerpApiConfigured(): boolean {
  return !!process.env.SERPAPI_API_KEY;
}

export function isNewsConfigured(): boolean {
  return isSerpApiConfigured();
}

export function configuredProviders(): string[] {
  return isSerpApiConfigured() ? ["serpapi"] : [];
}

export function categorizeNews(text: string): NewsCategory {
  const t = (text || "").toLowerCase();
  if (/\b(raises?|raised|funding|series\s+[a-z]|seed round|pre-seed|investment|valuation|venture|backed|investor|round)\b/.test(t)) return "funding";
  if (/\b(layoff|layoffs|cuts? jobs|workforce reduction|terminates|fired|let go|restructur)\b/.test(t)) return "layoff";
  if (/\b(acquir|acquis|merger|merged|buyout|take[- ]over|bought)\b/.test(t)) return "acquisition";
  if (/\b(hiring|hires|hired|appoints|appointed|new\s+(?:ceo|cto|cmo|cfo|coo|cro|vp|head)|leadership|promotion|joins)\b/.test(t)) return "hiring";
  if (/\b(expand|expanding|expansion|scaling|grow|opens|new office|new market|launches in|enters)\b/.test(t)) return "scaling";
  if (/\b(product|launch|launches|releases?|feature|update|partner|integration|platform)\b/.test(t)) return "product";
  return "other";
}

function hostnameOf(u: string): string {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; }
}

const ALLOWED_DAYS = [7, 14, 30, 60] as const;
export type NewsWindowDays = (typeof ALLOWED_DAYS)[number];

export function normalizeWindowDays(raw: unknown): NewsWindowDays {
  const n = Number(raw);
  if (ALLOWED_DAYS.includes(n as NewsWindowDays)) return n as NewsWindowDays;
  return 30;
}

function buildQuery(company: string, domain: string, days: NewsWindowDays): string {
  const cleanCompany = company.trim();
  const anchor = cleanCompany ? `"${cleanCompany}"` : (domain || "").trim();
  if (!anchor) return "";
  return `${anchor} when:${days}d`;
}

const COMPANY_NOISE_SUFFIXES = /\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|sa|sas|sl|ag|pvt|private|plc|holdings|technologies|technology|tech|labs|the)\b\.?/g;

function compact(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function companyVariants(company: string, domain: string): string[] {
  const out = new Set<string>();
  const add = (v: string) => {
    const t = v.trim();
    if (t.length >= 3) out.add(t.toLowerCase());
  };
  const c = (company || "").trim();
  if (c) {
    add(c);
    const stripped = c.toLowerCase().replace(COMPANY_NOISE_SUFFIXES, "").replace(/\s+/g, " ").trim();
    if (stripped) add(stripped);
    const compactC = compact(c);
    if (compactC) add(compactC);
    const firstWord = stripped.split(/[\s,]+/)[0] || "";
    if (firstWord) add(firstWord);
  }
  const d = (domain || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (d) {
    add(d);
    const base = d.replace(/\.(com|in|io|co|ai|net|org|app|tech|biz|tools|us|uk|info|cloud|live|me|store|so)$/, "");
    if (base) {
      add(base);
      add(compact(base));
    }
  }
  return Array.from(out);
}

function mentionsCompany(text: string, variants: string[]): boolean {
  if (variants.length === 0) return true;
  const lower = text.toLowerCase();
  const compactText = compact(text);
  for (const v of variants) {
    if (v.length < 3) continue;
    if (lower.includes(v)) return true;
    const vc = compact(v);
    if (vc.length >= 3 && compactText.includes(vc)) return true;
  }
  return false;
}

type SerpNewsResult = {
  position?: number;
  title?: string;
  link?: string;
  source?: string | { name?: string; icon?: string };
  date?: string;
  snippet?: string;
  thumbnail?: string;
};

function parseRelativeDate(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const direct = new Date(s);
  if (Number.isFinite(direct.getTime())) return direct.toISOString();
  const m = s.match(/^(\d+)\s*(minute|min|hour|hr|day|week|month|year)s?\s+ago/i);
  if (!m) return "";
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const now = new Date();
  const offsetMs =
    unit.startsWith("min") ? n * 60_000 :
    unit.startsWith("hour") || unit.startsWith("hr") ? n * 3_600_000 :
    unit.startsWith("day") ? n * 86_400_000 :
    unit.startsWith("week") ? n * 7 * 86_400_000 :
    unit.startsWith("month") ? n * 30 * 86_400_000 :
    unit.startsWith("year") ? n * 365 * 86_400_000 : 0;
  return new Date(now.getTime() - offsetMs).toISOString();
}

export async function searchCompanyNewsSerp(
  company: string,
  domain: string,
  opts?: { maxResults?: number; days?: NewsWindowDays; signal?: AbortSignal },
): Promise<NewsItem[]> {
  const key = process.env.SERPAPI_API_KEY;
  if (!key) throw new Error("SERPAPI_API_KEY not configured");
  const days = normalizeWindowDays(opts?.days);
  const params = new URLSearchParams({
    engine: "google_news",
    q: buildQuery(company, domain, days),
    api_key: key,
    gl: "us",
    hl: "en",
  });
  const url = `https://serpapi.com/search.json?${params.toString()}`;
  const res = await fetch(url, { signal: opts?.signal, cache: "no-store" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`SerpAPI ${res.status}: ${text.slice(0, 240)}`);
  }
  const data = await res.json() as { news_results?: SerpNewsResult[]; error?: string };
  // SerpAPI reports "no news for this query" as an error field inside a 200. Throwing on
  // it stored an error row with no fetchedAt, so those domains were re-searched on every
  // future run — a large share of the quota was being spent re-confirming that a small
  // company has no news. Treat it as a genuine empty result instead.
  if (data.error) {
    if (/hasn't returned any results|has not returned any results|no results/i.test(data.error)) return [];
    throw new Error(`SerpAPI: ${data.error}`);
  }
  const max = opts?.maxResults || 8;
  const raw = Array.isArray(data.news_results) ? data.news_results : [];
  const variants = companyVariants(company, domain);
  const cutoffMs = Date.now() - days * 86_400_000;
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const r of raw) {
    const link = String(r.link || "").trim();
    if (!link || seen.has(link)) continue;
    seen.add(link);
    const title = String(r.title || "").trim();
    const snippet = String(r.snippet || "").trim().slice(0, 280);
    if (!mentionsCompany(`${title} ${snippet}`, variants)) continue;
    const publishedAt = parseRelativeDate(String(r.date || ""));
    if (publishedAt) {
      const t = Date.parse(publishedAt);
      if (Number.isFinite(t) && t < cutoffMs) continue;
    }
    const sourceName = typeof r.source === "string" ? r.source : (r.source?.name || hostnameOf(link));
    out.push({
      title,
      url: link,
      source: sourceName || hostnameOf(link),
      snippet,
      publishedAt,
      category: categorizeNews(`${title} ${snippet}`),
      score: 0,
    });
    if (out.length >= max) break;
  }
  return out;
}

export async function searchCompanyNews(
  company: string,
  domain: string,
  opts?: { maxResults?: number; days?: NewsWindowDays; signal?: AbortSignal },
): Promise<NewsItem[]> {
  if (!isSerpApiConfigured()) throw new Error("No news provider configured (set SERPAPI_API_KEY)");
  const items = await searchCompanyNewsSerp(company, domain, { maxResults: opts?.maxResults, days: opts?.days, signal: opts?.signal });
  items.sort((a, b) => {
    const aT = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const bT = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (bT !== aT) return bT - aT;
    return (b.score || 0) - (a.score || 0);
  });
  return opts?.maxResults ? items.slice(0, opts.maxResults) : items;
}
