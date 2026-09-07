import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise";
import OtpModel from "@/lib/models/otp";
import { consentUrl } from "@/lib/mail-relay/tokens";
import { PROVIDERS, providerReady, type MailProvider } from "@/lib/mail-relay/providers";

export const dynamic = "force-dynamic";

/**
 * Begin "connect this mailbox by signing in".
 *
 * The state parameter is the whole defence for the callback: it has to prove that the
 * browser coming back is the one that left, and that the mailbox being attached is the one
 * this SDR asked for. It is stored server-side rather than packed into the URL, so a
 * tampered state cannot describe a different mailbox or a different company.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = provider as MailProvider;
  if (!PROVIDERS[p]) return NextResponse.json({ error: "Unknown provider" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const fromEmail = String(body.fromEmail || "").toLowerCase().trim();
  const fromName = String(body.fromName || "").trim();
  /**
   * Approve the app for a whole tenant instead of attaching one mailbox.
   *
   * Work tenants routinely disable user consent, so the first SDR to try gets "Need admin
   * approval" and stops. An admin runs this once for the tenant and every mailbox in it
   * connects normally afterwards. It is a separate trip on purpose: the person who can
   * approve is usually not the person whose mailbox is being attached, and conflating them
   * is what makes the admin sign in and accidentally connect their OWN mailbox.
   */
  const adminConsent = body.adminConsent === true;
  // Which directory to approve for. The common endpoint cannot grant org-wide consent
  // because it does not know which organisation is being spoken for.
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
  // Reusing the challenge store: same lifetime, same single-use semantics, same cleanup.
  const stateKey = adminConsent ? `admin-consent:${tenant}` : fromEmail;
  await OtpModel.deleteMany({ email: stateKey, type: "mailbox-oauth" });
  // The model is strict:false so the pending consent can carry its context; the cast is
  // only to tell TypeScript what Mongoose already allows.
  await OtpModel.create({
    email: stateKey,
    otp: crypto.randomBytes(4).toString("hex"),
    type: "mailbox-oauth",
    token: state,
    attempts: 0,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    meta: JSON.stringify({ actor, companyId: ent.companyId, fromEmail, fromName, provider: p, adminConsent, tenant }),
  } as Record<string, unknown>);

  // login_hint sends the SDR straight to the right account rather than an account picker
  // that they can, and do, get wrong.
  return NextResponse.json({
    url: adminConsent ? consentUrl(p, state, "", tenant) : consentUrl(p, state, fromEmail),
  });
}
