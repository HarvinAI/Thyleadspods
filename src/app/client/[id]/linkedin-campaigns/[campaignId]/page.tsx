"use client";

import { use } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import HeyReachCampaignIntelligence from "@/components/heyreach/heyreach-campaign-intelligence";

export default function LinkedInCampaignIntelligencePage({ params }: { params: Promise<{ id: string; campaignId: string }> }) {
  const { id, campaignId } = use(params);
  const router = useRouter();
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-[#F8F8F7]">
      <HeyReachCampaignIntelligence
        layout="page"
        projectId={id}
        actorEmail={user?.email || ""}
        campaignId={Number(campaignId)}
        campaignName=""
        onClose={() => router.push(`/client/${id}?tab=linkedin-campaigns`)}
      />
    </div>
  );
}
