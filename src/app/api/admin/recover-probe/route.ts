import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientDetail from "@/lib/models/client-detail";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

type Model = {
  countDocuments: (f: Record<string, unknown>) => Promise<number>;
  distinct: (field: string) => Promise<unknown[]>;
};

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();

  const COLLS: Array<[string, Model]> = [
    ["projectAccounts", ProjectAccount as unknown as Model],
    ["accountsSheets", AccountsSheet as unknown as Model],
    ["leadsSheets", LeadsSheet as unknown as Model],
    ["clientCampaigns", ClientCampaign as unknown as Model],
    ["campaignSnapshots", CampaignSnapshot as unknown as Model],
    ["clientDetails", ClientDetail as unknown as Model],
  ];

  // Landscape: every projectId that still has data in each collection.
  const byCollection: Record<string, unknown[]> = {};
  const allProjectIds = new Set<string>();
  for (const [label, model] of COLLS) {
    try {
      const ids = await model.distinct("projectId");
      byCollection[label] = ids;
      ids.forEach((x) => x && allProjectIds.add(String(x)));
    } catch (e) {
      byCollection[label] = [`ERR: ${e instanceof Error ? e.message : e}`];
    }
  }

  const projects = await Project.find({}).select("id clientName").lean<{ id?: string; clientName?: string }[]>();
  const clientUsers = await UserModel.find({ role: "client" }).select("email projectId orgRole status").lean<{ email?: string; projectId?: string; orgRole?: string; status?: string }[]>();

  // Anything that looks like Thyleads.
  const hint = /thyleads|p1/i;
  const suspects = [...allProjectIds].filter((p) => hint.test(p));
  const perSuspect: Record<string, Record<string, number>> = {};
  for (const pid of suspects) {
    perSuspect[pid] = {};
    for (const [label, model] of COLLS) {
      try { perSuspect[pid][label] = await model.countDocuments({ projectId: pid }); }
      catch { perSuspect[pid][label] = -1; }
    }
  }

  const tombstones = await DeletedSeedEmail.find({}).select("email deletedAt deletedBy").sort({ deletedAt: -1 }).limit(20)
    .lean<{ email?: string; deletedAt?: Date; deletedBy?: string }[]>();

  return NextResponse.json({
    ok: true,
    projectsInProjectCollection: projects.map((p) => ({ id: p.id, clientName: p.clientName })),
    allProjectIdsWithData: [...allProjectIds].sort(),
    byCollection,
    thyleadsSuspects: perSuspect,
    clientUsers: clientUsers.map((u) => ({ email: u.email, projectId: u.projectId, orgRole: u.orgRole, status: u.status })),
    recentTombstones: tombstones,
  });
}
