import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import OtpModel from "@/lib/models/otp";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { sendOtpEmail } from "@/lib/mailer";
import { ensureCompanyFor, domainFromEmail, isCompanyDomain, tabsForEnterpriseRole, ensureSdrProject, asEnterpriseRole, type EnterpriseRole } from "@/lib/enterprise";

export const maxDuration = 30;

// Enterprise sign-up.
//
// Kept separate from /api/auth/register on purpose: that route is hard-limited to
// @thyleads.com because it provisions AGENCY staff, and loosening it would let anyone
// register into the agency's own workspace. A company signing up here creates its own
// tenant instead, so the domain restriction is exactly inverted — any company domain is
// welcome, and only free mailbox providers are turned away.

export async function POST(req: NextRequest) {
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const companyName = String(body.companyName || "").trim();

  if (!name || !email || !password || !companyName) {
    return NextResponse.json({ error: "Name, work email, company and password are all required" }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "That email address doesn't look right" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }
  // The company IS the domain here — it is how colleagues are grouped and how the logo
  // is found, so a personal mailbox cannot identify one.
  if (!isCompanyDomain(email)) {
    return NextResponse.json({
      error: "Please sign up with your work email — a company domain is needed to set up your workspace",
    }, { status: 400 });
  }
  if (await DeletedSeedEmail.exists({ email })) {
    return NextResponse.json({ error: "This account has been removed. Contact your administrator." }, { status: 403 });
  }

  const existing = await UserModel.findOne({ email });
  if (existing && existing.verified) {
    return NextResponse.json({ error: "An account with this email already exists — sign in instead" }, { status: 400 });
  }

  const { company, created } = await ensureCompanyFor({ email, companyName, createdBy: email });
  const hashed = await bcrypt.hash(password, 10);

  // The first person from a domain runs the workspace; anyone joining an existing one is
  // an SDR until the head promotes them.
  //
  // Unless somebody already decided what they are. A person holding an unused invite was
  // put in this workspace deliberately — as an AE on a named region, say — and if they
  // sign up at that same address instead of following the link, the standing they were
  // given must survive it. Overwriting it here silently demoted an AE to an SDR and cost
  // them the region that decides which meetings they can even see.
  const invited = !!existing && !!String(existing.inviteToken || "").trim() && !!String(existing.companyId || "").trim();
  const entRole: EnterpriseRole = invited
    ? asEnterpriseRole(existing!.entRole)
    : (created ? "ent_admin" : "sdr");

  if (existing) {
    existing.name = name;
    existing.password = hashed;
    existing.accountType = "enterprise";
    if (!invited) existing.companyId = company.companyId;
    existing.entRole = entRole;
    existing.accessTabs = tabsForEnterpriseRole(entRole);
    existing.role = "pod";
    existing.status = "approved";
    // The invitation has been taken up. Leaving the token live would keep a working
    // second key to this account lying in an old email.
    existing.inviteToken = "";
    await existing.save();
  } else {
    await UserModel.create({
      name,
      email,
      password: hashed,
      // Enterprise permissions come from entRole; the agency role is left at its default
      // so no agency-side grant is ever implied by signing up here.
      role: "pod",
      accountType: "enterprise",
      companyId: company.companyId,
      entRole,
      accessTabs: tabsForEnterpriseRole(entRole),
      verified: false,
      status: "approved",
      approverId: "",
    });
  }

  // Only an SDR gets an SDR row. The head runs the team rather than carrying a territory
  // in it, and giving them one listed them among their own reports.
  if (entRole === "sdr") {
    await ensureSdrProject({ companyId: company.companyId, email, name }).catch(() => undefined);
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  await OtpModel.deleteMany({ email, type: "verify" });
  await OtpModel.create({ email, otp, type: "verify", expiresAt: new Date(Date.now() + 10 * 60 * 1000) });

  try {
    await sendOtpEmail(email, otp, "verify");
  } catch {
    return NextResponse.json({ error: "Couldn't send the verification email. Check SMTP settings." }, { status: 500 });
  }

  return NextResponse.json({
    message: "OTP sent to your email",
    company: { name: company.name, domain: company.domain || domainFromEmail(email), logoUrl: company.logoUrl || "" },
    joinedExisting: !created,
  });
}
