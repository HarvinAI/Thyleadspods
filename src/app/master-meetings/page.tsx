"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useData } from "@/lib/data-context";
import { MEETING_STATUS_LABELS, OUTREACH_STATUS_LABELS, type ClientDetail, type MeetingStatus, type OutreachStatus } from "@/lib/client-data";
import { CalendarClock, Search, Download, ChevronLeft, ChevronRight } from "lucide-react";

const STATUS_BADGE: Record<string, string> = {
  scheduled: "bg-amber-50 text-amber-700 border-amber-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pipeline: "bg-violet-50 text-violet-700 border-violet-200",
  notInterested: "bg-rose-50 text-rose-700 border-rose-200",
  noShow: "bg-rose-50 text-rose-700 border-rose-200",
  signupInitiated: "bg-indigo-50 text-indigo-700 border-indigo-200",
  signupCompleted: "bg-violet-50 text-violet-700 border-violet-200",
  demoLinkShared: "bg-cyan-50 text-cyan-700 border-cyan-200",
  firstTransactionDone: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  dealWon: "bg-emerald-100 text-emerald-800 border-emerald-200",
  dealLost: "bg-rose-50 text-rose-700 border-rose-200",
};
function statusBadge(s: string): string {
  return STATUS_BADGE[s] || "bg-slate-100 text-slate-600 border-slate-200";
}

function todayKey(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function dayKey(raw: string | undefined | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  let d = new Date(s);
  if (!Number.isFinite(d.getTime())) {
    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      const mm = Number(m[1]);
      const dd = Number(m[2]);
      let yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      d = new Date(yy, mm - 1, dd);
    }
  }
  if (!Number.isFinite(d.getTime())) return "";
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mo}-${da}`;
}

function shiftDay(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${mo}-${da}`;
}

function prettyDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  if (!y) return key;
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

type MasterMeeting = ClientDetail & { projectId: string; clientLabel: string };

