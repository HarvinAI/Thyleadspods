import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";
import UserModel from "@/lib/models/user";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; emails?: unknown; message?: string };
  const me = await enterpriseActor(String(b.actor || ""));
  if (!me || me.entRole !== "ent_admin") return NextResponse.json({ error: "Only the SDR Head can message the team" }, { status: 403 });
  const message = String(b.message || "").trim().slice(0, 500);
  if (!message) return NextResponse.json({ error: "Write a message first" }, { status: 400 });
  const wanted = Array.isArray(b.emails) ? (b.emails as unknown[]).map((e) => String(e).toLowerCase().trim()).filter(Boolean) : [];
  if (!wanted.length) return NextResponse.json({ error: "Pick at least one person" }, { status: 400 });
  await connectDB();
  const team = await UserModel.find({ companyId: me.companyId, accountType: "enterprise", email: { $in: wanted } })
    .select("email").lean<Array<{ email: string }>>();
  if (!team.length) return NextResponse.json({ error: "None of those people are on your team" }, { status: 400 });
  await Notification.insertMany(team.map((t) => ({
    forRole: "pod", forUserEmail: t.email.toLowerCase(), kind: "team-message",
    message: `${me.name || "Your SDR Head"}: ${message}`, meta: { companyId: me.companyId },
  })));
  return NextResponse.json({ ok: true, sent: team.length });
}
