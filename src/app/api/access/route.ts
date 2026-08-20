import { NextRequest, NextResponse } from "next/server";
import { tenancyOf, companyScope, agencyPeopleFilter } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { ADMIN_TAB_KEYS } from "@/lib/admin-tabs";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  // Access Control decides who sees which tab inside the agency. An enterprise company
  // administers its own people — its members and its SDR projects are reached by opening
  // the company, not by appearing in a list of ours to be granted agency tabs.
  const t = await tenancyOf(actor);
  const scope = companyScope(t);
  const peopleScope = t.kind === "agency" ? await agencyPeopleFilter() : scope;
  const [users, projects] = await Promise.all([
    UserModel.find({ status: { $ne: "rejected" }, ...peopleScope })
      .select("name email role projectId accessTabs clientAccess canViewAllAttendance")
      .sort({ role: 1, name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string; projectId?: string; accessTabs?: string[]; clientAccess?: Record<string, string>; canViewAllAttendance?: boolean }>>(),
    Project.find(scope).select("id clientName clientPortalTabs").sort({ clientName: 1 }).lean<Array<{ id: string; clientName?: string; clientPortalTabs?: string[] }>>(),
  ]);

  return NextResponse.json({
    users: users.map((u) => ({
      name: u.name || "",
      email: (u.email || "").toLowerCase(),
      role: u.role || "pod",
      projectId: u.projectId || "",
      accessTabs: Array.isArray(u.accessTabs) ? u.accessTabs : null,
      clientAccess: u.clientAccess && typeof u.clientAccess === "object" ? u.clientAccess : {},
      canViewAllAttendance: !!u.canViewAllAttendance,
    })),
    projects: projects.map((p) => ({ id: p.id, clientName: p.clientName || p.id, clientPortalTabs: Array.isArray(p.clientPortalTabs) ? p.clientPortalTabs : null })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  const target = String(body.targetEmail || "").toLowerCase().trim();
  if (!target) return NextResponse.json({ error: "targetEmail required" }, { status: 400 });

  await connectDB();
  const set: Record<string, unknown> = {};
  if (body.accessTabs === null) {
    set.accessTabs = undefined;
  } else if (Array.isArray(body.accessTabs)) {
    set.accessTabs = (body.accessTabs as unknown[]).map(String).filter((k) => ADMIN_TAB_KEYS.includes(k));
  }
  if (body.clientAccess && typeof body.clientAccess === "object") {
    const clean: Record<string, string> = {};
    for (const [pid, lvl] of Object.entries(body.clientAccess as Record<string, unknown>)) {
      const v = String(lvl);
      if (v === "read" || v === "none" || v === "write") clean[pid] = v;
    }
    set.clientAccess = clean;
  }
  if (typeof body.canViewAllAttendance === "boolean") {
    set.canViewAllAttendance = body.canViewAllAttendance;
  }
  if (Object.keys(set).length === 0) return NextResponse.json({ ok: true, unchanged: true });

  const unset: Record<string, "" > = {};
  if (set.accessTabs === undefined) { delete set.accessTabs; unset.accessTabs = ""; }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;

  await UserModel.updateOne({ email: target }, update);
  return NextResponse.json({ ok: true });
}
