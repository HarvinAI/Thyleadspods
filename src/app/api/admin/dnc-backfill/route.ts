import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import AccountsSheet from "@/lib/models/accounts-sheet";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { meetingDomainOf } from "@/lib/meeting-account-key";
import { isDemoProject } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Apply "a company we have met is not a cold prospect" to the meetings that already happened.
 *
 * The rule itself runs on save, so it only ever covered meetings touched after it shipped.
 * Everything older — hundreds of companies already met — stayed campaignable, which is the
 * state the rule exists to prevent.
 *
 * Superadmin only, and dry by default. This writes to every client's DNC list at once, so
 * the shape of it should be read before it is run: `dryRun` reports exactly what would be
 * added, per project, and changes nothing.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (actor !== SUPERADMIN_EMAIL) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Dry unless explicitly told otherwise, so a mistyped call reports rather than writes.
  const dryRun = body.dryRun !== false;
  const onlyProject = String(body.projectId || "").trim();

  await connectDB();

  /**
   * Agency clients only.
   *
   * Prod and stage share one database, so an unqualified Project.find returns every
   * enterprise workspace as well — the dry run duly offered to put 21 domains on the demo
   * company's DNC list and 1 on a real customer's. An enterprise workspace is somebody
   * else's book of accounts; the agency's backfill has no business writing to it.
   */
  const AGENCY_ONLY = { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] };
  const projects = await Project.find(onlyProject ? { id: onlyProject, ...AGENCY_ONLY } : AGENCY_ONLY)
    .select("id clientName")
    .lean<Array<{ id: string; clientName?: string }>>();

  const report: Array<{ projectId: string; clientName: string; meetings: number; domains: number; newToDnc: number; added?: number }> = [];
  let totalNew = 0;

  for (const p of projects) {
    // The synthetic demo client is not a real book of accounts.
    if (isDemoProject(p.id)) continue;

    const done = await ClientDetail.find({ projectId: p.id, meetingStatus: "done" })
      .select("contactEmail")
      .lean<Array<{ contactEmail?: string }>>();
    if (done.length === 0) continue;

    const domains = Array.from(
      new Set(done.map((d) => meetingDomainOf(String(d.contactEmail || ""))).filter(Boolean)),
    );
    if (domains.length === 0) continue;

    const sheet = await AccountsSheet.findOne({ projectId: p.id })
      .select("manualDnc")
      .lean<{ manualDnc?: string[] } | null>();
    const already = new Set((sheet?.manualDnc || []).map((d) => String(d || "").toLowerCase()));
    const fresh = domains.filter((d) => !already.has(d));

    const row = {
      projectId: p.id,
      clientName: p.clientName || p.id,
      meetings: done.length,
      domains: domains.length,
      newToDnc: fresh.length,
    } as { projectId: string; clientName: string; meetings: number; domains: number; newToDnc: number; added?: number };

    if (!dryRun && fresh.length > 0) {
      const res = await addDomainsToDnc(p.id, fresh, actor);
      row.added = res.added.length;
    }

    totalNew += fresh.length;
    report.push(row);
  }

  report.sort((a, b) => b.newToDnc - a.newToDnc);
  return NextResponse.json({
    ok: true,
    dryRun,
    projects: report.length,
    totalNewToDnc: totalNew,
    report,
  });
}
