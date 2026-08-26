import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerOauthAttempt from "@/lib/models/dialer-oauth-attempt";

export const dynamic = "force-dynamic";

/**
 * The recent trips through the consent screen.
 *
 * If this is empty after somebody has just authorised, the calling platform never sent
 * them back to us — which points at the redirect URI registered on their side, not at
 * anything here.
 */
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  await connectDB();
  const me = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>();
  if (!["superadmin", "admin"].includes(me?.role || "")) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }
  const rows = await DialerOauthAttempt.find({})
    .sort({ at: -1 })
    .limit(Math.min(50, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 20)))
    .lean<Array<{ actor?: string; email?: string; status?: string; why?: string; hadCode?: boolean; at?: Date }>>()
    .catch(() => []);
  return NextResponse.json({
    attempts: rows.map((r) => ({
      actor: r.actor || "", email: r.email || "", status: r.status || "",
      why: r.why || "", hadCode: !!r.hadCode,
      at: r.at ? new Date(r.at).toISOString() : null,
    })),
  });
}
