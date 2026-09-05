import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { consumeByToken } from "@/lib/login-challenge";
import { reconcileRoleFromSeed } from "@/lib/seed-users";

/**
 * Spend a sign-in link.
 *
 * POST rather than GET, and that is the whole reason this route exists separately from the
 * page: mail clients and link scanners fetch every URL in an email to preview it, and a
 * GET that signs you in would be spent by the scanner before the person ever clicked. The
 * page at /auth/magic makes this call once the browser is actually there.
 *
 * Everything after the token check is the same ground the code path covers — an account
 * still awaiting approval, or rejected, does not get in by holding a link.
 */
export async function POST(req: NextRequest) {
  await connectDB();
  const { token } = await req.json().catch(() => ({ token: "" }));

  const spent = await consumeByToken(String(token || ""));
  if (!spent.ok) {
    return NextResponse.json(
      { error: spent.reason === "expired" ? "That sign-in link has expired. Request a new one." : "That sign-in link is not valid." },
      { status: 400 },
    );
  }

  const user = await UserModel.findOne({ email: spent.email });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  await reconcileRoleFromSeed(user);
  if (user.status === "pending") {
    return NextResponse.json({ error: "Your account is awaiting approval from the superadmin." }, { status: 403 });
  }
  if (user.status === "rejected") {
    return NextResponse.json({ error: "Your account has been rejected." }, { status: 403 });
  }

  await UserModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).catch(() => {});

  return NextResponse.json({
    message: "Login verified",
    user: {
      name: user.name,
      email: user.email,
      role: user.role,
      podId: user.podId || undefined,
      projectId: user.projectId || undefined,
      approverId: user.approverId || "",
      avatarUrl: user.avatarUrl || undefined,
    },
  });
}
