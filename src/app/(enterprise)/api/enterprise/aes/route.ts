import { NextRequest, NextResponse } from "next/server";
import { enterpriseActor, companyMembers } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = await enterpriseActor((req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const members = await companyMembers(actor.companyId);
  const aes = members
    .filter((m) => (m as { entRole?: string }).entRole === "ae")
    .map((m) => ({ email: m.email, name: m.name, region: (m as { region?: string }).region || "" }));

  return NextResponse.json({ aes, canAssign: actor.entRole === "ent_admin" || actor.entRole === "sdr" });
}
