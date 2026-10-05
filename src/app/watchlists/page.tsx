"use client";

import RoleRoute from "@/components/sdr/role-route";
import SdrWatchlists from "@/components/sdr/watchlists/sdr-watchlists";

export default function WatchlistsRoute() {
  return <RoleRoute sdr={<SdrWatchlists />} />;
}
