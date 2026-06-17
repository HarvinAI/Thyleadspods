"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Loader2, CalendarDays, Megaphone, Building2, Target, FileText, Users } from "lucide-react";

type WorkActivity = { actorEmail: string; actorName: string; message: string; category: string; ts: string };
type MemberRow = { name: string; email: string; role: string };

function catIcon(cat: string) {
  switch (cat) {
    case "leads": return <Building2 size={13} className="text-sky-500" />;
    case "meeting": return <CalendarDays size={13} className="text-emerald-500" />;
    case "campaign": return <Megaphone size={13} className="text-[#6800FF]" />;
    case "target": return <Target size={13} className="text-amber-500" />;
    case "client": return <Users size={13} className="text-indigo-500" />;
    default: return <FileText size={13} className="text-slate-400" />;
  }
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function WorkLogPanel({ viewerEmail, viewerRole }: { viewerEmail: string; viewerName?: string; viewerRole: string }) {
  const isAdmin = viewerRole === "admin" || viewerRole === "superadmin";
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [selected, setSelected] = useState("");
  const [date, setDate] = useState(todayISO());
  const [activities, setActivities] = useState<WorkActivity[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isAdmin || !viewerEmail) return;
    (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(viewerEmail)}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok) {
          const pods = (json.users || []).filter((u: MemberRow) => u.role === "pod");
          setMembers(pods);
          if (pods.length > 0) setSelected((prev) => prev || pods[0].email);
        }
      } catch { /* ignore */ }
    })();
  }, [isAdmin, viewerEmail]);

  const targetEmail = isAdmin ? selected : viewerEmail;

  const load = useCallback(async () => {
    if (!viewerEmail || !targetEmail) { setActivities([]); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/activity?actor=${encodeURIComponent(viewerEmail)}&email=${encodeURIComponent(targetEmail)}&date=${encodeURIComponent(date)}`, { cache: "no-store" });
      const json = await res.json();
      setActivities(res.ok ? (json.activities || []) : []);
    } catch { setActivities([]); }
    finally { setLoading(false); }
  }, [viewerEmail, targetEmail, date]);

  useEffect(() => { void load(); }, [load]);

  const isToday = date === todayISO();
  const heading = useMemo(() => {
    if (!isAdmin) return "Your work log";
    const m = members.find((x) => x.email === selected);
    return m ? `${m.name}'s work log` : "Work log";
  }, [isAdmin, members, selected]);

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm flex flex-col h-full min-h-[260px]">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Activity size={18} className="text-[#6800FF] shrink-0" />
          <h4 className="text-lg font-bold text-slate-900 truncate">{heading}</h4>
        </div>
        <input
          type="date"
          value={date}
          max={todayISO()}
          onChange={(e) => setDate(e.target.value)}
          className="text-[11px] px-2 py-1 border border-slate-200 rounded-lg text-slate-600 focus:outline-none focus:border-[#6800FF] shrink-0"
        />
      </div>

      {isAdmin && (
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="mb-3 w-full text-[12.5px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#6800FF]"
        >
          {members.length === 0 ? <option value="">No members</option> : members.map((m) => (
            <option key={m.email} value={m.email}>{m.name} · {m.email}</option>
          ))}
        </select>
      )}

      <div className="flex-1 overflow-y-auto -mx-1 px-1">
        {loading ? (
          <div className="py-10 text-center text-[12.5px] text-slate-400"><Loader2 size={14} className="animate-spin inline mr-1.5" /> Loading…</div>
        ) : activities.length === 0 ? (
          <div className="py-10 text-center">
            <Activity size={26} className="text-slate-200 mx-auto mb-2" />
            <p className="text-[12.5px] text-slate-400">No activity {isToday ? "today" : "on this day"} yet.</p>
            <p className="text-[11px] text-slate-300 mt-0.5">Meetings, leads and other work appear here automatically.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {activities.map((a, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[12.5px]">
                <span className="mt-0.5 shrink-0">{catIcon(a.category)}</span>
                <span className="text-slate-700 leading-snug flex-1 min-w-0">{a.message}</span>
                <span className="text-[10.5px] text-slate-400 tabular-nums shrink-0 mt-0.5">{fmtTime(a.ts)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!loading && activities.length > 0 && (
        <p className="text-[10.5px] text-slate-400 mt-2 pt-2 border-t border-slate-100">{activities.length} action{activities.length === 1 ? "" : "s"} {isToday ? "today" : "this day"}</p>
      )}
    </div>
  );
}
