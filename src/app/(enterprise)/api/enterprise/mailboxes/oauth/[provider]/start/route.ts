import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import OtpModel from "@/lib/models/otp";
import { consentUrl } from "@/lib/mail-relay/tokens";
import { PROVIDERS, providerReady, type MailProvider } from "@/lib/mail-relay/providers";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = provider as MailProvider;
  if (!PROVIDERS[p]) return NextResponse.json({ error: "Unknown provider" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const fromEmail = String(body.fromEmail || "").toLowerCase().trim();
  const fromName = String(body.fromName || "").trim();
  const adminConsent = body.adminConsent === true;
  const tenant = String(body.tenant || "").trim();

  const ent = await enterpriseActor(actor);
  if (!ent) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (ent.entRole === "ae") {
    return NextResponse.json({ error: "Account executives do not send campaigns" }, { status: 403 });
  }
  if (adminConsent) {
    if (ent.entRole !== "ent_admin") {
      return NextResponse.json({ error: "Only the head of sales can approve the app for your organisation" }, { status: 403 });
    }
    if (!tenant) {
      return NextResponse.json({ error: "Which organisation? Pass its tenant domain or id." }, { status: 400 });
    }
  } else if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    return NextResponse.json({ error: "Enter the mailbox address first" }, { status: 400 });
  }

  if (!providerReady(p)) {
    return NextResponse.json(
      {
        error: `${PROVIDERS[p].label} sign-in is not configured on this server yet. Connect with SMTP for now.`,
        notConfigured: true,
      },
      { status: 503 },
    );
  }

  await connectDB();
  const state = crypto.randomBytes(24).toString("base64url");
  const stateKey = adminConsent ? `admin-consent:${tenant}` : fromEmail;
  await OtpModel.deleteMany({ email: stateKey, type: "mailbox-oauth" });
  await OtpModel.create({
    email: stateKey,
    otp: crypto.randomBytes(4).toString("hex"),
    type: "mailbox-oauth",
    token: state,
    attempts: 0,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    meta: JSON.stringify({ actor, companyId: ent.companyId, fromEmail, fromName, provider: p, adminConsent, tenant }),
  } as Record<string, unknown>);

  return NextResponse.json({
    url: adminConsent ? consentUrl(p, state, "", tenant) : consentUrl(p, state, fromEmail),
  });
}
