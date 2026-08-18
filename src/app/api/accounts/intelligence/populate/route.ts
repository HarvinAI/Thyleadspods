import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import AccountNews from "@/lib/models/account-news";
import AccountsSheet from "@/lib/models/accounts-sheet";
import Project from "@/lib/models/project";
import { searchCompanyNews } from "@/lib/news-search";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const FRESH_MS = 24 * 60 * 60 * 1000;

type Row = { domain?: string; company?: string };

/**
 * Populates account news across every client, spending ONE search per unique domain.
 *
 * News about a company does not depend on which client's list it appears in, but storage
 * is keyed (projectId, domain) — so the same domain in five clients previously cost five
 * searches. That is what exhausted the SerpAPI quota. Here each domain is fetched once
 * and the result is written to every project that holds it.
 *
 * Dry run by default. `maxSearches` is a hard ceiling so a populate can never drain the
 * quota again.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const apply = body.apply === true;
  const maxSearches = Math.max(0, Math.min(Number(body.maxSearches) || 0, 5000));
  // The search helper only accepts these windows.
  const ALLOWED_DAYS = [7, 14, 30, 60] as const;
  const requested = Number(body.days) || 30;
  const days: 7 | 14 | 30 | 60 = (ALLOWED_DAYS as readonly number[]).includes(requested)
    ? (requested as 7 | 14 | 30 | 60) : 30;
  const onlyProjects: string[] = Array.isArray(body.projectIds) ? body.projectIds.map(String).filter(Boolean) : [];

  await connectDB();

  const projFilter = onlyProjects.length ? { id: { $in: onlyProjects } } : {};
  const projects = await Project.find(projFilter).select("id clientName").lean<Array<{ id: string; clientName?: string }>>();

  // domain -> every project that holds it, plus the best company label we have.
  const domainToProjects = new Map<string, Set<string>>();
  const companyByDomain = new Map<string, string>();
  for (const p of projects) {
    const sheet = await AccountsSheet.findOne({ projectId: p.id }).select("rows").lean<{ rows?: Row[] }>();
    for (const r of sheet?.rows || []) {
      const d = (r.domain || "").trim().toLowerCase();
      if (!d) continue;
      if (!domainToProjects.has(d)) domainToProjects.set(d, new Set());
      domainToProjects.get(d)!.add(p.id);
      if (!companyByDomain.get(d) && r.company) companyByDomain.set(d, r.company);
    }
  }

  // A domain is already covered if ANY project holds fresh news for it — that row can be
  // copied to the others for free.
  const fresh = await AccountNews.find({
    "items.0": { $exists: true },
    fetchedAt: { $gte: new Date(Date.now() - FRESH_MS) },
  }).select("domain items company fetchedAt").lean<Array<{ domain: string; items: unknown[]; company?: string; fetchedAt?: Date }>>();
  const freshByDomain = new Map(fresh.map((f) => [f.domain.toLowerCase(), f]));

  const allDomains = [...domainToProjects.keys()];
  const pairs = allDomains.reduce((n, d) => n + (domainToProjects.get(d)?.size || 0), 0);
  const needSearch = allDomains.filter((d) => !freshByDomain.has(d));
  const reusable = allDomains.filter((d) => freshByDomain.has(d));

  if (!apply) {
    return NextResponse.json({
      dryRun: true,
      projects: projects.length,
      accountDomainPairs: pairs,
      uniqueDomains: allDomains.length,
      searchesSavedByDeduping: pairs - allDomains.length,
      alreadyFreshReusable: reusable.length,
      searchesRequired: needSearch.length,
      note: "Pass apply:true with maxSearches to run. One search per unique domain; the result is written to every client holding that domain.",
    });
  }

  let searchesSpent = 0, domainsWithNews = 0, rowsWritten = 0, failures = 0;
  let quotaExhausted = false;
  const errors: Array<{ domain: string; error: string }> = [];

  const fanOut = async (domain: string, items: unknown[], company: string) => {
    for (const pid of domainToProjects.get(domain) || []) {
      await AccountNews.updateOne(
        { projectId: pid, domain },
        { $set: { projectId: pid, domain, company, items, fetchedAt: new Date(), error: "" } },
        { upsert: true },
      ).catch(() => undefined);
      rowsWritten++;
    }
  };

  // Free pass: copy news another client already holds.
  for (const d of reusable) {
    const f = freshByDomain.get(d)!;
    await fanOut(d, f.items, companyByDomain.get(d) || f.company || d);
    if ((f.items || []).length > 0) domainsWithNews++;
  }

  // Searched with a small amount of concurrency: sequential calls could not get through
  // a meaningful batch inside the request timeout, and a half-finished run wastes the
  // searches it already spent. Every domain is written as soon as it returns, so a
  // timeout still keeps whatever completed and the next run resumes from there.
  const CONCURRENCY = 5;
  let cursor = 0;
  const deadline = Date.now() + 240_000;
  const worker = async () => {
    while (true) {
      if (quotaExhausted || searchesSpent >= maxSearches || Date.now() > deadline) return;
      const i = cursor++;
      if (i >= needSearch.length) return;
      const d = needSearch[i];
      const company = companyByDomain.get(d) || d;
      try {
        const items = await searchCompanyNews(company, d, { maxResults: 8, days });
        searchesSpent++;
        if (items.length > 0) domainsWithNews++;
        await fanOut(d, items, company);
      } catch (e) {
        searchesSpent++;
        failures++;
        const msg = e instanceof Error ? e.message : "search failed";
        if (errors.length < 10) errors.push({ domain: d, error: msg });
        // Stop the whole run on a quota rejection: continuing just burns the remaining
        // budget on calls that cannot succeed.
        if (/run out of searches|429/i.test(msg)) { quotaExhausted = true; return; }
      }
    }
  };
  await Promise.all(new Array(CONCURRENCY).fill(0).map(() => worker()));

  return NextResponse.json({
    dryRun: false,
    projects: projects.length,
    uniqueDomains: allDomains.length,
    reusedWithoutSearching: reusable.length,
    searchesSpent,
    domainsWithNews,
    clientRowsWritten: rowsWritten,
    failures,
    quotaExhausted,
    errors,
  });
}
