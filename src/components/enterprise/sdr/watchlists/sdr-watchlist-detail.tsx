"use client";

import { useSearchParams } from "next/navigation";
import WatchlistAccounts from "./wl-accounts";
import WatchlistIcp from "./wl-icp";
import WatchlistMakers from "./wl-makers";

export default function SdrWatchlistDetail({ id }: { id: string }) {
  const step = useSearchParams().get("step") || "accounts";
  if (step === "icp") return <WatchlistIcp id={id} />;
  if (step === "makers") return <WatchlistMakers id={id} />;
  return <WatchlistAccounts id={id} />;
}
