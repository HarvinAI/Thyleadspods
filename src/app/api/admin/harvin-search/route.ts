import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { harvinCompact, harvinSearch, harvinSearchConfigured, harvinStatus, harvinSuggest, harvinSync } from "@/lib/search/harvin-search";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const canSearch = async (actor: string) => (await actorRole(actor)) === "superadmin" || !!(await enterpriseActor(actor))?.companyId;
const NOT_SET = "The Harvin search service isn't connected. Set HARVIN_SEARCH_URL (and HARVIN_SEARCH_TOKEN) on the server and restart.";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = sp.get("actor") || "";
  const q = sp.get("q");
  if (q === null ? (await actorRole(actor)) !== "superadmin" : !(await canSearch(actor))) return bad("Forbidden", 403);
  if (!harvinSearchConfigured()) return bad(NOT_SET, 503);
  try {
    if (q !== null) return NextResponse.json(await harvinSuggest(q, sp.get("mode") === "fuzzy" ? "fuzzy" : "suggest"));
    return NextResponse.json(await harvinStatus());
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Search service unavailable", 502);
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  const action = String(body.action || "search");
  if (action === "search" ? !(await canSearch(actor)) : (await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvinSearchConfigured()) return bad(NOT_SET, 503);
  try {
    if (action === "search") {
      const q = String(body.q || "").slice(0, 500);
      const limit = Math.max(1, Math.min(100, Number(body.limit) || 25));
      const offset = Math.max(0, Math.min(5000, Number(body.offset) || 0));
      return NextResponse.json(await harvinSearch({ q, limit, offset, filters: (body.filters || undefined) as never, people: (body.people || undefined) as never }));
    }
    if (action === "sync-full" || action === "sync-pause" || action === "sync-resume") return NextResponse.json(await harvinSync(action.slice(5) as "full" | "pause" | "resume", actor));
    if (action === "compact") return NextResponse.json(await harvinCompact());
    return bad("Unknown action");
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Search failed", 502);
  }
}
