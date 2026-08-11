import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sendEmail } from "@/lib/onboarding/email";
import { ensureClientPortalUser } from "@/lib/client-portal-user";

function generatePassword(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(12);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function parseEmails(input: unknown): string[] {
  if (!input) return [];
  const raw = Array.isArray(input) ? input.join(",") : String(input);
  return Array.from(new Set(
    raw.split(/[,\n;]/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
  ));
}

function originFromReq(req: NextRequest): string {
  const fromEnv = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").trim().replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { actor?: string; notificationEmails?: string[] | string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin") return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });

  await connectDB();
  const intake = await IntakeV13.findOne({ id }).lean<{ id: string; clientName: string; projectId?: string }>();
  if (!intake) return NextResponse.json({ error: "intake not found" }, { status: 404 });

  let project: { id: string; clientName?: string; clientId?: string } | null = null;
  if (intake.projectId) {
    project = await Project.findOne({ id: intake.projectId }).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }>();
  }

  const recipients = parseEmails(body.notificationEmails);
  if (recipients.length === 0) {
    return NextResponse.json({ error: "At least one notification email is required" }, { status: 400 });
  }

  // Clear any legacy notificationEmails persisted on the project. The send
  // dialog now collects recipients fresh every time — saved values are
  // misleading and we want them gone (e.g. infeedo's pavuluri1999@gmail.com).
  if (intake.projectId) {
    await Project.updateOne({ id: intake.projectId }, { $unset: { notificationEmails: "" } });
  }

  let portalEmail = "";
  let portalPassword = "";
  if (project) {
    await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }).catch(() => null);
    const portalUser = await UserModel.findOne({ projectId: project.id, role: "client" }).select("email password portalPasswordPlain").lean<{ email?: string; password?: string; portalPasswordPlain?: string }>();
    if (portalUser?.email) {
      portalEmail = portalUser.email;
      // Reuse the existing shared password if one was already issued, so a re-send
      // never invalidates credentials already given out; only mint one the first time.
      const existingPlain = (portalUser.portalPasswordPlain || "").trim();
      if (existingPlain) {
        portalPassword = existingPlain;
      } else {
        portalPassword = generatePassword();
        const hashed = await bcrypt.hash(portalPassword, 10);
        const oldHash = (portalUser.password || "").trim();
        await UserModel.updateOne(
          { projectId: project.id, role: "client" },
          {
            $set: { password: hashed, portalPasswordPlain: portalPassword },
            ...(oldHash && oldHash !== hashed ? { $push: { extraPasswordHashes: { $each: [oldHash], $slice: -10 } } } : {}),
          },
        );
      }
    }
  }

  const portalUrl = `${originFromReq(req)}/`;
  const subject = `${intake.clientName} — your onboarding form is ready`;
  const credentialsBlock = portalEmail && portalPassword
    ? `<div style="margin:18px 0;padding:14px 16px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px;font-family:Inter,Arial,sans-serif;">
        <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#475569;">Your portal login</p>
        <p style="margin:0;font-size:13px;color:#0f172a;"><strong>Username:</strong> <span style="font-family:ui-monospace,Consolas,monospace;background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #e2e8f0;">${escapeHtml(portalEmail)}</span></p>
        <p style="margin:6px 0 0 0;font-size:13px;color:#0f172a;"><strong>Password:</strong> <span style="font-family:ui-monospace,Consolas,monospace;background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #e2e8f0;">${escapeHtml(portalPassword)}</span></p>
        <p style="margin:8px 0 0 0;font-size:11px;color:#64748b;">Keep this email safe — these credentials are unique to your team. You can change the password from your portal after logging in.</p>
      </div>`
    : "";
  const bodyHtml = `
    <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:560px;line-height:1.55;">
      <p>Hi team,</p>
      <p>Welcome to <strong>Thyleads</strong>. To kick off your engagement we&rsquo;ve prepared an onboarding form for <strong>${escapeHtml(intake.clientName)}</strong>.</p>
      <p>You&rsquo;ll see the form in your portal dashboard as soon as you log in. It takes about 30 minutes for Section A; Sections B &amp; C can be filled over the next 1-2 weeks.</p>
      ${credentialsBlock}
      <p><a href="${portalUrl}" style="display:inline-block;background:#C94C1E;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open my portal</a></p>
      <p style="font-size:12px;color:#64748b;">Or paste this link: <a href="${portalUrl}">${portalUrl}</a></p>
      <p style="font-size:12px;color:#64748b;">This email is sent for notifications only — log in to your portal with the credentials above.</p>
      <p>— Thyleads</p>
    </div>`;
  const result = await sendEmail({
    to: recipients,
    subject,
    bodyHtml,
    template: "intake-v13-sent-to-client",
    payload: { intakeId: id, projectId: intake.projectId, clientName: intake.clientName },
    clientId: intake.projectId || id,
    triggeredBy: actor.toLowerCase(),
  });

  await IntakeV13.updateOne({ id }, {
    $set: {
      status: "sent",
      formSentAt: new Date(),
      formSentBy: actor.toLowerCase(),
      notificationEmailsAtSend: recipients,
    },
  });

  return NextResponse.json({
    ok: true,
    recipients,
    portalEmail,
    portalPassword,
    email: result,
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