export default function MasterMeetingsPage() {
  const { user, hydrated } = useAuth();
  const { projects, details } = useData();
  const router = useRouter();
  const [day, setDay] = useState<string>(todayKey());
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [repFilter, setRepFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const canAccess = !!user && ["admin", "superadmin"].includes(user.role);

  const clientNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) m.set(p.id, p.clientName || p.id);
    return m;
  }, [projects]);

  const allMeetings = useMemo<MasterMeeting[]>(() => {
    const out: MasterMeeting[] = [];
    for (const [projectId, list] of Object.entries(details || {})) {
      const clientLabel = clientNameById.get(projectId) || (list[0]?.clientName ?? projectId);
      for (const d of list) out.push({ ...(d as ClientDetail), projectId, clientLabel });
    }
    return out;
  }, [details, clientNameById]);

  const forDay = useMemo(() => allMeetings.filter((m) => dayKey(m.meetingDate) === day), [allMeetings, day]);

  const clientOptions = useMemo(() => Array.from(new Set(forDay.map((m) => m.clientLabel))).sort((a, b) => a.localeCompare(b)), [forDay]);
  const statusOptions = useMemo(() => Array.from(new Set(forDay.map((m) => m.meetingStatus))).sort(), [forDay]);
  const repOptions = useMemo(() => Array.from(new Set(forDay.map((m) => m.salesRep).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [forDay]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forDay.filter((m) => {
      if (clientFilter !== "all" && m.clientLabel !== clientFilter) return false;
      if (statusFilter !== "all" && m.meetingStatus !== statusFilter) return false;
      if (repFilter !== "all" && m.salesRep !== repFilter) return false;
      if (q) {
        const hay = `${m.clientLabel} ${m.companyName} ${m.contactName} ${m.contactEmail} ${m.contactNumber} ${m.salesRep} ${m.geo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.meetingTime || "").localeCompare(b.meetingTime || "") || a.clientLabel.localeCompare(b.clientLabel));
  }, [forDay, clientFilter, statusFilter, repFilter, search]);

  const counts = useMemo(() => {
    const done = filtered.filter((m) => m.meetingStatus === "done").length;
    const scheduled = filtered.filter((m) => m.meetingStatus === "scheduled").length;
    return { total: filtered.length, done, scheduled };
  }, [filtered]);

  function exportCsv() {
    const headers = ["Client", "Company", "Month", "Meeting Date", "Meeting Time", "Geo", "Thyleads Rep", "Source", "Meeting Status", "Meeting Link", "Contact Name", "Contact Title", "Contact Email", "Contact Number"];
    const rows = filtered.map((m) => [
      m.clientLabel, m.companyName, m.month, m.meetingDate, m.meetingTime, m.geo, m.salesRep,
      OUTREACH_STATUS_LABELS[(m.outreachStatus || "email") as OutreachStatus] || m.outreachStatus || "",
      MEETING_STATUS_LABELS[m.meetingStatus as MeetingStatus] || m.meetingStatus,
      m.meetingLink, m.contactName, m.contactTitle, m.contactEmail, m.contactNumber,
    ]);
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `master-meetings-${day}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) {
    return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Meeting Details.</p></div>;
  }

  const anyFilter = clientFilter !== "all" || statusFilter !== "all" || repFilter !== "all" || !!search.trim();

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200">
        <p className="text-[12px] font-bold uppercase tracking-wider text-[#6800FF]">Master Meeting Details</p>
        <h1 className="text-2xl font-bold text-slate-900 mt-0.5">Meetings across all clients</h1>
        <p className="text-[13px] text-slate-500 mt-1">Every meeting scheduled for — or that happened on — the selected day, across every client.</p>

        <div className="mt-4 flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1 py-0.5">
            <button onClick={() => setDay((d) => shiftDay(d, -1))} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100" title="Previous day"><ChevronLeft size={15} /></button>
            <span className="inline-flex items-center gap-1.5 px-2 text-[13px] font-semibold text-slate-700"><CalendarClock size={14} className="text-[#6800FF]" /> {prettyDay(day)}</span>
            <button onClick={() => setDay((d) => shiftDay(d, 1))} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100" title="Next day"><ChevronRight size={15} /></button>
          </div>
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="px-2.5 py-1.5 text-[13px] border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#6800FF]" />
          <button onClick={() => setDay(todayKey())} className="px-2.5 py-1.5 text-[12.5px] font-semibold text-[#6800FF] bg-[#f0e6ff] hover:bg-[#e6d4ff] rounded-lg">Today</button>
          <div className="flex-1" />
          <button onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg"><Download size={14} /> Export CSV</button>
        </div>

        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <FilterSelect value={clientFilter} onChange={setClientFilter} options={[["all", `All clients (${clientOptions.length})`], ...clientOptions.map((c) => [c, c] as [string, string])]} />
          <FilterSelect value={statusFilter} onChange={setStatusFilter} options={[["all", "Any status"], ...statusOptions.map((s) => [s, MEETING_STATUS_LABELS[s as MeetingStatus] || s] as [string, string])]} />
          <FilterSelect value={repFilter} onChange={setRepFilter} options={[["all", "All reps"], ...repOptions.map((r) => [r, r] as [string, string])]} />
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company, contact, rep…" className="w-56 pl-8 pr-3 py-1.5 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
          </div>
          {anyFilter && <button onClick={() => { setClientFilter("all"); setStatusFilter("all"); setRepFilter("all"); setSearch(""); }} className="text-[12px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
          <div className="flex-1" />
          <span className="text-[12.5px] text-slate-500"><b className="text-slate-800">{counts.total}</b> meeting{counts.total === 1 ? "" : "s"} · <b className="text-emerald-700">{counts.done}</b> done · <b className="text-amber-700">{counts.scheduled}</b> scheduled</span>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6">
        {filtered.length === 0 ? (
          <div className="text-center py-24 text-sm text-slate-400"><CalendarClock size={30} className="text-slate-300 mx-auto mb-3" />No meetings {anyFilter ? "match your filters" : "on this day"}.</div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] whitespace-nowrap">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 sticky top-0">
                  <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:text-left border-b border-slate-200">
                    <th>Client</th>
                    <th>Company</th>
                    <th>Month</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Geo</th>
                    <th>Thyleads Rep</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Link</th>
                    <th>Contact</th>
                    <th>Title</th>
                    <th>Email</th>
                    <th>Phone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 [&>tr>td]:px-3 [&>tr>td]:py-2.5">
                  {filtered.map((m) => (
                    <tr
                      key={`${m.projectId}-${m.id}`}
                      onClick={() => router.push(`/client/${m.projectId}?tab=meetings&meeting=${encodeURIComponent(m.id)}`)}
                      className="hover:bg-[#f6f0ff] cursor-pointer transition-colors"
                      title={`Open in ${m.clientLabel}`}
                    >
                      <td><span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-bold text-[#6800FF] bg-[#f0e6ff]">{m.clientLabel}</span></td>
                      <td className="font-medium text-slate-900 max-w-[200px] truncate" title={m.companyName}>{m.companyName || "—"}</td>
                      <td className="text-slate-600">{m.month || "—"}</td>
                      <td className="text-slate-600 tabular-nums">{m.meetingDate || "—"}</td>
                      <td className="text-slate-700 tabular-nums">{m.meetingTime || "—"}</td>
                      <td className="text-slate-600">{m.geo || "—"}</td>
                      <td className="text-slate-700">{m.salesRep || "—"}</td>
                      <td className="text-slate-600">{OUTREACH_STATUS_LABELS[(m.outreachStatus || "email") as OutreachStatus] || "—"}</td>
                      <td><span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusBadge(m.meetingStatus)}`}>{MEETING_STATUS_LABELS[m.meetingStatus as MeetingStatus] || m.meetingStatus}</span></td>
                      <td onClick={(e) => e.stopPropagation()}>{m.meetingLink ? <a href={m.meetingLink} target="_blank" rel="noopener noreferrer" className="text-[#6800FF] hover:underline font-medium text-[12px]">Join</a> : <span className="text-slate-300">—</span>}</td>
                      <td className="text-slate-800 max-w-[160px] truncate" title={m.contactName}>{m.contactName || "—"}</td>
                      <td className="text-slate-500 max-w-[150px] truncate" title={m.contactTitle}>{m.contactTitle || "—"}</td>
                      <td className="max-w-[190px] truncate" onClick={(e) => e.stopPropagation()}>{m.contactEmail ? <a href={`mailto:${m.contactEmail}`} className="text-[#6800FF] hover:underline">{m.contactEmail}</a> : <span className="text-slate-300">—</span>}</td>
                      <td className="text-slate-600 tabular-nums">{m.contactNumber || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  const active = value !== "all";
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`text-[12.5px] font-semibold rounded-lg px-3 py-1.5 focus:outline-none cursor-pointer border transition-colors ${active ? "text-[#6800FF] bg-[#f6f0ff] border-[#6800FF]/30" : "text-slate-600 bg-white border-slate-200 hover:bg-slate-50"}`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
