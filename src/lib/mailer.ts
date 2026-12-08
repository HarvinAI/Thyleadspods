import nodemailer from "nodemailer";

const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export const MAIL_FROM_NAME = process.env.MAIL_FROM_NAME || "Harvin";
export const MAIL_FROM_ADDRESS =
  process.env.MAIL_FROM_ADDRESS || process.env.SMTP_USER || "admin@harvin.ai";

export function defaultFrom(): string {
  return `"${MAIL_FROM_NAME}" <${MAIL_FROM_ADDRESS}>`;
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendHtmlEmail(args: {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  replyTo?: string;
}): Promise<{ ok: boolean; providerId?: string; error?: string }> {
  if (!isSmtpConfigured()) {
    return { ok: false, error: "SMTP not configured (missing SMTP_USER / SMTP_PASS)" };
  }
  const to = Array.isArray(args.to) ? args.to.join(", ") : args.to;
  const from = args.from || defaultFrom();
  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject: args.subject,
      html: args.html,
      replyTo: args.replyTo,
    });
    return { ok: true, providerId: info.messageId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "send failed" };
  }
}

export async function sendOtpEmail(to: string, otp: string, type: "verify" | "reset" | "login", magicLink = "") {
  const subjects: Record<string, string> = {
    verify: `${MAIL_FROM_NAME} — Verify Your Email`,
    reset: `${MAIL_FROM_NAME} — Reset Your Password`,
    login: `${MAIL_FROM_NAME} — Login Verification Code`,
  };
  const headings: Record<string, string> = {
    verify: "Verify Your Email",
    reset: "Reset Your Password",
    login: "Login Verification",
  };
  const descriptions: Record<string, string> = {
    verify: "Enter this code to complete your registration",
    reset: "Enter this code to reset your password",
    login: magicLink ? "Sign in with one click, or enter the code below" : "Enter this code to verify your login",
  };
  const subject = subjects[type];

  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #F8F8F7; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="color: #8B2E3A; font-size: 24px; margin: 0;">${MAIL_FROM_NAME}</h1>
      </div>
      <div style="background: white; border-radius: 12px; padding: 32px; text-align: center;">
        <h2 style="color: #0f172a; font-size: 20px; margin: 0 0 8px;">
          ${headings[type]}
        </h2>
        <p style="color: #64748b; font-size: 14px; margin: 0 0 24px;">
          ${descriptions[type]}
        </p>
        ${magicLink ? `
        <a href="${magicLink}" style="display: inline-block; background: #8B2E3A; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 600; padding: 13px 30px; border-radius: 10px;">
          Sign in
        </a>
        <p style="color: #94a3b8; font-size: 12px; margin: 18px 0 0;">
          Signing in on a different device? Use this code instead:
        </p>
        ` : ""}
        <div style="background: #f1f5f9; border-radius: 12px; padding: 20px; margin: ${magicLink ? "12px auto 0" : "0 auto"}; display: inline-block;">
          <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #8B2E3A; font-family: monospace;">${otp}</span>
        </div>
        <p style="color: #94a3b8; font-size: 12px; margin: 24px 0 0;">
          ${magicLink ? "The link and the code are the same sign-in — using either one retires the other. They expire" : "This code expires"} in 10 minutes. Do not share ${magicLink ? "them" : "it"} with anyone.
        </p>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: defaultFrom(),
    to,
    subject,
    html,
  });
}

export interface SendMailInput {
  to: string | string[];
  subject: string;
  html: string;
  fromName?: string;
}

export interface SendMailResult {
  ok: boolean;
  provider: "nodemailer" | "mock";
  messageId?: string;
  error?: string;
}

export function isMailerLive(): boolean {
  return !!(process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  if (!isSmtpConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      const recipients = Array.isArray(input.to) ? input.to.join(", ") : input.to;
      console.log(`[mailer:mock] to=${recipients} subject="${input.subject}" (SMTP_USER/SMTP_PASS not set)`);
    }
    return { ok: true, provider: "mock", messageId: `mock-${Date.now()}` };
  }
  try {
    const info = await transporter.sendMail({
      from: input.fromName ? `"${input.fromName}" <${MAIL_FROM_ADDRESS}>` : defaultFrom(),
      to: input.to,
      subject: input.subject,
      html: input.html,
    });
    return { ok: true, provider: "nodemailer", messageId: info.messageId };
  } catch (err) {
    return { ok: false, provider: "nodemailer", error: err instanceof Error ? err.message : "unknown error" };
  }
}
