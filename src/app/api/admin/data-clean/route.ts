import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { cleanStatus, dataCleanEnabled, pauseClean, resumeClean, startClean } from "@/lib/enterprise/data-clean";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  return NextResponse.json(await cleanStatus());
}

// { actor, action: "preview" | "move" | "pause" | "resume" }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");
  const note = dataCleanEnabled() ? "" : "DATA_CLEAN=off is set on the server, so nothing will run until it's removed.";
  if (action === "preview" || action === "move") { await startClean(actor, action); return NextResponse.json({ ok: true, note }); }
  if (action === "pause") { await pauseClean(actor); return NextResponse.json({ ok: true }); }
  if (action === "resume") { const err = await resumeClean(actor); return err ? bad(err, 409) : NextResponse.json({ ok: true, note }); }
  return bad("Unknown action");
}
