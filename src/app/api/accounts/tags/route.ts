import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canActOnProject } from "@/lib/meeting-scope";
import { normalizeDomain } from "@/lib/accounts-domain";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function cleanTag(raw: string): string {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 40);
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domains?: string[]; add?: string[]; remove?: string[] };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (!(await canActOnProject(actor, role, projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d))).filter(Boolean)));
  if (domains.length === 0) {
    return NextResponse.json({ error: "at least one domain required" }, { status: 400 });
  }
  const add = Array.from(new Set((Array.isArray(body.add) ? body.add : []).map(cleanTag).filter(Boolean)));
  const remove = Array.from(new Set((Array.isArray(body.remove) ? body.remove : []).map(cleanTag).filter(Boolean)));
  if (add.length === 0 && remove.length === 0) {
    return NextResponse.json({ error: "add or remove required" }, { status: 400 });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  await migrateLegacyGlobalSheet();

  const sheet = await AccountsSheet.findOne({ projectId }).select("accountTags").lean<{ accountTags?: Record<string, string[]> }>();
  const map: Record<string, string[]> = { ...(sheet?.accountTags || {}) };
  const removeLower = new Set(remove.map((t) => t.toLowerCase()));

  for (const domain of domains) {
    const existing = Array.isArray(map[domain]) ? map[domain] : [];
    const byLower = new Map<string, string>();
    for (const t of existing) byLower.set(t.toLowerCase(), t);
    for (const t of add) byLower.set(t.toLowerCase(), t);
    for (const t of removeLower) byLower.delete(t);
    const next = Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
    if (next.length > 0) map[domain] = next;
    else delete map[domain];
  }

  await AccountsSheet.updateOne(
    { projectId },
    { $set: { accountTags: map }, $setOnInsert: { projectId, rows: [], manualDnc: [] } },
    { upsert: true },
  );

  void rebuildProjectAccounts(projectId).catch(() => {});
  return NextResponse.json({ ok: true, accountTags: map });
}
