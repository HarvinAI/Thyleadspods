import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { parseSpreadsheetId, listTabs, isApiKeyConfigured, isServiceAccountConfigured, serviceAccountEmail } from "@/lib/google-sheets";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; sheetUrl?: string };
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

  if (!isApiKeyConfigured()) {
    return NextResponse.json({ error: "GOOGLE_API_KEY is not configured on the server" }, { status: 503 });
  }

  const sheetUrl = String(body.sheetUrl || "").trim();
  const spreadsheetId = parseSpreadsheetId(sheetUrl);
  if (!spreadsheetId) {
    return NextResponse.json({ error: "Could not parse a Google Sheets URL" }, { status: 400 });
  }

  try {
    const tabs = await listTabs(spreadsheetId);
    return NextResponse.json({
      ok: true,
      spreadsheetId,
      tabs,
      serviceAccountEmail: serviceAccountEmail(),
      sharingMode: isServiceAccountConfigured() ? "service-account" : "public-link",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to read sheet";
    const sa = serviceAccountEmail();
    const isPermission = /403|PERMISSION_DENIED|caller does not have permission/i.test(msg);
    let cleanError = msg;
    let hint = "";
    let reason: "no-service-account" | "service-account-no-access" | "public-link-missing" | "other" = "other";

    if (isPermission) {
      if (!sa) {
        reason = "no-service-account";
        cleanError = "This sheet is restricted, but the server isn't set up to read restricted sheets.";
        hint = "Either set the sheet to 'Anyone with the link can view' (quickest), or ask your engineer to add a Google service account to the server (GOOGLE_SERVICE_ACCOUNT_JSON env var). With a service account, you can keep the sheet restricted to @thyleads.com.";
      } else {
        reason = "service-account-no-access";
        cleanError = "The sheet is restricted and the server's service account hasn't been given access yet.";
        hint = `Share the sheet with ${sa} as a Viewer. Or set General access to 'Anyone at thyleads.com with the link' — that also covers the service account if it's in your Workspace.`;
      }
    } else if (!sa) {
      reason = "public-link-missing";
      hint = "Make sure the sheet is shared as 'Anyone with the link can view', or add a Google service account on the server to allow @thyleads.com-restricted sheets.";
    }

    return NextResponse.json({
      error: cleanError,
      hint,
      reason,
      serviceAccountEmail: sa,
      hasServiceAccount: isServiceAccountConfigured(),
    }, { status: 502 });
  }
}
