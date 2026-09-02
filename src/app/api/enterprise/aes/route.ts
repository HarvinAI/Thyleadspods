import { NextRequest, NextResponse } from "next/server";
import { enterpriseActor, companyMembers } from "@/lib/enterprise";

export const dynamic = "force-dynamic";

/**
 * The account executives an SDR can hand a meeting to.
 *
 * Scoped to the caller's own company for the obvious reason, and kept to AEs because
 * that is the only thing this list is for — a picker offering the whole roster would
 * invite assigning a meeting to the head of sales.
 */
export async function GET(req: NextRequest) {
  const actor = await enterpriseActor((req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const members = await companyMembers(actor.companyId);
  const aes = members
    .filter((m) => (m as { entRole?: string }).entRole === "ae")
    .map((m) => ({ email: m.email, name: m.name, region: (m as { region?: string }).region || "" }));

  return NextResponse.json({ aes, canAssign: actor.entRole === "ent_admin" || actor.entRole === "sdr" });
}
