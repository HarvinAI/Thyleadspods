"use client";

import { Suspense, use } from "react";
import OpportunityDetail from "@/components/enterprise/ae/opportunities/opportunity-detail";

export default function AeOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense fallback={null}><OpportunityDetail id={decodeURIComponent(id)} /></Suspense>;
}
