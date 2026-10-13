"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrWatchlists from "@/components/enterprise/sdr/watchlists/sdr-watchlists";

export default function WatchlistsRoute() {
  return <RoleRoute sdr={<SdrWatchlists />} />;
}
