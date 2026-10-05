import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { memberFootprint, handOverMember } from "@/lib/member-handover";

export const dynamic = "force-dynamic";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u?.role === "superadmin";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!(await isSuperadmin(String(body.actor || "")))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });

  const fromEmail = String(body.fromEmail || "").toLowerCase().trim();
  const fromName = String(body.fromName || "").trim();
  if (!fromName && !fromEmail) return NextResponse.json({ error: "fromName or fromEmail required" }, { status: 400 });

  await connectDB();
  const nameRx = fromName ? new RegExp(`^\\s*${fromName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") : null;
  const still = await UserModel.findOne({ $or: [...(fromEmail ? [{ email: fromEmail }] : []), ...(nameRx ? [{ name: nameRx }] : [])] })
    .select("email name").lean<{ email?: string; name?: string } | null>();
  if (still) {
    return NextResponse.json({ error: `${still.name || still.email} still has an account — delete them from Members instead.` }, { status: 409 });
  }

  const from = { email: fromEmail, name: fromName };
  const footprint = await memberFootprint(from);

  let to: { email: string; name: string } | null = null;
  const toUserId = String(body.toUserId || "").trim();
  if (toUserId) {
    const r = await UserModel.findById(toUserId).select("email name role").lean<{ email?: string; name?: string; role?: string } | null>().catch(() => null);
    if (!r || r.role === "client") return NextResponse.json({ error: "Choose a staff member to hand over to." }, { status: 400 });
    to = { email: (r.email || "").toLowerCase(), name: r.name || r.email || "" };
  }

  if (body.apply !== true) {
    return NextResponse.json({ ok: true, apply: false, from, to, footprint });
  }
  const result = await handOverMember(from, to, { reassignMeetings: !!to && body.keepMeetings !== true });
  return NextResponse.json({ ok: true, apply: true, from, to, footprint, result });
}
