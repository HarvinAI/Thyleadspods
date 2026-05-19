import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; alsoClearRows?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const $set: Record<string, unknown> = {
    googleSheet: {
      sheetUrl: "",
      spreadsheetId: "",
      tabTitle: "",
      tabSheetId: null,
      connectedAt: null,
      connectedBy: "",
      lastSyncAt: null,
      lastSyncError: "",
      domainColumn: "",
      companyColumn: "",
    },
    source: "upload",
    updatedAt: new Date(),
  };
  if (body.alsoClearRows) {
    $set.rows = [];
    $set.totals = { uploaded: 0, dnc: 0, net: 0, uniqueDomains: 0 };
  }

  const res = await AccountsSheet.updateOne({ projectId }, { $set });
  return NextResponse.json({ ok: true, matched: res.matchedCount, cleared: !!body.alsoClearRows });
}
