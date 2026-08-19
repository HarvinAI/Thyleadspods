import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import OtpModel from "@/lib/models/otp";
import { reconcileRoleFromSeed } from "@/lib/seed-users";
import { publicUserPayload } from "@/lib/auth-payload";

export async function POST(req: NextRequest) {
  await connectDB();
  const { email, otp, type } = await req.json();

  if (!email || !otp || !type) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  const record = await OtpModel.findOne({
    email: email.toLowerCase(),
    otp,
    type,
    expiresAt: { $gt: new Date() },
  });

  if (!record) {
    return NextResponse.json({ error: "Invalid or expired OTP" }, { status: 400 });
  }

  await OtpModel.deleteMany({ email: email.toLowerCase(), type });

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
      user: await publicUserPayload(user.toObject ? user.toObject() : user),
    });
  }

  return NextResponse.json({ message: "OTP verified", verified: true });
}
