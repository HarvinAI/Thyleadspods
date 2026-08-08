import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain } from "@/lib/accounts-domain";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

async function actorInfo(email: string): Promise<{ role: string; projectId: string }> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return { role: "", projectId: "" };
  if (e === SUPERADMIN_EMAIL) return { role: "superadmin", projectId: "" };
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role projectId").lean<{ role?: string; projectId?: string }>();
  return { role: u?.role || "", projectId: u?.projectId || "" };
}

// The client may manage the DNC list for their own project; staff for any project.
function canManageDnc(info: { role: string; projectId: string }, projectId: string): boolean {
  if (info.role === "superadmin" || info.role === "admin" || info.role === "pod") return true;
  return info.role === "client" && !!projectId && info.projectId === projectId;
}

function parseRawList(raw: string): string[] {
  const tokens = raw
    .split(/[\s,;\n\r\t]+/g)
    .map((t) => normalizeDomain(t))
    .filter((t) => t.length > 0);
  return Array.from(new Set(tokens)).sort();
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; raw?: string; entries?: string[]; add?: string[]; remove?: string[] };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const projectId = String(body.projectId || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  const info = await actorInfo(actor);
  if (!canManageDnc(info, projectId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  await migrateLegacyGlobalSheet();

  if (Array.isArray(body.add)) {
    const additions = parseRawList(body.add.join("\n"));
    if (additions.length === 0) {
      return NextResponse.json({ error: "no valid domains to add" }, { status: 400 });
    }
    const existingDoc = await AccountsSheet.findOne({ projectId }).select("manualDnc verifiedDomains verifiedLeadRowIds").lean<{ manualDnc?: string[]; verifiedDomains?: string[]; verifiedLeadRowIds?: string[] }>();
    const addSet = new Set(additions);
    const merged = Array.from(new Set([
      ...(existingDoc?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean),
      ...additions,
    ])).sort();
    // A DNC account leaves the Verified DB: drop its domains from verifiedDomains
    // and its leads from verifiedLeadRowIds.
    const nextVerifiedDomains = (existingDoc?.verifiedDomains || []).map((d) => normalizeDomain(d)).filter(Boolean).filter((d) => !addSet.has(d));
    const dncLeadRows = new Set((await AccountLeadLink.find({ projectId, accountDomain: { $in: additions } }).select("leadRowId").lean<{ leadRowId?: string }[]>()).map((l) => String(l.leadRowId || "")));
    const nextVerifiedLeadRowIds = (existingDoc?.verifiedLeadRowIds || []).map((r) => String(r)).filter((r) => r && !dncLeadRows.has(r));
    await AccountsSheet.updateOne(
      { projectId },
      {
        $set: { manualDnc: merged, verifiedDomains: nextVerifiedDomains, verifiedLeadRowIds: nextVerifiedLeadRowIds, manualDncUpdatedAt: new Date(), manualDncUpdatedBy: actor.toLowerCase() },
        $setOnInsert: { projectId, rows: [] },
      },
      { upsert: true },
    );
    // Immediate flags so the Verified DB reflects the change before the rebuild.
    await ProjectAccount.updateMany({ projectId, domain: { $in: additions } }, { $set: { dnc: true, verified: false, verifiedAt: null, verifiedBy: "" } }).catch(() => undefined);
    await AccountLeadLink.updateMany({ projectId, accountDomain: { $in: additions } }, { $set: { verified: false } }).catch(() => undefined);
    // A DNC'd domain that isn't already an account (e.g. added by hand in Settings, not
    // in any sheet) must still appear as an account in Data Building — create it as a
    // DNC account so it's visible there, not only on the Settings DNC list.
    const existingDomains = new Set(
      (await ProjectAccount.find({ projectId, domain: { $in: additions } }).select("domain").lean<{ domain?: string }[]>()).map((a) => normalizeDomain(a.domain || "")),
    );
    const toCreate = additions.filter((d) => d && !existingDomains.has(d));
    if (toCreate.length > 0) {
      const now = new Date();
      const companyFromDomain = (d: string) => { const base = d.replace(/^www\./, "").split(".")[0] || d; return base ? base.charAt(0).toUpperCase() + base.slice(1) : d; };
      await ProjectAccount.bulkWrite(
        toCreate.map((domain) => ({
          updateOne: {
            filter: { projectId, acctKey: domain },
            update: {
              $set: { projectId, domain, acctKey: domain, rootKey: domain, company: companyFromDomain(domain), dnc: true, verified: false, inSheet: false, syncedAt: now },
              $setOnInsert: { extras: {}, tags: [], leadCount: 0, leadList: [], score: 0, importedAt: now },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      ).catch(() => undefined);
    }
    void rebuildProjectAccounts(projectId).catch(() => {});
    return NextResponse.json({ ok: true, count: merged.length, added: additions.length, manualDnc: merged });
  }

  // Remove domains from the DNC list (un-DNC). They stay unverified until re-verified.
  if (Array.isArray(body.remove)) {
    const removals = parseRawList(body.remove.join("\n"));
    if (removals.length === 0) {
      return NextResponse.json({ error: "no valid domains to remove" }, { status: 400 });
    }
    const remSet = new Set(removals);
    const existingDoc = await AccountsSheet.findOne({ projectId }).select("manualDnc").lean<{ manualDnc?: string[] }>();
    const next = (existingDoc?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean).filter((d) => !remSet.has(d)).sort();
    await AccountsSheet.updateOne(
      { projectId },
      {
        $set: { manualDnc: next, manualDncUpdatedAt: new Date(), manualDncUpdatedBy: actor.toLowerCase() },
        $setOnInsert: { projectId, rows: [] },
      },
      { upsert: true },
    );
    await ProjectAccount.updateMany({ projectId, domain: { $in: removals } }, { $set: { dnc: false } }).catch(() => undefined);
    void rebuildProjectAccounts(projectId).catch(() => {});
    return NextResponse.json({ ok: true, count: next.length, removed: removals.length, manualDnc: next });
  }

  const source = typeof body.raw === "string"
    ? body.raw
    : Array.isArray(body.entries)
      ? body.entries.join("\n")
      : "";
  const manualDnc = parseRawList(source);

  await AccountsSheet.updateOne(
    { projectId },
    {
      $set: {
        manualDnc,
        manualDncUpdatedAt: new Date(),
        manualDncUpdatedBy: actor.toLowerCase(),
      },
      $setOnInsert: { projectId, rows: [] },
    },
    { upsert: true },
  );

  void rebuildProjectAccounts(projectId).catch(() => {});
  return NextResponse.json({ ok: true, count: manualDnc.length, manualDnc });
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const info = await actorInfo(actor);
  if (!canManageDnc(info, projectId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();
  const sheet = await AccountsSheet.findOne({ projectId }).select("manualDnc manualDncUpdatedAt manualDncUpdatedBy").lean<{ manualDnc?: string[]; manualDncUpdatedAt?: Date; manualDncUpdatedBy?: string }>();
  const manualDnc = (sheet?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean).sort();
  return NextResponse.json({
    manualDnc,
    count: manualDnc.length,
    updatedAt: sheet?.manualDncUpdatedAt ? sheet.manualDncUpdatedAt.toISOString() : null,
    updatedBy: sheet?.manualDncUpdatedBy || "",
  });
}
