"use client";

import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import CreditUsage from "@/components/enterprise/credits/credit-usage";

function CreditsPage() {
  const { user } = useAuth();
  const params = useSearchParams();
  return user?.email ? <CreditUsage actor={user.email} initialTab={params.get("tab") || undefined} /> : null;
}

export default function Credits() {
  return <RoleRoute head={<CreditsPage />} />;
}
