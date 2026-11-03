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
