import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { createSmartleadCampaign, addSmartleadSequences } from "@/lib/smartlead";
import { isDemoProject, demoClientCampaigns } from "@/lib/demo-data";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor } from "@/lib/admin-tabs";

async function actorCanWrite(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return true;
  if (e === SUPERADMIN_EMAIL) return true;
  const u = await UserModel.findOne({ email: e }).select("role clientAccess").lean<{ role?: string; clientAccess?: Record<string, string> }>();
  if (!u) return true;
  return canWriteFor(u.role || "pod", u.clientAccess, projectId);
}

export async function GET(req: NextRequest) {
  await connectDB();
  const projectId = req.nextUrl.searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json(demoClientCampaigns());
  }
  const includeArchived = req.nextUrl.searchParams.get("includeArchived") === "1";
  const filter: Record<string, unknown> = { projectId };
  if (!includeArchived) filter.archived = { $ne: true };
  const campaigns = await ClientCampaign.find(filter).sort({ createdAt: -1 }).lean();
  const localIds = campaigns.map((c) => c.id as string).filter(Boolean);
  const snaps = localIds.length
    ? await CampaignSnapshot.find({ localId: { $in: localIds } }).select("localId totalLeads").lean<Array<{ localId: string; totalLeads?: number }>>()
    : [];
  const leadsByLocal = new Map(snaps.map((s) => [s.localId, s.totalLeads || 0]));
  const sanitized = campaigns.map((c: Record<string, unknown>) => {
    const { _id, __v, ...rest } = c;
    void _id; void __v;
    return { ...rest, snapshotLeads: leadsByLocal.get(c.id as string) || 0 };
  });
  return NextResponse.json({ campaigns: sanitized });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const body = await req.json();
  if (!body?.projectId || !body?.name) {
    return NextResponse.json({ error: "projectId and name required" }, { status: 400 });
  }
  const actor = String(body.actor || body.createdBy || "").toLowerCase().trim();
  if (actor && !(await actorCanWrite(actor, String(body.projectId)))) {
    return NextResponse.json({ error: "You do not have write access for this client." }, { status: 403 });
  }
  const id = body.id || (typeof crypto !== "undefined" && "randomUUID" in crypto ? `cmp_${crypto.randomUUID()}` : `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  const sequenceSteps = Array.isArray(body.sequenceSteps)
    ? body.sequenceSteps
        .map((s: { step?: number; delayDays?: number; subject?: string; body?: string }, i: number) => ({
          step: Number(s.step) || i + 1,
          delayDays: Number(s.delayDays) || 0,
          subject: typeof s.subject === "string" ? s.subject : "",
          body: typeof s.body === "string" ? s.body : "",
        }))
        .filter((s: { subject: string; body: string }) => s.subject.trim() || s.body.trim())
    : [];

  let smartleadCampaignId: number | null = body.smartleadCampaignId ? Number(body.smartleadCampaignId) : null;
  let smartleadPushError: string | null = null;
  const wantsPush = !!body.pushToSmartlead && !smartleadCampaignId;

  if (wantsPush) {
    try {
      const created = await createSmartleadCampaign(body.name);
      smartleadCampaignId = created.id;
      if (sequenceSteps.length > 0) {
        try {
          await addSmartleadSequences(created.id, sequenceSteps);
        } catch (e) {
          smartleadPushError = `Campaign created on Smartlead, but sequences failed: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
    } catch (e) {
      smartleadPushError = e instanceof Error ? e.message : "Smartlead push failed";
    }
  }

  const doc = {
    id,
    projectId: body.projectId,
    clientName: body.clientName || "",
    name: body.name,
    month: body.month || "",
    year: typeof body.year === "number" ? body.year : Number(body.year) || new Date().getFullYear(),
    status: body.status || "planning",
    owner: body.owner || "",
    description: body.description || "",
    targetLeads: Number(body.targetLeads) || 0,
    targetMeetings: Number(body.targetMeetings) || 0,
    targetSignups: Number(body.targetSignups) || 0,
    angles: Array.isArray(body.angles) ? body.angles : [],
    workingNotes: body.workingNotes || "",
    notWorkingNotes: body.notWorkingNotes || "",
    smartleadCampaignId,
    sequenceSteps,
    createdBy: body.createdBy || "",
  };
  const createdDoc = await ClientCampaign.create(doc);
  const obj = createdDoc.toObject();
  return NextResponse.json({
    ok: true,
    campaign: { ...obj, _id: undefined, __v: undefined },
    smartleadPushed: !!smartleadCampaignId && wantsPush && !smartleadPushError,
    smartleadPushError,
  });
}
