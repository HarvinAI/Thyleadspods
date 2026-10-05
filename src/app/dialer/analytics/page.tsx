"use client";

import RoleRoute from "@/components/sdr/role-route";
import SdrCallAnalytics from "@/components/sdr/dialer/sdr-call-analytics";

export default function CallAnalyticsRoute() {
  return <RoleRoute sdr={<SdrCallAnalytics />} />;
}
