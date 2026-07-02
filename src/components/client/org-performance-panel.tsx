"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Target, CheckCircle2, AlertTriangle, AlertCircle, Users, CalendarDays } from "lucide-react";

type Member = {
  email: string; name: string; target: number; weeklyTarget: number;
  assigned: number; closed: number; scheduled: number; pipeline: number;
  completionPct: number; expected: number; health: "green" | "amber" | "red" | null; healthPct: number;
};
type Agg = { assigned: number; closed: number; scheduled: number; pipeline: number };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const HEALTH = {
  green: { label: "On Track", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", Icon: CheckCircle2, iconColor: "text-emerald-500" },
  amber: { label: "Needs Attention", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", Icon: AlertTriangle, iconColor: "text-amber-500" },
  red: { label: "At Risk", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", Icon: AlertCircle, iconColor: "text-rose-500" },
};

export default function OrgPerformancePanel({ actorEmail, onOpenMember }: { projectId: string; actorEmail: string; onOpenMember?: (email: string, name: string) => void }) {
  const now = new Date();
  const [month, setMonth] = useState<string>(MONTHS[now.getMonth()]);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [members, setMembers] = useState<Member[]>([]);
  const [unassigned, setUnassigned] = useState<Agg>({ assigned: 0, closed: 0, scheduled: 0, pipeline: 0 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [targetDraft, setTargetDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/org/performance?actor=${encodeURIComponent(actorEmail)}&month=${encodeURIComponent(month)}&year=${year}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load performance");
      setMembers(j.members || []);
      setUnassigned(j.unassigned || { assigned: 0, closed: 0, scheduled: 0, pipeline: 0 });
      setTargetDraft(Object.fromEntries((j.members || []).map((m: Member) => [m.email, m.target])));
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); } finally { setLoading(false); }
  }, [actorEmail, month, year]);

  useEffect(() => { load(); }, [load]);

  async function saveTarget(m: Member) {
    const t = targetDraft[m.email];
    if (t == null || t === m.target) return;
    setBusy(`t:${m.email}`);
    try {
      const r = await fetch("/api/org/member/target", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, email: m.email, target: t }) });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Failed to save target"); } finally { setBusy(""); }
  }

  const years = useMemo(() => { const y = new Date().getFullYear(); return [y + 1, y, y - 1, y - 2]; }, []);

  const totalClosed = members.reduce((s, m) => s + m.closed, 0) + unassigned.closed;
  const totalTarget = members.reduce((s, m) => s + m.target, 0);
  const todayStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  const cards = [
    { label: "Team Members", value: members.length, sub: "in your workspace", icon: Users, bg: "bg-[#f0e6ff]", border: "border-[#e0ccff]", accent: "text-[#6800FF]" },
    { label: "Clients Onboarded", value: totalClosed, sub: "became clients", icon: CheckCircle2, bg: "bg-emerald-50", border: "border-emerald-100", accent: "text-emerald-600" },
    { label: "Combined Target", value: totalTarget, sub: "across the team", icon: Target, bg: "bg-sky-50", border: "border-sky-100", accent: "text-sky-600" },
    { label: "Unassigned", value: unassigned.assigned, sub: "assign in Meeting Details", icon: AlertTriangle, bg: "bg-amber-50", border: "border-amber-100", accent: "text-amber-600" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-sm font-medium text-[#6800FF] tracking-wide uppercase mb-1">Dashboard</p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Team Performance</h1>
          <div className="flex items-center gap-2 mt-2 text-slate-500"><CalendarDays size={14} /><span className="text-sm">{todayStr}</span></div>
        </div>
        <div className="flex items-center gap-2 bg-white border border-slate-200/80 rounded-xl px-3 py-2 shadow-sm">
          <CalendarDays size={16} className="text-[#6800FF]" />
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none"><option value="all">All months</option>{MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => { const Icon = c.icon; return (
          <div key={c.label} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-shadow">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{c.label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums tracking-tight">{c.value.toLocaleString()}</p>
                <p className="text-xs text-slate-400 mt-1">{c.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl ${c.bg} border ${c.border}`}><Icon size={18} className={c.accent} /></div>
            </div>
          </div>
        ); })}
      </div>

      {err && <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{err}</div>}

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Your Team</h2>
          <p className="text-[12px] text-slate-500 mt-0.5">{members.length} member{members.length === 1 ? "" : "s"}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/50 whitespace-nowrap">
                <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">Team Member</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Monthly</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Weekly</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Completion %</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Achieved</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pipeline</th>
                <th className="px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">Health (to date)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && members.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-14 text-center text-slate-400"><Loader2 size={16} className="animate-spin inline mr-1.5" /> Loading…</td></tr>
              ) : members.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-14 text-center text-slate-400">No team members yet. Invite them from the Members tab.</td></tr>
              ) : members.map((m) => {
                const h = m.health ? HEALTH[m.health] : null;
                const draft = targetDraft[m.email] ?? m.target;
                const compStatus = m.completionPct >= 75 ? "green" : m.completionPct >= 50 ? "amber" : "red";
                const barColor = compStatus === "green" ? "bg-emerald-500" : compStatus === "amber" ? "bg-amber-400" : "bg-red-500";
                return (
                  <tr key={m.email} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-6 py-4 overflow-hidden">
                      <button onClick={() => onOpenMember?.(m.email, m.name)} className="flex items-center gap-3 min-w-0 text-left group/m" title="View companies assigned to this member">
                        <span className="w-8 h-8 rounded-md bg-[#f0e6ff] border border-[#e0ccff] text-[#6800FF] flex items-center justify-center text-[13px] font-bold shrink-0">{(m.name || m.email).charAt(0).toUpperCase()}</span>
                        <p className="font-semibold text-slate-900 truncate group-hover/m:text-[#6800FF] transition-colors">{m.name}</p>
                      </button>
                    </td>
                    <td className="px-3 py-4 text-center">
                      <input type="number" min={0} value={draft} onChange={(e) => setTargetDraft((p) => ({ ...p, [m.email]: Math.max(0, Number(e.target.value) || 0) }))} onBlur={() => saveTarget(m)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="w-14 px-2 py-1 text-sm text-center text-slate-900 bg-transparent hover:bg-slate-50 border border-transparent hover:border-slate-200 focus:border-[#6800FF] focus:bg-white rounded-md focus:outline-none tabular-nums font-medium" />
                      {busy === `t:${m.email}` && <Loader2 size={11} className="animate-spin inline ml-1 text-slate-400" />}
                    </td>
                    <td className="px-3 py-4 text-center text-sm text-slate-700 tabular-nums">{m.weeklyTarget}</td>
                    <td className="px-3 py-4 overflow-hidden">
                      <div className="flex items-center gap-2 min-w-0" title={`${m.closed} of ${m.target} monthly target (${m.completionPct}%)`}>
                        <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all duration-500 ease-out ${barColor}`} style={{ width: `${Math.min(m.completionPct, 100)}%` }} />
                        </div>
                        <span className="text-sm font-semibold text-slate-700 shrink-0 tabular-nums">{m.completionPct}%</span>
                      </div>
                    </td>
                    <td className="px-3 py-4 text-center overflow-hidden">
                      <span className="text-base font-semibold text-slate-900 tabular-nums">{m.closed}/{m.target || "?"}</span>
                      {m.scheduled > 0 && <span className="text-[10px] text-amber-500 font-medium ml-1.5">+{m.scheduled}</span>}
                    </td>
                    <td className="px-3 py-4 text-center overflow-hidden">
                      {m.pipeline > 0
                        ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold border bg-violet-50 text-[#6800FF] border-violet-200 tabular-nums">{m.pipeline}</span>
                        : <span className="text-xs text-slate-300 tabular-nums">0</span>}
                    </td>
                    <td className="px-3 py-4 overflow-hidden">
                      <div className="flex justify-center items-center">
                        {h ? (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border whitespace-nowrap ${h.bg} ${h.text} ${h.border}`}>
                            <h.Icon size={14} className={`shrink-0 ${h.iconColor}`} />
                            <span className="truncate">{h.label} · {m.closed}/{m.expected || "?"} <span className="opacity-60">today</span></span>
                          </span>
                        ) : <span className="text-xs text-slate-300">set a target</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {(unassigned.assigned > 0) && (
                <tr className="bg-amber-50/40">
                  <td className="px-6 py-4 text-[13px] font-semibold text-amber-800">Unassigned <span className="font-normal text-amber-600">· {unassigned.assigned} meeting{unassigned.assigned === 1 ? "" : "s"}</span></td>
                  <td className="px-3 py-4 text-center text-slate-300">—</td>
                  <td className="px-3 py-4 text-center text-slate-300">—</td>
                  <td className="px-3 py-4 text-slate-300 text-center">—</td>
                  <td className="px-3 py-4 text-center tabular-nums text-amber-800 font-semibold">{unassigned.closed}</td>
                  <td className="px-3 py-4 text-center tabular-nums text-amber-800">{unassigned.pipeline}</td>
                  <td className="px-3 py-4 text-center text-[11.5px] text-amber-700">divide below</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
