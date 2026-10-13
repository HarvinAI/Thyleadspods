"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrCallAnalytics from "@/components/enterprise/sdr/dialer/sdr-call-analytics";

export default function CallAnalyticsRoute() {
  return <RoleRoute sdr={<SdrCallAnalytics />} />;
}
