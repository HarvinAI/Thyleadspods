"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { DEMO_SDRS, type DemoSdr } from "@/lib/head-demo";

export type TeamSdr = DemoSdr & { real: boolean; projectId: string };

type ApiMember = {
  email: string; name: string; region?: string; entRole?: string; monthlyTarget?: number;
  completionPct?: number | null; targetAchieved?: number; meetingsBooked?: number; pipeline?: number; health?: string;
};

const HEALTH: Record<string, DemoSdr["health"]> = { strong: "Healthy", "on-track": "Healthy", behind: "Watch", "at-risk": "At Risk" };

function projectIdFor(companyId: string, email: string): string {
  const local = String(email || "").split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return companyId ? `${companyId}__${local}` : "";
}

export function useTeam(): { sdrs: TeamSdr[]; loading: boolean; real: boolean; company: string } {
  const { user } = useAuth();
  const [state, setState] = useState<{ sdrs: TeamSdr[]; loading: boolean; real: boolean; company: string }>({
    sdrs: DEMO_SDRS.map((s) => ({ ...s, real: false, projectId: "" })), loading: true, real: false, company: "",
  });
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    const companyId = user.companyId || "";
    fetch(`/api/enterprise/team?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { members?: ApiMember[]; company?: { name?: string } } | null) => {
        if (cancelled) return;
        const members = (j?.members || []).filter((m) => (m.entRole || "sdr") === "sdr");
        if (members.length === 0) {
          setState((s) => ({ ...s, loading: false, company: j?.company?.name || "" }));
          return;
        }
        const sdrs: TeamSdr[] = members.map((m, i) => {
          const base = DEMO_SDRS[i % DEMO_SDRS.length];
          const target = Number(m.monthlyTarget) || base.target;
          const meetings = Number(m.meetingsBooked) || 0;
          const achieved = Number(m.targetAchieved) || 0;
          const goalPct = m.completionPct != null ? m.completionPct : target ? Math.round((achieved / target) * 100) : base.goalPct;
          return {
            ...base,
            name: m.name || base.name,
            email: m.email,
            territory: m.region || base.territory,
            target,
            meetings,
            goalPct,
            pipelineL: m.pipeline ? Math.round(Number(m.pipeline) / 100000) : base.pipelineL,
            health: HEALTH[m.health || ""] || base.health,
            real: true,
            projectId: projectIdFor(companyId, m.email),
          };
        });
        setState({ sdrs, loading: false, real: true, company: j?.company?.name || "" });
      })
      .catch(() => { if (!cancelled) setState((s) => ({ ...s, loading: false })); });
    return () => { cancelled = true; };
  }, [user?.email, user?.companyId]);
  return state;
}

export function teamAverages(sdrs: DemoSdr[]): { activity: number; connect: number; meetings: number; accepted: number } {
  const n = Math.max(1, sdrs.length);
  const avg = (f: (s: DemoSdr) => number) => Math.round(sdrs.reduce((a, s) => a + f(s), 0) / n);
  return { activity: avg((s) => s.activityPct), connect: avg((s) => s.connectPct), meetings: avg((s) => s.meetings), accepted: avg((s) => s.acceptedPct) };
}

export function tenureLabel(months: number): string {
  return `${months} month${months === 1 ? "" : "s"}`;
}
