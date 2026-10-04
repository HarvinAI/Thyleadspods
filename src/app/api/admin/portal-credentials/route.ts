import { NextRequest, NextResponse } from "next/server";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import PortalCredentialSend from "@/lib/models/portal-credential-send";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

type ProjectRow = {
  id: string;
  clientName?: string;
  portalCredentialsSentAt?: Date | string;
  portalCredentialsSentTo?: string[];
  portalCredentialsSentBy?: string;
  portalEmail?: string;
};

type PortalUserRow = { projectId?: string; email?: string };

type SendRow = {
  projectId: string;
  clientName?: string;
  portalEmail?: string;
  recipients?: string[];
  sentBy?: string;
  sentAt?: Date | string;
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  let role = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!role) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    role = u?.role || "";
  }
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }

  const projects = await Project.find(AGENCY_PROJECTS)
    .select("id clientName portalCredentialsSentAt portalCredentialsSentTo portalCredentialsSentBy portalEmail")
    .lean<ProjectRow[]>();

  const portalUsers = await UserModel.find({ role: "client" })
    .select("projectId email")
    .lean<PortalUserRow[]>();
  const portalByProject = new Map<string, string>();
  for (const u of portalUsers) {
    if (u.projectId && u.email) portalByProject.set(u.projectId, u.email);
  }

  const recentSends = await PortalCredentialSend.find({})
    .sort({ sentAt: -1 })
    .limit(200)
    .lean<SendRow[]>();
  const historyByProject = new Map<string, SendRow[]>();
  for (const s of recentSends) {
    const arr = historyByProject.get(s.projectId) || [];
    arr.push(s);
    historyByProject.set(s.projectId, arr);
  }

  const sent: Array<{
    projectId: string;
    clientName: string;
    portalEmail: string;
    lastSentAt: string | null;
    lastSentTo: string[];
    lastSentBy: string;
    history: Array<{ sentAt: string | null; recipients: string[]; sentBy: string }>;
    hasPortalUser: boolean;
  }> = [];
  const pending: Array<{ projectId: string; clientName: string; hasPortalUser: boolean; portalEmail: string }> = [];

  for (const p of projects) {
    const hist = historyByProject.get(p.id) || [];
    const portalEmail = portalByProject.get(p.id) || p.portalEmail || "";
    const lastSentAt = p.portalCredentialsSentAt
      ? new Date(p.portalCredentialsSentAt).toISOString()
      : (hist[0]?.sentAt ? new Date(hist[0].sentAt).toISOString() : null);
    if (hist.length > 0 || lastSentAt) {
      sent.push({
        projectId: p.id,
        clientName: p.clientName || "",
        portalEmail,
        lastSentAt,
        lastSentTo: p.portalCredentialsSentTo || hist[0]?.recipients || [],
        lastSentBy: p.portalCredentialsSentBy || hist[0]?.sentBy || "",
        hasPortalUser: !!portalByProject.get(p.id),
        history: hist.map((h) => ({
          sentAt: h.sentAt ? new Date(h.sentAt).toISOString() : null,
          recipients: h.recipients || [],
          sentBy: h.sentBy || "",
        })),
      });
    } else {
      pending.push({
        projectId: p.id,
        clientName: p.clientName || "",
        hasPortalUser: !!portalByProject.get(p.id),
        portalEmail,
      });
    }
  }

  sent.sort((a, b) => (b.lastSentAt || "").localeCompare(a.lastSentAt || ""));
  pending.sort((a, b) => a.clientName.localeCompare(b.clientName));

  return NextResponse.json({ sent, pending });
}
