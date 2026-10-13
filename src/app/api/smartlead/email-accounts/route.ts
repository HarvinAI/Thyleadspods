import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchAllEmailAccounts } from "@/lib/smartlead";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { listMailboxes } from "@/lib/enterprise/enterprise-mailboxes";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const ent = await enterpriseActor(actor);
  if (ent) {
    const { rows } = await listMailboxes(actor);
    return NextResponse.json({
      accounts: rows.filter((m) => m.connected && m.platformAccountId).map((m) => ({
        id: m.platformAccountId,
        from_email: m.fromEmail,
        from_name: m.fromName || m.fromEmail,
        is_smtp_success: true,
        is_imap_success: true,
      })),
      unavailable: rows.filter((m) => !(m.connected && m.platformAccountId)).map((m) => ({
        from_email: m.fromEmail,
        from_name: m.fromName || m.fromEmail,
        reason: m.platformError
          || "Not connected for sending yet — open Mailboxes and connect this address.",
      })),
      enterprise: true,
    });
  }

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "SMARTLEAD_API_KEY missing on server", accounts: [] }, { status: 503 });
  }
  try {
    const accounts = await fetchAllEmailAccounts();
    return NextResponse.json({ accounts });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", accounts: [] }, { status: 502 });
  }
}
