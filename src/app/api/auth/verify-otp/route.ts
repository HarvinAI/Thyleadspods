import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { consumeByCode } from "@/lib/login-challenge";
import { reconcileRoleFromSeed } from "@/lib/seed-users";

export async function POST(req: NextRequest) {
  await connectDB();
  const { email, otp, type } = await req.json();

  if (!email || !otp || !type) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  // Wrong guesses are counted now. This used to be a bare lookup with nothing tracking how
  // often it had been tried, so the six digits could simply be enumerated inside the ten
  // minutes they were alive — the expiry limited the time, and nothing limited the tries.
  const spent = await consumeByCode(String(email), String(otp), type);
  if (!spent.ok) {
    if (spent.reason === "locked") {
      return NextResponse.json(
        { error: "Too many incorrect codes. Request a new one to try again." },
        { status: 429 },
      );
    }
    return NextResponse.json({ error: "Invalid or expired OTP" }, { status: 400 });
  }

  if (type === "verify" || type === "login") {
    if (type === "verify") {
      await UserModel.findOneAndUpdate(
        { email: email.toLowerCase() },
        { verified: true }
      );
    }
    const user = await UserModel.findOne({ email: email.toLowerCase() });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    await reconcileRoleFromSeed(user);
    if (user.status === "pending") {
      return NextResponse.json({ error: "Your account is awaiting approval from the superadmin." }, { status: 403 });
    }
    if (user.status === "rejected") {
      return NextResponse.json({ error: "Your account has been rejected." }, { status: 403 });
    }
    return NextResponse.json({
      message: type === "verify" ? "Email verified" : "Login verified",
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

  return NextResponse.json({ message: "OTP verified", verified: true });
}
