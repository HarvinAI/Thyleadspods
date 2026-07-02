"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, Target, CheckCircle2, AlertTriangle, AlertCircle, Users, CalendarDays } from "lucide-react";
import { MEETING_STATUS_OPTIONS } from "@/lib/meeting-status";

type Member = {
  email: string; name: string; target: number; weeklyTarget: number;
  assigned: number; closed: number; scheduled: number; pipeline: number;
  completionPct: number; expected: number; health: "green" | "amber" | "red" | null; healthPct: number;
};
type Agg = { assigned: number; closed: number; scheduled: number; pipeline: number };
type Meeting = { id: string; company: string; contact: string; date: string; status: string; assignee: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const HEALTH = {
  green: { label: "On Track", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", Icon: CheckCircle2, iconColor: "text-emerald-500" },
  amber: { label: "Needs Attention", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", Icon: AlertTriangle, iconColor: "text-amber-500" },
  red: { label: "At Risk", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", Icon: AlertCircle, iconColor: "text-rose-500" },
};

export default function OrgPerformancePanel({ actorEmail }: { projectId: string; actorEmail: string }) {
  const now = new Date();
  const [month, setMonth] = useState<string>(MONTHS[now.getMonth()]);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [members, setMembers] = useState<Member[]>([]);
  const [unassigned, setUnassigned] = useState<Agg>({ assigned: 0, closed: 0, scheduled: 0, pipeline: 0 });
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [targetDraft, setTargetDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/org/performance?actor=${encodeURIComponent(actorEmail)}&month=${encodeURIComponent(month)}&year=${year}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load performance");
      setMembers(j.members || []);
      setUnassigned(j.unassigned || { assigned: 0, closed: 0, scheduled: 0, pipeline: 0 });
      setMeetings(j.meetings || []);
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

  async function assign(meetingId: string, memberEmail: string) {
    setBusy(`a:${meetingId}`);
    try {
      const r = await fetch("/api/org/meeting/assign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, meetingId, memberEmail }) });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Failed to assign"); } finally { setBusy(""); }
  }

  async function setStatus(meetingId: string, status: string) {
    setBusy(`s:${meetingId}`);
    setMeetings((prev) => prev.map((x) => x.id === meetingId ? { ...x, status } : x));
    try {
      const r = await fetch("/api/org/meeting/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, meetingId, status }) });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Failed to update status"); await load(); } finally { setBusy(""); }
  }

  const years = useMemo(() => { const y = new Date().getFullYear(); return [y + 1, y, y - 1, y - 2]; }, []);
  const filteredMeetings = useMemo(() => {
    let list = meetings;
    if (onlyUnassigned) list = list.filter((m) => !m.assignee);
    const s = q.trim().toLowerCase();
    if (s) list = list.filter((m) => `${m.company} ${m.contact} ${m.status}`.toLowerCase().includes(s));
    return list;
  }, [meetings, q, onlyUnassigned]);

  const totalClosed = members.reduce((s, m) => s + m.closed, 0) + unassigned.closed;
  const totalTarget = members.reduce((s, m) => s + m.target, 0);
  const todayStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  const cards = [
    { label: "Team Members", value: members.length, sub: "in your workspace", icon: Users, bg: "bg-[#f0e6ff]", border: "border-[#e0ccff]", accent: "text-[#6800FF]" },
    { label: "Meetings Closed", value: totalClosed, sub: "marked done", icon: CheckCircle2, bg: "bg-emerald-50", border: "border-emerald-100", accent: "text-emerald-600" },
    { label: "Combined Target", value: totalTarget, sub: "across the team", icon: Target, bg: "bg-sky-50", border: "border-sky-100", accent: "text-sky-600" },
    { label: "Unassigned", value: unassigned.assigned, sub: "meetings to divide", icon: AlertTriangle, bg: "bg-amber-50", border: "border-amber-100", accent: "text-amber-600" },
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

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-100 text-[14px] font-bold text-slate-900">Team Members</div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100 whitespace-nowrap">
                <th className="px-5 py-3">Team Member</th>
                <th className="px-3 py-3 text-center">Assigned</th>
                <th className="px-3 py-3 text-center">Monthly</th>
                <th className="px-3 py-3 text-center">Weekly</th>
                <th className="px-3 py-3">Completion %</th>
                <th className="px-3 py-3 text-center">Achieved</th>
                <th className="px-3 py-3 text-center">Pipeline</th>
                <th className="px-3 py-3 text-center">Health (to date)</th>
              </tr>
            </thead>
            <tbody>
              {loading && members.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-14 text-center text-slate-400"><Loader2 size={16} className="animate-spin inline mr-1.5" /> Loading…</td></tr>
              ) : members.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-14 text-center text-slate-400">No team members yet. Invite them from the Members tab.</td></tr>
              ) : members.map((m) => {
                const h = m.health ? HEALTH[m.health] : null;
                const draft = targetDraft[m.email] ?? m.target;
                return (
                  <tr key={m.email} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center text-[13px] font-bold shrink-0">{(m.name || m.email).charAt(0).toUpperCase()}</span>
                        <div className="min-w-0"><p className="text-[13.5px] font-semibold text-slate-900 truncate">{m.name}</p><p className="text-[11px] text-slate-400 truncate">{m.email}</p></div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-center tabular-nums text-slate-700">{m.assigned}</td>
                    <td className="px-3 py-3.5 text-center">
                      <input type="number" min={0} value={draft} onChange={(e) => setTargetDraft((p) => ({ ...p, [m.email]: Math.max(0, Number(e.target.value) || 0) }))} onBlur={() => saveTarget(m)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="w-16 px-2 py-1.5 text-[13px] text-center bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] tabular-nums" />
                      {busy === `t:${m.email}` && <Loader2 size={11} className="animate-spin inline ml-1 text-slate-400" />}
                    </td>
                    <td className="px-3 py-3.5 text-center tabular-nums text-slate-500">{m.weeklyTarget}</td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center gap-2 min-w-[140px]">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full bg-[#6800FF]" style={{ width: `${Math.min(100, m.completionPct)}%` }} /></div>
                        <span className="text-[12px] font-semibold text-slate-700 tabular-nums w-9 text-right">{m.completionPct}%</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-center tabular-nums font-bold text-slate-900">{m.closed}<span className="text-slate-400 font-normal">/{m.target || "?"}</span></td>
                    <td className="px-3 py-3.5 text-center"><span className="inline-block text-[11px] font-semibold text-[#6800FF] bg-[#6800FF]/10 px-2 py-0.5 rounded-full tabular-nums">{m.pipeline}</span></td>
                    <td className="px-3 py-3.5 text-center">
                      {h ? <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${h.bg} ${h.text} ${h.border}`}><h.Icon size={11} className={h.iconColor} /> {h.label} · {m.closed}/{m.expected}</span> : <span className="text-slate-300 text-[11.5px]">set a target</span>}
                    </td>
                  </tr>
                );
              })}
              {(unassigned.assigned > 0) && (
                <tr className="bg-amber-50/40">
                  <td className="px-5 py-3 text-[13px] font-semibold text-amber-800">Unassigned</td>
                  <td className="px-3 py-3 text-center tabular-nums text-amber-800">{unassigned.assigned}</td>
                  <td className="px-3 py-3 text-center text-slate-300">—</td>
                  <td className="px-3 py-3 text-center text-slate-300">—</td>
                  <td className="px-3 py-3 text-slate-300">—</td>
                  <td className="px-3 py-3 text-center tabular-nums text-amber-800">{unassigned.closed}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-amber-800">{unassigned.pipeline}</td>
                  <td className="px-3 py-3 text-center text-[11.5px] text-amber-700">divide below</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[14px] font-bold text-slate-900">Assign meetings <span className="text-slate-400 font-semibold">({filteredMeetings.length})</span></span>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-600"><input type="checkbox" checked={onlyUnassigned} onChange={(e) => setOnlyUnassigned(e.target.checked)} className="accent-[#6800FF]" /> Unassigned only</label>
            <div className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search meetings…" className="w-52 pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" /></div>
          </div>
        </div>
        {filteredMeetings.length === 0 ? (
          <div className="py-12 text-center text-[12.5px] text-slate-400">{meetings.length === 0 ? "No meetings for this period yet." : "No meetings match."}</div>
        ) : (
          <div className="max-h-[520px] overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-slate-50/90 backdrop-blur">
                <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <th className="px-5 py-2.5">Meeting</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Assign to</th>
                </tr>
              </thead>
              <tbody>
                {filteredMeetings.map((mt) => (
                  <tr key={mt.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                    <td className="px-5 py-2.5">
                      <p className="text-[13px] font-semibold text-slate-900 truncate max-w-[280px]">{mt.company || mt.contact || "Meeting"}</p>
                      <p className="text-[11px] text-slate-400 truncate">{[mt.contact, mt.date].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="inline-flex items-center gap-1.5">
                        <select value={mt.status} onChange={(e) => setStatus(mt.id, e.target.value)} disabled={busy === `s:${mt.id}`} className="px-2 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]">
                          {!MEETING_STATUS_OPTIONS.some((o) => o.value === mt.status) && mt.status && <option value={mt.status}>{mt.status}</option>}
                          {MEETING_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        {busy === `s:${mt.id}` && <Loader2 size={12} className="animate-spin text-slate-400" />}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="inline-flex items-center gap-1.5">
                        <select value={mt.assignee} onChange={(e) => assign(mt.id, e.target.value)} disabled={busy === `a:${mt.id}`} className={`px-2 py-1.5 text-[12.5px] border rounded-lg focus:outline-none focus:border-[#6800FF] ${mt.assignee ? "bg-white border-slate-200 text-slate-800" : "bg-amber-50 border-amber-200 text-amber-700"}`}>
                          <option value="">Unassigned</option>
                          {members.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                        </select>
                        {busy === `a:${mt.id}` && <Loader2 size={12} className="animate-spin text-slate-400" />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
