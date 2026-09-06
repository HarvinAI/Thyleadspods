import { NextRequest, NextResponse } from "next/server";
import { tenancyOf, companyScope, agencyPeopleFilter } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { ADMIN_TAB_KEYS } from "@/lib/admin-tabs";
import mongoose from "mongoose";
import { ENTERPRISE_ADMIN_TABS, tabsForEnterpriseRole, asEnterpriseRole } from "@/lib/enterprise";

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
  // Access Control decides who sees which tab. The agency's own people come first; a
  // company's members are listed after them, grouped by company, because a superadmin
  // administers the platform and that includes being able to see and adjust what a
  // customer's team can open — which used to be settable only by their role.
  const t = await tenancyOf(actor);
  const scope = companyScope(t);
  const peopleScope = t.kind === "agency" ? await agencyPeopleFilter() : scope;
  const [users, entUsers, companies, projects] = await Promise.all([
    UserModel.find({ status: { $ne: "rejected" }, ...peopleScope })
      .select("name email role projectId accessTabs clientAccess canViewAllAttendance")
      .sort({ role: 1, name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string; projectId?: string; accessTabs?: string[]; clientAccess?: Record<string, string>; canViewAllAttendance?: boolean }>>(),
    t.kind === "agency"
      ? UserModel.find({ accountType: "enterprise", status: { $ne: "rejected" } })
        .select("name email entRole companyId accessTabsOverride")
        .sort({ companyId: 1, name: 1 })
        .lean<Array<{ name?: string; email?: string; entRole?: string; companyId?: string; accessTabsOverride?: string[] }>>()
      : Promise.resolve([]),
    t.kind === "agency"
      ? mongoose.connection.db!.collection("enterprisecompanies").find({}).toArray()
      : Promise.resolve([] as Array<Record<string, unknown>>),
    Project.find(scope).select("id clientName clientPortalTabs").sort({ clientName: 1 }).lean<Array<{ id: string; clientName?: string; clientPortalTabs?: string[] }>>(),
  ]);

  const companyName = new Map<string, string>();
  for (const c of companies) {
    const id = String((c as { companyId?: unknown }).companyId || "");
    if (id) companyName.set(id, String((c as { name?: unknown }).name || id));
  }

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
    // Kept in their own list rather than mixed into the agency's: the tabs that mean
    // anything to them are the company surface, not the agency catalog, and a null
    // override means "whatever this role gets" rather than "nothing".
    enterpriseUsers: entUsers.map((u) => ({
      name: u.name || "",
      email: (u.email || "").toLowerCase(),
      entRole: u.entRole || "sdr",
      companyId: u.companyId || "",
      companyName: companyName.get(u.companyId || "") || (u.companyId || ""),
      roleTabs: tabsForEnterpriseRole(asEnterpriseRole(u.entRole)),
      accessTabs: Array.isArray(u.accessTabsOverride) && u.accessTabsOverride.length > 0 ? u.accessTabsOverride : null,
    })),
    enterpriseTabs: ENTERPRISE_ADMIN_TABS,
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
  const unset: Record<string, string> = {};

  // An enterprise account's grant lives in its own field, validated against the company
  // surface rather than the agency catalog — the two tab vocabularies barely overlap, and
  // checking one against the other would silently drop every valid choice.
  const targetDoc = await UserModel.findOne({ email: target }).select("accountType").lean<{ accountType?: string } | null>();
  const isEnterpriseTarget = targetDoc?.accountType === "enterprise";

  if (body.accessTabs === null) {
    // Back to whatever the role defines, rather than to nothing.
    if (isEnterpriseTarget) unset.accessTabsOverride = "";
    else set.accessTabs = undefined;
  } else if (Array.isArray(body.accessTabs)) {
    const raw = (body.accessTabs as unknown[]).map(String);
    if (isEnterpriseTarget) {
      const clean = raw.filter((k) => ENTERPRISE_ADMIN_TABS.includes(k));
      // An empty grant would lock the person out of their own workspace entirely, with no
      // way back in from their side. Clearing the override is the way to say "role default".
      if (clean.length === 0) unset.accessTabsOverride = "";
      else set.accessTabsOverride = clean;
    } else {
      set.accessTabs = raw.filter((k) => ADMIN_TAB_KEYS.includes(k));
    }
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
  // Clearing a grant is a change with nothing in `set` — the early return used to treat
  // that as "nothing to do" and quietly keep the old one.
  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  if (set.accessTabs === undefined && "accessTabs" in set) { delete set.accessTabs; unset.accessTabs = ""; }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;

  await UserModel.updateOne({ email: target }, update);
  return NextResponse.json({ ok: true });
}
