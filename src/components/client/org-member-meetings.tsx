"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, CheckCircle2, CalendarDays, ClipboardList } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { ORG_OUTCOME_OPTIONS, ORG_OUTCOME_LABEL, outcomePillClass } from "@/lib/meeting-status";

type Meeting = { id: string; company: string; contact: string; email: string; date: string; outcome: string };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function OrgMemberMeetings({ actorEmail }: { actorEmail: string }) {
  const now = new Date();
  const [month, setMonth] = useState<string>("all");
  const [year, setYear] = useState<number>(now.getFullYear());
  const [member, setMember] = useState<{ name: string; target: number } | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/org/my-meetings?actor=${encodeURIComponent(actorEmail)}&month=${encodeURIComponent(month)}&year=${year}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load");
      setMember(j.member || null);
      setMeetings(Array.isArray(j.meetings) ? j.meetings : []);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); } finally { setLoading(false); }
  }, [actorEmail, month, year]);

  useEffect(() => { load(); }, [load]);

  async function setOutcome(m: Meeting, outcome: string) {
    if (m.outcome === outcome) return;
    setBusy(m.id);
    setMeetings((prev) => prev.map((x) => x.id === m.id ? { ...x, outcome } : x));
    try {
      const r = await fetch("/api/org/meeting/outcome", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, meetingId: m.id, outcome }) });
      if (!r.ok) throw new Error((await r.json()).error || "Failed");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update outcome");
      await load();
    } finally { setBusy(""); }
  }

  const years = useMemo(() => { const y = new Date().getFullYear(); return [y + 1, y, y - 1, y - 2]; }, []);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? meetings.filter((m) => `${m.company} ${m.contact}`.toLowerCase().includes(s)) : meetings;
  }, [meetings, q]);
  const closed = meetings.filter((m) => m.outcome === "onboarded").length;
  const todayStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-sm font-medium text-[#6800FF] tracking-wide uppercase mb-1">Dashboard</p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Welcome{member?.name ? `, ${member.name}` : ""}</h1>
          <div className="flex items-center gap-2 mt-2 text-slate-500"><CalendarDays size={14} /><span className="text-sm">{todayStr}</span></div>
        </div>
        <div className="flex items-center gap-2 bg-white border border-slate-200/80 rounded-xl px-3 py-2 shadow-sm">
          <CalendarDays size={16} className="text-[#6800FF]" />
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none"><option value="all">All months</option>{MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: "Assigned to me", value: meetings.length, icon: ClipboardList, bg: "bg-[#f0e6ff]", border: "border-[#e0ccff]", accent: "text-[#6800FF]" },
          { label: "Closed", value: closed, icon: CheckCircle2, bg: "bg-emerald-50", border: "border-emerald-100", accent: "text-emerald-600" },
          { label: "My target", value: member?.target ?? 0, icon: CalendarDays, bg: "bg-sky-50", border: "border-sky-100", accent: "text-sky-600" },
        ].map((c) => { const Icon = c.icon; return (
          <div key={c.label} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div><p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{c.label}</p><p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums tracking-tight">{c.value.toLocaleString()}</p></div>
              <div className={`p-2.5 rounded-xl ${c.bg} border ${c.border}`}><Icon size={18} className={c.accent} /></div>
            </div>
          </div>
        ); })}
      </div>

      {err && <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{err}</div>}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[14px] font-bold text-slate-900">Meetings assigned to you <span className="text-slate-400 font-semibold">({filtered.length})</span></span>
          <div className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-52 pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" /></div>
        </div>
        {loading && meetings.length === 0 ? (
          <div className="py-16 text-center text-[12.5px] text-slate-400"><Loader2 size={16} className="animate-spin inline mr-1.5" /> Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-[12.5px] text-slate-400">{meetings.length === 0 ? "No meetings assigned to you yet. Your Org Admin assigns meetings to your team." : "No meetings match."}</div>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100">
                <th className="px-5 py-2.5">Meeting</th>
                <th className="px-3 py-2.5">Contact</th>
                <th className="px-3 py-2.5">Outcome — did they become a client?</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CompanyAvatar domain={(m.email || "").split("@")[1] || ""} company={m.company} size={26} />
                      <div className="min-w-0"><p className="font-semibold text-slate-900 truncate max-w-[240px]">{m.company || m.contact || "Meeting"}</p><p className="text-[11px] text-slate-400">{m.date}</p></div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-600"><p className="truncate max-w-[180px]">{m.contact || "—"}</p>{m.email && <p className="text-[11px] text-slate-400 truncate max-w-[180px]">{m.email}</p>}</td>
                  <td className="px-3 py-3">
                    <div className="inline-flex items-center gap-2">
                      <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${outcomePillClass(m.outcome)}`}>{ORG_OUTCOME_LABEL[m.outcome] || "Pending"}</span>
                      <select value={m.outcome} onChange={(e) => setOutcome(m, e.target.value)} disabled={busy === m.id} className="px-2 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]">
                        {ORG_OUTCOME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {busy === m.id && <Loader2 size={12} className="animate-spin text-slate-400" />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
