import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";

// One rule for "whose data is this?", applied wherever a query would otherwise sweep the
// whole database.
//
// The agency and each enterprise company are separate tenants that happen to share the
// same collections. Every list endpoint therefore needs the same filter, and writing it
// per-route is how one gets forgotten — which is exactly what happened: the Members page
// listed another company's SDRs alongside the agency's own staff.

export type Tenancy =
  | { kind: "agency" }
  | { kind: "enterprise"; companyId: string };

/** Which tenant the acting user belongs to. Unknown/absent actors are treated as agency. */
export async function tenancyOf(actorEmail: string): Promise<Tenancy> {
  const e = String(actorEmail || "").trim().toLowerCase();
  if (!e) return { kind: "agency" };
  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("accountType companyId")
    .lean<{ accountType?: string; companyId?: string } | null>();
  return u?.accountType === "enterprise" && u.companyId
    ? { kind: "enterprise", companyId: u.companyId }
    : { kind: "agency" };
}

/**
 * Mongo fragment restricting a collection that carries `companyId`.
 *
 * Agency rows predate the field, so "no companyId" and "empty companyId" both mean the
 * agency — matching on absence alone would hide every record written before enterprise
 * existed.
 */
export function companyScope(t: Tenancy): Record<string, unknown> {
  return t.kind === "enterprise"
    ? { companyId: t.companyId }
    : { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] };
}

export async function scopeFor(actorEmail: string): Promise<Record<string, unknown>> {
  return companyScope(await tenancyOf(actorEmail));
}

/** The project ids this actor may see — the basis for every cross-project "master" view. */
export async function visibleProjectIds(actorEmail: string): Promise<string[]> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const rows = await Project.find(companyScope(t)).select("id").lean<Array<{ id: string }>>();
  return rows.map((r) => r.id).filter(Boolean);
}

/** True when this actor may see a specific project. */
export async function canSeeProject(actorEmail: string, projectId: string): Promise<boolean> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
  if (!p) return false;
  const owner = p.companyId || "";
  return t.kind === "enterprise" ? owner === t.companyId : owner === "";
}
