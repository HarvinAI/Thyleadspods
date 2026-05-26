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

export function isTavilyConfigured(): boolean {
  return !!process.env.TAVILY_API_KEY;
}

export function isSerpApiConfigured(): boolean {
  return !!process.env.SERPAPI_API_KEY;
}

export function isNewsConfigured(): boolean {
  return isTavilyConfigured() || isSerpApiConfigured();
}

export function configuredProviders(): string[] {
  const out: string[] = [];
  if (isTavilyConfigured()) out.push("tavily");
  if (isSerpApiConfigured()) out.push("serpapi");
  return out;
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

const TAVILY_URL = "https://api.tavily.com/search";

type TavilyResult = { title?: string; url?: string; content?: string; score?: number; published_date?: string };

function buildQuery(company: string, domain: string): string {
  const cleanCompany = company.trim();
  const parts: string[] = [];
  if (cleanCompany) parts.push(`"${cleanCompany}"`);
  else if (domain) parts.push(domain);
  parts.push("(funding OR hiring OR layoffs OR acquisition OR launch OR expansion OR raised)");
  return parts.join(" ").trim();
}

export async function searchCompanyNewsTavily(
  company: string,
  domain: string,
  opts?: { maxResults?: number; days?: number; signal?: AbortSignal },
): Promise<NewsItem[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("TAVILY_API_KEY not configured");
  const body = {
    query: buildQuery(company, domain),
    api_key: key,
    search_depth: "basic",
    topic: "news",
    max_results: opts?.maxResults || 6,
    days: opts?.days || 90,
    include_answer: false,
    include_raw_content: false,
  };
  const res = await fetch(TAVILY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: opts?.signal,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Tavily ${res.status}: ${text.slice(0, 240)}`);
  }
  const data = await res.json() as { results?: TavilyResult[] };
  const results = Array.isArray(data.results) ? data.results : [];
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const r of results) {
    const url = String(r.url || "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(r.title || "").trim();
    const snippet = String(r.content || "").trim().slice(0, 280);
    out.push({
      title,
      url,
      source: hostnameOf(url),
      snippet,
      publishedAt: String(r.published_date || ""),
      category: categorizeNews(`${title} ${snippet}`),
      score: typeof r.score === "number" ? r.score : 0,
    });
  }
  return out;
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
  opts?: { maxResults?: number; signal?: AbortSignal },
): Promise<NewsItem[]> {
  const key = process.env.SERPAPI_API_KEY;
  if (!key) throw new Error("SERPAPI_API_KEY not configured");
  const params = new URLSearchParams({
    engine: "google_news",
    q: buildQuery(company, domain),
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
  if (data.error) throw new Error(`SerpAPI: ${data.error}`);
  const max = opts?.maxResults || 8;
  const results = Array.isArray(data.news_results) ? data.news_results.slice(0, max) : [];
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const r of results) {
    const link = String(r.link || "").trim();
    if (!link || seen.has(link)) continue;
    seen.add(link);
    const title = String(r.title || "").trim();
    const snippet = String(r.snippet || "").trim().slice(0, 280);
    const sourceName = typeof r.source === "string" ? r.source : (r.source?.name || hostnameOf(link));
    out.push({
      title,
      url: link,
      source: sourceName || hostnameOf(link),
      snippet,
      publishedAt: parseRelativeDate(String(r.date || "")),
      category: categorizeNews(`${title} ${snippet}`),
      score: 0,
    });
  }
  return out;
}

function mergeNewsResults(buckets: NewsItem[][]): NewsItem[] {
  const seen = new Map<string, NewsItem>();
  for (const list of buckets) {
    for (const it of list) {
      const key = it.url.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, it);
      } else {
        const prev = seen.get(key)!;
        if (!prev.snippet && it.snippet) prev.snippet = it.snippet;
        if (!prev.publishedAt && it.publishedAt) prev.publishedAt = it.publishedAt;
        if ((it.score || 0) > (prev.score || 0)) prev.score = it.score;
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => {
    const aT = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const bT = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (bT !== aT) return bT - aT;
    return (b.score || 0) - (a.score || 0);
  });
}

export async function searchCompanyNews(
  company: string,
  domain: string,
  opts?: { maxResults?: number; days?: number; signal?: AbortSignal },
): Promise<NewsItem[]> {
  const tasks: Array<Promise<NewsItem[]>> = [];
  if (isTavilyConfigured()) tasks.push(searchCompanyNewsTavily(company, domain, opts).catch(() => [] as NewsItem[]));
  if (isSerpApiConfigured()) tasks.push(searchCompanyNewsSerp(company, domain, { maxResults: opts?.maxResults, signal: opts?.signal }).catch(() => [] as NewsItem[]));
  if (tasks.length === 0) throw new Error("No news provider configured (set TAVILY_API_KEY and/or SERPAPI_API_KEY)");
  const buckets = await Promise.all(tasks);
  const merged = mergeNewsResults(buckets);
  return opts?.maxResults ? merged.slice(0, opts.maxResults) : merged;
}
