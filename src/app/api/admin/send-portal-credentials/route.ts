import { NextRequest, NextResponse } from "next/server";
import type { Types } from "mongoose";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sendEmail } from "@/lib/onboarding/email";
import { ensureClientPortalUser } from "@/lib/client-portal-user";
import { ensureOrganization } from "@/lib/org";
import PortalCredentialSend from "@/lib/models/portal-credential-send";

export const maxDuration = 60;

function generatePassword(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(12);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; recipients?: string[] | string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  let actorRoleVal = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!actorRoleVal) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    actorRoleVal = u?.role || "";
  }
  if (actorRoleVal !== "superadmin" && actorRoleVal !== "admin") {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId is required" }, { status: 400 });

  const recipients = parseEmails(body.recipients);
  if (recipients.length === 0) {
    return NextResponse.json({ error: "At least one valid recipient email is required" }, { status: 400 });
  }

  const project = await Project.findOne({ id: projectId })
    .select("id clientName clientId clientPortalTabs")
    .lean<{ id: string; clientName?: string; clientId?: string; clientPortalTabs?: string[] }>();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }).catch(() => null);
  const portalUser = await UserModel.findOne({ projectId: project.id, role: "client", orgRole: { $ne: "member" } })
    .select("_id email portalPasswordPlain password")
    .lean<{ _id: Types.ObjectId; email?: string; portalPasswordPlain?: string; password?: string }>();
  if (!portalUser?.email) {
    return NextResponse.json({ error: "Could not provision a portal user for this client" }, { status: 500 });
  }

  const portalEmail = portalUser.email;
  // Seamless credentials: the client portal login is shared by everyone granted
  // access. Generate the password ONCE and reuse it on every later send, so
  // granting access to a second person never invalidates the first person's
  // password. Only a first-ever send (or a client that never had one) mints a new one —
  // and even then the previous hash is kept so any earlier credential still works.
  let portalPassword = (portalUser.portalPasswordPlain || "").trim();
  if (!portalPassword) {
    portalPassword = generatePassword();
    const hashed = await bcrypt.hash(portalPassword, 10);
    const oldHash = (portalUser.password || "").trim();
    await UserModel.updateOne(
      { _id: portalUser._id },
      {
        $set: { password: hashed, portalPasswordPlain: portalPassword },
        ...(oldHash && oldHash !== hashed ? { $push: { extraPasswordHashes: { $each: [oldHash], $slice: -10 } } } : {}),
      },
    );
  }

  // Turn this client into an Organization with the portal login as its Org Admin.
  await ensureOrganization({ id: project.id, clientName: project.clientName, clientId: project.clientId, adminEmail: portalEmail }, actor).catch(() => null);

  const portalUrl = `${originFromReq(req)}/`;
  const subject = `${project.clientName || "Your"} — your Thyleads portal access`;
  const bodyHtml = `
    <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:560px;line-height:1.55;">
      <p>Hi team,</p>
      <p>Your <strong>Thyleads</strong> portal access for <strong>${escapeHtml(project.clientName || "your account")}</strong> is ready.</p>
      <div style="margin:18px 0;padding:14px 16px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px;font-family:Inter,Arial,sans-serif;">
        <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#475569;">Your portal login</p>
        <p style="margin:0;font-size:13px;color:#0f172a;"><strong>Username:</strong> <span style="font-family:ui-monospace,Consolas,monospace;background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #e2e8f0;">${escapeHtml(portalEmail)}</span></p>
        <p style="margin:6px 0 0 0;font-size:13px;color:#0f172a;"><strong>Password:</strong> <span style="font-family:ui-monospace,Consolas,monospace;background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #e2e8f0;">${escapeHtml(portalPassword)}</span></p>
        <p style="margin:8px 0 0 0;font-size:11px;color:#64748b;">Keep this email safe — these credentials are unique to your team. You can change the password from your portal after logging in.</p>
      </div>
      <p><a href="${portalUrl}" style="display:inline-block;background:#C94C1E;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open my portal</a></p>
      <p style="font-size:12px;color:#64748b;">Or paste this link: <a href="${portalUrl}">${portalUrl}</a></p>
      <p>— Thyleads</p>
    </div>`;

  const result = await sendEmail({
    to: recipients,
    subject,
    bodyHtml,
    template: "portal-credentials-direct",
    payload: { projectId: project.id, clientName: project.clientName },
    clientId: project.id,
    triggeredBy: actor,
  });

  const now = new Date();
  await PortalCredentialSend.create({
    projectId: project.id,
    clientName: project.clientName || "",
    portalEmail,
    recipients,
    sentBy: actor,
    sentAt: now,
  });
  const portalUpdate: Record<string, unknown> = {
    portalCredentialsSentAt: now,
    portalCredentialsSentTo: recipients,
    portalCredentialsSentBy: actor,
    portalEmail,
  };
  // First-time invite: show ONLY the onboarding form until the client fills it.
  // Admins reveal the other tabs afterwards from the portal-visibility settings.
  if (!Array.isArray(project.clientPortalTabs) || project.clientPortalTabs.length === 0) {
    portalUpdate.clientPortalTabs = ["onboarding"];
  }
  await Project.updateOne({ id: project.id }, { $set: portalUpdate });

  return NextResponse.json({
    ok: true,
    recipients,
    portalEmail,
    portalPassword,
    email: result,
  });
}
