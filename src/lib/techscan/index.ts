/* eslint-disable @typescript-eslint/no-require-imports */

export type ScanTech = { name: string; category?: string; color?: string };

export type ScanCompanyMeta = {
  category?: string;
  subCategory?: string;
  region?: string;
  state?: string | null;
  city?: string | null;
  offlineStores?: string;
  storeRawCount?: number;
  storeConfidence?: { score: number; tier: string; source: string; flags: string[] } | null;
  businessModel?: string | null;
  appPresence?: string | null;
  monthlyVisits?: number;
  monthlyVisitsFormatted?: string;
};

export type ScanResult = {
  url: string;
  technologies: ScanTech[];
  count: number;
  companyMeta: ScanCompanyMeta;
  blocked?: boolean;
  message?: string;
  techChanges?: { added: string[]; removed: string[]; previousScanAt?: Date };
};

export type ScanPageData = {
  html?: string;
  scriptSrcs?: string[];
  networkUrls?: string[];
  jsGlobals?: Record<string, boolean>;
  cookies?: string;
};

export async function scanSingleUrl(
  url: string,
  opts: { forceRefresh?: boolean; metaOnly?: boolean; pageData?: ScanPageData | null } = {},
): Promise<ScanResult> {
  const { scanSingleUrl: run } = require("./scan.js");
  return run(url, opts) as Promise<ScanResult>;
}

export function lookupKnownBrand(domain: string): { category?: string; subCategory?: string; region?: string; stores?: string; onlineOnly?: boolean } | null {
  const { lookupKnownBrand: fn } = require("./companyMeta.js");
  return fn(domain) || null;
}

export async function getScanDb(): Promise<{ collection: (name: string) => { findOne: (q: unknown, o?: unknown) => Promise<Record<string, unknown> | null>; updateOne: (q: unknown, u: unknown, o?: unknown) => Promise<unknown> } }> {
  const { getDb } = require("./db.js");
  return getDb();
}

