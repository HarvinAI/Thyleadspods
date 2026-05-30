import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountsDailySnapshot from "@/lib/models/accounts-daily-snapshot";
import AccountNews from "@/lib/models/account-news";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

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
  const [sheetRes, snapshotRes, newsRes, detailRes] = await Promise.all([
    AccountsSheet.deleteOne({ projectId }),
    AccountsDailySnapshot.deleteMany({ projectId }),
    AccountNews.deleteMany({ projectId }),
    ClientDetail.updateMany({ projectId, accountId: { $ne: "" } }, { $set: { accountId: "" } }),
    ProjectAccount.deleteMany({ projectId }),
  ]);

  return NextResponse.json({
    ok: true,
    sheetDeleted: sheetRes.deletedCount || 0,
    snapshotsDeleted: snapshotRes.deletedCount || 0,
    newsDeleted: newsRes.deletedCount || 0,
    meetingsAccountIdsCleared: detailRes.modifiedCount || 0,
  });
}
