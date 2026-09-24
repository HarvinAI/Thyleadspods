import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import ExecutionBinding from "@/lib/models/execution-binding";
import { getEmailProvider, hasEmailProvider } from "@/lib/execution/provider";
import { capabilitiesOf } from "@/lib/execution/capabilities";
import { canViewControlCenter } from "@/lib/execution/access";
import type { ProviderId } from "@/lib/execution/types";

/**
 * Every campaign that could move to another platform, and what stands in the way.
 *
 * Moving one campaign was always possible — you typed its id into a box. Moving an
 * estate was not, because nothing would tell you what the estate contained: 258
 * campaigns exist, and which of them can actually be rebuilt depends on whether their
 * sequence, senders and enrolled leads were ever written down here rather than only
 * lived in the provider.
 *
 * Readiness is computed from what is already in the database, plus ONE read of the
 * target's sender list. Per-campaign provider calls would make this page a rate-limit
 * incident the first time somebody opened it. The full plan — cohorts, elapsed delays,
 * suppression — is still computed by planMigration when a campaign is actually moved;
 * this answers the cheaper question of which ones are worth planning.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const TERMINAL = ["replied", "bounced", "unsubscribed", "stopped"];

type Row = {
  id: string; projectId: string; clientName: string; name: string; status: string;
  smartleadCampaignId: number | null;
  sequenceSteps: number; mailboxes: string[]; mailboxesMissing: string[];
  leads: number; leadsTerminal: number;
  ready: boolean; blockers: string[];
  alreadyOn?: string;
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const to = (req.nextUrl.searchParams.get("to") || "instantly") as ProviderId;
  if (!hasEmailProvider(to)) return NextResponse.json({ error: `unknown provider "${to}"` }, { status: 400 });

  await connectDB();

  const campaigns = await ClientCampaign.find({
    archived: { $ne: true },
    smartleadCampaignId: { $ne: null },
  }).select("id projectId clientName name status smartleadCampaignId sequenceSteps mailboxes")
    .sort({ createdAt: -1 })
    .lean<Array<{
      id: string; projectId?: string; clientName?: string; name?: string; status?: string;
      smartleadCampaignId?: number | null;
      sequenceSteps?: Array<{ subject?: string; body?: string }>;
      mailboxes?: string[];
    }>>();

  const ids = campaigns.map((c) => c.id);

  // Counted, not loaded. Some of these campaigns hold thousands of enrolments and the
  // list only needs to know whether there is anybody left to send to.
  const [counts, bindings, listed] = await Promise.all([
    CampaignEnrolment.aggregate<{ _id: string; total: number; terminal: number }>([
      { $match: { harvinId: { $in: ids } } },
      {
        $group: {
          _id: "$harvinId",
          total: { $sum: 1 },
          terminal: { $sum: { $cond: [{ $in: ["$status", TERMINAL] }, 1, 0] } },
        },
      },
    ]),
    ExecutionBinding.find({ kind: "campaign", harvinId: { $in: ids }, provider: to, externalId: { $nin: ["", null] } })
      .select("harvinId externalId").lean<Array<{ harvinId: string; externalId?: string }>>(),
    getEmailProvider(to).listMailboxes().catch(() => ({ ok: false as const })),
  ]);

  const byId = new Map(counts.map((c) => [c._id, c]));
  const movedAlready = new Map(bindings.map((b) => [b.harvinId, b.externalId || ""]));

  const connected = new Set<string>();
  let senderListError = "";
  if (listed.ok) {
    for (const m of ((listed as { data?: Array<{ email: string }> }).data || [])) {
      connected.add(String(m.email || "").trim().toLowerCase());
    }
  } else {
    senderListError = `could not read the sender list from ${capabilitiesOf(to).label} — check the API key`;
  }

  const rows: Row[] = campaigns.map((c) => {
    const seq = (c.sequenceSteps || []).filter((s) => String(s.subject || "").trim() || String(s.body || "").trim());
    const mailboxes = (c.mailboxes || []).map((m) => String(m).trim().toLowerCase()).filter(Boolean);
    const n = byId.get(c.id);
    const total = n?.total || 0;
    const terminal = n?.terminal || 0;
    const live = Math.max(0, total - terminal);
    const mailboxesMissing = senderListError ? [] : mailboxes.filter((e) => !connected.has(e));

    const blockers: string[] = [];
    if (seq.length === 0) blockers.push("no sequence stored here — run the spec backfill first");
    if (mailboxes.length === 0) blockers.push("no senders recorded — the rebuild would have nothing to send from");
    if (live === 0) blockers.push(total === 0 ? "no leads enrolled here — run the spec backfill first" : "every enrolled lead is replied, bounced or unsubscribed");
    if (senderListError) blockers.push(senderListError);
    else if (mailboxesMissing.length) blockers.push(`connect these senders on ${capabilitiesOf(to).label} first: ${mailboxesMissing.join(", ")}`);

    return {
      id: c.id,
      projectId: c.projectId || "",
      clientName: c.clientName || "",
      name: c.name || "",
      status: c.status || "",
      smartleadCampaignId: c.smartleadCampaignId ?? null,
      sequenceSteps: seq.length,
      mailboxes,
      mailboxesMissing,
      leads: live,
      leadsTerminal: terminal,
      ready: blockers.length === 0,
      blockers,
      alreadyOn: movedAlready.get(c.id) || undefined,
    };
  });

  const ready = rows.filter((r) => r.ready).length;
  return NextResponse.json({
    to,
    toLabel: capabilitiesOf(to).label,
    total: rows.length,
    ready,
    blocked: rows.length - ready,
    alreadyMoved: rows.filter((r) => r.alreadyOn).length,
    senderListError,
    // Senders the estate needs that the target does not have. The one genuinely manual
    // step in a migration, and the thing worth doing before anything else.
    sendersToConnect: Array.from(new Set(rows.flatMap((r) => r.mailboxesMissing))).sort(),
    rows,
  });
}
