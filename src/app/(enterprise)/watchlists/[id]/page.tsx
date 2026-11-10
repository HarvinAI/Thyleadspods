"use client";

import { use } from "react";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import SdrWatchlistDetail from "@/components/enterprise/sdr/watchlists/sdr-watchlist-detail";

export default function WatchlistDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RoleRoute head={DATA_BUILDING_ONLY ? <SdrWatchlistDetail id={decodeURIComponent(id)} /> : undefined} sdr={<SdrWatchlistDetail id={decodeURIComponent(id)} />} />;
}
