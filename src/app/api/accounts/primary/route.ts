import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain, groupAccountRows } from "@/lib/accounts-domain";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type StoredRow = { domain: string; company: string; dnc: boolean; rootKey: string };

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domain?: string; primary?: boolean };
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
  const domain = normalizeDomain(String(body.domain || ""));
  if (!domain) {
    return NextResponse.json({ error: "domain required" }, { status: 400 });
  }
  const makePrimary = body.primary !== false;

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  await migrateLegacyGlobalSheet();

  const sheet = await AccountsSheet.findOne({ projectId }).select("rows primaryDomains").lean<{ rows?: StoredRow[]; primaryDomains?: string[] }>();
  const current = new Set((sheet?.primaryDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));

  if (makePrimary) {
    const rows = (sheet?.rows || []).filter((r) => !r.dnc);
    const groups = groupAccountRows(rows);
    const group = groups.find((g) => g.some((r) => normalizeDomain(r.domain) === domain));
    if (group) {
      for (const r of group) current.delete(normalizeDomain(r.domain));
    }
    current.add(domain);
  } else {
    current.delete(domain);
  }

  const next = Array.from(current);
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { primaryDomains: next }, $setOnInsert: { projectId, rows: [], manualDnc: [] } },
    { upsert: true },
  );

  return NextResponse.json({ ok: true, primaryDomains: next });
}