export function normalizeScanDomain(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\d*\./i, "")
    .replace(/^(?:en|ar|fr|de|es|it|pt|ja|ko|zh|ru|hi|th|vi|m|mobile|shop|store|app)[-_.]/i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

export async function detectFromPage(url: string, page: ScanPageData): Promise<{ technologies: ScanTech[]; blocked: boolean }> {
  const { detect } = require("./detect.js");
  const { extractScriptSrcs, extractMetaMap, normalizeUrl } = require("./fetch.js");
  const { getDb } = require("./db.js");
  const html = typeof page.html === "string" ? page.html : "";
  const m = html.match(/<head[\s>][\s\S]*?<\/head>/i);
  const bodyAt = html.search(/<body[\s>]/i);
  const head = m ? m[0] : bodyAt > 0 ? html.slice(0, bodyAt) : html;
  const cookies = page.cookies || "";
  const jsGlobals = page.jsGlobals || {};
  const networkUrls = page.networkUrls || [];
  let techs: ScanTech[] = detect({ html: head, headers: {}, scriptSrcs: extractScriptSrcs(head), metaMap: extractMetaMap(head), cookies, jsGlobals, networkUrls }) || [];
  try {
    const db = await getDb();
    const corrections: Array<{ type: string; techName: string; category?: string; color?: string }> = await db.collection("corrections").find({ normalizedUrl: normalizeUrl(url) }).toArray();
    const wrong = new Set(corrections.filter((c) => c.type === "false_positive").map((c) => c.techName));
    if (wrong.size) techs = techs.filter((t) => !wrong.has(t.name));
    const have = new Set(techs.map((t) => t.name));
    for (const c of corrections) if (c.type === "missing" && !have.has(c.techName)) techs.push({ name: c.techName, category: c.category || "Other", color: c.color || "#6B7280" });
    if (techs.length < 5) {
      const cached = await db.collection("tech_cache").findOne({ domain: normalizeScanDomain(url) });
      if (cached && cached.count > techs.length) techs = cached.technologies;
    }
  } catch {
    techs = techs || [];
  }
  const usable = (html.length > 2000) || (page.scriptSrcs || []).length > 0 || cookies.length > 10 || Object.keys(jsGlobals).length > 0 || networkUrls.length > 0;
  return { technologies: techs, blocked: !usable && techs.length === 0 };
}

export async function detectTechnologies(url: string): Promise<Array<{ name: string; category?: string }>> {
  const { detect } = require("./detect.js");
  const { fetchWithAxios, extractScriptSrcs, extractMetaMap } = require("./fetch.js");
  const resp = await fetchWithAxios(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  const html = typeof resp?.data === "string" ? resp.data : "";
  if (!html) return [];
  const m = html.match(/<head[\s>][\s\S]*?<\/head>/i);
  const bodyAt = html.search(/<body[\s>]/i);
  const head = m ? m[0] : bodyAt > 0 ? html.slice(0, bodyAt) : html;
  const techs = detect({ html: head, headers: resp.headers || {}, scriptSrcs: extractScriptSrcs(head), metaMap: extractMetaMap(head), cookies: "", jsGlobals: {}, networkUrls: [] });
  return Array.isArray(techs) ? techs : [];
}

export type TechScanOutcome = {
  // found: technologies detected · none: page loaded, nothing matched · blocked: bot protection or 403/429/503
  // dead: domain doesn't resolve / refuses / 4xx · failed: timeout or other temporary error (worth retrying)
  status: "found" | "none" | "blocked" | "dead" | "failed";
  items: Array<{ name: string; category: string }>;
  error?: string;
  // Homepage text for keyword enrichment (site-text.js); null when the page couldn't be read.
  site?: import("./detect-pool").SiteText | null;
};

const BLOCKED_RE = /vercel security checkpoint|just a moment|checking your browser|captcha|cf-error-details|you have been blocked|attention required/i;

// The same homepage detection as detectTechnologies (one request, <head> + headers), but it says why nothing
// was found, so a blocked or dead site isn't recorded as "uses no technologies". Detection runs in a worker
// thread (detect-pool.ts): it can take 1-2 s of CPU on a large page and must not block the main process.
export async function scanTechDetailed(domain: string): Promise<TechScanOutcome> {
  const { detectInThread } = await import("./detect-pool");
  const { fetchWithAxios, extractScriptSrcs, extractMetaMap } = require("./fetch.js");
  let resp: { data?: unknown; headers?: Record<string, string>; request?: { res?: { responseUrl?: string } } };
  try {
    resp = await fetchWithAxios(/^https?:\/\//i.test(domain) ? domain : `https://${domain}`);
  } catch (e) {
    const err = e as { code?: string; message?: string; response?: { status?: number } };
    const status = err.response?.status || 0;
    const code = err.code || "";
    if (status === 403 || status === 429 || status === 503) return { status: "blocked", items: [], error: `HTTP ${status}` };
    if (status >= 400 && status < 500) return { status: "dead", items: [], error: `HTTP ${status}` };
    if (["ENOTFOUND", "ECONNREFUSED", "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "EHOSTUNREACH"].includes(code)) return { status: "dead", items: [], error: code };
    return { status: "failed", items: [], error: (status ? `HTTP ${status}` : code || err.message || "error").slice(0, 120) };
  }
  const html = typeof resp?.data === "string" ? resp.data : "";
  if (!html) return { status: "none", items: [] };
  if (BLOCKED_RE.test(html.slice(0, 5000))) return { status: "blocked", items: [], error: "bot protection page" };
  const m = html.match(/<head[\s>][\s\S]*?<\/head>/i);
  const bodyAt = html.search(/<body[\s>]/i);
  const head = m ? m[0] : bodyAt > 0 ? html.slice(0, bodyAt) : html;
  let techs: Array<{ name?: string; category?: string }>;
  let site: import("./detect-pool").SiteText | null = null;
  try {
    const r = await detectInThread({ html: head, headers: resp.headers || {}, scriptSrcs: extractScriptSrcs(head), metaMap: extractMetaMap(head), cookies: "", jsGlobals: {}, networkUrls: [] }, html);
    techs = r.techs;
    site = r.site;
  } catch (e) {
    return { status: "failed", items: [], error: (e instanceof Error ? e.message : "detection failed").slice(0, 120) };
  }
  const seen = new Set<string>();
  const items: Array<{ name: string; category: string }> = [];
  for (const t of Array.isArray(techs) ? techs : []) {
    const name = String(t.name || "").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    items.push({ name, category: String(t.category || "") });
  }
  // Where the redirects ended: a site that redirects to another company's domain is a parent-company signal.
  if (site) {
    const m2 = String(resp.request?.res?.responseUrl || "").match(/^https?:\/\/([^/?#:]+)/i);
    site.finalHost = m2 ? m2[1].toLowerCase().replace(/^www\d*\./, "") : "";
  }
  return { status: items.length ? "found" : "none", items: items.slice(0, 60), site };
}
