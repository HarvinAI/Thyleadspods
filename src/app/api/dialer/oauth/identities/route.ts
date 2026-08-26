import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerIdentity from "@/lib/models/dialer-identity";

export const dynamic = "force-dynamic";

/**
 * The shape of each stored authorisation, without the secrets in it.
 *
 * A connection can be recorded as successful and still resolve to "not connected", and
 * from outside there is no way to tell which step gave up: an empty token, an expiry
 * already passed, a refresh token that was never issued, or a refresh that was refused.
 * Those are four different fixes. Tokens themselves are never returned — lengths and
 * timestamps are enough to tell them apart.
 */
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  await connectDB();
  const me = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>();
  if (!["superadmin", "admin"].includes(me?.role || "")) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }

  const rows = await DialerIdentity.find({})
    .sort({ updatedAt: -1 })
    .lean<Array<{ email: string; linkedBy?: string; accessToken?: string; refreshToken?: string; expiresAt?: Date; lastRefreshedAt?: Date; lastError?: string; updatedAt?: Date }>>()
    .catch(() => []);

  const now = Date.now();
  return NextResponse.json({
    identities: rows.map((r) => {
      const exp = r.expiresAt ? new Date(r.expiresAt).getTime() : 0;
      return {
        email: r.email,
        linkedBy: r.linkedBy || "",
        accessTokenChars: (r.accessToken || "").length,
        refreshTokenChars: (r.refreshToken || "").length,
        expiresAt: exp ? new Date(exp).toISOString() : null,
        expiresInSeconds: exp ? Math.round((exp - now) / 1000) : null,
        expired: exp ? exp <= now : null,
        lastRefreshedAt: r.lastRefreshedAt ? new Date(r.lastRefreshedAt).toISOString() : null,
        lastError: r.lastError || "",
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
      };
    }),
  });
}
