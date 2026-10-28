"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import Billing from "@/components/enterprise/billing/billing";

export default function BillingRoute() {
  return <RoleRoute head={<Billing />} />;
}
