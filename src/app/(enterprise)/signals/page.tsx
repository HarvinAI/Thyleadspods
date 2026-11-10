"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import HeadLiveSignals from "@/components/enterprise/head/accounts/live-signals";
import SdrIntelligence from "@/components/enterprise/sdr/intelligence/sdr-intelligence";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";

export default function SignalsRoute() {
  return <RoleRoute head={DATA_BUILDING_ONLY ? <SdrIntelligence /> : <HeadLiveSignals />} sdr={<SdrIntelligence />} />;
}
