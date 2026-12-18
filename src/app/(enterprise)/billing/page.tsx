"use client";

import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import AccountBilling from "@/components/enterprise/billing/account-billing";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Page } from "@/components/enterprise/head/kit";

function BillingPage() {
  const { user } = useAuth();
  const params = useSearchParams();
  const email = user?.email || "";
  return (
    <Page>
      <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Plan &amp; billing</h1>
        <HeadCorner />
      </div>
      {email && <AccountBilling bare actor={email} fallbackName={user?.name || ""} initialView={params.get("view") === "plans" ? "plans" : undefined} />}
    </Page>
  );
}

export default function Billing() {
  return <RoleRoute head={<BillingPage />} />;
}
