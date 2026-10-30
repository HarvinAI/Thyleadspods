import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { activeImpersonation } from "@/lib/tenancy";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { headers } from "next/headers";
import { aeIdentity } from "@/lib/enterprise/ae-scope";

export type SdrIdentity = {
  actor: string;
  email: string;
  name: string;
  companyId: string;
  projectIds: string[];
  projects: Array<{ id: string; clientName: string }>;
  viaImpersonation: boolean;
  head?: boolean;
};

export async function sdrIdentity(actorEmail: string, opts: { allowAe?: boolean; allowHead?: boolean } = {}): Promise<SdrIdentity | null> {
  const own = await sdrOnlyIdentity(actorEmail);
  if (own) return own;
  if (opts.allowHead) {
    const head = await headIdentity(actorEmail);
    if (head) return head;
  }
  if (!opts.allowAe) return null;
  const ae = await aeIdentity(actorEmail);
  if (!ae) return null;
  return {
    actor: ae.actor, email: ae.email, name: ae.name, companyId: ae.companyId,
    projectIds: ae.projectIds, projects: ae.projects, viaImpersonation: ae.viaImpersonation,
  };
}

async function headIdentity(actorEmail: string): Promise<SdrIdentity | null> {
  const actor = String(actorEmail || "").trim().toLowerCase();
  if (!actor) return null;
  const head = await enterpriseActor(actor);
  if (!head || head.entRole !== "ent_admin" || !head.companyId) return null;
  await connectDB();
  const projects = await Project.find({ companyId: head.companyId }).select("id clientName").sort({ clientName: 1 })
    .lean<Array<{ id: string; clientName?: string }>>();
  return {
    actor,
    email: String(head.email || actor).toLowerCase(),
    name: head.name || head.email || actor,
    companyId: head.companyId,
    projectIds: projects.map((p) => p.id).filter(Boolean),
    projects: projects.map((p) => ({ id: p.id, clientName: p.clientName || p.id })),
    viaImpersonation: !!head.impersonating,
    head: true,
  };
}

export function narrowToWorkspace(me: SdrIdentity, workspace: string): SdrIdentity {
  const ws = String(workspace || "").trim();
  if (!me.head || !ws || !me.projectIds.includes(ws)) return me;
  return { ...me, projectIds: [ws], projects: me.projects.filter((p) => p.id === ws) };
}

async function sdrOnlyIdentity(actorEmail: string): Promise<SdrIdentity | null> {
  const actor = String(actorEmail || "").trim().toLowerCase();
  if (!actor) return null;
  await connectDB();
  const me = await UserModel.findOne({ email: actor })
    .select("email name accountType companyId entRole")
    .lean<{ email: string; name?: string; accountType?: string; companyId?: string; entRole?: string } | null>();
  if (!me) return null;

  let email = "";
  let companyId = "";
  let viaImpersonation = false;
  let asSdr = "";
  try { asSdr = ((await headers()).get("x-harvin-as-sdr") || "").toLowerCase().trim(); } catch {}
  const head = asSdr ? await enterpriseActor(actor) : null;
  const viewed = head && (head.entRole === "ent_admin" || head.entRole === "ae")
    ? await UserModel.findOne({ email: asSdr, companyId: head.companyId, accountType: "enterprise", entRole: "sdr" }).select("email").lean<{ email: string } | null>()
    : null;
  if (viewed && head) {
    email = viewed.email.toLowerCase();
    companyId = head.companyId;
    viaImpersonation = true;
  } else if (me.accountType === "enterprise" && me.entRole === "sdr" && me.companyId) {
    email = me.email;
    companyId = me.companyId;
  } else {
    const acting = await activeImpersonation(actor);
    if (!acting || acting.role !== "sdr" || !acting.as) return null;
    email = acting.as;
    companyId = acting.companyId;
    viaImpersonation = true;
  }

  const sdr = email === me.email ? me : await UserModel.findOne({ email, companyId }).select("email name").lean<{ email: string; name?: string } | null>();
  if (!sdr) return null;
  const projects = await Project.find({ companyId, sdrEmail: email }).select("id clientName").lean<Array<{ id: string; clientName?: string }>>();
  return {
    actor,
    email,
    name: sdr.name || email,
    companyId,
    projectIds: projects.map((p) => p.id).filter(Boolean),
    projects: projects.map((p) => ({ id: p.id, clientName: p.clientName || p.id })),
    viaImpersonation,
  };
}
