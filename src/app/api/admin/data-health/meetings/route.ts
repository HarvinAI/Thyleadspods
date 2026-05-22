import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import Account from "@/lib/models/account";
import Lead from "@/lib/models/lead";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 30;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const [projects, totalDetails, accountTotal, leadTotal, distinctProjects] = await Promise.all([
    Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>(),
    ClientDetail.countDocuments({}),
    Account.countDocuments({}),
    Lead.countDocuments({}),
    ClientDetail.distinct("projectId"),
  ]);

  const perProject = await ClientDetail.aggregate<{
    _id: string;
    total: number;
    withAccountId: number;
    withGlobalAccountId: number;
    withLeadId: number;
    withGlobalLeadId: number;
    withEmail: number;
    withCompany: number;
  }>([
    {
      $group: {
        _id: "$projectId",
        total: { $sum: 1 },
        withAccountId: { $sum: { $cond: [{ $ne: ["$accountId", ""] }, 1, 0] } },
        withGlobalAccountId: {
          $sum: {
            $cond: [
              { $regexMatch: { input: { $ifNull: ["$accountId", ""] }, regex: /^ACC-/ } },
              1, 0,
            ],
          },
        },
        withLeadId: { $sum: { $cond: [{ $ne: ["$leadId", ""] }, 1, 0] } },
        withGlobalLeadId: {
          $sum: {
            $cond: [
              { $regexMatch: { input: { $ifNull: ["$leadId", ""] }, regex: /^LD-/ } },
              1, 0,
            ],
          },
        },
        withEmail: { $sum: { $cond: [{ $ne: ["$contactEmail", ""] }, 1, 0] } },
        withCompany: { $sum: { $cond: [{ $ne: ["$companyName", ""] }, 1, 0] } },
      },
    },
    { $sort: { total: -1 } },
  ]);

  const projectMap = new Map<string, string>();
  for (const p of projects) projectMap.set(p.id, p.clientName || p.id);

  const rows = perProject.map((r) => ({
    projectId: r._id,
    clientName: projectMap.get(r._id) || r._id,
    total: r.total,
    withEmail: r.withEmail,
    withCompany: r.withCompany,
    withAccountId: r.withAccountId,
    withGlobalAccountId: r.withGlobalAccountId,
    withLeadId: r.withLeadId,
    withGlobalLeadId: r.withGlobalLeadId,
    pendingAccountFill: r.total - r.withGlobalAccountId,
    pendingLeadFill: r.total - r.withGlobalLeadId,
  }));

  for (const p of projects) {
    if (!rows.some((r) => r.projectId === p.id)) {
      rows.push({
        projectId: p.id,
        clientName: p.clientName || p.id,
        total: 0,
        withEmail: 0,
        withCompany: 0,
        withAccountId: 0,
        withGlobalAccountId: 0,
        withLeadId: 0,
        withGlobalLeadId: 0,
        pendingAccountFill: 0,
        pendingLeadFill: 0,
      });
    }
  }

  return NextResponse.json({
    totals: {
      projects: projects.length,
      clientDetails: totalDetails,
      distinctProjectsInDetails: distinctProjects.length,
      accounts: accountTotal,
      leads: leadTotal,
    },
    perProject: rows.sort((a, b) => b.total - a.total),
  });
}
