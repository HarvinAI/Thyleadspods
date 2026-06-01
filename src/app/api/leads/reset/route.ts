import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const [sheetRes, linkRes] = await Promise.all([
    LeadsSheet.deleteOne({ projectId }),
    AccountLeadLink.deleteMany({ projectId }),
    AccountsSheet.updateOne({ projectId }, { $set: { leadLinks: {}, accountIds: {}, leadsMappedAt: null } }),
  ]);

  await rebuildProjectAccounts(projectId).catch(() => {});

  return NextResponse.json({
    ok: true,
    sheetDeleted: sheetRes.deletedCount || 0,
    linksDeleted: linkRes.deletedCount || 0,
  });
}
