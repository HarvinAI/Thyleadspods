import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { heyreachConfigured, heyreachSendMessage } from "@/lib/heyreach";

export const dynamic = "force-dynamic";

async function isStaff(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if ((await tenancyOf(e)).kind === "enterprise") return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return ["superadmin", "admin", "pod"].includes(u?.role || "");
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isStaff(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!heyreachConfigured()) {
    return NextResponse.json({ error: "LinkedIn channel isn't connected." }, { status: 400 });
  }
  const message = String(body.message || "").trim();
  if (!message) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });

  try {
    await heyreachSendMessage({
      conversationId: (body.conversationId as string | number | undefined) ?? undefined,
      accountId: (body.accountId as string | number | undefined) ?? undefined,
      profileUrl: (body.profileUrl as string | undefined) ?? undefined,
      message,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't send the message." }, { status: 502 });
  }
}
