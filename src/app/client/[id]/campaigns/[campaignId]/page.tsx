"use client";

import { use } from "react";
import { useRouter } from "next/navigation";
import CampaignIntelligence from "@/components/client/campaign-intelligence";

export default function CampaignIntelligencePage({ params }: { params: Promise<{ id: string; campaignId: string }> }) {
  const { id, campaignId } = use(params);
  const router = useRouter();
  return (
    <div className="min-h-screen bg-[#F8F8F7]">
      <CampaignIntelligence
        campaignId={campaignId}
        clientId={id}
        layout="page"
        onClose={() => router.push(`/client/${id}?tab=campaigns`)}
        onEdit={() => router.push(`/client/${id}?tab=campaigns&edit=${encodeURIComponent(campaignId)}`)}
      />
    </div>
  );
}
