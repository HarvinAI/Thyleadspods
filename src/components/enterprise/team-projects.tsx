"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, UserPlus, Users, Target, TrendingUp, X, ChevronRight } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

// The enterprise counterpart of Client Projects: the unit is a person, not a client.

export type TeamMember = {
  email: string;
  name: string;
  region: string;
  entRole: "ent_admin" | "sdr";
  monthlyTarget: number;
  weeklyTarget: number;
  completionPct: number | null;
  targetAchieved: number;
  meetingsBooked: number;
  pipeline: number;
  health: string;
  lastMeetingAt: number | null;
};

type TeamResponse = {
  ok: boolean;
  company: { name: string; logoUrl?: string; domain?: string } | null;
  canAdminister: boolean;
  members: TeamMember[];
  totals: { sdrs: number; monthlyTarget: number; achieved: number; pipeline: number };
  error?: string;
};

const HEALTH: Record<string, { label: string; cls: string }> = {
  strong: { label: "Strong", cls: "bg-[#3F7D62]/12 text-[#3F7D62]" },
  "on-track": { label: "On track", cls: "bg-[#3F7D62]/10 text-[#3F7D62]" },
  behind: { label: "Behind", cls: "bg-[#D9A441]/18 text-[#8a6410]" },
  "at-risk": { label: "At risk", cls: "bg-[#9E4B42]/12 text-[#9E4B42]" },
  "no-data": { label: "No data", cls: "bg-slate-100 text-slate-500" },
};

