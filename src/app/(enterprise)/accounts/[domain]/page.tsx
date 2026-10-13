"use client";

import { use } from "react";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import HeadAccountDetail from "@/components/enterprise/head/accounts/account-detail";

export default function AccountDetailRoute({ params }: { params: Promise<{ domain: string }> }) {
  const { domain } = use(params);
  const page = <HeadAccountDetail domain={decodeURIComponent(domain)} />;
  return <RoleRoute head={page} sdr={page} />;
}
