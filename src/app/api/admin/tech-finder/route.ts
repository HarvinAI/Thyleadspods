import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { pauseTechFinder, setTechFinderConcurrency, startKeywordRebuild, startTechFinder, techFinderEnabled, techFinderStatus } from "@/lib/enterprise/tech-finder";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  return NextResponse.json(await techFinderStatus());
}

// { actor, action: "start" | "pause" | "concurrency" | "rebuild", concurrency? }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");
  if (action === "start") {
    await startTechFinder(actor, body.concurrency);
    return NextResponse.json({ ok: true, note: techFinderEnabled() ? "" : "TECH_FINDER=off is set on the server, so nothing will run until it's removed." });
  }
  if (action === "pause") { await pauseTechFinder(actor); return NextResponse.json({ ok: true }); }
  if (action === "rebuild") {
    const r = await startKeywordRebuild(actor);
    return r.ok ? NextResponse.json({ ok: true }) : bad(r.error || "Couldn't start the rebuild.", 409);
  }
  if (action === "concurrency") return NextResponse.json({ ok: true, concurrency: await setTechFinderConcurrency(actor, body.concurrency) });
  return bad("Unknown action");
}
