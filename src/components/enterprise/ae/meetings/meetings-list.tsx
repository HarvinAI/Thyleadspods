"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownUp, CalendarDays, ChevronDown, Search, Video } from "lucide-react";
import { Pagination, Tabs, cx } from "@/components/enterprise/head/kit";
import { Toast, useToast } from "@/components/enterprise/sdr/meetings/ui";
import { PageLoader } from "@/components/page-loader";
import { CompanyLogo, Empty, StageBadge, aeSend, fmtDate, fmtRange, until, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";
import OutcomeSelect from "./outcome-select";

type Payload = { meetings: AeMeeting[] };
type Tab = "upcoming" | "completed";
type SortKey = "date" | "stage";

const PER_PAGE = 8;
const STAGE_RANK = ["discovery", "qualification", "evaluation", "solutioning", "proposal", "negotiation", "closed_won", "closed_lost"];
export const RANGES = ["All time", "This week", "This month", "Last 30 days", "Last 90 days", "Next 7 days", "Next 30 days"];

export function inRange(at: number, range: string, now: number): boolean {
  if (range === "All time") return true;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const dayMs = 86_400_000;
  if (range === "This week") {
    const start = d.getTime() - ((d.getDay() + 6) % 7) * dayMs;
    return at >= start && at < start + 7 * dayMs;
  }
  if (range === "This month") {
    const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    return at >= start && at < new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  }
  if (range === "Last 30 days") return at >= now - 30 * dayMs && at <= now;
  if (range === "Last 90 days") return at >= now - 90 * dayMs && at <= now;
  if (range === "Next 7 days") return at >= now && at <= now + 7 * dayMs;
  if (range === "Next 30 days") return at >= now && at <= now + 30 * dayMs;
  return true;
}

export function SortHead({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cx("inline-flex items-center gap-1", active ? "text-slate-900" : "")}>
      {label} <ArrowDownUp size={12} className="opacity-60" />
    </button>
  );
}

