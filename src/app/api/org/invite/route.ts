import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import Organization from "@/lib/models/organization";
import { sendMail } from "@/lib/mailer";
import { resolveOrgForActor, orgUsedSeats, writeAudit } from "@/lib/org";

export const maxDuration = 30;

function escapeHtml(s: string): string {
  return (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function originFromReq(req: NextRequest): string {
  const fromEnv = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

function joinEmailHtml(args: { inviteUrl: string; orgName: string; recipientEmail: string }): string {
  const { inviteUrl, orgName, recipientEmail } = args;
  return `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5;color:#0f172a;background:#f8fafc;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
    <div style="background:linear-gradient(135deg,#6800ff 0%,#9b00ff 100%);padding:24px 28px;color:#fff">
      <p style="margin:0;font-size:13px;opacity:0.85;letter-spacing:.04em;text-transform:uppercase;font-weight:700">Thyleads workspace</p>
      <h1 style="margin:6px 0 0;font-size:22px;font-weight:700">Join the ${escapeHtml(orgName)} workspace</h1>
    </div>
    <div style="padding:24px 28px">
      <p style="margin:0 0 12px">You've been invited to join <strong>${escapeHtml(orgName)}</strong> on Thyleads as a Team Member.</p>
      <p style="margin:0 0 18px">Click below and sign in with your Google account (${escapeHtml(recipientEmail)}) to accept and access the workspace.</p>
      <p style="margin:0 0 18px"><a href="${inviteUrl}" style="display:inline-block;background:#6800ff;color:#fff;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:8px">Join Workspace &rarr;</a></p>
      <p style="margin:0 0 4px;font-size:12px;color:#64748b">If the button doesn't work, copy this link into your browser:</p>
      <p style="margin:0;font-size:11px;font-family:ui-monospace,Menlo,monospace;color:#475569;word-break:break-all">${inviteUrl}</p>
      <hr style="margin:20px 0;border:none;border-top:1px solid #e2e8f0">
      <p style="margin:0;font-size:11px;color:#94a3b8">This invitation expires in 7 days. If you weren't expecting this, you can ignore it.</p>
    </div>
  </div>
</body></html>`;
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; email?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const ctx = await resolveOrgForActor(actor, body.orgId);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const email = String(body.email || "").toLowerCase().trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
  }

  const org = await Organization.findOne({ orgId: ctx.orgId }).lean<{ orgId: string; name: string; seats: number }>();
  if (!org) return NextResponse.json({ error: "Organization not found" }, { status: 404 });

  const existing = await UserModel.findOne({ email }).lean<{ _id: { toString(): string }; verified?: boolean; orgId?: string; orgRole?: string; role?: string }>();

  // A verified account that belongs elsewhere can't be pulled into this org.
  if (existing && existing.verified && !(existing.orgRole === "member" && existing.orgId === ctx.orgId)) {
    return NextResponse.json({ error: "That email already has an account elsewhere." }, { status: 400 });
  }

  const isReinvite = !!(existing && existing.orgRole === "member" && existing.orgId === ctx.orgId);
  if (!isReinvite) {
    const used = await orgUsedSeats(ctx.orgId);
    if (used >= (org.seats ?? 0)) {
      return NextResponse.json({ error: `Seat limit reached (${used}/${org.seats ?? 0}). Remove a member or ask an admin for more seats.` }, { status: 409 });
    }
  }

  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const nameGuess = email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const update = {
    name: nameGuess || email,
    email,
    role: "client",
    projectId: ctx.projectId,
    orgId: ctx.orgId,
    orgRole: "member",
    clientAccess: { [ctx.projectId]: "read" },
    inviteToken: token,
    inviteTokenExpiresAt: expiresAt,
    invitedBy: actor,
    invitedAt: new Date(),
    status: "approved" as const,
    verified: false,
  };

  await DeletedSeedEmail.deleteOne({ email });
  if (existing) await UserModel.updateOne({ _id: existing._id }, { $set: update });
  else await UserModel.create(update);

  const inviteUrl = `${originFromReq(req)}/invite/${token}`;
  const result = await sendMail({
    to: email,
    subject: `Join the ${org.name || "Thyleads"} workspace`,
    html: joinEmailHtml({ inviteUrl, orgName: org.name || "your", recipientEmail: email }),
    fromName: "Thyleads",
  });

  await writeAudit({ orgId: ctx.orgId, projectId: ctx.projectId, actorEmail: actor, action: isReinvite ? "member.reinvited" : "member.invited", targetEmail: email });

  return NextResponse.json({
    ok: true,
    email,
    reinvited: isReinvite,
    invite: { sent: result.ok, provider: result.provider, error: result.error || null },
    inviteUrl: process.env.NODE_ENV !== "production" ? inviteUrl : undefined,
  });
}
