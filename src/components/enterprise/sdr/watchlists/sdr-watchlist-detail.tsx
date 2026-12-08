"use client";

import { useSearchParams } from "next/navigation";
import WatchlistAccounts from "./wl-accounts";
import WatchlistIcp from "./wl-icp";
import WatchlistMakers from "./wl-makers";
import WatchlistPeople from "./wl-people";

export default function SdrWatchlistDetail({ id }: { id: string }) {
  const params = useSearchParams();
  const step = params.get("step") || "accounts";
  if (params.get("type") === "people") return <WatchlistPeople id={id} />;
  if (step === "icp") return <WatchlistIcp id={id} />;
  if (step === "makers") return <WatchlistMakers id={id} />;
  return <WatchlistAccounts id={id} />;
}
