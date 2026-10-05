"use client";

import RoleRoute from "@/components/sdr/role-route";
import SdrLeads from "@/components/sdr/leads/sdr-leads";

export default function LeadsRoute() {
  return <RoleRoute sdr={<SdrLeads />} />;
}
