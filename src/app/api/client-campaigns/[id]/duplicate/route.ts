import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import {
  createSmartleadCampaign,
  fetchCampaignSequences,
  addSmartleadSequences,
  fetchCampaignSchedule,
  updateCampaignSchedule,
  fetchCampaignGeneralSettings,
  updateCampaignGeneralSettings,
  fetchCampaignEmailAccounts,
  setCampaignEmailAccounts,
  type PushSequenceStep,
  type SmartleadEmailAccount,
} from "@/lib/smartlead";

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();

  await connectDB();
  const src = await ClientCampaign.findOne({ id }).lean<{
    id: string; projectId: string; clientName?: string; name: string; month?: string; year?: number;
    owner?: string; description?: string; smartleadCampaignId?: number | null; sequenceSteps?: Array<{ step?: number; delayDays?: number; subject?: string; body?: string }>;
    tags?: string[];
  } | null>();
  if (!src) return NextResponse.json({ error: "campaign not found" }, { status: 404 });

  if (!(await canActorWriteCampaign(actor, String(src.smartleadCampaignId || id)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const copyName = `${src.name} (Copy)`;

  let newSmartleadId: number | null = null;
  try {
    const created = await createSmartleadCampaign(copyName);
    newSmartleadId = Number(created?.id) || null;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't create the duplicate campaign" }, { status: 502 });
  }
  if (!newSmartleadId) return NextResponse.json({ error: "Couldn't create the duplicate campaign" }, { status: 502 });

  try {
    if (src.smartleadCampaignId) {
      const seqs = await fetchCampaignSequences(String(src.smartleadCampaignId), { force: true });
      const steps: PushSequenceStep[] = seqs
        .map((s, i) => {
          const variants = (s.sequence_variants && s.sequence_variants.length ? s.sequence_variants : [{ subject: s.subject, email_body: s.email_body }])
            .map((v) => ({ subject: String(v?.subject || ""), body: String(v?.email_body || "") }));
          const dd = s.seq_delay_details as { delay_in_days?: number; delayInDays?: number } | null | undefined;
          return {
            step: Number(s.seq_number) || i + 1,
            delayDays: dd?.delay_in_days ?? dd?.delayInDays ?? 0,
            subject: variants[0]?.subject || "",
            body: variants[0]?.body || "",
            variants,
          } as PushSequenceStep;
        })
        .filter((s) => s.subject || s.body);
      if (steps.length > 0) await addSmartleadSequences(newSmartleadId, steps);
    } else if (Array.isArray(src.sequenceSteps) && src.sequenceSteps.length) {
      const steps: PushSequenceStep[] = src.sequenceSteps
        .map((s, i) => ({ step: Number(s.step) || i + 1, delayDays: Number(s.delayDays) || 0, subject: String(s.subject || ""), body: String(s.body || "") }))
        .filter((s) => s.subject || s.body);
      if (steps.length > 0) await addSmartleadSequences(newSmartleadId, steps);
    }
  } catch {  }

  if (src.smartleadCampaignId) {
    try {
      const sched = await fetchCampaignSchedule(String(src.smartleadCampaignId), { force: true });
      if (sched) {
        await updateCampaignSchedule(newSmartleadId, {
          timezone: sched.timezone,
          days_of_the_week: sched.days_of_the_week,
          start_hour: sched.start_hour,
          end_hour: sched.end_hour,
          min_time_btw_emails: sched.min_time_btw_emails,
          max_new_leads_per_day: sched.max_new_leads_per_day,
        });
      }
    } catch {  }
    try {
      const settings = await fetchCampaignGeneralSettings(String(src.smartleadCampaignId), { force: true });
      if (settings && Object.keys(settings).length) await updateCampaignGeneralSettings(newSmartleadId, settings);
    } catch {  }
    try {
      const accts = await fetchCampaignEmailAccounts(String(src.smartleadCampaignId));
      const ids = (accts as SmartleadEmailAccount[]).map((a) => Number(a.id)).filter((n) => Number.isFinite(n) && n > 0);
      if (ids.length > 0) await setCampaignEmailAccounts(newSmartleadId, ids);
    } catch {  }
  }

  const newId = (typeof crypto !== "undefined" && "randomUUID" in crypto) ? `cmp_${crypto.randomUUID()}` : `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await ClientCampaign.create({
    id: newId,
    projectId: src.projectId,
    clientName: src.clientName || "",
    name: copyName,
    month: src.month || "",
    year: src.year || 0,
    status: "planning",
    owner: src.owner || "",
    description: src.description || "",
    smartleadCampaignId: newSmartleadId,
    tags: src.tags || [],
    createdBy: actor,
  });

  return NextResponse.json({ ok: true, id: newId, smartleadCampaignId: newSmartleadId, name: copyName });
}
