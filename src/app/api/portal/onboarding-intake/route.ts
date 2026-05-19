import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";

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
