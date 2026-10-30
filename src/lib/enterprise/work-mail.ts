import nodemailer from "nodemailer";
import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { open, seal } from "@/lib/mail-relay/secrets";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { presetForEmail } from "@/lib/mail-provider-presets";

export type WorkIdentity = { actor: string; email: string; name: string; companyId: string; role: "ae" | "sdr" | "head"; viaImpersonation: boolean };

export async function workIdentity(actor: string): Promise<WorkIdentity | null> {
  const ae = await aeIdentity(actor);
  if (ae) return { actor: ae.actor, email: ae.email, name: ae.name, companyId: ae.companyId, role: "ae", viaImpersonation: ae.viaImpersonation };
  const sdr = await sdrIdentity(actor);
  if (sdr) return { actor: sdr.actor, email: sdr.email, name: sdr.name, companyId: sdr.companyId, role: "sdr", viaImpersonation: sdr.viaImpersonation };
  const head = await enterpriseActor(actor);
  if (head && head.entRole === "ent_admin") {
    if (head.impersonating) {
      await connectDB();
      const UserModel = (await import("@/lib/models/user")).default;
      const real = await UserModel.findOne({ companyId: head.companyId, accountType: "enterprise", entRole: "ent_admin", ...(head.viewedEmail ? { email: head.viewedEmail } : {}) }).select("email name").lean<{ email?: string; name?: string } | null>();
      if (!real?.email) return null;
      return { actor: String(actor).toLowerCase(), email: real.email.toLowerCase(), name: real.name || real.email, companyId: head.companyId, role: "head", viaImpersonation: true };
    }
    return { actor: String(actor).toLowerCase(), email: head.email.toLowerCase(), name: head.name || head.email, companyId: head.companyId, role: "head", viaImpersonation: false };
  }
  return null;
}

export type SmtpBox = { id: string; email: string; name: string; host: string; port: number; secure: boolean; user: string; sealed: string };

export async function smtpMailbox(companyId: string, ownerEmail: string): Promise<SmtpBox | null> {
  await connectDB();
  const m = await EnterpriseMailbox.findOne({ companyId, ownerEmail: ownerEmail.toLowerCase(), authType: "smtp" })
    .sort({ isPrimary: -1, createdAt: 1 })
    .lean<{ _id: unknown; fromEmail?: string; fromName?: string; smtpHost?: string; smtpPort?: number; smtpPortType?: string; smtpUser?: string; smtpPassSealed?: string } | null>();
  if (!m?.fromEmail) return null;
  const preset = presetForEmail(m.fromEmail);
  const port = Number(m.smtpPort || preset.smtpPort) || 587;
  return {
    id: String(m._id), email: m.fromEmail, name: m.fromName || "",
    host: m.smtpHost || preset.smtpHost || "", port,
    secure: (m.smtpPortType || preset.smtpPortType) === "SSL" || port === 465,
    user: m.smtpUser || m.fromEmail, sealed: m.smtpPassSealed || "",
  };
}

function transport(box: SmtpBox, pass: string) {
  return nodemailer.createTransport({ host: box.host, port: box.port, secure: box.secure, auth: { user: box.user, pass }, connectionTimeout: 15_000, greetingTimeout: 10_000 });
}

export async function enableSmtpSending(box: SmtpBox, password: string): Promise<void> {
  if (!box.host) throw new Error("This mailbox has no SMTP server on record. Reconnect it from Mailboxes.");
  try {
    await transport(box, password).verify();
  } catch {
    throw new Error("The mailbox refused that password. For Gmail or Outlook with two-step sign-in, use an App Password.");
  }
  await EnterpriseMailbox.updateOne({ _id: box.id }, { $set: { smtpPassSealed: seal(password) } });
}

export async function sendSmtp(box: SmtpBox, input: { to: string; cc?: string; subject: string; html: string; inReplyTo?: string; references?: string }): Promise<{ id: string }> {
  if (!box.sealed) throw new Error("Turn on sending for this mailbox first.");
  const info = await transport(box, open(box.sealed)).sendMail({
    from: box.name ? { name: box.name, address: box.email } : box.email,
    to: input.to, cc: input.cc || undefined, subject: input.subject, html: input.html,
    inReplyTo: input.inReplyTo || undefined, references: input.references || undefined,
  });
  return { id: String(info.messageId || "") };
}
