import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sendEmail } from "@/lib/onboarding/email";

export const maxDuration = 60;

type IntakeDoc = {
  id: string;
  clientName: string;
  projectId?: string;
  status: "draft" | "sent" | "in_progress" | "submitted";
  answers?: Record<string, unknown>;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function notifyAdminsOnSubmit(intakeId: string, projectId: string, clientName: string): Promise<void> {
  let projectMembers: string[] = [];
  if (projectId) {
    const project = await Project.findOne({ id: projectId }).select("assignedMembers").lean<{ assignedMembers?: string[] }>();
    projectMembers = (project?.assignedMembers || []).map((m) => m.toLowerCase());
  }
  const admins = await UserModel.find({ role: { $in: ["admin", "superadmin"] }, status: { $ne: "rejected" } })
    .select("email")
    .lean<{ email: string }[]>();
  const adminEmails = admins.map((a) => a.email.toLowerCase()).filter(Boolean);

  const recipients = Array.from(new Set([SUPERADMIN_EMAIL.toLowerCase(), ...adminEmails, ...projectMembers].filter(Boolean)));
  if (recipients.length === 0) return;

  const subject = `${clientName} — onboarding form submitted`;
  const bodyHtml = `
    <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:560px;line-height:1.55;">
      <p>Hi,</p>
      <p><strong>${escapeHtml(clientName)}</strong> just submitted their v13 onboarding form from the client portal.</p>
      <p>Open the intake in the admin dashboard to review every answer.</p>
      <p style="font-size:12px;color:#64748b;">Intake id: <code>${escapeHtml(intakeId)}</code></p>
      <p>— Thyleads</p>
    </div>`;
  await sendEmail({
    to: recipients,
    subject,
    bodyHtml,
    template: "intake-v13-submitted-by-client",
    payload: { intakeId, projectId, clientName },
    clientId: projectId || intakeId,
    triggeredBy: "client-portal",
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { projectId?: string; answers?: Record<string, unknown>; action?: "save" | "submit" };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const intake = await IntakeV13.findOne({ id }).lean<IntakeDoc>();
  if (!intake) return NextResponse.json({ error: "intake not found" }, { status: 404 });
  if (intake.projectId !== projectId) {
    return NextResponse.json({ error: "Forbidden — intake not in this project" }, { status: 403 });
  }
  if (intake.status === "submitted" && body.action !== "submit") {
    return NextResponse.json({ error: "intake already submitted" }, { status: 409 });
  }

  const $set: Record<string, unknown> = {
    clientLastViewedAt: new Date(),
    clientLastEditedAt: new Date(),
  };
  if (body.answers !== undefined) $set.answers = body.answers || {};

  const action = body.action || "save";
  if (action === "submit") {
    $set.status = "submitted";
    $set.submittedAt = new Date();
    $set.submittedBy = "client-portal";
  } else if (intake.status === "sent") {
    $set.status = "in_progress";
  }

  await IntakeV13.updateOne({ id }, { $set });

  if (action === "submit") {
    void notifyAdminsOnSubmit(id, projectId, intake.clientName).catch(() => {});
  }

  return NextResponse.json({ ok: true });
}
