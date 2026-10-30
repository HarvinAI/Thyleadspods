import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { listMailboxes, ensurePrimaryMailbox, mailboxFilterFor } from "@/lib/enterprise/enterprise-mailboxes";
import { createChallenge, consumeByCode } from "@/lib/login-challenge";
import { sendOtpEmail } from "@/lib/mailer";
import { readyProviders } from "@/lib/mail-relay/providers";
import { relayConfigured } from "@/lib/mail-relay/config";

export const dynamic = "force-dynamic";

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

export async function GET(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const actor = await enterpriseActor(actorEmail);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await ensurePrimaryMailbox(actor);
  const { rows } = await listMailboxes(actorEmail);
  return NextResponse.json({
    ok: true,
    mailboxes: rows,
    canAdd: actor.entRole === "sdr" || actor.entRole === "ent_admin",
    showsOwner: actor.entRole === "ent_admin",
    signIn: relayConfigured() ? readyProviders() : [],
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = await enterpriseActor(String(body.actor || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (actor.entRole !== "sdr" && actor.entRole !== "ent_admin") {
    return NextResponse.json({ error: "Only an SDR or the head of sales can add a sending address" }, { status: 403 });
  }
  if (actor.impersonating) return NextResponse.json({ error: "You're viewing this workspace. Only its members can add their own sending addresses." }, { status: 403 });

  const fromEmail = String(body.fromEmail || "").toLowerCase().trim();
  if (!isEmail(fromEmail)) return NextResponse.json({ error: "That doesn't look like a valid email address" }, { status: 400 });

  await connectDB();

  if (body.code) {
    const spent = await consumeByCode(fromEmail, String(body.code), "mailbox");
    if (!spent.ok) {
      if (spent.reason === "locked") {
        return NextResponse.json({ error: "Too many incorrect codes. Send a new one to try again." }, { status: 429 });
      }
      return NextResponse.json({ error: "That code is not right, or it has expired." }, { status: 400 });
    }
    const own = await EnterpriseMailbox.findOne({ companyId: actor.companyId, fromEmail })
      .lean<{ ownerEmail?: string } | null>();
    if (!own) return NextResponse.json({ error: "Start again — that address is no longer pending." }, { status: 409 });
    if (actor.entRole !== "ent_admin" && (own.ownerEmail || "") !== actor.email.toLowerCase()) {
      return NextResponse.json({ error: "That address belongs to someone else on the team" }, { status: 403 });
    }
    await EnterpriseMailbox.updateOne({ companyId: actor.companyId, fromEmail }, { $set: { verifiedAt: new Date() } });
    return NextResponse.json({ ok: true, verified: true });
  }

  const existing = await EnterpriseMailbox.findOne({ companyId: actor.companyId, fromEmail })
    .lean<{ ownerEmail?: string; verifiedAt?: Date | null } | null>();
  if (existing?.verifiedAt) {
    return NextResponse.json({ error: "That address is already connected" }, { status: 409 });
  }
  if (existing && actor.entRole !== "ent_admin" && (existing.ownerEmail || "") !== actor.email.toLowerCase()) {
    return NextResponse.json({ error: "Someone else on the team is already connecting that address" }, { status: 409 });
  }

  await EnterpriseMailbox.updateOne(
    { companyId: actor.companyId, fromEmail },
    {
      $set: { fromName: String(body.fromName || "").trim() },
      $setOnInsert: {
        companyId: actor.companyId,
        ownerEmail: actor.email.toLowerCase(),
        fromEmail,
        verifiedAt: null,
        isPrimary: false,
        addedBy: actor.email.toLowerCase(),
      },
    },
    { upsert: true },
  );

  const challenge = await createChallenge(fromEmail, "mailbox");
  try {
    await sendOtpEmail(fromEmail, challenge.otp, "verify");
  } catch {
    return NextResponse.json({ error: "Could not send the verification code to that address" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, sent: true, expiresAt: challenge.expiresAt.toISOString() });
}

export async function DELETE(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  const actor = await enterpriseActor(actorEmail);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const filter = mailboxFilterFor(actor);
  if (!filter || !id) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const doc = await EnterpriseMailbox.findOne({ _id: id, ...filter }).lean<{ isPrimary?: boolean } | null>();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doc.isPrimary) {
    return NextResponse.json({ error: "That is the SDR's own login address and can't be removed here." }, { status: 409 });
  }
  await EnterpriseMailbox.deleteOne({ _id: id, ...filter });
  return NextResponse.json({ ok: true });
}
