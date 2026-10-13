"use client";

import { use } from "react";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrWatchlistDetail from "@/components/enterprise/sdr/watchlists/sdr-watchlist-detail";

export default function WatchlistDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RoleRoute sdr={<SdrWatchlistDetail id={decodeURIComponent(id)} />} />;
}
