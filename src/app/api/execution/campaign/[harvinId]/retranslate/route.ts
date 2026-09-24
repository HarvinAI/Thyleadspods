import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import ExecutionBinding from "@/lib/models/execution-binding";
import { getInstantlyCampaign, patchInstantlyCampaign } from "@/lib/instantly";
import { toInstantlyTemplate } from "@/lib/template-dialects";
import { canOperate } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Variant = { subject?: string; body?: string };
type Step = { variants?: Variant[] };

export async function POST(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canOperate(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const apply = body.apply === true;

  await connectDB();
  const campaign = await ClientCampaign.findOne({ id: harvinId }).select("id name").lean<{ id: string; name?: string } | null>();
  if (!campaign) return NextResponse.json({ error: `no campaign ${harvinId}` }, { status: 404 });

  const bindings = await ExecutionBinding.find({
    kind: "campaign",
    harvinId: { $in: [harvinId, new RegExp(`^${harvinId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}#step\\d+$`)] },
    provider: "instantly",
    externalId: { $nin: ["", null] },
  }).select("harvinId externalId").lean<Array<{ harvinId: string; externalId?: string }>>();

  if (bindings.length === 0) {
    return NextResponse.json({ error: "this campaign does not run on Instantly" }, { status: 400 });
  }

  const results: Array<{ externalId: string; name: string; steps: number; changed: number; error?: string }> = [];

  for (const b of bindings) {
    const externalId = String(b.externalId);
    const row = { externalId, name: "", steps: 0, changed: 0 } as typeof results[number];
    try {
      const live = await getInstantlyCampaign(externalId);
      row.name = String(live?.name || "");
      const seq = Array.isArray(live?.sequences) ? (live.sequences[0] as { steps?: Step[] } | undefined) : undefined;
      const steps = Array.isArray(seq?.steps) ? seq.steps : [];
      row.steps = steps.length;

      let changed = 0;
      const next = steps.map((st) => {
        const variants = Array.isArray(st.variants) ? st.variants : [];
        return {
          ...st,
          variants: variants.map((v) => {
            const subject = toInstantlyTemplate(String(v.subject || ""));
            const bodyText = toInstantlyTemplate(String(v.body || ""));
            if (subject !== String(v.subject || "") || bodyText !== String(v.body || "")) changed++;
            return { ...v, subject, body: bodyText };
          }),
        };
      });
      row.changed = changed;

      if (apply && changed > 0) {
        await patchInstantlyCampaign(externalId, { sequences: [{ ...(seq || {}), steps: next }] });
      }
    } catch (e) {
      row.error = e instanceof Error ? e.message : "failed";
    }
    results.push(row);
  }

  return NextResponse.json({
    ok: results.every((r) => !r.error),
    apply,
    campaign: campaign.name || harvinId,
    variantsRewritten: results.reduce((n, r) => n + r.changed, 0),
    results,
  });
}