const money = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}K` : String(n || 0);

/**
 * The company mark. The logo is resolved from the domain rather than uploaded, so it can
 * legitimately not exist — a 404 must degrade to the monogram instead of leaving a broken
 * image where the company's identity should be.
 */
function CompanyMark({ name, logoUrl }: { name?: string; logoUrl?: string }) {
  const [failed, setFailed] = useState(false);
  const letter = (name || "?").trim().slice(0, 1).toUpperCase();
  if (!logoUrl || failed) {
    return <span className="w-7 h-7 rounded-lg bg-[#C94C1E]/10 text-[#C94C1E] grid place-items-center text-[12px] font-bold shrink-0">{letter}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt="" onError={() => setFailed(true)}
      className="w-7 h-7 rounded-lg object-contain bg-slate-50 border border-slate-100 shrink-0" />
  );
}

export default function TeamProjects({ onOpenSdr }: { onOpenSdr?: (email: string) => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<TeamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user?.email) return;
    try {
      const res = await fetch(`/api/enterprise/team?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load your team"); return; }
      setData(json);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally { setLoading(false); }
  }, [user?.email]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => data?.members ?? [], [data]);

  if (loading) {
    return <div className="p-8 flex items-center gap-2 text-slate-400 text-sm"><Loader2 size={14} className="animate-spin" /> Loading your team…</div>;
  }
  if (error) {
    return <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>;
  }

  const t = data?.totals;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { icon: Users, label: "SDRs", value: t?.sdrs ?? 0 },
          { icon: Target, label: "Monthly target", value: t?.monthlyTarget ?? 0 },
          { icon: TrendingUp, label: "Achieved", value: t?.achieved ?? 0 },
          { icon: TrendingUp, label: "Pipeline", value: money(t?.pipeline ?? 0) },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              <c.icon size={12} /> {c.label}
            </div>
            <p className="text-[19px] font-bold text-slate-900 mt-1 tabular-nums">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <CompanyMark name={data?.company?.name} logoUrl={data?.company?.logoUrl} />
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 leading-tight">Team Projects</h2>
              <p className="text-[11px] text-slate-500">{data?.company?.name || "Your company"} · {rows.length} {rows.length === 1 ? "person" : "people"}</p>
            </div>
          </div>
          {data?.canAdminister && (
            <button onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold rounded-lg">
              <UserPlus size={14} /> Invite SDR
            </button>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-slate-400">
            No one on the team yet.{data?.canAdminister ? " Invite your first SDR to get started." : ""}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70">
                  <th className="text-left px-5 py-2.5">SDR Name</th>
                  <th className="text-left px-3 py-2.5">Region</th>
                  <th className="text-right px-3 py-2.5">Monthly Target</th>
                  <th className="text-right px-3 py-2.5">Weekly Target</th>
                  <th className="text-right px-3 py-2.5">Completion %</th>
                  <th className="text-right px-3 py-2.5">Target Achieved</th>
                  <th className="text-right px-3 py-2.5">Pipeline</th>
                  <th className="text-left px-3 py-2.5">Health</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((m) => {
                  const h = HEALTH[m.health] || HEALTH["no-data"];
                  return (
                    <tr key={m.email} onClick={() => onOpenSdr?.(m.email)}
                      className="hover:bg-slate-50/70 cursor-pointer group">
                      <td className="px-5 py-3">
                        <span className="font-semibold text-slate-900 group-hover:text-[#C94C1E]">{m.name}</span>
                        {m.entRole === "ent_admin" && (
                          <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-[#C94C1E] bg-[#C94C1E]/10 px-1.5 py-0.5 rounded">Head</span>
                        )}
                        <span className="block text-[11px] text-slate-400">{m.email}</span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{m.region || "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{m.monthlyTarget || "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{m.weeklyTarget || "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900">
                        {m.completionPct == null ? "—" : `${m.completionPct}%`}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{m.targetAchieved}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{m.pipeline ? money(m.pipeline) : "—"}</td>
                      <td className="px-3 py-3">
                        <span className={`text-[10.5px] font-bold uppercase px-1.5 py-0.5 rounded ${h.cls}`}>{h.label}</span>
                      </td>
                      <td className="px-2 py-3 text-slate-300 group-hover:text-[#C94C1E]"><ChevronRight size={14} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {inviteOpen && <InviteModal onClose={() => setInviteOpen(false)} onDone={() => { setInviteOpen(false); void load(); }} />}
    </div>
  );
}

function InviteModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [monthlyTarget, setMonthlyTarget] = useState("");
  const [weeklyTarget, setWeeklyTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/enterprise/invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: user?.email || "", email, name, region,
          monthlyTarget: Number(monthlyTarget) || 0, weeklyTarget: Number(weeklyTarget) || 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) { setErr(json.error || "Invite failed"); return; }
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  }

  const input = "w-full px-3 py-2 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]";
  return (
    <>
      <div className="fixed inset-0 bg-slate-900/40 z-40" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-slate-900">Invite an SDR</h3>
          <button onClick={onClose} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          {err && <p className="px-3 py-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{err}</p>}
          <label className="block"><span className="text-[11px] font-semibold text-slate-600">Work email</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="sdr@yourcompany.com" /></label>
          <label className="block"><span className="text-[11px] font-semibold text-slate-600">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={input} placeholder="Full name" /></label>
          <label className="block"><span className="text-[11px] font-semibold text-slate-600">Region</span>
            <input value={region} onChange={(e) => setRegion(e.target.value)} className={input} placeholder="e.g. EMEA" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="text-[11px] font-semibold text-slate-600">Monthly target</span>
              <input value={monthlyTarget} onChange={(e) => setMonthlyTarget(e.target.value)} inputMode="numeric" className={input} placeholder="20" /></label>
            <label className="block"><span className="text-[11px] font-semibold text-slate-600">Weekly target</span>
              <input value={weeklyTarget} onChange={(e) => setWeeklyTarget(e.target.value)} inputMode="numeric" className={input} placeholder="5" /></label>
          </div>
        </div>
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-200/60 rounded-lg">Cancel</button>
          <button onClick={() => void submit()} disabled={busy || !email.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-200 rounded-lg">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />} Send invite
          </button>
        </div>
      </div>
    </>
  );
}
