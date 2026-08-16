import OnboardingEmailEvent from "@/lib/models/onboarding/email-event";
import { isSmtpConfigured, sendHtmlEmail, MAIL_FROM_ADDRESS } from "@/lib/mailer";

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  bodyHtml: string;
  template?: string;
  payload?: Record<string, unknown>;
  clientId?: string;
  triggeredBy?: string;
}

export interface SendEmailResult {
  ok: boolean;
  provider: "smtp" | "resend" | "mock";
  providerId?: string;
  error?: string;
  eventId: string;
}

const FROM = process.env.ONBOARDING_EMAIL_FROM || MAIL_FROM_ADDRESS;

// Email sender for the onboarding flow. Tries:
//   1. SMTP / nodemailer (SMTP_USER + SMTP_PASS set) — primary path so the
//      client actually receives it in their real inbox.
//   2. Resend (RESEND_API_KEY set) — fallback if SMTP is not configured.
//   3. Mock — logs to console + writes an EmailEvent row so the flow is
//      still testable in dev without any provider configured.
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const to = Array.isArray(input.to) ? input.to : [input.to];
  const smtpReady = isSmtpConfigured();
  const resendKey = process.env.RESEND_API_KEY;
  const provider: "smtp" | "resend" | "mock" = smtpReady ? "smtp" : resendKey ? "resend" : "mock";

  const event = await OnboardingEmailEvent.create({
    to,
    from: FROM,
    subject: input.subject,
    template: input.template || "",
    payload: input.payload || {},
    bodyHtml: input.bodyHtml,
    provider,
    status: "queued",
    clientId: input.clientId || "",
    triggeredBy: input.triggeredBy || "",
  });
  const eventId = String(event._id);

  if (provider === "smtp") {
    const result = await sendHtmlEmail({
      to,
      subject: input.subject,
      html: input.bodyHtml,
    });
    if (!result.ok) {
      await OnboardingEmailEvent.findByIdAndUpdate(eventId, { status: "failed", error: result.error || "smtp send failed" });
      return { ok: false, provider: "smtp", error: result.error, eventId };
    }
    await OnboardingEmailEvent.findByIdAndUpdate(eventId, {
      status: "sent",
      sentAt: new Date(),
      providerId: result.providerId || "",
    });
    return { ok: true, provider: "smtp", providerId: result.providerId, eventId };
  }

  if (provider === "mock") {
    await OnboardingEmailEvent.findByIdAndUpdate(eventId, {
      status: "sent",
      sentAt: new Date(),
      providerId: `mock-${eventId}`,
    });
    if (process.env.NODE_ENV !== "production") {
      console.log(`[onboarding email:mock] to=${to.join(",")} subject="${input.subject}" eventId=${eventId}`);
    }
    return { ok: true, provider: "mock", providerId: `mock-${eventId}`, eventId };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${resendKey}` },
      body: JSON.stringify({ from: FROM, to, subject: input.subject, html: input.bodyHtml }),
    });
    if (!res.ok) {
      const errText = await res.text();
      await OnboardingEmailEvent.findByIdAndUpdate(eventId, { status: "failed", error: errText });
      return { ok: false, provider: "resend", error: errText, eventId };
    }
    const data = (await res.json()) as { id?: string };
    await OnboardingEmailEvent.findByIdAndUpdate(eventId, {
      status: "sent",
      sentAt: new Date(),
      providerId: data.id || "",
    });
    return { ok: true, provider: "resend", providerId: data.id, eventId };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "unknown error";
    await OnboardingEmailEvent.findByIdAndUpdate(eventId, { status: "failed", error: message });
    return { ok: false, provider: "resend", error: message, eventId };
  }
}
