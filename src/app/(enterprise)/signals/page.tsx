"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import HeadLiveSignals from "@/components/enterprise/head/accounts/live-signals";
import SdrIntelligence from "@/components/enterprise/sdr/intelligence/sdr-intelligence";

export default function SignalsRoute() {
  return <RoleRoute head={<HeadLiveSignals />} sdr={<SdrIntelligence />} />;
}
