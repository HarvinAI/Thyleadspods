"use client";

import { useSearchParams } from "next/navigation";
import { CreditCard } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import AccountBilling from "@/components/enterprise/billing/account-billing";
import { Page, PageHeader } from "@/components/enterprise/head/kit";

function BillingPage() {
  const { user } = useAuth();
  const params = useSearchParams();
  const email = user?.email || "";
  return (
    <Page>
      <PageHeader icon={CreditCard} title="Account &amp; billing" subtitle="Manage your plan, credit balance, payments and invoices." />
      {email && <AccountBilling bare actor={email} fallbackName={user?.name || ""} initialView={params.get("view") === "plans" ? "plans" : undefined} />}
    </Page>
  );
}

export default function Billing() {
  return <RoleRoute head={<BillingPage />} />;
}
