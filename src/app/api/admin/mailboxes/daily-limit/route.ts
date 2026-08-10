import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { updateEmailAccountDailyLimit } from "@/lib/smartlead";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

// Update a mailbox's daily sending limit and push the change to Smartlead (2-way
// sync — the Mailboxes tab reads the limit back from Smartlead on the next load).
export async function POST(req: NextRequest) {
  let body: { actor?: string; accountId?: number | string; dailyLimit?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const role = await actorRole(String(body.actor || ""));
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const accountId = body.accountId;
  if (accountId === undefined || accountId === null || accountId === "") {
    return NextResponse.json({ error: "accountId required" }, { status: 400 });
  }
  const dailyLimit = Number(body.dailyLimit);
  if (!Number.isFinite(dailyLimit) || dailyLimit < 0) {
    return NextResponse.json({ error: "valid dailyLimit required" }, { status: 400 });
  }

  try {
    const r = await updateEmailAccountDailyLimit(accountId, dailyLimit);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update daily limit" }, { status: 502 });
  }
}
