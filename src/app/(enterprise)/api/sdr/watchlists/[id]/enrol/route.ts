import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import ClientCampaign from "@/lib/models/client-campaign";
import { addLeadsToCampaign, type SmartleadLeadInput } from "@/lib/smartlead";
import { seedEnrolments } from "@/lib/execution/enrolment";
import { filterSuppressed } from "@/lib/execution/suppression";
import { isDemoWatchlistId } from "@/lib/enterprise/sdr-demo-watchlists";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { loadContactSet } from "../../contacts";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (isDemoWatchlistId(id)) return NextResponse.json({ error: "These are sample contacts. Build a watchlist from your own accounts to add real contacts to a campaign." }, { status: 409 });
  const keys = new Set((Array.isArray(body.keys) ? body.keys : []).map(String));
  if (keys.size === 0) return NextResponse.json({ error: "Select at least one contact" }, { status: 400 });

  await connectDB();
  const campaign = await ClientCampaign.findOne({ id: String(body.campaignId || ""), projectId: { $in: me.projectIds } })
    .select("id name projectId smartleadCampaignId").lean<{ id: string; name: string; projectId: string; smartleadCampaignId?: number | null } | null>();
  if (!campaign) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  if (!campaign.smartleadCampaignId) return NextResponse.json({ error: "This campaign hasn't been launched yet, so it can't take contacts." }, { status: 400 });

  const set = await loadContactSet(me, id, body.icp || undefined);
  if (!set) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });
  const picked = set.contacts.filter((c) => keys.has(c.key));
  const leads: SmartleadLeadInput[] = [];
  const seen = new Set<string>();
  for (const c of picked) {
    if (!c.email || seen.has(c.email)) continue;
    seen.add(c.email);
    leads.push({
      email: c.email,
      first_name: c.firstName || undefined,
      last_name: c.lastName || undefined,
      company_name: c.company || undefined,
      website: c.domain || undefined,
      location: c.location || undefined,
      linkedin_profile: c.linkedin || undefined,
      custom_fields: c.title ? { title: c.title } : undefined,
    });
  }
  const noEmail = picked.length - leads.length;
  if (leads.length === 0) return NextResponse.json({ error: "None of the selected contacts has an email address." }, { status: 400 });

  const { allowed, blocked } = await filterSuppressed(leads, campaign.projectId);
  if (allowed.length === 0) return NextResponse.json({ error: `All ${blocked.length} contact(s) are on the suppression list.` }, { status: 400 });

  void seedEnrolments({
    harvinId: campaign.id,
    projectId: campaign.projectId,
    leads: allowed.map((l) => ({ email: l.email, firstName: l.first_name || "", lastName: l.last_name || "", companyName: l.company_name || "" })),
  }).catch(() => undefined);
  const extId = campaign.smartleadCampaignId;
  void addLeadsToCampaign(extId, allowed)
    .then(() => console.log(`[sdr-watchlist] campaign ${campaign.id}: pushed ${allowed.length} leads`))
    .catch((e) => console.error(`[sdr-watchlist] campaign ${campaign.id} push failed:`, e instanceof Error ? e.message : e));

  return NextResponse.json({ ok: true, campaign: campaign.name, submitted: allowed.length, suppressed: blocked.length, noEmail });
}
