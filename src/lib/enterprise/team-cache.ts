export type TeamMember = { id: string; name: string; email: string; role: string; status: string; verified: boolean; accountType?: string; entRole?: string; rosterOnly?: boolean };
export type TeamPending = { id: string; name: string; email: string; createdAt?: string };
export type TeamData = { members: TeamMember[]; pending: TeamPending[]; at: number };

const LAST = new Map<string, TeamData>();
const RUNNING = new Map<string, Promise<TeamData | null>>();

export function cachedTeam(actor: string): TeamData | null {
  return LAST.get(actor.toLowerCase()) || null;
}

export function loadTeam(actor: string): Promise<TeamData | null> {
  const me = actor.toLowerCase();
  const running = RUNNING.get(me);
  if (running) return running;
  const p = (async () => {
    const [u, a] = await Promise.all([
      fetch(`/api/users?actor=${encodeURIComponent(actor)}`, { cache: "no-store" }),
      fetch(`/api/auth/approvals?requester=${encodeURIComponent(actor)}`, { cache: "no-store" }),
    ]);
    if (!u.ok) return null;
    const uj = await u.json().catch(() => ({}));
    const aj = a.ok ? await a.json().catch(() => ({})) : {};
    const data: TeamData = {
      members: ((uj.users || []) as TeamMember[]).filter((m) => m.accountType === "enterprise" && !m.rosterOnly),
      pending: (aj.pending || []) as TeamPending[],
      at: Date.now(),
    };
    LAST.set(me, data);
    return data;
  })().catch(() => null).finally(() => RUNNING.delete(me));
  RUNNING.set(me, p);
  return p;
}

export function warmTeam(actor: string, maxAgeMs = 60_000) {
  if (!actor) return;
  const hit = cachedTeam(actor);
  if (hit && Date.now() - hit.at < maxAgeMs) return;
  void loadTeam(actor);
}
