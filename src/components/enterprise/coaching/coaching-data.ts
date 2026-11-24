"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";

export type CoachingStep = { id: string; text: string; dueAt: number; done: boolean; doneAt: number };
export type CoachingNote = { by: string; byName: string; text: string; at: number };
export type CoachingPlan = {
  id: string; memberEmail: string; memberName: string; memberRole: "sdr" | "ae";
  skill: string; goal: string; actions: CoachingStep[]; startDate: string; reviewDate: string;
  status: "active" | "completed" | "cancelled"; comments: CoachingNote[]; activity: CoachingNote[];
  createdBy: string; createdByName: string; createdAt: number; updatedAt: number; completedAt: number;
};
export type CoachingMember = { email: string; name: string; role: "sdr" | "ae"; title: string };
export type CoachingPayload = { role: "head" | "member"; readOnly: boolean; me: { email: string; name: string }; plans: CoachingPlan[]; members: CoachingMember[] };

export const PRESET_SKILLS = [
  "Qualification", "Discovery", "Objection Handling", "Follow-up Cadence", "Cold Calling", "Email Copywriting",
  "Product Knowledge", "Demo Skills", "Negotiation", "Closing", "Time Management",
];

export function useCoaching(opts: { scope?: "mine"; member?: string } = {}) {
  const { user } = useAuth();
  const actor = (user?.email || "").toLowerCase();
  const [data, setData] = useState<CoachingPayload | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const { scope, member } = opts;
  useEffect(() => {
    if (!actor) return;
    let off = false;
    const qs = new URLSearchParams({ actor });
    if (scope) qs.set("scope", scope);
    if (member) qs.set("member", member);
    fetch(`/api/enterprise/coaching?${qs}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) { setError(j.error || "Couldn't load coaching plans. Try again."); return; }
        setData(j as CoachingPayload); setError("");
      })
      .catch(() => { if (!off) setError("Network error. Check your connection and try again."); });
    return () => { off = true; };
  }, [actor, scope, member, tick]);
  const replace = (plan: CoachingPlan) => setData((d) => (d ? { ...d, plans: d.plans.some((p) => p.id === plan.id) ? d.plans.map((p) => (p.id === plan.id ? plan : p)) : [plan, ...d.plans] } : d));
  return { data, error, actor, reload: () => setTick((t) => t + 1), replace };
}

export async function coachingSend(method: "POST" | "PATCH", actor: string, body: Record<string, unknown>): Promise<{ ok: boolean; plan: CoachingPlan | null; error: string }> {
  try {
    const r = await fetch("/api/enterprise/coaching", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, plan: (j.plan as CoachingPlan) || null, error: r.ok ? "" : j.error || "Something went wrong. Try again." };
  } catch {
    return { ok: false, plan: null, error: "Network error. Check your connection and try again." };
  }
}

export function progressOf(p: CoachingPlan): { done: number; total: number; pct: number } {
  const total = p.actions.length;
  const done = p.actions.filter((a) => a.done).length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function fmtDay(v: string | number): string {
  if (!v) return "—";
  const d = typeof v === "number" ? new Date(v) : new Date(`${v}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
