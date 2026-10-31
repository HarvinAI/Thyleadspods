"use client";

import { Target } from "lucide-react";
import { useDb, type Base } from "@/components/enterprise/data-building/shared";

type Detail = { profileName: string };

export default function IcpBadge({ actor, projectId, domain }: { actor: string; projectId: string; domain: string }) {
  const { data } = useDb<Base & { account: Detail }>(projectId ? actor : "", { view: "account", projectId, domain }, 0);
  const name = data?.account?.profileName;
  if (!name) return null;
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FEF3EE] text-[#C94C1E] text-[13px] font-semibold" title="Target Profile">
      <Target size={14} />Target Profile: {name}
    </span>
  );
}
