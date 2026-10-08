"use client";

import { Suspense } from "react";
import OpportunitiesList from "@/components/ae/opportunities/opportunities-list";

export default function AeOpportunitiesPage() {
  return <Suspense fallback={null}><OpportunitiesList /></Suspense>;
}
