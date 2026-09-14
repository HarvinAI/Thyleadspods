import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { evaluatePage, type PageEvidence } from "@/lib/accounts-finder";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const isStaff = (r: string) => r === "superadmin" || r === "admin" || r === "pod";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u?.role || "";
}

/**
 * Judge the page the extension is looking at.
 *
 * Read-only on purpose: the extension calls this on every page somebody browses, so it
 * must never write. Adding an account is a separate, deliberate request.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();
  const evidence = body.evidence as PageEvidence | undefined;

  if (!isStaff(await actorRole(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!projectId) return NextResponse.json({ error: "Pick a client first" }, { status: 400 });
  if (!evidence?.url) return NextResponse.json({ error: "No page to look at" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string } | null>();
  if (!project) return NextResponse.json({ error: "Unknown client" }, { status: 404 });

  try {
    const verdict = await evaluatePage(projectId, evidence, project.clientName);
    return NextResponse.json({ ok: true, clientName: project.clientName || projectId, ...verdict });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not read that page" },
      { status: 500 },
    );
  }
}

/** The clients the extension can file an account against. */
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!isStaff(await actorRole(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();
  // Agency clients only — an enterprise workspace is somebody else's book of accounts.
  const projects = await Project.find({
    $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }],
    archived: { $ne: true },
  })
    .select("id clientName")
    .sort({ clientName: 1 })
    .lean<Array<{ id: string; clientName?: string }>>();

  return NextResponse.json({
    ok: true,
    projects: projects.map((p) => ({ id: p.id, name: p.clientName || p.id })),
  });
}
