import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { companyDetail, findPeopleForGroup, savedTitles, storedPeople } from "@/lib/enterprise/company-people";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";
const MAX_TITLES = 500;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  if ((await actorRole(sp.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const id = String(sp.get("id") || "");
  const [company, people, titles] = await Promise.all([companyDetail(id), storedPeople(id), savedTitles()]);
  if (!company) return bad("Company not found.", 404);
  return NextResponse.json({ company, people, titles, liveConfigured: !!(process.env.BLITZ_API_KEY || "").trim() });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const id = String(body.id || "");
  const titles = (Array.isArray(body.titles) ? body.titles : []).map((t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean).slice(0, MAX_TITLES);
  if (!titles.length) return bad("Pick at least one job title.");
  const priority = String(body.priority || "").trim().toUpperCase().slice(0, 20);
  try {
    return NextResponse.json(await findPeopleForGroup(id, titles, { live: body.live === true, priority }));
  } catch (e) {
    return bad(e instanceof Error ? e.message : "People search failed", 500);
  }
}
