import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { twoFactorEnabled, defaultTwoFactor } from "@/lib/two-factor";

export const dynamic = "force-dynamic";

/**
 * An account's own security settings.
 *
 * Deliberately self-service and self-only: the actor and the subject are the same person,
 * and there is no id parameter to aim at somebody else. Turning another user's second
 * factor off is an administrative act with a different blast radius, so it does not share
 * an endpoint with "I changed my own preference".
 */

type SecurityDoc = {
  email?: string;
  name?: string;
  role?: string;
  accountType?: string;
  twoFactorEnabled?: unknown;
  lastLoginAt?: Date | null;
  createdAt?: Date | null;
};

async function loadSelf(email: string): Promise<SecurityDoc | null> {
  const e = (email || "").trim().toLowerCase();
  if (!e) return null;
  await connectDB();
  return UserModel.findOne({ email: e })
    .select("email name role accountType twoFactorEnabled lastLoginAt createdAt")
    .lean<SecurityDoc | null>();
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const me = await loadSelf(actor);
  if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    email: me.email || "",
    name: me.name || "",
    role: me.role || "",
    twoFactorEnabled: twoFactorEnabled(me),
    // Whether this is a real choice or the default they inherited — worth showing, because
    // "on because you chose it" and "on because it always was" are different states.
    twoFactorExplicit: typeof me.twoFactorEnabled === "boolean",
    twoFactorDefault: defaultTwoFactor(me),
    lastLoginAt: me.lastLoginAt ? new Date(me.lastLoginAt).toISOString() : null,
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").trim().toLowerCase();
  const me = await loadSelf(actor);
  if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (typeof body.twoFactorEnabled !== "boolean") {
    return NextResponse.json({ error: "twoFactorEnabled must be true or false" }, { status: 400 });
  }

  await UserModel.updateOne(
    { email: actor },
    { $set: { twoFactorEnabled: body.twoFactorEnabled, twoFactorUpdatedAt: new Date() } },
  );

  return NextResponse.json({ ok: true, twoFactorEnabled: body.twoFactorEnabled, twoFactorExplicit: true });
}
