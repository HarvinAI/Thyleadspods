import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { controlRows, pauseSweep, setSweepSettings, startSweep, sweepStatus, workforceSweepEnabled } from "@/lib/enterprise/workforce-sweep";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  try {
    return NextResponse.json(await sweepStatus());
  } catch (e) {
    return bad(`Couldn't read the workforce sweep: ${e instanceof Error ? e.message : String(e)}`, 500);
  }
}

// { actor, action: "start" | "pause" | "settings", country?, minEmployees?, refreshDays?, dailyCap? }
// Per batch: { actor, action: "row_start" | "row_pause", key: "db" | "b0" | "b1"... } and { actor, action: "pause_all" | "resume_all" }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");
  const opts = { country: body.country, minEmployees: body.minEmployees, refreshDays: body.refreshDays, dailyCap: body.dailyCap };
  if (action === "start") {
    const r = await startSweep(actor, opts);
    const note = !workforceSweepEnabled() ? "WORKFORCE_SWEEP=off is set on the server, so nothing will run until it's removed." : !(process.env.BLITZ_API_KEY || "").trim() ? "BLITZ_API_KEY isn't set on the server." : "";
    return NextResponse.json({ ok: true, restarted: r.restarted, note });
  }
  if (action === "pause") { await pauseSweep(actor); return NextResponse.json({ ok: true }); }
  if (action === "settings") { await setSweepSettings(actor, opts); return NextResponse.json({ ok: true }); }
  if (action === "row_start" || action === "row_pause" || action === "pause_all" || action === "resume_all") {
    const err = await controlRows(actor, action === "row_start" ? "start" : action === "row_pause" ? "pause" : action, String(body.key || ""));
    return err ? bad(err, 409) : NextResponse.json({ ok: true });
  }
  return bad("Unknown action");
}
