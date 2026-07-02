"use client";

import { useState } from "react";
import { TrendingUp, Users } from "lucide-react";
import OrgPerformancePanel from "@/components/client/org-performance-panel";
import OrgTeamPanel from "@/components/client/org-team-panel";

export default function OrgTeamTab({ projectId, actorEmail, orgName }: { projectId: string; actorEmail: string; orgName: string }) {
  const [view, setView] = useState<"performance" | "members">("performance");
  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
        <button onClick={() => setView("performance")} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${view === "performance" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}><TrendingUp size={13} /> Performance</button>
        <button onClick={() => setView("members")} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${view === "members" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}><Users size={13} /> Members</button>
      </div>
      {view === "performance"
        ? <OrgPerformancePanel projectId={projectId} actorEmail={actorEmail} />
        : <OrgTeamPanel projectId={projectId} actorEmail={actorEmail} orgName={orgName} />}
    </div>
  );
}
