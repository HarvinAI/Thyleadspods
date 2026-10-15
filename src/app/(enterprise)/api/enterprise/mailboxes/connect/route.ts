import { NextRequest, NextResponse } from "next/server";
import { seal } from "@/lib/mail-relay/secrets";
import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { mailboxFilterFor } from "@/lib/enterprise/enterprise-mailboxes";
import { saveEmailAccountToSmartlead } from "@/lib/smartlead";
import { presetForEmail } from "@/lib/mail-provider-presets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = await enterpriseActor(String(body.actor || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (actor.entRole !== "sdr" && actor.entRole !== "ent_admin") {
    return NextResponse.json({ error: "Only an SDR or the head of sales can connect a sending address" }, { status: 403 });
  }

  const id = String(body.id || "").trim();
  const password = String(body.password || "");
  if (!id) return NextResponse.json({ error: "Which address?" }, { status: 400 });
  if (!password) return NextResponse.json({ error: "The mailbox password is required — the platform has to sign in to send" }, { status: 400 });

  await connectDB();
  const filter = mailboxFilterFor(actor);
  if (!filter) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const box = await EnterpriseMailbox.findOne({ _id: id, ...filter }).lean<{
    fromEmail?: string; fromName?: string; verifiedAt?: Date | null;
  } | null>();
  if (!box) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!box.verifiedAt) {
    return NextResponse.json({ error: "Confirm the code sent to that address first" }, { status: 409 });
  }

  const fromEmail = String(box.fromEmail || "");
  const preset = presetForEmail(fromEmail);
  const smtpHost = String(body.smtpHost || preset.smtpHost || "").trim();
  const imapHost = String(body.imapHost || preset.imapHost || "").trim();
  const smtpPort = Number(body.smtpPort || preset.smtpPort);
  const imapPort = Number(body.imapPort || preset.imapPort);
  if (!smtpHost || !imapHost) {
    return NextResponse.json({ error: "We don't know this provider's servers — fill in the SMTP and IMAP host" }, { status: 400 });
  }

  try {
    const { id: platformId, raw } = await saveEmailAccountToSmartlead({
      fromName: String(body.fromName || box.fromName || fromEmail),
      fromEmail,
      username: String(body.username || fromEmail),
      password,
      smtpHost,
      smtpPort,
      smtpPortType: (String(body.smtpPortType || preset.smtpPortType) === "SSL" ? "SSL" : "TLS"),
      imapHost,
      imapPort,
      maxEmailPerDay: Number(body.maxEmailPerDay) || undefined,
    });

    if (!platformId) {
      const note = typeof raw === "object" && raw ? String((raw as { message?: unknown }).message ?? "") : "";
      const msg = note || "The platform accepted the request but returned no account id.";
      await EnterpriseMailbox.updateOne({ _id: id }, { $set: { platformError: msg } });
      return NextResponse.json({ error: msg }, { status: 502 });
    }

    await EnterpriseMailbox.updateOne({ _id: id }, {
      $set: {
        platformAccountId: platformId,
        platformConnectedAt: new Date(),
        platformError: "",
        smtpHost, smtpPort, imapHost, imapPort,
        smtpUser: String(body.username || fromEmail),
        smtpPortType: String(body.smtpPortType || preset.smtpPortType) === "SSL" ? "SSL" : "TLS",
        smtpPassSealed: seal(password),
      },
    });
    return NextResponse.json({ ok: true, connected: true, platformAccountId: platformId });
  } catch (e) {
    const msg = readablePlatformError(e instanceof Error ? e.message : "");
    await EnterpriseMailbox.updateOne({ _id: id }, { $set: { platformError: msg.slice(0, 300) } });
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

function readablePlatformError(raw: string): string {
  const inner = (() => {
    const brace = raw.indexOf("{");
    if (brace === -1) return null;
    try { return JSON.parse(raw.slice(brace)) as Record<string, unknown>; } catch { return null; }
  })();
  const detail = String(inner?.error ?? "") || String(inner?.message ?? "") || raw;

  if (/535|Invalid login|Username and Password not accepted|AUTHENTICATIONFAILED/i.test(detail)) {
    return "The mailbox refused that password. If this is Google or Microsoft with two-step sign-in, it needs an App Password rather than the account password.";
  }
  if (/SMTP Connection failure|ECONNREFUSED|ETIMEDOUT|getaddrinfo/i.test(detail)) {
    return `Couldn't reach the mail server. Check the SMTP and IMAP host. (${detail.slice(0, 120)})`;
  }
  if (/IMAP/i.test(detail)) {
    return `The mailbox sends but replies can't be read back — check the IMAP host and port. (${detail.slice(0, 120)})`;
  }
  return detail.slice(0, 220) || "Could not connect that mailbox";
}

export async function GET(req: NextRequest) {
  const actor = await enterpriseActor((req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const email = (req.nextUrl.searchParams.get("email") || "").trim();
  return NextResponse.json({ ok: true, preset: presetForEmail(email) });
}
