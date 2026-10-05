"use client";

import { use } from "react";
import HeadOnly from "@/components/head/accounts/head-only";
import HeadAccountDetail from "@/components/head/accounts/account-detail";

export default function AccountDetailRoute({ params }: { params: Promise<{ domain: string }> }) {
  const { domain } = use(params);
  return <HeadOnly><HeadAccountDetail domain={decodeURIComponent(domain)} /></HeadOnly>;
}