export function RangeMenu({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2.5 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 hover:border-slate-300 min-w-[170px] justify-between">
        <span className="inline-flex items-center gap-2"><CalendarDays size={16} className="text-slate-500" />{value}</span>
        <ChevronDown size={15} className="text-slate-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 w-full min-w-[180px] bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            {options.map((o) => (
              <button key={o} type="button" onClick={() => { onChange(o); setOpen(false); }}
                className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", o === value ? "font-semibold text-slate-900" : "text-slate-700")}>{o}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function MeetingsList({ initialQ, initialTab }: { initialQ: string; initialTab: Tab }) {
  const router = useRouter();
  const actor = useAeActor();
  const { data, error, loading, reload, setData } = useAeData<Payload>("/api/ae/meetings");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [q, setQ] = useState(initialQ);
  const [range, setRange] = useState("All time");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: initialTab === "completed" ? -1 : 1 });
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const [now] = useState(() => Date.now());
  const [toast, showToast] = useToast();

  const all = useMemo(() => data?.meetings || [], [data]);
  const upcoming = all.filter((m) => m.status === "upcoming");
  const completed = all.filter((m) => m.status === "completed" || m.status === "no_show");
  const base = tab === "upcoming" ? upcoming : completed;
  const needle = q.trim().toLowerCase();
  const rows = base
    .filter((m) => !needle || [m.company, m.title, m.meetingType, m.prospect, m.bookedByName].some((v) => v.toLowerCase().includes(needle)))
    .filter((m) => inRange(m.startAt, range, now))
    .sort((a, b) => {
      if (sort.key === "stage") {
        const d = STAGE_RANK.indexOf(a.stage) - STAGE_RANK.indexOf(b.stage);
        if (d) return d * sort.dir;
      }
      return (a.startAt - b.startAt) * (sort.key === "date" ? sort.dir : -1);
    });
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * PER_PAGE, current * PER_PAGE);

  const switchTab = (t: Tab) => {
    setTab(t);
    setPage(1);
    setSort({ key: "date", dir: t === "completed" ? -1 : 1 });
    setRange("All time");
  };
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  async function setOutcome(m: AeMeeting, outcome: string) {
    setBusy(m.key);
    const res = await aeSend<{ meeting?: AeMeeting }>("/api/ae/meetings", "PATCH", actor, { key: m.key, action: "outcome", outcome });
    setBusy("");
    if (!res.ok || !res.data.meeting) { showToast("err", res.error || "Couldn't save the outcome"); return; }
    const fresh = res.data.meeting;
    setData((d) => (d ? { ...d, meetings: d.meetings.map((x) => (x.key === fresh.key ? fresh : x)) } : d));
    showToast("ok", outcome ? "Outcome updated" : "Outcome cleared");
  }

  if (loading && !data) return <div className="px-8 py-6"><PageLoader /></div>;

  return (
    <div className="px-8 pt-4 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{tab === "completed" ? "Completed Meetings" : "Meetings"}</h1>
          <p className="text-[14.5px] text-slate-500 mt-1">
            {tab === "completed" ? "Record how each meeting went — your outcome goes straight back to the SDR who booked it." : "Every meeting booked for you, by your SDRs or yourself."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 h-11 w-[320px] max-w-full px-4 rounded-xl border border-slate-200 bg-white">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search by account or meeting title..."
              className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          </label>
          <RangeMenu value={range} options={tab === "upcoming" ? ["All time", "This week", "This month", "Next 7 days", "Next 30 days"] : ["All time", "This week", "This month", "Last 30 days", "Last 90 days"]}
            onChange={(v) => { setRange(v); setPage(1); }} />
        </div>
      </div>

      {error && <p className="mb-4 text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5">{error} <button type="button" onClick={reload} className="font-semibold underline">Try again</button></p>}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-4 pb-4">
        <Tabs value={tab} onChange={(k) => switchTab(k as Tab)} tabs={[
          { key: "upcoming", label: `Upcoming (${upcoming.length})` },
          { key: "completed", label: `Completed (${completed.length})` },
        ]} />
        {shown.length === 0 ? (
          <Empty
            title={base.length === 0 ? (tab === "upcoming" ? "No upcoming meetings" : "No completed meetings yet") : "No meetings match"}
            text={base.length === 0 ? (tab === "upcoming" ? "When an SDR books a meeting for you, or you add one on your calendar, it appears here." : "Meetings move here once they've happened, so you can record the outcome.") : "Try a different search or date range."} />
        ) : (
          <div className="overflow-x-auto mt-1">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="text-left text-[13px] font-semibold text-slate-600 border-b border-slate-200">
                  <th className="px-3 py-3.5 font-semibold">Account</th>
                  <th className="px-3 py-3.5 font-semibold whitespace-nowrap"><SortHead label="Meeting Date & Time" active={sort.key === "date"} onClick={() => toggleSort("date")} /></th>
                  <th className="px-3 py-3.5 font-semibold">Meeting Title</th>
                  <th className="px-3 py-3.5 font-semibold"><SortHead label="Stage" active={sort.key === "stage"} onClick={() => toggleSort("stage")} /></th>
                  <th className="px-3 py-3.5 font-semibold">Booked By</th>
                  <th className="px-3 py-3.5 font-semibold">{tab === "completed" ? "Outcome" : "Starts"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((m) => (
                  <tr key={m.key} onClick={() => router.push(`/ae/meetings/${encodeURIComponent(m.key)}`)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="px-3 py-3.5">
                      <span className="flex items-center gap-3 min-w-0">
                        <CompanyLogo name={m.company || m.title} domain={m.domain} size={38} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900 text-[14.5px] truncate max-w-[220px]">{m.company || (m.source === "internal" ? "Internal" : "—")}</span>
                          {m.prospect && <span className="block text-[12px] text-slate-500 truncate max-w-[220px]">{m.prospect}{m.prospectTitle ? ` · ${m.prospectTitle}` : ""}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <span className="block text-slate-900 text-[14px]">{fmtDate(m.startAt)}</span>
                      <span className="block text-slate-500 text-[13px]">{fmtRange(m.startAt, m.durationMin)}</span>
                    </td>
                    <td className="px-3 py-3.5 text-slate-800">{m.meetingType || m.title}</td>
                    <td className="px-3 py-3.5"><StageBadge stage={m.source === "internal" ? "" : m.stage} /></td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-slate-800">{m.bookedByName || "—"} <span className="text-slate-500">({m.bookedByRole})</span></td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      {tab === "completed" ? (
                        m.source === "internal"
                          ? <span className="text-[12.5px] text-slate-400">Internal</span>
                          : <OutcomeSelect value={m.outcome} busy={busy === m.key} onChange={(v) => void setOutcome(m, v)} />
                      ) : (
                        <span className="inline-flex items-center gap-2.5">
                          <span className="text-[13px] text-slate-600">{until(m.startAt)}</span>
                          {m.link && (
                            <a href={m.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold">
                              <Video size={13} /> Join
                            </a>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <Pagination page={current} pages={pages} onChange={setPage}
            summary={`Showing ${(current - 1) * PER_PAGE + 1}–${Math.min(current * PER_PAGE, rows.length)} of ${rows.length} ${tab} meetings`} />
        )}
      </section>
      <Toast msg={toast} />
    </div>
  );
}
