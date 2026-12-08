"use client";

import { useMemo } from "react";
import {
  Users,
  Target,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import { usePods } from "@/lib/thyleads/pod-context";
import { useData } from "@/lib/data-context";
import { getExpectedMeetingsToDate } from "@/lib/week-range";
import { countsAsAchieved } from "@/lib/client-data";
import { targetForMonths } from "@/lib/monthly-target";
import { useAuth } from "@/lib/auth-context";

interface StatCardsProps {
  selectedMonths: string[];
  selectedYear: number;
}

export default function StatCards({ selectedMonths, selectedYear }: StatCardsProps) {
  const { pods } = usePods();
  const { projects, details } = useData();
  const { user } = useAuth();
  const isEnterprise = user?.accountType === "enterprise";

  const totalMembers = useMemo(() => {
    if (isEnterprise) return projects.length;
    const set = new Set<string>();
    for (const pod of pods) for (const m of pod.members) set.add(m.toLowerCase());
    for (const p of projects) for (const m of p.assignedMembers || []) set.add(m.toLowerCase());
    return set.size;
  }, [pods, projects, isEnterprise]);

  const projectStats = useMemo(() => {
    if (selectedMonths.length === 0) return null;
    const stats: Record<string, { completed: number; booked: number }> = {};
    const nameById = new Map(projects.map((p) => [p.id, p.clientName]));
    for (const [projectId, list] of Object.entries(details)) {
      const filtered = list.filter((d) => selectedMonths.includes(d.month) && d.year === selectedYear);
      stats[projectId] = {
        completed: filtered.filter((d) => countsAsAchieved(d.meetingStatus, nameById.get(projectId), projectId)).length,
        booked: filtered.filter((d) => d.meetingStatus === "scheduled").length,
      };
    }
    return stats;
  }, [details, selectedMonths, selectedYear, projects]);

  const monthScope = useMemo(() => {
    if (selectedMonths.length === 0) return null;
    const hasData = new Set<string>();
    for (const [projectId, list] of Object.entries(details)) {
      if (list.some((d) => selectedMonths.includes(d.month) && d.year === selectedYear)) hasData.add(projectId);
    }
    const now = new Date();
    const curIdx = now.getMonth();
    const curYear = now.getFullYear();
    const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const includesCurrentOrFuture = selectedMonths.some((m) => {
      const mi = MONTHS.indexOf(m);
      return selectedYear > curYear || (selectedYear === curYear && mi >= curIdx);
    });
    return { hasData, includesCurrentOrFuture };
  }, [details, selectedMonths, selectedYear]);

  const scopedProjects = useMemo(
    () => (monthScope ? projects.filter((p) => monthScope.hasData.has(p.id) || (monthScope.includesCurrentOrFuture && !p.archived)) : projects),
    [projects, monthScope],
  );

  const totalProjects = scopedProjects.length;
  const totalTarget = scopedProjects.reduce((s, p) => s + targetForMonths(p, selectedMonths, selectedYear), 0);
  const totalCompleted = projectStats
    ? scopedProjects.reduce((s, p) => s + (projectStats[p.id]?.completed || 0), 0)
    : scopedProjects.reduce((s, p) => s + (p.meetingCompleted || 0), 0);
  const targeted = scopedProjects.filter((p) => targetForMonths(p, selectedMonths, selectedYear) > 0);
  const completedOnTarget = projectStats
    ? targeted.reduce((s, p) => s + (projectStats[p.id]?.completed || 0), 0)
    : targeted.reduce((s, p) => s + (p.meetingCompleted || 0), 0);
  const avgCompletion = totalTarget > 0 ? Math.round((completedOnTarget / totalTarget) * 100) : 0;
  const atRisk = scopedProjects.filter((p) => {
    const expected = getExpectedMeetingsToDate(targetForMonths(p, selectedMonths, selectedYear));
    if (expected === 0) return false;
    const done = projectStats ? (projectStats[p.id]?.completed || 0) : (p.meetingCompleted || 0);
    return Math.round((done / expected) * 100) < 50;
  }).length;

  const cards = [
    {
      label: isEnterprise ? "SDRs" : "Active Members",
      value: totalMembers,
      sub: isEnterprise ? `${totalProjects} territories` : `${totalProjects} projects`,
      icon: Users,
      accent: "text-[#8B2E3A]",
      bg: "bg-[#FAEFF1]",
      border: "border-[#F2D6DA]",
    },
    {
      label: "Total Targets",
      value: totalTarget.toLocaleString(),
      sub: `${totalCompleted.toLocaleString()} achieved`,
      icon: Target,
      accent: "text-emerald-600",
      bg: "bg-emerald-50",
      border: "border-emerald-100",
    },
    {
      label: "Avg Completion",
      value: `${avgCompletion}%`,
      sub: "across all projects",
      icon: TrendingUp,
      accent: "text-sky-600",
      bg: "bg-sky-50",
      border: "border-sky-100",
    },
    {
      label: "At Risk (this week)",
      value: atRisk,
      sub: "below 50% weekly target",
      icon: AlertTriangle,
      accent: "text-amber-600",
      bg: "bg-amber-50",
      border: "border-amber-100",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-shadow"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  {card.label}
                </p>
                <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums tracking-tight">
                  {card.value}
                </p>
                <p className="text-xs text-slate-400 mt-1">{card.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl ${card.bg} border ${card.border}`}>
                <Icon size={18} className={card.accent} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
