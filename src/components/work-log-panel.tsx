"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Loader2, CalendarDays, Megaphone, Building2, Target, FileText, Users, X } from "lucide-react";

type WorkActivity = { actorEmail: string; actorName: string; message: string; category: string; ts: string };
type MemberRow = { name: string; email: string; role: string };

function catIcon(cat: string) {
  switch (cat) {
    case "leads": return <Building2 size={14} className="text-sky-500" />;
    case "meeting": return <CalendarDays size={14} className="text-emerald-500" />;
    case "campaign": return <Megaphone size={14} className="text-[#C94C1E]" />;
    case "target": return <Target size={14} className="text-amber-500" />;
    case "client": return <Users size={14} className="text-indigo-500" />;
    default: return <FileText size={14} className="text-slate-400" />;
  }
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function todayISO(): string {
  // "Today" in IST so the date matches what members see.
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts;
}

export default function WorkLogModal({ open, onClose, viewerEmail, viewerRole }: { open: boolean; onClose: () => void; viewerEmail: string; viewerName?: string; viewerRole: string }) {
  const isAdmin = viewerRole === "admin" || viewerRole === "superadmin";
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [selected, setSelected] = useState("");
  const [date, setDate] = useState(todayISO());
  const [activities, setActivities] = useState<WorkActivity[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !isAdmin || !viewerEmail) return;
    (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(viewerEmail)}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok) {
          const pods = (json.users || []).filter((u: MemberRow) => u.role === "pod");
          setMembers(pods);
          setSelected((prev) => prev || (pods[0]?.email ?? ""));
        }
      } catch { /* ignore */ }
    })();
  }, [open, isAdmin, viewerEmail]);

  const targetEmail = isAdmin ? selected : viewerEmail;

  const load = useCallback(async () => {
    if (!open || !viewerEmail || !targetEmail) { setActivities([]); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/activity?actor=${encodeURIComponent(viewerEmail)}&email=${encodeURIComponent(targetEmail)}&date=${encodeURIComponent(date)}`, { cache: "no-store" });
      const json = await res.json();
      setActivities(res.ok ? (json.activities || []) : []);
    } catch { setActivities([]); }
    finally { setLoading(false); }
  }, [open, viewerEmail, targetEmail, date]);

  useEffect(() => { void load(); }, [load]);

  const isToday = date === todayISO();
  const heading = useMemo(() => {
    if (!isAdmin) return "Your work log";
    const m = members.find((x) => x.email === selected);
    return m ? `${m.name}'s work log` : "Work log";
  }, [isAdmin, members, selected]);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[85vh] overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center shrink-0"><Activity size={17} /></span>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-slate-900 truncate">{heading}</h2>
              <p className="text-[11.5px] text-slate-500">Actions are tracked automatically through the day</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={18} /></button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="flex-1 min-w-[200px] text-[12.5px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#C94C1E]"
            >
              {members.length === 0 ? <option value="">No members</option> : members.map((m) => (
                <option key={m.email} value={m.email}>{m.name} · {m.email}</option>
              ))}
            </select>
          )}
          <input
            type="date"
            value={date}
            max={todayISO()}
            onChange={(e) => setDate(e.target.value)}
            className="text-[12.5px] px-3 py-2 border border-slate-200 rounded-lg text-slate-600 focus:outline-none focus:border-[#C94C1E]"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : activities.length === 0 ? (
            <div className="py-14 text-center">
              <Activity size={30} className="text-slate-200 mx-auto mb-2" />
              <p className="text-[13px] text-slate-500 font-medium">No activity {isToday ? "today" : "on this day"}</p>
              <p className="text-[11.5px] text-slate-400 mt-1">Meetings, leads and other work appear here automatically.</p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {activities.map((a, i) => (
                <li key={i} className="flex items-start gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50">
                  <span className="mt-0.5 shrink-0">{catIcon(a.category)}</span>
                  <span className="text-[13px] text-slate-700 leading-snug flex-1 min-w-0">{a.message}</span>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0 mt-0.5">{fmtTime(a.ts)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!loading && activities.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 text-[12px] text-slate-500">{activities.length} action{activities.length === 1 ? "" : "s"} {isToday ? "today" : "this day"}</div>
        )}
      </div>
    </>
  );
}
