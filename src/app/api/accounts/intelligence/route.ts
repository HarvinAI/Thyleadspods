import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountNews from "@/lib/models/account-news";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { isDemoProject, demoIntelligence } from "@/lib/demo-data";
import { configuredProviders, isNewsConfigured, normalizeWindowDays, searchCompanyNews, type NewsItem } from "@/lib/news-search";
import { extractProjectSignals } from "@/lib/account-signals-store";
import { clientOwnsProject } from "@/lib/portal-access";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type AccountRowLite = { domain: string; company: string; extras?: Record<string, unknown> };

async function loadAccountRows(projectId: string): Promise<AccountRowLite[]> {
  const sheet = await AccountsSheet.findOne({ projectId }).select("rows").lean<{ rows?: AccountRowLite[] }>();
  return (sheet?.rows || []).filter((r) => !!r.domain);
}

const FRESH_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 40;

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!["superadmin", "admin", "pod"].includes(role)) {
    if (!(await clientOwnsProject(actor, projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }
  if (isDemoProject(projectId)) return NextResponse.json(demoIntelligence());

  await connectDB();
  const rows = await loadAccountRows(projectId);
  const stored = await AccountNews.find({ projectId }).lean<Array<{ domain: string; company: string; items: NewsItem[]; fetchedAt?: Date; error?: string }>>();
  const byDomain = new Map(stored.map((s) => [s.domain, s]));

  const accounts = rows.map((r) => {
    const cached = byDomain.get(r.domain);
    const fetchedAt = cached?.fetchedAt ? new Date(cached.fetchedAt).toISOString() : null;
    const stale = !cached?.fetchedAt || (Date.now() - new Date(cached.fetchedAt).getTime() > FRESH_MS);
    const ex = r.extras || {};
    const geo = String(ex.geography || ex.Geography || ex.geo || ex.Geo || ex.location || ex.Location || ex.country || ex.Country || ex.region || ex.Region || "").trim();
    return {
      domain: r.domain,
      company: r.company || r.domain,
      industry: String(ex.industry || ex.Industry || ""),
      geo,
      items: cached?.items || [],
      fetchedAt,
      stale,
      error: cached?.error || "",
    };
  });

  let categoryCounts: Record<string, number> = { funding: 0, hiring: 0, layoff: 0, scaling: 0, acquisition: 0, product: 0, other: 0 };
  for (const a of accounts) {
    for (const it of a.items) categoryCounts[it.category] = (categoryCounts[it.category] || 0) + 1;
  }

  return NextResponse.json({
    projectId,
    configured: isNewsConfigured(),
    providers: configuredProviders(),
    accounts,
    totals: {
      accounts: accounts.length,
      withNews: accounts.filter((a) => a.items.length > 0).length,
      stale: accounts.filter((a) => a.stale).length,
    },
    categoryCounts,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!isNewsConfigured()) {
    return NextResponse.json({ error: "No news provider configured. Add SERPAPI_API_KEY to .env.local." }, { status: 503 });
  }

  await connectDB();
  const allRows = await loadAccountRows(projectId);
  const requestedDomains: string[] = Array.isArray(body.domains) ? body.domains.map(String).filter(Boolean) : [];
  const force = !!body.force;
  const days = normalizeWindowDays(body.days);

  let candidates: AccountRowLite[];
  if (requestedDomains.length > 0) {
    const set = new Set(requestedDomains);
    candidates = allRows.filter((r) => set.has(r.domain));
  } else {
    const stored = await AccountNews.find({ projectId }).select("domain fetchedAt").lean<Array<{ domain: string; fetchedAt?: Date }>>();
    const freshSet = new Set(stored.filter((s) => s.fetchedAt && Date.now() - new Date(s.fetchedAt).getTime() < FRESH_MS).map((s) => s.domain));
    candidates = force ? allRows : allRows.filter((r) => !freshSet.has(r.domain));
  }
  candidates = candidates.slice(0, BATCH_SIZE);

  if (candidates.length === 0) {
    return NextResponse.json({ ok: true, refreshed: 0, skipped: allRows.length, days, message: "All accounts are fresh — pass force=true to override." });
  }

  let succeeded = 0;
  let failed = 0;
  let withNews = 0;
  const failures: Array<{ domain: string; error: string }> = [];
  const CONCURRENCY = 4;
  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const i = cursor++;
      const r = candidates[i];
      try {
        const items = await searchCompanyNews(r.company || r.domain, r.domain, { maxResults: 8, days });
        if (items.length > 0) withNews++;
        await AccountNews.updateOne(
          { projectId, domain: r.domain },
          { $set: { projectId, domain: r.domain, company: r.company || r.domain, items, fetchedAt: new Date(), error: "" } },
          { upsert: true },
        );
        succeeded++;
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message : "search failed";
        failures.push({ domain: r.domain, error: msg });
        await AccountNews.updateOne(
          { projectId, domain: r.domain },
          { $set: { projectId, domain: r.domain, company: r.company || r.domain, error: msg } },
          { upsert: true },
        ).catch(() => undefined);
      }
    }
  }
  await Promise.all(new Array(CONCURRENCY).fill(0).map(() => worker()));

  // Extract buyer-signals from the freshly-fetched news (Claude, scoped to the
  // accounts we just refreshed) and score them.
  const scored = await extractProjectSignals(projectId, { domains: candidates.map((c) => c.domain) }).catch(() => ({ extracted: 0, withSignals: 0 }));

  return NextResponse.json({
    ok: true,
    refreshed: succeeded,
    failed,
    withNews,
    total: candidates.length,
    days,
    scored: scored.extracted,
    withSignals: scored.withSignals,
    failures: failures.slice(0, 10),
  });
}
