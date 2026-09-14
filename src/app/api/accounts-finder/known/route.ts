import { NextRequest, NextResponse } from "next/server";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { knownNames } from "@/lib/accounts-finder";

export const dynamic = "force-dynamic";

/** Which of these company names the client already has, so a run need not go looking. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();
  const names = Array.isArray(body.names) ? body.names.map(String).slice(0, 200) : [];

  if (!(await actorIsStaff(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!projectId) return NextResponse.json({ error: "Pick a client first" }, { status: 400 });
  if (!names.length) return NextResponse.json({ ok: true, known: [] });

  return NextResponse.json({ ok: true, known: await knownNames(projectId, names) });
}
