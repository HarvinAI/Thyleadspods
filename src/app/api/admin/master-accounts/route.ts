import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Account from "@/lib/models/account";
import Lead from "@/lib/models/lead";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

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
  const [accounts, projects, leadAgg, detailAgg] = await Promise.all([
    Account.find({}).sort({ createdAt: -1 }).lean<{ accountId: string; domain: string; companyName: string; companyLinkedinUrl: string; createdAt?: Date }[]>(),
    Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>(),
    Lead.aggregate<{ _id: string; count: number }>([
      { $match: { accountId: { $ne: "" } } },
      { $group: { _id: "$accountId", count: { $sum: 1 } } },
    ]),
    ClientDetail.aggregate<{ _id: string; projectIds: string[] }>([
      { $match: { accountId: { $ne: "" } } },
      { $group: { _id: "$accountId", projectIds: { $addToSet: "$projectId" } } },
    ]),
  ]);

  const leadCountByAccount = new Map<string, number>();
  for (const r of leadAgg) leadCountByAccount.set(r._id, r.count);

  const clientNameById = new Map<string, string>();
  for (const p of projects) clientNameById.set(p.id, p.clientName || p.id);

  const projectsByAccount = new Map<string, string[]>();
  for (const r of detailAgg) projectsByAccount.set(r._id, r.projectIds);

  const rows = accounts.map((a) => {
    const projectIds = projectsByAccount.get(a.accountId) || [];
    const clients = projectIds
      .map((pid) => ({ projectId: pid, clientName: clientNameById.get(pid) || pid }))
      .sort((x, y) => x.clientName.localeCompare(y.clientName));
    return {
      accountId: a.accountId,
      domain: a.domain || "",
      companyName: a.companyName || "",
      companyLinkedinUrl: a.companyLinkedinUrl || "",
      leadCount: leadCountByAccount.get(a.accountId) || 0,
      clientCount: clients.length,
      clients,
      createdAt: a.createdAt ? a.createdAt.toISOString() : null,
    };
  });

  rows.sort((a, b) => b.leadCount - a.leadCount || a.companyName.localeCompare(b.companyName));

  return NextResponse.json({
    accounts: rows,
    totals: {
      accounts: rows.length,
      leads: rows.reduce((s, r) => s + r.leadCount, 0),
      clientsRepresented: new Set(rows.flatMap((r) => r.clients.map((c) => c.projectId))).size,
    },
  });
}
