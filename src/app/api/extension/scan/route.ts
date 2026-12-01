import { NextRequest, NextResponse } from "next/server";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { normalizeScanDomain, scanSingleUrl } from "@/lib/techscan";
import { canonicalCategory, sortTechCategories, techIconUrl } from "@/lib/techscan/tech-icons";
import { siteProfile } from "@/lib/site-profile";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Evidence = {
  url: string; title?: string; meta?: Record<string, string>; html?: string; scriptSrcs?: string[];
  networkUrls?: string[]; jsGlobals?: Record<string, boolean>; cookies?: string;
};
type Tech = { name: string; category?: string; version?: string; color?: string };

function logoDomain(name: string): string {
  const url = techIconUrl(name);
  const horse = url.match(/^https:\/\/icon\.horse\/icon\/(.+)$/);
  if (horse) return horse[1];
  try { return new URL(url).searchParams.get("domain") || ""; } catch { return ""; }
}

function groupTech(list: Tech[]) {
  const seen = new Map<string, Tech>();
  for (const t of list) {
    if (!t?.name) continue;
    const key = t.name.toLowerCase();
    const prev = seen.get(key);
    if (!prev || (!prev.version && t.version)) seen.set(key, t);
  }
  const grouped: Record<string, Array<{ name: string; version: string; logo: string; color: string }>> = {};
  for (const t of seen.values()) {
    const cat = canonicalCategory(t.category || "Other");
    (grouped[cat] ||= []).push({ name: t.name, version: t.version || "", logo: logoDomain(t.name), color: t.color || "#64748b" });
  }
  return {
    count: seen.size,
    groups: sortTechCategories(grouped).map((category) => ({ category, items: grouped[category].sort((a, b) => a.name.localeCompare(b.name)) })),
  };
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; evidence?: Evidence };
  const actor = String(body.actor || "").toLowerCase().trim();
  const evidence = body.evidence;
  if (!(await actorIsStaff(actor))) return NextResponse.json({ error: "This email isn't a Harvin team account." }, { status: 403 });
  if (!evidence?.url || !/^https?:/i.test(evidence.url)) return NextResponse.json({ error: "No page to scan." }, { status: 400 });

  const domain = normalizeScanDomain(evidence.url);
  const scan = await scanSingleUrl(evidence.url, {
    pageData: { html: evidence.html, scriptSrcs: evidence.scriptSrcs, networkUrls: evidence.networkUrls, jsGlobals: evidence.jsGlobals, cookies: evidence.cookies },
  }).catch(() => null);
  const meta = (scan?.companyMeta || {}) as { offlineStores?: string; region?: string };

  const profile = await siteProfile(domain, { url: evidence.url, title: evidence.title, meta: evidence.meta, html: evidence.html }, meta);
  const tech = groupTech((scan?.technologies || []) as Tech[]);

  return NextResponse.json({
    domain,
    facts: profile.facts,
    company: profile.harvest ? { employees: profile.harvest.employees, size: profile.harvest.size, hq: [profile.harvest.city, profile.harvest.country].filter(Boolean).join(", ") } : null,
    complete: profile.live,
    tech: { ...tech, blocked: !!scan?.blocked, message: scan?.message || "" },
  });
}
