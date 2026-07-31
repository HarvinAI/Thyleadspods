import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sendEmail } from "@/lib/onboarding/email";

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function isAdminRole(role: string): boolean {
  return role === "superadmin" || role === "admin";
}

type IntakeDoc = {
  id: string;
  clientName: string;
  projectId?: string;
  status: "draft" | "submitted";
  createdBy?: string;
  submittedBy?: string;
  submittedAt?: Date | null;
  answers?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const doc = await IntakeV13.findOne({ id }).lean<IntakeDoc>();
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({
    id: doc.id,
    clientName: doc.clientName,
    projectId: doc.projectId || "",
    status: doc.status,
    createdBy: doc.createdBy || "",
    submittedBy: doc.submittedBy || "",
    submittedAt: doc.submittedAt?.toISOString?.() || null,
    answers: doc.answers || {},
    createdAt: doc.createdAt?.toISOString?.() || null,
    updatedAt: doc.updatedAt?.toISOString?.() || null,
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { actor?: string; clientName?: string; answers?: Record<string, unknown>; action?: "save" | "submit" };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const $set: Record<string, unknown> = {};
  if (typeof body.clientName === "string" && body.clientName.trim()) $set.clientName = body.clientName.trim();
  if (body.answers !== undefined) $set.answers = body.answers || {};
  if (body.action === "submit") {
    $set.status = "submitted";
    $set.submittedBy = actor.toLowerCase();
    $set.submittedAt = new Date();
  }
  const res = await IntakeV13.updateOne({ id }, { $set });
  if (res.matchedCount === 0) return NextResponse.json({ error: "not found" }, { status: 404 });

  if (body.action === "submit") {
    void notifyAdminsOnSubmit(id, actor).catch(() => {});
  }
  return NextResponse.json({ ok: true });
}

async function notifyAdminsOnSubmit(intakeId: string, actor: string): Promise<void> {
  const intake = await IntakeV13.findOne({ id: intakeId }).lean<{ clientName: string; projectId?: string; submittedBy?: string }>();
  if (!intake) return;

  let projectMembers: string[] = [];
  if (intake.projectId) {
    const project = await Project.findOne({ id: intake.projectId }).select("assignedMembers").lean<{ assignedMembers?: string[] }>();
    projectMembers = (project?.assignedMembers || []).map((m) => m.toLowerCase());
  }
  const admins = await UserModel.find({ role: { $in: ["admin", "superadmin"] }, status: { $ne: "rejected" } })
    .select("email")
    .lean<{ email: string }[]>();
  const adminEmails = admins.map((a) => a.email.toLowerCase()).filter(Boolean);

  const recipients = Array.from(new Set([SUPERADMIN_EMAIL.toLowerCase(), ...adminEmails, ...projectMembers].filter(Boolean)));
  if (recipients.length === 0) return;

  const subject = `${intake.clientName} — onboarding form submitted`;
  const bodyHtml = `
    <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:560px;line-height:1.55;">
      <p>Hi,</p>
      <p><strong>${escapeHtml(intake.clientName)}</strong> just submitted their v13 onboarding form${intake.submittedBy ? ` (${escapeHtml(intake.submittedBy)})` : ""}.</p>
      <p>Open the intake in the admin dashboard to review their answers and trigger the ingestion engine.</p>
      <p style="font-size:12px;color:#64748b;">Intake id: <code>${escapeHtml(intakeId)}</code> &middot; Triggered by: ${escapeHtml(actor || "client")}</p>
      <p>— Thyleads</p>
    </div>`;
  await sendEmail({
    to: recipients,
    subject,
    bodyHtml,
    template: "intake-v13-submitted",
    payload: { intakeId, projectId: intake.projectId, clientName: intake.clientName },
    clientId: intake.projectId || intakeId,
    triggeredBy: actor.toLowerCase(),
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

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const res = await IntakeV13.deleteOne({ id });
  if (res.deletedCount === 0) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
