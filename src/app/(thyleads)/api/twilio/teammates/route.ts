import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { twilioActor } from "@/lib/thyleads/twilio-access";
import { identityFor } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await twilioActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  await connectDB();
  const rows = await UserModel.find({ role: { $in: ["superadmin", "admin", "pod"] }, accountType: { $ne: "enterprise" }, status: { $ne: "rejected" } })
    .select("name email").sort({ name: 1 }).limit(200).lean<Array<{ name?: string; email: string }>>();
  return NextResponse.json({
    teammates: rows.filter((r) => r.email && r.email.toLowerCase() !== me.email).map((r) => ({ name: r.name || r.email.split("@")[0], email: r.email.toLowerCase(), identity: identityFor(r.email) })),
  });
}
