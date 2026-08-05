import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type AcctRow = { domain: string; company?: string; extras?: Record<string, string>; [k: string]: unknown };

// Edit one account's fields (e.g. its Category). Staff-only. Writes to the AccountsSheet
// row's extras/company — the source of truth — then rebuilds the materialized account.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domain?: string; updates?: Record<string, string> };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const role = await actorRole(String(body.actor || ""));
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const domain = normalizeDomain(String(body.domain || ""));
  const updates = body.updates && typeof body.updates === "object" ? body.updates : null;
  if (!projectId || !domain || !updates) {
    return NextResponse.json({ error: "projectId, domain and updates are required" }, { status: 400 });
  }

  await connectDB();
  const doc = await AccountsSheet.findOne({ projectId }).select("rows").lean<{ rows?: AcctRow[] }>();
  const rows = doc?.rows || [];
  const idx = rows.findIndex((r) => normalizeDomain(String(r.domain || "")) === domain);
  if (idx < 0) return NextResponse.json({ error: "account not found" }, { status: 404 });

  const set: Record<string, unknown> = {};
  const nextExtras = { ...(rows[idx].extras || {}) };
  for (const [k, raw] of Object.entries(updates)) {
    const v = String(raw ?? "").trim();
    if (k === "company") set[`rows.${idx}.company`] = v;
    else if (k === "domain") continue; // identity — never editable
    else nextExtras[String(k)] = v;
  }
  set[`rows.${idx}.extras`] = nextExtras;
  await AccountsSheet.updateOne({ projectId }, { $set: set });

  // Immediate reflect on the materialized account, then a full rebuild in the background.
  const immediate: Record<string, unknown> = { extras: nextExtras };
  if (typeof set[`rows.${idx}.company`] === "string") immediate.company = set[`rows.${idx}.company`];
  await ProjectAccount.updateMany({ projectId, domain }, { $set: immediate }).catch(() => undefined);
  void rebuildProjectAccounts(projectId).catch(() => {});

  return NextResponse.json({ ok: true, domain, extras: nextExtras });
}
