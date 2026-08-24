import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

/**
 * Turn the Dialer tab on for every client that already has a configured tab set.
 *
 * A one-off, because the tab list is stored per client: adding a tab to the registry does
 * not reach clients who already have an explicit configuration, and every one of them
 * does. Written as an endpoint rather than a migration so it can be re-run and reported
 * on, and reversed with ?off=.
 *
 * Scoped to agency projects — an enterprise company's SDR workspaces are not clients and
 * have no calling of their own.
 */

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const off = (req.nextUrl.searchParams.get("off") || "").trim();
  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();

  // Agency projects only — an enterprise company's SDR workspaces are not clients. Prod
  // has a shared helper for this; here the condition is written out.
  const AGENCY_ONLY = { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] };
  const projects = await Project.find({ ...AGENCY_ONLY, clientPortalTabs: { $type: "array" } })
    .select("id clientName clientPortalTabs")
    .lean<Array<{ id: string; clientName?: string; clientPortalTabs?: string[] }>>();

  let added = 0, removed = 0, already = 0;
  const changed: Array<{ id: string; clientName?: string; action: string }> = [];

  for (const p of projects) {
    const tabs = Array.isArray(p.clientPortalTabs) ? p.clientPortalTabs : [];
    // A client with no explicit configuration falls back to the defaults, so adding a tab
    // to an empty list would silently take away everything else they see.
    if (tabs.length === 0) continue;
    const has = tabs.includes("dialer");

    if (off && (p.id === off || p.clientName === off)) {
      if (has && !dryRun) await Project.updateOne({ id: p.id }, { $pull: { clientPortalTabs: "dialer" } });
      if (has) { removed++; changed.push({ id: p.id, clientName: p.clientName, action: "removed dialer" }); }
    } else if (!has) {
      if (!dryRun) await Project.updateOne({ id: p.id }, { $addToSet: { clientPortalTabs: "dialer" } });
      added++;
      changed.push({ id: p.id, clientName: p.clientName, action: "added dialer" });
    } else {
      already++;
    }
  }

  return NextResponse.json({ ok: true, dryRun, off: off || null, projects: projects.length, added, removed, already, changed });
}
