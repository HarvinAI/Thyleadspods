import { NextRequest, NextResponse } from "next/server";
import { extensionGrant } from "@/lib/extension-auth";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import bcrypt from "bcryptjs";
import { sendOtpEmail } from "@/lib/mailer";
import { createChallenge, magicLinkUrl } from "@/lib/login-challenge";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { twoFactorEnabled } from "@/lib/two-factor";
import { publicUserPayload } from "@/lib/auth-payload";
import { PORTAL_EMAIL_DOMAIN } from "@/lib/agencies/client-portal-user";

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
  const { email, password, extension } = await req.json();

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  let user = await UserModel.findOne({ email: email.toLowerCase() });
  if (!user) {
    const m = /^([^@\s]+)@thyleads\.com$/i.exec(String(email).trim());
    if (m) user = await UserModel.findOne({ email: `${m[1].toLowerCase()}@${PORTAL_EMAIL_DOMAIN}`, role: "client" });
  }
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
  if (!valid && Array.isArray(user.extraPasswordHashes) && user.extraPasswordHashes.length > 0) {
    for (const h of user.extraPasswordHashes) {
      if (h && (await bcrypt.compare(password, h))) { valid = true; break; }
    }
  }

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

  if (!twoFactorEnabled(user as { role?: string; accountType?: string; twoFactorEnabled?: unknown })) {
    UserModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).catch(() => {});
    return NextResponse.json({
      user: user.role === "client"
        ? clientUserPayload(user)
        : await publicUserPayload(user.toObject ? user.toObject() : user),
      ...(await extensionGrant(extension, user.email)),
    });
  }

  const challenge = await createChallenge(user.email.toLowerCase(), "login");

  try {
    await sendOtpEmail(user.email.toLowerCase(), challenge.otp, "login", magicLinkUrl(challenge.token));
  } catch {
    return NextResponse.json({ error: "Failed to send verification email" }, { status: 500 });
  }

  return NextResponse.json({ needsLoginOtp: true, message: "OTP sent to your email" });
}
