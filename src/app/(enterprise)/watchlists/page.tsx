"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import SdrWatchlists from "@/components/enterprise/sdr/watchlists/sdr-watchlists";

export default function WatchlistsRoute() {
  return <RoleRoute head={DATA_BUILDING_ONLY ? <SdrWatchlists /> : undefined} sdr={<SdrWatchlists />} />;
}
