import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { enterpriseActor } from "@/lib/enterprise";
import { listMailboxes, ensurePrimaryMailbox, mailboxFilterFor } from "@/lib/enterprise-mailboxes";
import { createChallenge, consumeByCode } from "@/lib/login-challenge";
import { sendOtpEmail } from "@/lib/mailer";
import { readyProviders } from "@/lib/mail-relay/providers";
import { relayConfigured } from "@/lib/mail-relay/config";

export const dynamic = "force-dynamic";

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** The sending addresses this person may see — their own, or the company's if they run it. */
export async function GET(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const actor = await enterpriseActor(actorEmail);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Their own login is a sender they already proved they control.
  await ensurePrimaryMailbox(actor);
  const { rows } = await listMailboxes(actorEmail);
  return NextResponse.json({
    ok: true,
    mailboxes: rows,
    canAdd: actor.entRole === "sdr" || actor.entRole === "ent_admin",
    // The head sees everyone's, so the list needs to say whose each one is.
    showsOwner: actor.entRole === "ent_admin",
    /**
     * Which ways of connecting this deployment can actually complete.
     *
     * Sent rather than assumed by the screen, because signing in with a provider needs an
     * app registration AND somewhere to route the mail, and either can be missing. A
     * button that starts a real consent and then cannot finish is worse than no button:
     * the permission is granted, the mailbox still does not work.
     */
    signIn: relayConfigured() ? readyProviders() : [],
  });
}

/**
 * Attach an address, or finish attaching one.
 *
 * Two steps on purpose. Anyone can type an address; only the person who can read its mail
 * can finish, so the code is what turns a typed string into a sender. Until then the row
 * exists as pending and is never offered as something to send from.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = await enterpriseActor(String(body.actor || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (actor.entRole !== "sdr" && actor.entRole !== "ent_admin") {
    return NextResponse.json({ error: "Only an SDR or the head of sales can add a sending address" }, { status: 403 });
  }

  const fromEmail = String(body.fromEmail || "").toLowerCase().trim();
  if (!isEmail(fromEmail)) return NextResponse.json({ error: "That doesn't look like a valid email address" }, { status: 400 });

  await connectDB();

  // ── step 2: finish, with the code that was sent to the address ──────────────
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
    // A code proves control of the address; it does not transfer ownership of a row
    // somebody else in the company created.
    if (actor.entRole !== "ent_admin" && (own.ownerEmail || "") !== actor.email.toLowerCase()) {
      return NextResponse.json({ error: "That address belongs to someone else on the team" }, { status: 403 });
    }
    await EnterpriseMailbox.updateOne({ companyId: actor.companyId, fromEmail }, { $set: { verifiedAt: new Date() } });
    return NextResponse.json({ ok: true, verified: true });
  }

  // ── step 1: claim the address and send it a code ────────────────────────────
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
    // No sign-in link on this one: the code proves control of the ADDRESS, and a link that
    // signed somebody in would be answering a different question entirely.
    await sendOtpEmail(fromEmail, challenge.otp, "verify");
  } catch {
    return NextResponse.json({ error: "Could not send the verification code to that address" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, sent: true, expiresAt: challenge.expiresAt.toISOString() });
}

/** Detach an address. An SDR may drop their own; the head may drop any in the company. */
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
