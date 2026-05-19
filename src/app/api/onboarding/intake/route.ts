import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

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

type IntakeStatus = "draft" | "sent" | "in_progress" | "submitted";

type IntakeDoc = {
  id: string;
  clientName: string;
  projectId?: string;
  status: IntakeStatus;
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
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const rows = await IntakeV13.find({}).sort({ updatedAt: -1 }).lean<IntakeDoc[]>();
  return NextResponse.json({
    intakes: rows.map((r) => ({
      id: r.id,
      clientName: r.clientName,
      projectId: r.projectId || "",
      status: r.status,
      createdBy: r.createdBy || "",
      submittedBy: r.submittedBy || "",
      submittedAt: r.submittedAt?.toISOString?.() || null,
      formSentAt: r.formSentAt?.toISOString?.() || null,
      formSentBy: r.formSentBy || "",
      notificationEmailsAtSend: r.notificationEmailsAtSend || [],
      clientLastViewedAt: r.clientLastViewedAt?.toISOString?.() || null,
      clientLastEditedAt: r.clientLastEditedAt?.toISOString?.() || null,
      createdAt: r.createdAt?.toISOString?.() || null,
      updatedAt: r.updatedAt?.toISOString?.() || null,
    })),
  });
}

function parseEmails(input: unknown): string[] {
  if (!input) return [];
  const raw = Array.isArray(input) ? input.join(",") : String(input);
  return Array.from(new Set(
    raw.split(/[,\n;]/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
  ));
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; clientName?: string; projectId?: string; notificationEmails?: string[] | string; answers?: Record<string, unknown> };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const projectId = String(body.projectId || "").trim();
  let clientName = String(body.clientName || "").trim();

  await connectDB();
  if (projectId) {
    const project = await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string }>();
    if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });
    if (!clientName) clientName = project.clientName || "";
  }
  if (!clientName) return NextResponse.json({ error: "clientName required" }, { status: 400 });

  const notificationEmails = parseEmails(body.notificationEmails);

  // Clear any legacy notificationEmails stored on the project. The new flow
  // never auto-prefills from this field — recipients are entered fresh each
  // time the admin sends, so the persisted list is misleading.
  if (projectId) {
    await Project.updateOne({ id: projectId }, { $unset: { notificationEmails: "" } });
  }

  const doc = await IntakeV13.create({
    id: randomUUID(),
    clientName,
    projectId,
    status: "draft",
    createdBy: actor.toLowerCase(),
    answers: body.answers || {},
  });
  return NextResponse.json({ ok: true, id: doc.id });
}
