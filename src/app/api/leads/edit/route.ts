import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import LeadsSheet from "@/lib/models/leads-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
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

// Edit one lead's fields (e.g. contact number). Staff-only. Writes to the LeadsSheet
// row's extras — the source of truth the list reads from.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; rowId?: string; updates?: Record<string, string> };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const role = await actorRole(String(body.actor || ""));
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const rowId = String(body.rowId || "").trim();
  const updates = body.updates && typeof body.updates === "object" ? body.updates : null;
  if (!projectId || !rowId || !updates) {
    return NextResponse.json({ error: "projectId, rowId and updates are required" }, { status: 400 });
  }

  await connectDB();
  const doc = await LeadsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<{ id: string; extras: Record<string, string> }> }>();
  const rows = doc?.rows || [];
  const idx = rows.findIndex((r) => String(r.id) === rowId);
  if (idx < 0) return NextResponse.json({ error: "lead not found" }, { status: 404 });

  const nextExtras = { ...(rows[idx].extras || {}) };
  for (const [k, v] of Object.entries(updates)) nextExtras[String(k)] = String(v ?? "").trim();
  await LeadsSheet.updateOne({ projectId }, { $set: { [`rows.${idx}.extras`]: nextExtras, updatedAt: new Date() } });

  // Only an edit that can move a lead to a DIFFERENT ACCOUNT justifies re-linking.
  //
  // Rebuilding ran on every edit, including a name or phone number, and it tears down and
  // rewrites the account collection — so any list read landing mid-rebuild saw a partial
  // set and rendered an empty table. Editing a phone number cannot change which company
  // someone belongs to, so it no longer triggers one.
  const LINKAGE_KEYS = ["email", "website", "domain", "companywebsite", "company", "companyname", "accountdomain"];
  const norm = (k: string): string => k.toLowerCase().replace(/[^a-z0-9]/g, "");
  const relinked = Object.keys(updates).some((k) => LINKAGE_KEYS.includes(norm(k)));

  if (relinked) {
    void (async () => { try { await buildAccountLeadLinks(projectId); await rebuildProjectAccounts(projectId); } catch { /* ignore */ } })();
  }

  return NextResponse.json({ ok: true, rowId, extras: nextExtras, relinked });
}
