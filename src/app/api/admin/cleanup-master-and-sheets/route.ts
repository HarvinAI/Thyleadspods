import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Account from "@/lib/models/account";
import Lead from "@/lib/models/lead";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountsDailySnapshot from "@/lib/models/accounts-daily-snapshot";
import AccountNews from "@/lib/models/account-news";
import ClientDetail from "@/lib/models/client-detail";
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
  const confirm = String(body.confirm || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (confirm !== "yes-i-understand") {
    return NextResponse.json({ error: "Pass confirm: \"yes-i-understand\" to run this cleanup." }, { status: 400 });
  }

  await connectDB();
  const [
    accountsRes,
    leadsRes,
    masterDetailsRes,
    accountsSheetsRes,
    leadsSheetsRes,
    accountSnapshotsRes,
    accountNewsRes,
    detailAccountCleared,
    detailLeadCleared,
  ] = await Promise.all([
    Account.deleteMany({}),
    Lead.deleteMany({}),
    ClientDetail.deleteMany({ id: { $regex: /^mstr-/ } }),
    AccountsSheet.deleteMany({}),
    LeadsSheet.deleteMany({}),
    AccountsDailySnapshot.deleteMany({}),
    AccountNews.deleteMany({}),
    ClientDetail.updateMany({ accountId: { $ne: "" } }, { $set: { accountId: "" } }),
    ClientDetail.updateMany({ leadId: { $ne: "" } }, { $set: { leadId: "" } }),
  ]);

  return NextResponse.json({
    ok: true,
    accountsDeleted: accountsRes.deletedCount || 0,
    leadsDeleted: leadsRes.deletedCount || 0,
    masterClientDetailsRemoved: masterDetailsRes.deletedCount || 0,
    accountsSheetsDeleted: accountsSheetsRes.deletedCount || 0,
    leadsSheetsDeleted: leadsSheetsRes.deletedCount || 0,
    accountSnapshotsDeleted: accountSnapshotsRes.deletedCount || 0,
    accountNewsDeleted: accountNewsRes.deletedCount || 0,
    meetingsAccountIdsCleared: detailAccountCleared.modifiedCount || 0,
    meetingsLeadIdsCleared: detailLeadCleared.modifiedCount || 0,
  });
}
