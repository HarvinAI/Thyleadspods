import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { activeImpersonation } from "@/lib/tenancy";

export type AeIdentity = {
  actor: string;
  email: string;
  name: string;
  title: string;
  companyId: string;
  projectIds: string[];
  projects: Array<{ id: string; clientName: string }>;
  viaImpersonation: boolean;
};

export async function aeIdentity(actorEmail: string): Promise<AeIdentity | null> {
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
  if (me.accountType === "enterprise" && me.entRole === "ae" && me.companyId) {
    email = me.email.toLowerCase();
    companyId = me.companyId;
  } else {
    const acting = await activeImpersonation(actor);
    if (!acting || acting.role !== "ae" || !acting.as) return null;
    email = acting.as.toLowerCase();
    companyId = acting.companyId;
    viaImpersonation = true;
  }

  const ae = await UserModel.findOne({ email, companyId, entRole: "ae" })
    .select("email name jobTitle")
    .lean<{ email: string; name?: string; jobTitle?: string } | null>();
  if (!ae) return null;
  const projects = await Project.find({ companyId }).select("id clientName").lean<Array<{ id: string; clientName?: string }>>();
  return {
    actor,
    email,
    name: ae.name || email.split("@")[0],
    title: ae.jobTitle || "Account Executive",
    companyId,
    projectIds: projects.map((p) => p.id).filter(Boolean),
    projects: projects.map((p) => ({ id: p.id, clientName: p.clientName || p.id })),
    viaImpersonation,
  };
}
