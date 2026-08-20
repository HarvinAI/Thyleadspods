import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import Organization from "@/lib/models/organization";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { ensureOrganization, orgUsedSeats } from "@/lib/org";

export const dynamic = "force-dynamic";

/**
 * Every paying account on the platform, with its plan and its seats.
 *
 * "Account" is the unit here, and it is deliberately not "user". This endpoint used to
 * create one Organization per client LOGIN and list the result, which meant an enterprise
 * company's four SDRs — Rahul Verma, Arjun Mehta, Priya Sharma, Lena Fischer — each got
 * their own row and the page read as a list of people you could sell seats to. Seats are
 * sold to a company; the company is the row.
 *
 * Two kinds of account exist and both belong here, because both hold a plan:
 *   - client     — a company the agency runs outbound for. Its seats are portal viewers.
 *   - enterprise — a company running its own outbound. Its seats are SDRs.
 */

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // ── Client accounts ───────────────────────────────────────────────────────
  // An enterprise company's SDRs are modelled as projects so they can reuse the client
  // dashboard, and each got a portal login with it. That makes them look exactly like
  // agency clients from here, so the company marker is what separates them — and it is
  // read before anything is created, not after.
  const projects = await Project.find({}).select("id clientName clientId archived companyId")
    .lean<{ id: string; clientName?: string; clientId?: string; archived?: boolean; companyId?: string }[]>();
  const projById = new Map(projects.map((p) => [p.id, p]));
  const agencyProjectIds = new Set(projects.filter((p) => !p.companyId).map((p) => p.id));

  const clients = await UserModel.find({ role: "client" }).select("email projectId name")
    .lean<{ email?: string; projectId?: string; name?: string }[]>();

  for (const c of clients) {
    if (!c.projectId || !agencyProjectIds.has(c.projectId)) continue;
    const p = projById.get(c.projectId);
    await ensureOrganization(
      { id: c.projectId, clientName: p?.clientName || c.name, clientId: p?.clientId, adminEmail: c.email },
      actor,
    ).catch(() => null);
  }

  const orgs = await Organization.find({}).sort({ createdAt: -1 })
    .lean<Array<{ orgId: string; projectId: string; name: string; adminEmail: string; plan: string; seats: number; createdAt?: Date }>>();

  const clientRows = await Promise.all(
    orgs
      // Rows written before the split above still exist for SDR projects; they are not
      // accounts and must not reappear just because they are in the collection.
      .filter((o) => agencyProjectIds.has(o.projectId))
      .map(async (o) => {
        const used = await orgUsedSeats(o.orgId);
        const p = projById.get(o.projectId);
        const seats = o.seats ?? 0;
        return {
          kind: "client" as const,
          id: o.orgId,
          orgId: o.orgId,
          projectId: o.projectId,
          name: o.name || p?.clientName || "",
          domain: "",
          logoUrl: "",
          adminEmail: o.adminEmail || "",
          plan: o.plan || "custom",
          seats,
          used,
          available: Math.max(0, seats - used),
          archived: !!p?.archived,
          createdAt: o.createdAt || null,
        };
      }),
  );

  // ── Enterprise accounts ───────────────────────────────────────────────────
  const companies = await EnterpriseCompany.find({}).sort({ createdAt: -1 })
    .lean<Array<{ companyId: string; name: string; domain?: string; logoUrl?: string; ownerEmail?: string; seats?: number; plan?: string; createdAt?: Date }>>();

  const memberCounts = await UserModel.aggregate<{ _id: string; n: number }>([
    { $match: { companyId: { $nin: [null, ""] }, accountType: "enterprise", status: { $ne: "rejected" } } },
    { $group: { _id: "$companyId", n: { $sum: 1 } } },
  ]).catch(() => [] as Array<{ _id: string; n: number }>);
  const usedByCompany = new Map(memberCounts.map((m) => [m._id, m.n]));

  const enterpriseRows = companies.map((c) => {
    const seats = c.seats ?? 0;
    const used = usedByCompany.get(c.companyId) ?? 0;
    return {
      kind: "enterprise" as const,
      id: c.companyId,
      orgId: c.companyId,
      projectId: "",
      name: c.name || "",
      domain: c.domain || "",
      logoUrl: c.logoUrl || "",
      adminEmail: c.ownerEmail || "",
      plan: c.plan || "enterprise",
      seats,
      used,
      available: Math.max(0, seats - used),
      archived: false,
      createdAt: c.createdAt || null,
    };
  });

  const organizations = [...clientRows, ...enterpriseRows];
  return NextResponse.json({ organizations });
}
