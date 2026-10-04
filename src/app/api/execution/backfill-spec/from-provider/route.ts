import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import ExecutionBinding from "@/lib/models/execution-binding";
import { fetchCampaignSequences, fetchCampaignEmailAccounts, fetchCampaignLeads } from "@/lib/smartlead";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PAGE = 100;
const DEFAULT_LIMIT = 20;

type Doc = {
  id: string; projectId?: string; name?: string; smartleadCampaignId?: number | null;
  sequenceSteps?: Array<{ subject?: string; body?: string }>;
  mailboxes?: string[];
};

function hasSequence(c: Doc): boolean {
  return (c.sequenceSteps || []).some((s) => String(s.subject || "").trim() || String(s.body || "").trim());
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const apply = body.apply === true;
  const limit = Math.min(60, Math.max(1, Number(body.limit) || DEFAULT_LIMIT));
  const withLeads = body.withLeads !== false;

  await connectDB();

  const campaigns = await ClientCampaign.find({
    archived: { $ne: true },
    smartleadCampaignId: { $ne: null },
    providerMissingAt: null,
  }).select("id projectId name smartleadCampaignId sequenceSteps mailboxes")
    .lean<Doc[]>();

  const needing = campaigns.filter((c) => !hasSequence(c) || !(c.mailboxes || []).length);
  const batch = needing.slice(0, limit);

  const results: Array<{ id: string; name: string; sequence: number; mailboxes: number; leads: number; gone?: boolean; error?: string }> = [];
  let sequencesFilled = 0, mailboxesFilled = 0, leadsSeeded = 0;

  for (const c of batch) {
    const sid = String(c.smartleadCampaignId);
    const row = { id: c.id, name: c.name || "", sequence: 0, mailboxes: 0, leads: 0 } as typeof results[number];
    try {
      const [seqRaw, accounts] = await Promise.all([
        hasSequence(c) ? Promise.resolve([]) : fetchCampaignSequences(sid, { force: true }),
        (c.mailboxes || []).length ? Promise.resolve([]) : fetchCampaignEmailAccounts(sid),
      ]);

      const set: Record<string, unknown> = {};

      const seq = (seqRaw as Array<Record<string, unknown>>).map((s, i) => {
        const variants = (s.sequence_variants || s.seq_variants) as Array<{ subject?: string; email_body?: string }> | undefined;
        const v = Array.isArray(variants) ? variants[0] : undefined;
        const dd = s.seq_delay_details as { delay_in_days?: number } | undefined;
        return {
          step: Number(s.seq_number) || i + 1,
          delayDays: Number(dd?.delay_in_days) || 0,
          subject: String(v?.subject ?? s.subject ?? "").trim(),
          body: String(v?.email_body ?? s.email_body ?? "").trim(),
        };
      }).filter((s) => s.subject || s.body);
      if (seq.length) { set.sequenceSteps = seq; row.sequence = seq.length; }

      const emails = [...new Set((accounts as Array<Record<string, unknown>>)
        .map((a) => String((a.from_email as string) || ((a.email_account as Record<string, unknown>)?.from_email as string) || "").trim().toLowerCase())
        .filter((e) => e.includes("@")))];
      if (emails.length) { set.mailboxes = emails; row.mailboxes = emails.length; }

      if (apply && Object.keys(set).length) {
        await ClientCampaign.updateOne({ id: c.id }, { $set: set });
        if (row.sequence) sequencesFilled++;
        if (row.mailboxes) mailboxesFilled++;
      }

      if (withLeads && (await CampaignEnrolment.countDocuments({ harvinId: c.id })) === 0) {
        let offset = 0;
        const seen: Array<{ email: string; first: string; last: string; company: string; step: number; replied: boolean }> = [];
        for (;;) {
          const page = await fetchCampaignLeads(sid, { limit: PAGE, offset, force: true });
          const list = (page?.data || []) as Array<Record<string, unknown>>;
          for (const r of list) {
            const lead = (r.lead || r) as Record<string, unknown>;
            const email = String(lead.email || "").trim().toLowerCase();
            if (!email.includes("@")) continue;
            seen.push({
              email,
              first: String(lead.first_name || ""),
              last: String(lead.last_name || ""),
              company: String(lead.company_name || ""),
              step: Math.max(0, Number(r.sent_count ?? r.last_email_sequence_sent ?? 0) || 0),
              replied: String(r.status || "").toUpperCase().includes("REPLIED") || !!r.is_replied,
            });
          }
          offset += PAGE;
          if (list.length < PAGE || offset > 20_000) break;
        }
        row.leads = seen.length;
        if (apply && seen.length) {
          await CampaignEnrolment.bulkWrite(seen.map((l) => ({
            updateOne: {
              filter: { harvinId: c.id, email: l.email },
              update: {
                $set: {
                  projectId: c.projectId || "",
                  firstName: l.first, lastName: l.last, companyName: l.company,
                  status: l.replied ? "replied" : l.step > 0 ? "in_sequence" : "pending",
                },
                $max: { step: l.step },
                $setOnInsert: { addedAt: new Date() },
              },
              upsert: true,
            },
          })), { ordered: false }).catch(() => undefined);
          leadsSeeded += seen.length;
        }
      }

      if (apply && !(await ExecutionBinding.exists({ kind: "campaign", harvinId: c.id, provider: "smartlead" }))) {
        await ExecutionBinding.updateOne(
          { kind: "campaign", harvinId: c.id, provider: "smartlead" },
          {
            $set: { externalId: sid, projectId: c.projectId || "" },
            $setOnInsert: { channel: "email", desiredStatus: "draft", providerStatus: "unknown", syncStatus: "pending" },
          },
          { upsert: true },
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "fetch failed";
      row.error = msg;
      if (/404|Campaign not found|Invalid campaign_id/i.test(msg)) {
        row.gone = true;
        if (apply) await ClientCampaign.updateOne({ id: c.id }, { $set: { providerMissingAt: new Date() } }).catch(() => undefined);
      }
    }
    results.push(row);
  }

  return NextResponse.json({
    ok: true,
    apply,
    stillMissing: needing.length,
    processed: batch.length,
    remainingAfterThisRun: Math.max(0, needing.length - batch.length),
    sequencesFilled,
    mailboxesFilled,
    leadsSeeded,
    goneOnProvider: results.filter((r) => r.gone).length,
    errored: results.filter((r) => r.error).length,
    results,
  });
}
