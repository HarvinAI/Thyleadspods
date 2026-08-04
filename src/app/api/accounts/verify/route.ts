import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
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

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domains?: string[]; verified?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  const verified = body.verified !== false;
  if (verified) {
    if (role !== "superadmin" && role !== "admin" && role !== "pod") {
      return NextResponse.json({ error: "Only staff can push accounts to the Verified Database." }, { status: 403 });
    }
  } else if (role !== "superadmin") {
    return NextResponse.json({ error: "Only a super admin can remove data from the Verified Database." }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : [])
    .map((d) => normalizeDomain(String(d)))
    .filter(Boolean)));
  if (domains.length === 0) {
    return NextResponse.json({ error: "no valid domains" }, { status: 400 });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  await migrateLegacyGlobalSheet();

  const sheet = await AccountsSheet.findOne({ projectId }).select("verifiedDomains manualDnc").lean<{ verifiedDomains?: string[]; manualDnc?: string[] }>();
  const set = new Set((sheet?.verifiedDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));
  // A DNC account can never be verified — skip any domain that's on the manual DNC
  // list or flagged dnc on its account record.
  const dncSet = new Set((sheet?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const dncAccts = await ProjectAccount.find({ projectId, domain: { $in: domains }, dnc: true }).select("domain").lean<{ domain?: string }[]>();
  for (const a of dncAccts) { const d = normalizeDomain(a.domain || ""); if (d) dncSet.add(d); }
  const skippedDnc: string[] = [];
  for (const d of domains) {
    if (verified) {
      if (dncSet.has(d)) { skippedDnc.push(d); continue; }
      set.add(d);
    } else {
      set.delete(d);
    }
  }
  const next = Array.from(set).sort();

  await AccountsSheet.updateOne(
    { projectId },
    {
      $set: {
        verifiedDomains: next,
        verifiedUpdatedAt: new Date(),
        verifiedUpdatedBy: actor.toLowerCase(),
      },
      $setOnInsert: { projectId, rows: [] },
    },
    { upsert: true },
  );

  // Immediate flag update so the next page fetch is correct without waiting for
  // the full rebuild; the rebuild then re-derives verified from the sheet above.
  // DNC domains are excluded from a verify so they never land in the Verified DB.
  const applyDomains = verified ? domains.filter((d) => !dncSet.has(d)) : domains;
  if (applyDomains.length > 0) {
    await ProjectAccount.updateMany(
      { projectId, domain: { $in: applyDomains } },
      { $set: { verified, verifiedAt: verified ? new Date() : null, verifiedBy: verified ? actor.toLowerCase() : "" } },
    ).catch(() => undefined);
  }

  void rebuildProjectAccounts(projectId).catch(() => {});
  return NextResponse.json({ ok: true, verified, count: next.length, domains: applyDomains, skippedDnc });
}
