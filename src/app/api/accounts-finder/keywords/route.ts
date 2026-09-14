import { NextRequest, NextResponse } from "next/server";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { suggestQueries } from "@/lib/accounts-finder";

export const dynamic = "force-dynamic";

/** Opening suggestions for the search box, derived from the client's own accounts. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const actor = (q.get("actor") || "").toLowerCase().trim();
  const projectId = (q.get("projectId") || "").trim();

  if (!(await actorIsStaff(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!projectId) return NextResponse.json({ error: "Pick a client first" }, { status: 400 });

  return NextResponse.json({ ok: true, ...(await suggestQueries(projectId)) });
}
