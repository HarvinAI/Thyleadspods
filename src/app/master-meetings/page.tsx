"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { useData } from "@/lib/data-context";
import { MEETING_STATUS_LABELS, OUTREACH_STATUS_LABELS, type ClientDetail, type MeetingStatus, type OutreachStatus } from "@/lib/client-data";
import { isDemoProject } from "@/lib/demo-data";
import { CalendarClock, Search, Download, ChevronLeft, ChevronRight, Upload, X, Loader2, CheckCircle2, AlertTriangle, StickyNote } from "lucide-react";

const STATUS_BADGE: Record<string, string> = {
  scheduled: "bg-amber-50 text-amber-700 border-amber-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pipeline: "bg-[#FEF3EE] text-[#832F13] border-[#FBBA93]",
  notInterested: "bg-rose-50 text-rose-700 border-rose-200",
  noShow: "bg-rose-50 text-rose-700 border-rose-200",
  signupInitiated: "bg-[#FEF3EE] text-[#832F13] border-[#FBBA93]",
  signupCompleted: "bg-[#FEF3EE] text-[#832F13] border-[#FBBA93]",
  demoLinkShared: "bg-cyan-50 text-cyan-700 border-cyan-200",
  firstTransactionDone: "bg-[#FEF3EE] text-[#832F13] border-[#FBBA93]",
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
  const s = String(raw || "").trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1");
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

/**
 * The month a day belongs to, and how to move between months.
 *
 * Kept alongside the day helpers because the two views share one source of truth: the
 * month is always derived from a real date rather than from the meeting's own "month"
 * text field, which is free-form and disagrees with the date often enough to matter.
 */
function monthKey(dayOrMonth: string): string {
  return String(dayOrMonth || "").slice(0, 7);
}

function thisMonthKey(): string {
  return monthKey(todayKey());
}

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const dt = new Date(y || 1970, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

function prettyMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y) return key;
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function prettyDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  if (!y) return key;
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

type MeetingNote = { by: string; byName: string; text: string; at: string };
type MasterMeeting = ClientDetail & { projectId: string; clientLabel: string; imported?: boolean; notes?: MeetingNote[] };
type ImportedRow = {
  id: string; clientName: string; month: string; year: number; geo: string; salesRep: string;
  outreachStatus: string; meetingDate: string; meetingTime: string; meetingStatus: string;
  meetingLink: string; companyName: string; contactName: string; contactTitle: string;
  contactEmail: string; contactNumber: string;
  notes?: MeetingNote[];
};

export default function MasterMeetingsPage() {
  const { user, hydrated } = useAuth();
  // Inside a company's own workspace this screen is their meetings, not a cross-client
  // view, and the person who booked one is their SDR — not a rep of ours. Our name has no
  // business appearing in a column header a customer reads.
  const isEnterprise = user?.accountType === "enterprise";
  const repLabel = isEnterprise ? "SDR" : "Thyleads Rep";
  const { projects, details, refresh } = useData();
  const router = useRouter();
  const [day, setDay] = useState<string>(todayKey());
  /**
   * Whether the page is showing one day or a whole month.
   *
   * A day is the right default — this screen is used to run today — but a month is what
   * anyone reviewing performance actually wants, and until now the only way to see one was
   * to click through thirty days.
   */
  const [scope, setScope] = useState<"day" | "month">("day");
  const [month, setMonth] = useState<string>(thisMonthKey());
  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [importResult, setImportResult] = useState<{ imported: number; skippedDuplicate: number; clients: number; totalRows: number } | null>(null);
  const [importedMeetings, setImportedMeetings] = useState<ImportedRow[]>([]);

  const loadImported = useCallback(async () => {
    if (!user?.email) return;
    try {
      const res = await fetch(`/api/master-meetings/list?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok && Array.isArray(json.meetings)) setImportedMeetings(json.meetings);
    } catch {}
  }, [user?.email]);

  useEffect(() => { void loadImported(); }, [loadImported]);
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  // The meeting whose notes are open. An AE's job on a meeting is to write down what
  // happened on it, so this is the one write the page offers.
  const [noteFor, setNoteFor] = useState<MasterMeeting | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteErr, setNoteErr] = useState("");
  const [repFilter, setRepFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "master-meetings");

  const clientNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) m.set(p.id, p.clientName || p.id);
    return m;
  }, [projects]);

  const allMeetings = useMemo<MasterMeeting[]>(() => {
    const out: MasterMeeting[] = [];
    for (const [projectId, list] of Object.entries(details || {})) {
      if (isDemoProject(projectId)) continue;
      const clientLabel = clientNameById.get(projectId) || (list[0]?.clientName ?? projectId);
      for (const d of list) out.push({ ...(d as ClientDetail), projectId, clientLabel });
    }
    for (const im of importedMeetings) {
      out.push({ ...(im as unknown as ClientDetail), projectId: "", clientLabel: im.clientName || "—", imported: true });
    }
    /**
     * Pipeline rows are not meetings.
     *
     * "Pipeline" means an account still being qualified — nothing has been booked, so it
     * has no date, no time and nobody to be in a room with. On a screen whose whole job is
     * "what is happening on this day", they were the overwhelming majority of the rows and
     * pushed the actual meetings out of sight.
     *
     * Dropped at the source rather than filtered in the view, so the counts, the status
     * dropdown and the export all agree that they were never part of this list.
     */
    return out.filter((m) => m.meetingStatus !== "pipeline");
  }, [details, clientNameById, importedMeetings]);

  const forDay = useMemo(
    () => allMeetings.filter((m) => {
      const k = dayKey(m.meetingDate);
      return scope === "month" ? monthKey(k) === month : k === day;
    }),
    [allMeetings, day, month, scope],
  );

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
    }).sort((a, b) =>
      // Within one day the time is the whole order; across a month the date has to lead,
      // or the 3rd at 9am sorts above the 1st at 10am.
      (scope === "month" ? dayKey(a.meetingDate).localeCompare(dayKey(b.meetingDate)) : 0)
      || (a.meetingTime || "").localeCompare(b.meetingTime || "")
      || a.clientLabel.localeCompare(b.clientLabel));
  }, [forDay, clientFilter, statusFilter, repFilter, search, scope]);

  const counts = useMemo(() => {
    const done = filtered.filter((m) => m.meetingStatus === "done").length;
    const scheduled = filtered.filter((m) => m.meetingStatus === "scheduled").length;
    return { total: filtered.length, done, scheduled };
  }, [filtered]);

  async function runImport() {
    const url = importUrl.trim();
    if (!url || !user?.email) return;
    setImporting(true); setImportError(""); setImportResult(null);
    try {
      const res = await fetch("/api/master-meetings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, sheetUrl: url }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setImportError(json.error || "Import failed"); return; }
      setImportResult(json);
      await loadImported();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : "Network error");
    } finally {
      setImporting(false);
    }
  }

  async function saveNote() {
    if (!noteFor || !user?.email || !noteText.trim()) return;
    setNoteBusy(true);
    setNoteErr("");
    try {
      const res = await fetch("/api/master-meetings/note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, id: noteFor.id, text: noteText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { setNoteErr(data.error || `Failed (${res.status})`); return; }
      // Show it straight away rather than re-reading the whole day to learn one thing we
      // already know.
      const appended: MeetingNote[] = [...(noteFor.notes || []), data.note];
      setImportedMeetings((prev) => prev.map((r) => (r.id === noteFor.id ? { ...r, notes: appended } : r)));
      setNoteFor({ ...noteFor, notes: appended });
      // A ClientDetail row lives in the shared data context, so refresh it there too —
      // otherwise the count on the row reverts the moment the page re-renders from it.
      if (!noteFor.imported) void refresh();
      setNoteText("");
    } catch (e) {
      setNoteErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setNoteBusy(false);
    }
  }

  function exportCsv() {
    const headers = ["Client", "Company", "Month", "Meeting Date", "Meeting Time", "Geo", repLabel, "Source", "Meeting Status", "Meeting Link", "Contact Name", "Contact Title", "Contact Email", "Contact Number"];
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
    a.href = url; a.download = `master-meetings-${scope === "month" ? month : day}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) {
    return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Meeting Details.</p></div>;
  }

  const anyFilter = clientFilter !== "all" || statusFilter !== "all" || repFilter !== "all" || !!search.trim();

  return (
    <div className="h-full flex flex-col bg-[#F8F8F7]">
      <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200">
        <p className="text-[12px] font-bold uppercase tracking-wider text-[#C94C1E]">Master Meeting Details</p>
        <h1 className="text-2xl font-bold text-slate-900 mt-0.5">{isEnterprise ? "Meeting Details" : "Meetings across all clients"}</h1>
        <p className="text-[13px] text-slate-500 mt-1">Every meeting scheduled for — or that happened on — the selected day, across every client.</p>

        <div className="mt-4 flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1 py-0.5">
            <button
              onClick={() => (scope === "month" ? setMonth((m) => shiftMonth(m, -1)) : setDay((d) => shiftDay(d, -1)))}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              title={scope === "month" ? "Previous month" : "Previous day"}
            ><ChevronLeft size={15} /></button>
            <span className="inline-flex items-center gap-1.5 px-2 text-[13px] font-semibold text-slate-700">
              <CalendarClock size={14} className="text-[#C94C1E]" /> {scope === "month" ? prettyMonth(month) : prettyDay(day)}
            </span>
            <button
              onClick={() => (scope === "month" ? setMonth((m) => shiftMonth(m, 1)) : setDay((d) => shiftDay(d, 1)))}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              title={scope === "month" ? "Next month" : "Next day"}
            ><ChevronRight size={15} /></button>
          </div>

          {/*
            Day or month, switched here rather than by a separate screen.
            Moving between them carries the position across — switching to Month lands on
            the month you were already looking at, and back to Day on a date inside it —
            so the toggle never throws away where you were.
          */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
            {(["day", "month"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  if (s === scope) return;
                  if (s === "month") setMonth(monthKey(day));
                  else setDay(monthKey(day) === month ? day : `${month}-01`);
                  setScope(s);
                }}
                className={`px-2.5 py-1 text-[12.5px] font-semibold rounded-md transition-colors ${
                  scope === s ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {s === "day" ? "Day" : "Month"}
              </button>
            ))}
          </div>

          {scope === "month" ? (
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="px-2.5 py-1.5 text-[13px] border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#C94C1E]" />
          ) : (
            <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="px-2.5 py-1.5 text-[13px] border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#C94C1E]" />
          )}
          <button
            onClick={() => (scope === "month" ? setMonth(thisMonthKey()) : setDay(todayKey()))}
            className="px-2.5 py-1.5 text-[12.5px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#FDDECB] rounded-lg"
          >{scope === "month" ? "This month" : "Today"}</button>
          <div className="flex-1" />
          <button onClick={() => { setImportOpen(true); setImportResult(null); setImportError(""); }} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg"><Upload size={14} /> Import from Sheet</button>
          <button onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg"><Download size={14} /> Export CSV</button>
        </div>

        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <FilterSelect value={clientFilter} onChange={setClientFilter} options={[["all", `All clients (${clientOptions.length})`], ...clientOptions.map((c) => [c, c] as [string, string])]} />
          <FilterSelect value={statusFilter} onChange={setStatusFilter} options={[["all", "Any status"], ...statusOptions.map((s) => [s, MEETING_STATUS_LABELS[s as MeetingStatus] || s] as [string, string])]} />
          <FilterSelect value={repFilter} onChange={setRepFilter} options={[["all", "All reps"], ...repOptions.map((r) => [r, r] as [string, string])]} />
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company, contact, rep…" className="w-56 pl-8 pr-3 py-1.5 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" />
          </div>
          {anyFilter && <button onClick={() => { setClientFilter("all"); setStatusFilter("all"); setRepFilter("all"); setSearch(""); }} className="text-[12px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
          <div className="flex-1" />
          <span className="text-[12.5px] text-slate-500"><b className="text-slate-800">{counts.total}</b> meeting{counts.total === 1 ? "" : "s"} · <b className="text-emerald-700">{counts.done}</b> done · <b className="text-amber-700">{counts.scheduled}</b> scheduled</span>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6">
        {filtered.length === 0 ? (
          <div className="text-center py-24 text-sm text-slate-400"><CalendarClock size={30} className="text-slate-300 mx-auto mb-3" />No meetings {anyFilter ? "match your filters" : scope === "month" ? "in this month" : "on this day"}.</div>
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
                    <th>{repLabel}</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Link</th>
                    <th>Contact</th>
                    <th>Title</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 [&>tr>td]:px-3 [&>tr>td]:py-2.5">
                  {filtered.map((m) => (
                    <tr
                      key={`${m.projectId}-${m.id}`}
                      onClick={m.projectId ? () => router.push(`/client/${m.projectId}?tab=meetings&meeting=${encodeURIComponent(m.id)}`) : undefined}
                      className={`transition-colors ${m.projectId ? "hover:bg-[#FEF3EE] cursor-pointer" : "hover:bg-slate-50/60"}`}
                      title={m.projectId ? `Open in ${m.clientLabel}` : "Imported meeting (past client — not linked)"}
                    >
                      <td><span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-bold text-[#C94C1E] bg-[#FEF3EE]">{m.clientLabel}</span></td>
                      <td className="font-medium text-slate-900 max-w-[200px] truncate" title={m.companyName}>{m.companyName || "—"}</td>
                      <td className="text-slate-600">{m.month || "—"}</td>
                      <td className="text-slate-600 tabular-nums">{m.meetingDate || "—"}</td>
                      <td className="text-slate-700 tabular-nums">{m.meetingTime || "—"}</td>
                      <td className="text-slate-600">{m.geo || "—"}</td>
                      <td className="text-slate-700">{m.salesRep || "—"}</td>
                      <td className="text-slate-600">{OUTREACH_STATUS_LABELS[(m.outreachStatus || "email") as OutreachStatus] || "—"}</td>
                      <td><span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusBadge(m.meetingStatus)}`}>{MEETING_STATUS_LABELS[m.meetingStatus as MeetingStatus] || m.meetingStatus}</span></td>
                      <td onClick={(e) => e.stopPropagation()}>{m.meetingLink ? <a href={m.meetingLink} target="_blank" rel="noopener noreferrer" className="text-[#C94C1E] hover:underline font-medium text-[12px]">Join</a> : <span className="text-slate-300">—</span>}</td>
                      <td className="text-slate-800 max-w-[160px] truncate" title={m.contactName}>{m.contactName || "—"}</td>
                      <td className="text-slate-500 max-w-[150px] truncate" title={m.contactTitle}>{m.contactTitle || "—"}</td>
                      <td className="max-w-[190px] truncate" onClick={(e) => e.stopPropagation()}>{m.contactEmail ? <a href={`mailto:${m.contactEmail}`} className="text-[#C94C1E] hover:underline">{m.contactEmail}</a> : <span className="text-slate-300">—</span>}</td>
                      <td className="text-slate-600 tabular-nums">{m.contactNumber || "—"}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {(m.imported || isEnterprise) ? (
                          <button
                            onClick={() => { setNoteFor(m); setNoteText(""); setNoteErr(""); }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#FBE3D8]"
                            title={(m.notes || []).length > 0 ? `${(m.notes || []).length} note(s) — read or add` : "Add a note"}
                          >
                            <StickyNote size={11} />
                            {(m.notes || []).length > 0 ? (m.notes || []).length : "Add"}
                          </button>
                        ) : (
                          <span className="text-slate-300" title="Notes for a client meeting live on that client's own tab">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Notes. Read what is there, add to it — never overwrite, because two people's
          accounts of the same call are both worth keeping. */}
      {noteFor && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setNoteFor(null)}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-200">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#C94C1E]">Meeting notes</p>
              <p className="text-[15px] font-bold text-slate-900 mt-0.5">{noteFor.companyName || noteFor.clientLabel}</p>
              <p className="text-[12px] text-slate-500">{[noteFor.contactName, noteFor.meetingDate, noteFor.geo].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="px-5 py-4 max-h-64 overflow-auto space-y-3">
              {(noteFor.notes || []).length === 0 ? (
                <p className="text-[12.5px] text-slate-400">No notes on this meeting yet.</p>
              ) : (
                (noteFor.notes || []).map((n, i) => (
                  <div key={i} className="border-l-2 border-slate-200 pl-3">
                    <p className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">{n.byName || n.by}</span>
                      {n.at ? ` · ${new Date(n.at).toLocaleString()}` : ""}
                    </p>
                    <p className="text-[13px] text-slate-800 whitespace-pre-wrap mt-0.5">{n.text}</p>
                  </div>
                ))
              )}
            </div>
            <div className="px-5 py-4 border-t border-slate-200 space-y-2">
              <textarea
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                rows={3}
                placeholder="What happened on this call?"
                className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] resize-none"
              />
              {noteErr && <p className="text-[12px] text-red-600">{noteErr}</p>}
              <div className="flex items-center justify-end gap-2">
                <button onClick={() => setNoteFor(null)} className="px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:text-slate-900">Close</button>
                <button
                  onClick={saveNote}
                  disabled={noteBusy || !noteText.trim()}
                  className="px-3.5 py-1.5 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg"
                >
                  {noteBusy ? "Saving…" : "Add note"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !importing && setImportOpen(false)} />
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Upload size={17} /></span>
                <div>
                  <h3 className="text-[15px] font-bold text-slate-900">Import meetings from Google Sheet</h3>
                  <p className="text-[12px] text-slate-500">Adds meetings across clients from your sheet.</p>
                </div>
              </div>
              <button onClick={() => !importing && setImportOpen(false)} className="p-1.5 rounded-md text-slate-400 hover:bg-slate-100"><X size={16} /></button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Google Sheet URL</label>
                <input
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !importing) void runImport(); }}
                  placeholder="https://docs.google.com/spreadsheets/d/…"
                  className="mt-1 w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
                />
                <p className="mt-1.5 text-[11px] text-slate-400">Share the sheet with the service account, or set it to &ldquo;Anyone with the link can view&rdquo;.</p>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 text-[11.5px] text-slate-600 leading-relaxed">
                <p className="font-semibold text-slate-700 mb-1">Expected columns</p>
                Month · Year · Client Name · Geo · Status · Meeting Date · Meeting Time · Account Name · Contact Name · Contact Title · Contact Email · Contact Number.
                <p className="mt-1.5 text-slate-500">Auto-filled: <b>{repLabel} = Rahul</b>, <b>Source = Email</b>, <b>Link = blank</b>. Year is folded into the meeting date. Client Name is matched to an existing client.</p>
              </div>

              {importError && <p className="text-[12px] text-rose-600 flex items-start gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {importError}</p>}

              {importResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-800">
                  <p className="font-semibold inline-flex items-center gap-1.5"><CheckCircle2 size={14} /> Imported {importResult.imported} meeting{importResult.imported === 1 ? "" : "s"} across {importResult.clients} client{importResult.clients === 1 ? "" : "s"} (of {importResult.totalRows} rows).</p>
                  {importResult.skippedDuplicate > 0 && <p className="mt-1 text-emerald-700">{importResult.skippedDuplicate} skipped as already imported.</p>}
                  <p className="mt-1 text-emerald-700">These show only here — they&apos;re not linked to any client.</p>
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50/60 border-t border-slate-100 flex items-center justify-end gap-2">
              <button onClick={() => !importing && setImportOpen(false)} className="px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">{importResult ? "Close" : "Cancel"}</button>
              <button onClick={runImport} disabled={importing || !importUrl.trim()} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg">
                {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {importing ? "Importing…" : "Import"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  const active = value !== "all";
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`text-[12.5px] font-semibold rounded-lg px-3 py-1.5 focus:outline-none cursor-pointer border transition-colors ${active ? "text-[#C94C1E] bg-[#FEF3EE] border-[#C94C1E]/30" : "text-slate-600 bg-white border-slate-200 hover:bg-slate-50"}`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
