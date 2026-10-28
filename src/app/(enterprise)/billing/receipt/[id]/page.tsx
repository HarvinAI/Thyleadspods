"use client";

import { use } from "react";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import BillingReceipt from "@/components/enterprise/billing/billing-receipt";

export default function ReceiptRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RoleRoute head={<BillingReceipt id={id} />} />;
}
