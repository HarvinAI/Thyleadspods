import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { pauseWorkforce, setWorkforceSettings, startWorkforce, workforceFinderEnabled, workforceStatus } from "@/lib/enterprise/workforce-finder";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  return NextResponse.json(await workforceStatus());
}

// { actor, action: "start" | "pause" | "settings", dailyCap?, minEmployees?, excludeCountries? }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");
  const opts = { dailyCap: body.dailyCap, minEmployees: body.minEmployees, excludeCountries: body.excludeCountries };
  if (action === "start") {
    await startWorkforce(actor, opts);
    const note = !workforceFinderEnabled() ? "WORKFORCE_FINDER=off is set on the server, so nothing will run until it's removed." : !(process.env.BLITZ_API_KEY || "").trim() ? "BLITZ_API_KEY isn't set on the server." : "";
    return NextResponse.json({ ok: true, note });
  }
  if (action === "pause") { await pauseWorkforce(actor); return NextResponse.json({ ok: true }); }
  if (action === "settings") { await setWorkforceSettings(actor, opts); return NextResponse.json({ ok: true }); }
  return bad("Unknown action");
}
