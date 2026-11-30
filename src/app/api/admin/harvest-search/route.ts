import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { criteriaFrom, type IcpLike } from "@/lib/search/harvest-criteria";
import { exactCount, searchMongo } from "@/lib/search/harvest-mongo";
import { searchSolr, solrConfigured } from "@/lib/search/solr";
import { pauseSync, resumeSync, solrSyncStatus, startFullLoad } from "@/lib/search/solr-sync";

// Harvest Search (test page, superadmin only): the Data Building "Target companies" form run against our own
// harvest DB. No Leadgen, no Blitz, no credits. Solr when SOLR_URL is set (and reachable), else MongoDB directly.

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";
const PAGE = 50;

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  return NextResponse.json(await solrSyncStatus());
}

// { actor, action: "search", icp, offset?, engine?: "auto" | "mongo" | "solr" }
// { actor, action: "count", icp }   exact MongoDB total (can take up to 2 minutes)
// { actor, action: "sync-full" | "sync-pause" | "sync-resume" }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");

  if (action === "search") {
    const criteria = criteriaFrom((body.icp || {}) as IcpLike);
    const offset = Math.max(0, Math.min(100_000, Math.round(Number(body.offset) || 0)));
    const want = String(body.engine || "auto");
    let note = "";
    try {
      if (want === "solr" || (want === "auto" && solrConfigured())) {
        try {
          return NextResponse.json({ ...(await searchSolr(criteria, offset, PAGE)), criteria, page: PAGE });
        } catch (e) {
          if (want === "solr") return bad(e instanceof Error ? e.message : "Solr search failed", 502);
          note = `Solr failed (${e instanceof Error ? e.message : "error"}), so this used MongoDB directly.`;
        }
      }
      return NextResponse.json({ ...(await searchMongo(criteria, offset, PAGE)), criteria, page: PAGE, note });
    } catch (e) {
      return bad(e instanceof Error ? e.message : "Search failed", 500);
    }
  }

  if (action === "count") {
    return NextResponse.json(await exactCount(criteriaFrom((body.icp || {}) as IcpLike)));
  }

  if (!solrConfigured() && action.startsWith("sync-")) return bad("SOLR_URL isn't set on the server, so there is no Solr to sync to.", 409);
  if (action === "sync-full") { await startFullLoad(actor); return NextResponse.json({ ok: true }); }
  if (action === "sync-pause") { await pauseSync(actor); return NextResponse.json({ ok: true }); }
  if (action === "sync-resume") { await resumeSync(actor); return NextResponse.json({ ok: true }); }
  return bad("Unknown action");
}
