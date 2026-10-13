"use client";

import { Suspense, use } from "react";
import HeadAccountDetail from "@/components/enterprise/head/accounts/account-detail";

export default function Page({ params }: { params: Promise<{ domain: string }> }) {
  const { domain } = use(params);
  return (
    <Suspense fallback={null}>
      <HeadAccountDetail domain={decodeURIComponent(domain)} variant="ae" />
    </Suspense>
  );
}
