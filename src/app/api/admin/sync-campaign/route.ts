import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { syncCampaignSnapshot } from "@/lib/campaign-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isSuperadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();

  const localId = String(body.localId || "").trim();
  const idPrefix = String(body.idPrefix || "").trim();
  const slId = Number(body.slId) || 0;
  const projectId = String(body.projectId || "").trim();
  const limit = Math.min(Number(body.limit) || 8, 20);

  const query = localId ? { id: localId }
    : slId ? { smartleadCampaignId: slId }
    : idPrefix ? { id: { $regex: `^${idPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` } }
    : projectId ? { projectId, smartleadCampaignId: { $ne: null } }
    : { smartleadCampaignId: { $ne: null } };
  const campaigns = await ClientCampaign.find(query)
    .select("id smartleadCampaignId projectId name")
    .limit(localId ? 1 : limit)
    .lean<Array<{ id: string; smartleadCampaignId?: number | null; projectId?: string; name?: string }>>();

  if (campaigns.length === 0) return NextResponse.json({ error: "No matching campaign", localId, projectId }, { status: 404 });

  const results: Array<Record<string, unknown>> = [];
  for (const c of campaigns) {
    if (!c.smartleadCampaignId) { results.push({ id: c.id, name: c.name, ok: false, reason: "not linked" }); continue; }
    const ok = await syncCampaignSnapshot({ id: c.id, smartleadCampaignId: c.smartleadCampaignId, projectId: c.projectId || "" }, { force: true }).catch(() => false);
    const snap = await CampaignSnapshot.findOne({ localId: c.id }).select("totalLeads leadSample sequences").lean<{ totalLeads?: number; leadSample?: Array<{ lastSeqSent?: number }>; sequences?: unknown[] } | null>();
    const leads = snap?.leadSample || [];
    results.push({
      id: c.id, name: c.name, ok,
      totalLeads: snap?.totalLeads || 0,
      sequenceSteps: Array.isArray(snap?.sequences) ? snap!.sequences.length : 0,
      leadsWithSteps: leads.filter((l) => (l.lastSeqSent || 0) > 0).length,
      leadsShown: leads.length,
    });
  }
  return NextResponse.json({ ok: true, synced: results.length, results });
}
