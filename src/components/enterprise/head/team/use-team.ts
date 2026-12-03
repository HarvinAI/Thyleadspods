"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { DEMO_SDRS, type DemoSdr } from "@/lib/enterprise/head-demo";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";

export type TeamSdr = DemoSdr & { real: boolean; projectId: string };

type ApiMember = {
  email: string; name: string; region?: string; entRole?: string; monthlyTarget?: number;
  completionPct?: number | null; targetAchieved?: number; meetingsBooked?: number; pipeline?: number; health?: string;
};

const HEALTH: Record<string, DemoSdr["health"]> = { strong: "Healthy", "on-track": "Healthy", behind: "Watch", "at-risk": "At Risk" };

const BLANK: DemoSdr = {
  name: "", email: "", territory: "—", tenureMonths: 0, goalPct: 0, activityPct: 0, connectPct: 0, meetings: 0, target: 0,
  acceptedPct: 0, pipelineL: 0, health: "Watch", lastWeekDelta: 0,
};

function healthFrom(goalPct: number, target: number): DemoSdr["health"] {
  if (!target) return "Watch";
  return goalPct >= 90 ? "Healthy" : goalPct >= 70 ? "Watch" : "At Risk";
}

function projectIdFor(companyId: string, email: string): string {
  const local = String(email || "").split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return companyId ? `${companyId}__${local}` : "";
}

type TeamState = { sdrs: TeamSdr[]; loading: boolean; real: boolean; company: string };
const TEAM_CACHE = new Map<string, TeamState>();

export function useTeam(): { sdrs: TeamSdr[]; loading: boolean; real: boolean; company: string; demo: boolean } {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const padded = isDemoLogin(user?.email);
  const [state, setState] = useState<TeamState>(() => TEAM_CACHE.get(user?.email || "") || {
    sdrs: [], loading: true, real: false, company: "",
  });
  useEffect(() => { if (user?.email && !state.loading) TEAM_CACHE.set(user.email, state); }, [state, user?.email]);
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    const companyId = user.companyId || "";
    const extra: TeamSdr[] = padded ? DEMO_SDRS.map((d) => ({ ...d, real: false, projectId: "" })) : [];
    fetch(`/api/enterprise/team?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { members?: ApiMember[]; company?: { name?: string } } | null) => {
        if (cancelled) return;
        const members = (j?.members || []).filter((m) => (m.entRole || "sdr") === "sdr");
        if (members.length === 0) {
          setState((s) => ({ ...s, sdrs: extra, loading: false, company: j?.company?.name || "" }));
          return;
        }
        const sdrs: TeamSdr[] = members.map((m, i) => {
          const base = demo ? DEMO_SDRS[i % DEMO_SDRS.length] : BLANK;
          const target = Number(m.monthlyTarget) || base.target;
          const meetings = Number(m.meetingsBooked) || 0;
          const achieved = Number(m.targetAchieved) || 0;
          const goalPct = m.completionPct != null ? m.completionPct : target ? Math.round((achieved / target) * 100) : base.goalPct;
          return {
            ...base,
            name: m.name || base.name || m.email.split("@")[0],
            email: m.email,
            territory: m.region || base.territory,
            target,
            meetings,
            goalPct,
            pipelineL: m.pipeline ? Math.round(Number(m.pipeline) / 100000) : base.pipelineL,
            health: HEALTH[m.health || ""] || (demo ? base.health : healthFrom(goalPct, target)),
            real: true,
            projectId: projectIdFor(companyId, m.email),
          };
        });
        const taken = new Set(sdrs.map((x) => x.email.toLowerCase()));
        setState({ sdrs: [...sdrs, ...extra.filter((x) => !taken.has(x.email))], loading: false, real: true, company: j?.company?.name || "" });
      })
      .catch(() => { if (!cancelled) setState((s) => ({ ...s, loading: false })); });
    return () => { cancelled = true; };
  }, [user?.email, user?.companyId, demo, padded]);
  return { ...state, demo };
}

export function teamAverages(sdrs: DemoSdr[]): { activity: number; connect: number; meetings: number; accepted: number } {
  const n = Math.max(1, sdrs.length);
  const avg = (f: (s: DemoSdr) => number) => Math.round(sdrs.reduce((a, s) => a + f(s), 0) / n);
  return { activity: avg((s) => s.activityPct), connect: avg((s) => s.connectPct), meetings: avg((s) => s.meetings), accepted: avg((s) => s.acceptedPct) };
}

export function tenureLabel(months: number): string {
  return `${months} month${months === 1 ? "" : "s"}`;
}
