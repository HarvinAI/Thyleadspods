import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domains?: string[]; junk?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const junk = body.junk !== false;
  const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : [])
    .map((d) => normalizeDomain(String(d)))
    .filter(Boolean)));
  if (domains.length === 0) return NextResponse.json({ error: "no valid domains" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const sheet = await AccountsSheet.findOne({ projectId }).select("junkDomains").lean<{ junkDomains?: string[] }>();
  const set = new Set((sheet?.junkDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));
  for (const d of domains) { if (junk) set.add(d); else set.delete(d); }
  const next = Array.from(set).sort();

  await AccountsSheet.updateOne(
    { projectId },
    { $set: { junkDomains: next, junkUpdatedAt: new Date(), junkUpdatedBy: actor.toLowerCase() }, $setOnInsert: { projectId, rows: [] } },
    { upsert: true },
  );
  await ProjectAccount.updateMany(
    { projectId, domain: { $in: domains } },
    { $set: { junk } },
  ).catch(() => undefined);

  void rebuildProjectAccounts(projectId).catch(() => {});
  return NextResponse.json({ ok: true, junk, count: next.length, domains });
}
