import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import Project from "@/lib/models/project";

type IntakeDoc = {
  id: string;
  clientName: string;
  projectId?: string;
  status: "draft" | "sent" | "in_progress" | "submitted";
  formSentAt?: Date | null;
  submittedAt?: Date | null;
  answers?: Record<string, unknown>;
  updatedAt?: Date;
};

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const intake = await IntakeV13.findOne({
    projectId,
    status: { $in: ["sent", "in_progress", "submitted"] },
  })
    .sort({ updatedAt: -1 })
    .lean<IntakeDoc>();

  if (!intake) return NextResponse.json({ intake: null });

  return NextResponse.json({
    intake: {
      id: intake.id,
      clientName: intake.clientName,
      status: intake.status,
      formSentAt: intake.formSentAt?.toISOString?.() || null,
      submittedAt: intake.submittedAt?.toISOString?.() || null,
      answers: intake.answers || {},
      updatedAt: intake.updatedAt?.toISOString?.() || null,
    },
  });
}

// Ensure an intake exists so the client can open and fill the form even when an
// admin hasn't explicitly "sent" it. Returns the existing fillable intake if one
// exists; otherwise promotes a draft or creates a fresh in-progress intake.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const projectId = String(body?.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();

  let intake = await IntakeV13.findOne({
    projectId,
    status: { $in: ["sent", "in_progress", "submitted"] },
  }).sort({ updatedAt: -1 });

  if (!intake) {
    // Reuse an admin-created draft for this project, if any, before making a new one.
    intake = await IntakeV13.findOne({ projectId, status: "draft" }).sort({ updatedAt: -1 });
  }

  if (!intake) {
    const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>();
    intake = await IntakeV13.create({
      id: randomUUID(),
      clientName: project?.clientName || "Client",
      projectId,
      status: "in_progress",
      createdBy: "client-portal",
      answers: {},
    });
  } else if (intake.status === "draft" || intake.status === "sent") {
    intake.status = "in_progress";
    intake.clientLastViewedAt = new Date();
    await intake.save();
  }

  return NextResponse.json({
    intake: {
      id: intake.id,
      clientName: intake.clientName,
      status: intake.status,
      answers: intake.answers || {},
    },
  });
}
