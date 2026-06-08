import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import ProjectAccount from "@/lib/models/project-account";
import { fetchCampaignLeads, type SmartleadLeadRow } from "@/lib/smartlead";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function domainOf(email: string): string {
  const d = (email || "").toLowerCase().trim().split("@")[1] || "";
  return d.replace(/^www\./, "");
}

// Leads in the campaign + the accounts they cover + each account's buyer signals.
// Feeds the Leads, Account Coverage, and Signals & Angles tabs.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const campaign = await ClientCampaign.findOne({ id }).lean<{ projectId: string; smartleadCampaignId?: number | null } | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const projectId = campaign.projectId;
  const slId = campaign.smartleadCampaignId;
  if (!slId) {
    return NextResponse.json({ configured: false, totalLeads: 0, leads: [], accounts: [], coverage: { accountsInCampaign: 0, accountsMatched: 0, accountsWithSignals: 0, leadsTotal: 0 } });
  }

  const payload = await wrap(`camp-aud:${slId}:${projectId}`, 3 * 60_000, async () => {
    // First page resolves the total; fetch the rest of the (bounded) pages in parallel.
    const first = await fetchCampaignLeads(String(slId), { limit: 100, offset: 0 }).catch(() => null);
    const total = first?.total_leads || 0;
    const rows: SmartleadLeadRow[] = [...(first?.data || [])];
    if ((first?.data?.length || 0) === 100) {
      const more = await Promise.all(
        [1, 2, 3, 4].map((p) => fetchCampaignLeads(String(slId), { limit: 100, offset: p * 100 }).catch(() => null)),
      );
      for (const m of more) rows.push(...(m?.data || []));
    }

    const domains = new Set<string>();
    const leads = rows.map((r) => {
      const email = r.lead?.email || "";
      const d = domainOf(email);
      if (d) domains.add(d);
      return {
        email,
        firstName: r.lead?.first_name || "",
        lastName: r.lead?.last_name || "",
        company: r.lead?.company_name || "",
        title: r.lead?.job_title || "",
        status: r.campaign_lead_map?.status || "",
        lastRepliedAt: r.campaign_lead_map?.last_replied_at || null,
        repliedCount: r.campaign_lead_map?.total_replied_count || 0,
        domain: d,
      };
    });

    const domainList = Array.from(domains);
    const accounts = domainList.length
      ? await ProjectAccount.find({ projectId, domain: { $in: domainList } })
          .select("domain company signals signalScore leadCount tags")
          .sort({ signalScore: -1 })
          .lean()
      : [];
    const withSignals = accounts.filter((a) => (a.signalScore || 0) > 0).length;
    return {
      totalLeads: total || leads.length,
      leadsShown: Math.min(200, leads.length),
      leads: leads.slice(0, 200),
      accounts,
      coverage: {
        accountsInCampaign: domainList.length,
        accountsMatched: accounts.length,
        accountsWithSignals: withSignals,
        leadsTotal: total || leads.length,
      },
    };
  });

  return NextResponse.json({
    configured: true,
    ...payload,
  });
}
