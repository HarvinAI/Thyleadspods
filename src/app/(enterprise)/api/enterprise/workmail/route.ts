import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import OtpModel from "@/lib/models/otp";
import { aeMailbox, archiveThread, listInbox, readThread, sendMail, trashThread } from "@/lib/enterprise/ae-mail";
import { enableSmtpSending, sendSmtp, smtpMailbox, workIdentity } from "@/lib/enterprise/work-mail";
import { consentUrl } from "@/lib/mail-relay/tokens";
import { providerReady, type MailProvider } from "@/lib/mail-relay/providers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await workIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not part of an enterprise workspace" }, { status: 403 });
  const providers = (["google", "microsoft"] as MailProvider[]).filter(providerReady);
  const box = await aeMailbox(me.companyId, me.email);
  if (!box || box.provider !== "google") {
    const smtp = await smtpMailbox(me.companyId, me.email);
    if (smtp) {
      return NextResponse.json({
        connected: true, supported: false, mode: "smtp", canSend: !!smtp.sealed, needsPassword: !smtp.sealed,
        mailbox: { email: smtp.email, provider: "smtp" }, providers, items: [],
      });
    }
    if (box) return NextResponse.json({ connected: true, supported: false, mode: "outlook", canSend: false, mailbox: { email: box.email, provider: box.provider }, providers, items: [] });
    return NextResponse.json({ connected: false, providers, suggested: me.email });
  }
  try {
    const thread = clean(sp.get("thread"), 100);
    if (thread) {
      const t = await readThread(box, thread);
      return NextResponse.json({ connected: true, supported: true, canSend: true, mailbox: { email: box.email, provider: box.provider }, thread: { id: thread, ...t } });
    }
    const list = await listInbox(box, { q: clean(sp.get("q"), 200), folder: clean(sp.get("folder"), 20), pageToken: clean(sp.get("page"), 200) });
    return NextResponse.json({ connected: true, supported: true, canSend: true, mailbox: { email: box.email, provider: box.provider }, ...list });
  } catch (e) {
    return NextResponse.json({ connected: true, supported: true, canSend: true, mailbox: { email: box.email, provider: box.provider }, items: [], error: e instanceof Error ? e.message : "Couldn't reach your mailbox" }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await workIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not part of an enterprise workspace" }, { status: 403 });
  const action = clean(b.action, 20);
  if (me.viaImpersonation && action === "connect") return NextResponse.json({ error: "You're viewing this workspace. Only the person can connect their own work email." }, { status: 403 });

  if (action === "connect") {
    const p = clean(b.provider, 20) as MailProvider;
    if (p !== "google" && p !== "microsoft") return NextResponse.json({ error: "Pick Google or Microsoft" }, { status: 400 });
    if (!providerReady(p)) return NextResponse.json({ error: `${p === "google" ? "Google" : "Microsoft"} sign-in isn't configured on this server yet.` }, { status: 503 });
    const fromEmail = clean(b.email, 200).toLowerCase() || me.email;
    if (!isEmail(fromEmail)) return NextResponse.json({ error: "Enter your work email address" }, { status: 400 });
    await connectDB();
    const state = crypto.randomBytes(24).toString("base64url");
    await OtpModel.deleteMany({ email: fromEmail, type: "mailbox-oauth" });
    await OtpModel.create({
      email: fromEmail, otp: crypto.randomBytes(4).toString("hex"), type: "mailbox-oauth", token: state, attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      meta: JSON.stringify({ actor: me.actor, owner: me.email, companyId: me.companyId, fromEmail, fromName: me.name, provider: p, inboxOnly: true, returnTo: me.role === "ae" ? "/ae/inbox" : "/inbox" }),
    } as Record<string, unknown>);
    return NextResponse.json({ url: consentUrl(p, state, fromEmail) });
  }

  if (me.viaImpersonation && action !== "enable-smtp") return NextResponse.json({ error: "You're viewing this workspace as someone else — sending is turned off" }, { status: 403 });

  if (action === "enable-smtp") {
    const smtp = await smtpMailbox(me.companyId, me.email);
    if (!smtp) return NextResponse.json({ error: "No SMTP mailbox is connected for you" }, { status: 400 });
    const password = String(b.password || "");
    if (!password) return NextResponse.json({ error: "Enter the mailbox's app password" }, { status: 400 });
    try {
      await enableSmtpSending(smtp, password);
      return NextResponse.json({ ok: true });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't turn on sending" }, { status: 400 });
    }
  }

  const box = await aeMailbox(me.companyId, me.email);
  const google = box && box.provider === "google" ? box : null;

  if (action === "send") {
    const to = clean(b.to, 600);
    const subject = clean(b.subject, 300) || "(no subject)";
    const html = String(b.html || "").slice(0, 200_000);
    if (!to.split(",").map((s) => s.trim()).filter(Boolean).every(isEmail)) return NextResponse.json({ error: "Check the To address" }, { status: 400 });
    if (!html.replace(/<[^>]+>/g, "").trim()) return NextResponse.json({ error: "Write a message first" }, { status: 400 });
    try {
      if (google) {
        const sent = await sendMail(google, {
          to, cc: clean(b.cc, 600), subject, html,
          threadId: clean(b.threadId, 100) || undefined, inReplyTo: clean(b.inReplyTo, 400) || undefined, references: clean(b.references, 2000) || undefined,
        });
        return NextResponse.json({ ok: true, ...sent });
      }
      const smtp = await smtpMailbox(me.companyId, me.email);
      if (!smtp) return NextResponse.json({ error: "Connect your mailbox first" }, { status: 400 });
      if (!smtp.sealed) return NextResponse.json({ error: "Turn on sending for this mailbox first", needsPassword: true }, { status: 400 });
      const sent = await sendSmtp(smtp, { to, cc: clean(b.cc, 600), subject, html, inReplyTo: clean(b.inReplyTo, 400), references: clean(b.references, 2000) });
      return NextResponse.json({ ok: true, ...sent });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Your mailbox refused the email" }, { status: 502 });
    }
  }

  if (!google) return NextResponse.json({ error: "This needs a Google-connected mailbox" }, { status: 400 });
  const id = clean(b.thread, 100);
  if (!id) return NextResponse.json({ error: "Pick an email first" }, { status: 400 });
  try {
    if (action === "trash") { await trashThread(google, id); return NextResponse.json({ ok: true }); }
    if (action === "archive") { await archiveThread(google, id); return NextResponse.json({ ok: true }); }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Your mailbox refused the request" }, { status: 502 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
