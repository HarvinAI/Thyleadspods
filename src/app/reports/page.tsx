"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import ReportsOverview from "@/components/reports/reports-overview";
import { useAuth } from "@/lib/auth-context";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";

export default function MasterReportsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [channel, setChannel] = useState<Channel>("email");
  return (
    <div className="min-h-full">
      <div className="px-8 pt-5 pb-2 flex items-center justify-between gap-3">
        <button onClick={() => router.push("/")} className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-500 hover:text-[#6800FF] transition-colors">
          <ArrowLeft size={12} /> Back to dashboard
        </button>
        <ChannelToggle value={channel} onChange={setChannel} />
      </div>
      <div className="px-8 pb-8">
        {channel === "linkedin" ? (
          <HeyReachPanel section="reports" actorEmail={user?.email || ""} />
        ) : (
          <ReportsOverview title="Master Report" subtitle="All clients · combined performance and insights" />
        )}
      </div>
    </div>
  );
}
