import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import OtpModel from "@/lib/models/otp";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { sendOtpEmail } from "@/lib/mailer";
import { notifySignup } from "@/lib/slack";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { normalizeDomain } from "@/lib/accounts-domain";
import { cleanGstin, isGstin, stateFromGstin } from "@/lib/billing/gstin";
import { seedBillingProfile } from "@/lib/billing/billing";
import { companyById, ensureCompanyFor, domainFromEmail, isCompanyDomain, tabsForEnterpriseRole, ensureSdrProject, asEnterpriseRole, type EnterpriseRole } from "@/lib/enterprise/enterprise";

export const maxDuration = 30;


export async function POST(req: NextRequest) {
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const companyName = String(body.companyName || "").trim();
  const website = normalizeDomain(String(body.website || ""));
  const market = body.market === "international" ? "international" : "domestic";
  const typedGstin = market === "domestic" ? cleanGstin(String(body.gstin || "")) : "";
  const gstin = isGstin(typedGstin) ? typedGstin : "";
  const country = market === "domestic" ? "India" : String(body.country || "").trim().slice(0, 80);

  if (!name || !email || !password || !companyName || !website) {
    return NextResponse.json({ error: "Name, work email, company, company website and password are all required" }, { status: 400 });
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(website)) {
    return NextResponse.json({ error: "Please enter your company website, like abc.com" }, { status: 400 });
  }
  if (body.agreed !== true) {
    return NextResponse.json({ error: "Please agree to the Terms of Use and Privacy Policy to continue" }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "That email address doesn't look right" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }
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

  const invited = !!existing && !!String(existing.inviteToken || "").trim() && !!String(existing.companyId || "").trim();
  if (!invited) {
    if (market === "international" && (!country || /^india$/i.test(country))) {
      return NextResponse.json({ error: country ? "For a company in India, choose the India sign-up" : "Please enter your country" }, { status: 400 });
    }
  }
  const prior = existing?.companyId ? await companyById(String(existing.companyId)) : null;
  const company = (prior && (invited || prior.ownerEmail === email) ? prior : null)
    || (await ensureCompanyFor({ email, companyName, domain: website, createdBy: email })).company;
  const hashed = await bcrypt.hash(password, 10);

  const invitedRole = invited ? asEnterpriseRole(existing!.entRole) : "ent_admin";
  const entRole: EnterpriseRole = DATA_BUILDING_ONLY && invitedRole === "ae" ? "ent_admin" : invitedRole;

  if (existing) {
    existing.name = name;
    existing.password = hashed;
    existing.accountType = "enterprise";
    if (!invited) existing.companyId = company.companyId;
    existing.entRole = entRole;
    existing.accessTabs = tabsForEnterpriseRole(entRole);
    existing.role = "pod";
    existing.status = "approved";
    existing.inviteToken = "";
    existing.termsAcceptedAt = new Date();
    await existing.save();
  } else {
    await UserModel.create({
      name,
      email,
      password: hashed,
      role: "pod",
      accountType: "enterprise",
      companyId: company.companyId,
      entRole,
      accessTabs: tabsForEnterpriseRole(entRole),
      verified: false,
      status: "approved",
      approverId: "",
      termsAcceptedAt: new Date(),
    });
  }

  if (!invited) {
    await seedBillingProfile(company.companyId, { name, company: companyName, email, gstin, country, state: gstin ? stateFromGstin(gstin) : "" }).catch(() => undefined);
  }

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

  if (!existing?.signupAlertAt) {
    void notifySignup({ name, email, companyName, website, market, country, gstin, role: entRole === "ent_admin" ? "Admin" : entRole === "sdr" ? "SDR" : entRole === "ae" ? "AE" : entRole, joinedExisting: invited, workspace: company.name || "" })
      .then((ok) => ok ? UserModel.updateOne({ email }, { $set: { signupAlertAt: new Date() } }) : null)
      .catch(() => undefined);
  }

  return NextResponse.json({
    message: "OTP sent to your email",
    company: { name: company.name, domain: company.domain || domainFromEmail(email), logoUrl: company.logoUrl || "" },
    joinedExisting: invited,
  });
}
