"use client";

import { useEffect, useState } from "react";

export type TeamMember = { email: string; name: string; first: string; role: string };
type ProjectLike = { archived?: boolean; assignedMembers?: string[]; owner?: string };

const TEAM_ROLES = new Set(["pod", "admin", "superadmin"]);
let cache: { actor: string; at: number; list: TeamMember[] } | null = null;
const listeners = new Set<(l: TeamMember[]) => void>();

async function load(actor: string): Promise<TeamMember[]> {
  const res = await fetch(`/api/users?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({})) as { users?: Array<{ email?: string; name?: string; role?: string; status?: string; accountType?: string }> };
  return (data.users || [])
    .filter((u) => TEAM_ROLES.has(String(u.role)) && (u.status || "approved") === "approved" && u.accountType !== "enterprise" && u.email)
    .map((u) => {
      const email = String(u.email).toLowerCase();
      const name = String(u.name || "").trim() || email.split("@")[0];
      return { email, name, first: name.split(/\s+/)[0], role: String(u.role) };
    });
}

export function useTeamMembers(actor: string | undefined): TeamMember[] {
  const [list, setList] = useState<TeamMember[]>(() => (cache && cache.actor === actor ? cache.list : []));
  useEffect(() => {
    if (!actor) return;
    listeners.add(setList);
    if (!cache || cache.actor !== actor || Date.now() - cache.at > 60_000) {
      void load(actor).then((l) => {
        cache = { actor, at: Date.now(), list: l };
        for (const fn of listeners) fn(l);
      }).catch(() => undefined);
    }
    return () => { listeners.delete(setList); };
  }, [actor]);
  return list;
}

export function memberLabel(value: string, team: TeamMember[]): string {
  const v = String(value || "").trim();
  if (!v.includes("@")) return v;
  const hit = team.find((m) => m.email === v.toLowerCase());
  if (hit) return hit.first;
  const local = v.split("@")[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export function ownerOf(p: ProjectLike, team: TeamMember[]): TeamMember | null {
  const o = String(p.owner || "").toLowerCase().trim();
  return o ? team.find((m) => m.email === o) || null : null;
}

export function memberMatches(value: string, m: TeamMember, team: TeamMember[]): boolean {
  const v = String(value || "").trim().toLowerCase();
  if (!v) return false;
  if (v.includes("@")) return v === m.email;
  return v === m.first.toLowerCase() || v === m.name.toLowerCase() || memberLabel(value, team).toLowerCase() === m.first.toLowerCase();
}

export function teamRows(team: TeamMember[], projects: ProjectLike[]): Array<TeamMember & { projects: number }> {
  const live = projects.filter((p) => !p.archived);
  return team
    .map((m) => ({ ...m, projects: live.filter((p) => (p.assignedMembers || []).some((v) => memberMatches(v, m, team)) || String(p.owner || "").toLowerCase() === m.email).length }))
    .filter((m) => m.role !== "superadmin" || m.projects > 0)
    .sort((a, b) => a.first.localeCompare(b.first));
}
