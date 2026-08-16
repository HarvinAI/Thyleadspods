import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { deleteCampaignLead, fetchCampaignLeads, invalidateSmartleadCache } from "@/lib/smartlead";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SnapLead = { leadId?: string; email?: string };

// Remove leads from a campaign. Deletes on the sending platform first, then prunes the
// snapshot so the Lead List reflects it immediately instead of waiting for the worker.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const emails = Array.isArray(body.emails)
    ? body.emails.map((e: unknown) => String(e || "").trim().toLowerCase()).filter(Boolean)
    : [];
  if (emails.length === 0) return NextResponse.json({ error: "emails required" }, { status: 400 });

  await connectDB();
  const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number | null } | null>();
  const cid = campaign?.smartleadCampaignId;
  if (!cid) return NextResponse.json({ error: "This campaign isn't linked to a sending campaign yet." }, { status: 400 });

  const snap = await CampaignSnapshot.findOne({ localId: id }).select("leadSample").lean<{ leadSample?: SnapLead[] } | null>();
  const wanted = new Set(emails);
  const idByEmail = new Map<string, string>();
  for (const l of snap?.leadSample || []) {
    const em = String(l.email || "").toLowerCase();
    if (em && wanted.has(em) && l.leadId) idByEmail.set(em, String(l.leadId));
  }

  // Snapshots written before lead ids were stored have none — resolve the missing ones
  // by scanning the campaign's leads (bounded) so delete works without waiting for a sync.
  const missing = emails.filter((e: string) => !idByEmail.has(e));
  if (missing.length > 0) {
    const missingSet = new Set(missing);
    for (let page = 0; page < 10 && missingSet.size > 0; page++) {
      const resp = await fetchCampaignLeads(String(cid), { limit: 100, offset: page * 100, force: true }).catch(() => null);
      const rows = (resp?.data as Array<Record<string, unknown>> | undefined) || [];
      for (const r of rows) {
        const lead = (r.lead as Record<string, unknown>) || {};
        const em = String(lead.email || "").toLowerCase();
        if (em && missingSet.has(em) && lead.id) { idByEmail.set(em, String(lead.id)); missingSet.delete(em); }
      }
      if (rows.length < 100) break;
    }
  }

  const deleted: string[] = [];
  const failed: Array<{ email: string; error: string }> = [];
  for (const email of emails) {
    const leadId = idByEmail.get(email);
    if (!leadId) { failed.push({ email, error: "Lead not found in this campaign" }); continue; }
    try {
      await deleteCampaignLead(String(cid), leadId);
      deleted.push(email);
    } catch (e) {
      failed.push({ email, error: e instanceof Error ? e.message : "Delete failed" });
    }
  }

  if (deleted.length > 0) {
    const gone = new Set(deleted);
    const remaining = (snap?.leadSample || []).filter((l) => !gone.has(String(l.email || "").toLowerCase()));
    await CampaignSnapshot.updateOne(
      { localId: id },
      { $set: { leadSample: remaining, requestedAt: new Date() }, $inc: { totalLeads: -deleted.length } },
    ).catch(() => undefined);
    await invalidateSmartleadCache(`/campaigns/${cid}/leads`).catch(() => undefined);
  }

  return NextResponse.json({ ok: failed.length === 0, deleted: deleted.length, failed });
}
