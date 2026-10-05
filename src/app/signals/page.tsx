"use client";

import RoleRoute from "@/components/sdr/role-route";
import HeadLiveSignals from "@/components/head/accounts/live-signals";
import SdrIntelligence from "@/components/sdr/intelligence/sdr-intelligence";

export default function SignalsRoute() {
  return <RoleRoute head={<HeadLiveSignals />} sdr={<SdrIntelligence />} />;
}
