import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import UserModel from "@/lib/models/user";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const apply = body.apply === true;
  await connectDB();

  const members = await UserModel.find({ accountType: "enterprise", companyId: { $nin: ["", null] } }).select("email companyId").lean<Array<{ email?: string; companyId?: string }>>();
  const memberOf = new Set(members.map((m) => `${m.companyId}|${String(m.email || "").toLowerCase()}`));
  const boxes = await EnterpriseMailbox.find({}).select("_id companyId ownerEmail fromEmail platformAccountId").lean<Array<{ _id: unknown; companyId?: string; ownerEmail?: string; fromEmail?: string; platformAccountId?: number | null }>>();
  const foreign = boxes.filter((b) => !memberOf.has(`${b.companyId}|${String(b.ownerEmail || "").toLowerCase()}`));

  const calendars = await UserModel.find({ accountType: "enterprise", calendarRefreshToken: { $nin: ["", null] }, $or: [{ calendarAccount: { $exists: false } }, { calendarAccount: "" }, { calendarAccount: null }] })
    .select("email companyId").lean<Array<{ email?: string; companyId?: string }>>();

  if (apply) {
    if (foreign.length) await EnterpriseMailbox.deleteMany({ _id: { $in: foreign.map((b) => b._id) } });
    if (calendars.length) {
      await UserModel.updateMany(
        { email: { $in: calendars.map((c) => String(c.email || "")).filter(Boolean) } },
        { $set: { calendarRefreshToken: "", calendarConnected: false, calendarAccount: "", calendarError: "" } },
        { strict: false },
      );
    }
  }

  return NextResponse.json({
    applied: apply,
    mailboxes: foreign.map((b) => ({ companyId: b.companyId, ownerEmail: b.ownerEmail, fromEmail: b.fromEmail, connected: !!b.platformAccountId })),
    calendars: calendars.map((c) => ({ email: c.email, companyId: c.companyId })),
  });
}
