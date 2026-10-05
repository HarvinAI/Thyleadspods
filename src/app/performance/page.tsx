"use client";

import RoleRoute from "@/components/sdr/role-route";
import SdrPerformance from "@/components/sdr/performance/sdr-performance";

export default function PerformanceRoute() {
  return <RoleRoute sdr={<SdrPerformance />} />;
}
