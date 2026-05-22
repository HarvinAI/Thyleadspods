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
  const [leads, accounts, projects, detailAgg] = await Promise.all([
    Lead.find({}).sort({ createdAt: -1 }).lean<{
      leadId: string; email: string; fullName: string; firstName: string; lastName: string;
      jobTitle: string; linkedinUrl: string; accountId: string; phone: string; domain: string; createdAt?: Date;
    }[]>(),
    Account.find({}).select("accountId companyName domain").lean<{ accountId: string; companyName: string; domain: string }[]>(),
    Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>(),
    ClientDetail.aggregate<{ _id: string; projectIds: string[] }>([
      { $match: { leadId: { $ne: "" } } },
      { $group: { _id: "$leadId", projectIds: { $addToSet: "$projectId" } } },
    ]),
  ]);

  const accountById = new Map<string, { accountId: string; companyName: string; domain: string }>();
  for (const a of accounts) accountById.set(a.accountId, a);

  const clientNameById = new Map<string, string>();
  for (const p of projects) clientNameById.set(p.id, p.clientName || p.id);

  const projectsByLead = new Map<string, string[]>();
  for (const r of detailAgg) projectsByLead.set(r._id, r.projectIds);

  const rows = leads.map((l) => {
    const projectIds = projectsByLead.get(l.leadId) || [];
    const clients = projectIds
      .map((pid) => ({ projectId: pid, clientName: clientNameById.get(pid) || pid }))
      .sort((x, y) => x.clientName.localeCompare(y.clientName));
    const acc = accountById.get(l.accountId);
    return {
      leadId: l.leadId,
      email: l.email,
      fullName: l.fullName || [l.firstName, l.lastName].filter(Boolean).join(" "),
      jobTitle: l.jobTitle || "",
      linkedinUrl: l.linkedinUrl || "",
      phone: l.phone || "",
      domain: l.domain || "",
      account: acc ? { accountId: acc.accountId, companyName: acc.companyName || "", domain: acc.domain || "" } : null,
      clientCount: clients.length,
      clients,
      createdAt: l.createdAt ? l.createdAt.toISOString() : null,
    };
  });

  rows.sort((a, b) => b.clientCount - a.clientCount || a.fullName.localeCompare(b.fullName));

  return NextResponse.json({
    leads: rows,
    totals: {
      leads: rows.length,
      accounts: new Set(rows.map((r) => r.account?.accountId).filter(Boolean)).size,
      clientsRepresented: new Set(rows.flatMap((r) => r.clients.map((c) => c.projectId))).size,
    },
  });
}
