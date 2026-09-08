import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { seedDemoEnterprise } from "@/lib/demo-enterprise";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Build the demo enterprise workspace.
 *
 * Superadmin only, and deliberately not wired to a button anyone else can reach: it mints
 * three logins with a shared, published password. That is fine for a workspace that exists
 * to be shown, and unacceptable anywhere it could be mistaken for a real one — so it is
 * kept to the one account that already has everything.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (actor !== SUPERADMIN_EMAIL) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();
  const me = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>();
  if (actor !== SUPERADMIN_EMAIL && me?.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const report = await seedDemoEnterprise();
    return NextResponse.json({ ok: true, ...report });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Seeding failed" },
      { status: 500 },
    );
  }
}
