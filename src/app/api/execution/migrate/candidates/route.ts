import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import ExecutionBinding from "@/lib/models/execution-binding";
import { getEmailProvider, hasEmailProvider } from "@/lib/execution/provider";
import { capabilitiesOf } from "@/lib/execution/capabilities";
import { canViewControlCenter } from "@/lib/execution/access";
import type { ProviderId } from "@/lib/execution/types";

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
  goneOnProvider?: boolean;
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
  }).select("id projectId clientName name status smartleadCampaignId sequenceSteps mailboxes providerMissingAt")
    .sort({ createdAt: -1 })
    .lean<Array<{
      id: string; projectId?: string; clientName?: string; name?: string; status?: string;
      smartleadCampaignId?: number | null;
      sequenceSteps?: Array<{ subject?: string; body?: string }>;
      mailboxes?: string[];
      providerMissingAt?: Date | null;
    }>>();

  const ids = campaigns.map((c) => c.id);

  const [counts, bindings, listed] = await Promise.all([
    CampaignEnrolment.aggregate<{ _id: { harvinId: string; step: number }; n: number; terminal: number }>([
      { $match: { harvinId: { $in: ids } } },
      {
        $group: {
          _id: { harvinId: "$harvinId", step: { $ifNull: ["$step", 0] } },
          n: { $sum: 1 },
          terminal: { $sum: { $cond: [{ $in: ["$status", TERMINAL] }, 1, 0] } },
        },
      },
    ]),
    ExecutionBinding.find({ kind: "campaign", harvinId: { $in: ids }, provider: to, externalId: { $nin: ["", null] } })
      .select("harvinId externalId").lean<Array<{ harvinId: string; externalId?: string }>>(),
    getEmailProvider(to).listMailboxes().catch(() => ({ ok: false as const })),
  ]);

  const byId = new Map<string, { total: number; terminal: number; byStep: Map<number, number> }>();
  for (const row of counts) {
    const key = row._id.harvinId;
    const entry = byId.get(key) || { total: 0, terminal: 0, byStep: new Map<number, number>() };
    entry.total += row.n;
    entry.terminal += row.terminal;
    const live = Math.max(0, row.n - row.terminal);
    entry.byStep.set(Number(row._id.step) || 0, (entry.byStep.get(Number(row._id.step) || 0) || 0) + live);
    byId.set(key, entry);
  }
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
    let movable = 0;
    for (const [step, count] of n?.byStep || []) if (step < seq.length) movable += count;
    const mailboxesMissing = senderListError ? [] : mailboxes.filter((e) => !connected.has(e));

    const gone = !!c.providerMissingAt;
    const moved = movedAlready.get(c.id) || "";
    const blockers: string[] = [];
    if (moved) {
      blockers.push(`already moved to ${capabilitiesOf(to).label} as ${moved}`);
    } else if (gone) {
      blockers.push("this campaign no longer exists on Smartlead — there is nothing left to rebuild from");
    } else {
      if (seq.length === 0) blockers.push("no sequence stored here — run the spec backfill first");
      if (mailboxes.length === 0) blockers.push("no senders recorded — the rebuild would have nothing to send from");
      if (live === 0) blockers.push(total === 0 ? "no leads enrolled here — run the spec backfill first" : "every enrolled lead is replied, bounced or unsubscribed");
      else if (seq.length > 0 && movable === 0) blockers.push("every lead has finished the sequence — there is nothing left to send");
    }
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
      leads: movable,
      leadsTerminal: terminal,
      ready: blockers.length === 0,
      blockers,
      alreadyOn: moved || undefined,
      goneOnProvider: gone || undefined,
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
    goneOnProvider: rows.filter((r) => r.goneOnProvider).length,
    senderListError,
    sendersToConnect: Array.from(new Set(rows.flatMap((r) => r.mailboxesMissing))).sort(),
    rows,
  });
}
