"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrPerformance from "@/components/enterprise/sdr/performance/sdr-performance";

export default function PerformanceRoute() {
  return <RoleRoute sdr={<SdrPerformance />} />;
}
