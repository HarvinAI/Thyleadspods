"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrLeads from "@/components/enterprise/sdr/leads/sdr-leads";

export default function LeadsRoute() {
  return <RoleRoute head={<SdrLeads />} sdr={<SdrLeads />} />;
}
