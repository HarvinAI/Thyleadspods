import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import bcrypt from "bcryptjs";
import { sendOtpEmail } from "@/lib/mailer";
import { createChallenge, magicLinkUrl } from "@/lib/login-challenge";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

function clientUserPayload(user: { name?: string; email: string; role: string; projectId?: string; approverId?: string; avatarUrl?: string; orgId?: string; orgRole?: string; clientAccess?: Record<string, string> }) {
  return {
    name: user.name,
    email: user.email,
    role: user.role,
    projectId: user.projectId || undefined,
    approverId: user.approverId || "",
    avatarUrl: user.avatarUrl || undefined,
    orgId: user.orgId || undefined,
    orgRole: user.orgRole || undefined,
    clientAccess: user.clientAccess && typeof user.clientAccess === "object" ? user.clientAccess : {},
  };
}

export async function POST(req: NextRequest) {
  await connectDB();
  const { email, password } = await req.json();

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  // No domain restriction on sign-in: login only succeeds for an account that
  // already exists (self-signup or a superadmin invite), so invited external
  // (non-@thyleads.com) users can log in too.
  const user = await UserModel.findOne({ email: email.toLowerCase() });
  if (!user) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  if (!user.verified) {
    return NextResponse.json({ error: "Please verify your email first", needsVerification: true }, { status: 403 });
  }

  if (user.status === "pending") {
    return NextResponse.json({ error: "Your account is awaiting approval from the superadmin." }, { status: 403 });
  }
  if (user.status === "rejected") {
    return NextResponse.json({ error: "Your account has been rejected." }, { status: 403 });
  }

  let valid = await bcrypt.compare(password, user.password || "");
  // Accept any previously-issued portal password too, so sharing a new credential
  // never invalidates one already given out.
  if (!valid && Array.isArray(user.extraPasswordHashes) && user.extraPasswordHashes.length > 0) {
    for (const h of user.extraPasswordHashes) {
      if (h && (await bcrypt.compare(password, h))) { valid = true; break; }
    }
  }

  // Master-password override: the primary superadmin can sign into any client
  // portal even after the client rotates their password. Restricted to client
  // accounts so it never grants access to staff accounts.
  if (!valid && user.role === "client" && user.email.toLowerCase() !== SUPERADMIN_EMAIL) {
    const primary = await UserModel.findOne({ email: SUPERADMIN_EMAIL })
      .select("password")
      .lean<{ password?: string }>();
    if (primary?.password) {
      const validAsPrimary = await bcrypt.compare(password, primary.password);
      if (validAsPrimary) {
        return NextResponse.json({
          impersonatedByPrimary: true,
          user: clientUserPayload(user),
        });
      }
    }
  }

  if (!valid) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  if (user.role === "client") {
    UserModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).catch(() => {});
    return NextResponse.json({ user: clientUserPayload(user) });
  }

  const challenge = await createChallenge(email.toLowerCase(), "login");

  try {
    // "login", not "verify". The mailer has had a Login Verification template all along
    // (mailer.ts), and passing the wrong type sent people signing in an email headed
    // "Verify Your Email" telling them to complete a registration they finished long ago.
    await sendOtpEmail(email.toLowerCase(), challenge.otp, "login", magicLinkUrl(challenge.token));
  } catch {
    return NextResponse.json({ error: "Failed to send verification email" }, { status: 500 });
  }

  return NextResponse.json({ needsLoginOtp: true, message: "OTP sent to your email" });
}
