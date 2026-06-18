import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type IntakeDoc = {
  id: string;
  clientName: string;
  projectId?: string;
  status: "draft" | "sent" | "in_progress" | "submitted";
  createdBy?: string;
  submittedBy?: string;
  submittedAt?: Date | null;
  formSentAt?: Date | null;
  formSentBy?: string;
  notificationEmailsAtSend?: string[];
  clientLastViewedAt?: Date | null;
  clientLastEditedAt?: Date | null;
  answers?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const role = await actorRole(actor);
  const isAdmin = role === "admin" || role === "superadmin";

  const project = await Project.findOne({ id: projectId })
    .select("id clientName assignedMembers")
    .lean<{ id: string; clientName: string; assignedMembers?: string[] }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const memberEmails = (project.assignedMembers || []).map((m) => m.toLowerCase());
  const isMember = memberEmails.includes(actor) || role === "pod";
  if (!isAdmin && !isMember) {
    return NextResponse.json({ error: "Forbidden — not a member of this project" }, { status: 403 });
  }

  const intake = await IntakeV13.findOne({ projectId }).sort({ updatedAt: -1 }).lean<IntakeDoc>();
  if (!intake) {
    return NextResponse.json({
      intake: null,
      project: {
        id: project.id,
        clientName: project.clientName,
        assignedMembers: project.assignedMembers || [],
      },
      canEdit: isAdmin,
    });
  }

  return NextResponse.json({
    intake: {
      id: intake.id,
      clientName: intake.clientName,
      projectId: intake.projectId || "",
      status: intake.status,
      createdBy: intake.createdBy || "",
      submittedBy: intake.submittedBy || "",
      submittedAt: intake.submittedAt?.toISOString?.() || null,
      formSentAt: intake.formSentAt?.toISOString?.() || null,
      formSentBy: intake.formSentBy || "",
      notificationEmailsAtSend: intake.notificationEmailsAtSend || [],
      clientLastViewedAt: intake.clientLastViewedAt?.toISOString?.() || null,
      clientLastEditedAt: intake.clientLastEditedAt?.toISOString?.() || null,
      answers: intake.answers || {},
      createdAt: intake.createdAt?.toISOString?.() || null,
      updatedAt: intake.updatedAt?.toISOString?.() || null,
    },
    project: {
      id: project.id,
      clientName: project.clientName,
      assignedMembers: project.assignedMembers || [],
    },
    canEdit: isAdmin,
  });
}
