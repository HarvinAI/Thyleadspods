import { NextRequest, NextResponse } from "next/server";
import { extensionGrant } from "@/lib/extension-auth";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { consumeByToken } from "@/lib/login-challenge";
import { reconcileRoleFromSeed } from "@/lib/thyleads/seed-users";

export async function POST(req: NextRequest) {
  await connectDB();
  const { token, extension } = await req.json().catch(() => ({ token: "", extension: "" }));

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
    ...(await extensionGrant(extension, user.email)),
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
