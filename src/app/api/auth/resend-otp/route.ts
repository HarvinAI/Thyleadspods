import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sendOtpEmail } from "@/lib/mailer";
import { createChallenge, magicLinkUrl } from "@/lib/login-challenge";

export async function POST(req: NextRequest) {
  await connectDB();
  const { email, type } = await req.json();

  if (!email || !type) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  // Through the same door as the first email: a resent login code carries its link too,
  // and a fresh challenge starts the attempt count over — which costs an attacker nothing,
  // because the code they were guessing has just been replaced with a different one.
  const challenge = await createChallenge(email.toLowerCase(), type);

  try {
    await sendOtpEmail(email.toLowerCase(), challenge.otp, type, type === "login" ? magicLinkUrl(challenge.token) : "");
  } catch {
    return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
  }

  return NextResponse.json({ message: "OTP resent" });
}
