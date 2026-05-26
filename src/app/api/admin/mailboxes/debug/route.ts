import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchAllEmailAccounts } from "@/lib/smartlead";
import { detectBan, getConnectionFlags } from "@/lib/mailbox-health";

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
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const emailsRaw = (req.nextUrl.searchParams.get("emails") || "").trim();
  const force = req.nextUrl.searchParams.get("force") === "1";
  if (!emailsRaw) return NextResponse.json({ error: "emails query param required (comma-separated)" }, { status: 400 });
  const targets = new Set(emailsRaw.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean));

  const all = await fetchAllEmailAccounts({ force });
  const matches = all.filter((a) => {
    const e = String(a.from_email || a.username || "").toLowerCase().trim();
    return targets.has(e);
  });

  const inspected = matches.map((a) => {
    const flags = getConnectionFlags(a);
    const ban = detectBan(a);
    return {
      from_email: a.from_email,
      username: a.username,
      id: a.id,
      status: a.status ?? null,
      is_blocked: a.is_blocked ?? null,
      is_banned: a.is_banned ?? null,
      is_smtp_success: a.is_smtp_success ?? null,
      is_imap_success: a.is_imap_success ?? null,
      mailbox_issue: a.mailbox_issue ?? null,
      smtp_failure_reason: a.smtp_failure_reason ?? null,
      imap_failure_reason: a.imap_failure_reason ?? null,
      smtp_host: a.smtp_host ?? null,
      message_per_day: a.message_per_day ?? null,
      daily_sent_count: a.daily_sent_count ?? null,
      warmup_status: a.warmup_details?.status ?? null,
      warmup_reputation: a.warmup_details?.warmup_reputation ?? null,
      detected_flags: flags,
      detected_ban: ban,
      raw_keys: Object.keys(a as Record<string, unknown>),
      raw: a,
    };
  });

  const found = new Set(matches.map((a) => String(a.from_email || a.username || "").toLowerCase().trim()));
  const missing = Array.from(targets).filter((t) => !found.has(t));

  return NextResponse.json({ requested: Array.from(targets), found: inspected.length, missing, mailboxes: inspected });
}
