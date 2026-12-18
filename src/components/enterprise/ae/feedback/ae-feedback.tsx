"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, Info, Loader2, Pencil, Plus } from "lucide-react";
import { Avatar, Pagination, cx } from "@/components/enterprise/head/kit";
import { Toast, useToast } from "@/components/enterprise/sdr/meetings/ui";
import { PageLoader } from "@/components/page-loader";
import { CompanyLogo, Empty, OutcomeBadge, OUTCOME_TEXT, aeSend, fmtDate, fmtRange, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";
import { SortHead, inRange } from "@/components/enterprise/ae/meetings/meetings-list";
import { OUTCOME_KEYS } from "@/components/enterprise/ae/meetings/outcome-select";
import FeedbackEdit from "./feedback-edit";

type Payload = { meetings: AeMeeting[]; reasons: string[] };
const PER_PAGE = 8;
const DATE_RANGES = ["All time", "This week", "This month", "Last 30 days", "Last 90 days"];

function FilterPill({ icon, label, value, options, onChange }: {
  icon?: boolean; label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.value === value)?.label;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={cx("inline-flex items-center justify-between gap-3 h-11 px-4 rounded-xl border bg-white text-[13.5px] min-w-[150px] hover:border-slate-300",
          value ? "border-[#F3B79A] text-[var(--select)] font-semibold" : "border-slate-200 text-slate-800")}>
        <span className="inline-flex items-center gap-2 truncate max-w-[200px]">{icon && <CalendarDays size={16} className="text-slate-500" />}{value ? shown : label}</span>
        <ChevronDown size={15} className="text-slate-400 shrink-0" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 z-40 mt-1 min-w-full w-max max-w-[300px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
            <button type="button" onClick={() => { onChange(""); setOpen(false); }} className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", !value ? "font-semibold text-slate-900" : "text-slate-700")}>
              {label === "Date Range" ? "All time" : `All ${label === "Meeting Outcome" ? "outcomes" : label === "SDR" ? "SDRs" : "accounts"}`}
            </button>
            {options.map((o) => (
              <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }}
                className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 truncate", o.value === value ? "font-semibold text-slate-900" : "text-slate-700")}>{o.label}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function InlineFeedback({ meeting, onSave }: { meeting: AeMeeting; onSave: (text: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(meeting.feedback);
  const [saving, setSaving] = useState(false);
  if (!editing) {
    if (meeting.feedback) {
      return (
        <button type="button" onClick={() => { setText(meeting.feedback); setEditing(true); }} title="Edit feedback"
          className="text-left text-[13.5px] text-slate-700 leading-snug line-clamp-2 hover:text-slate-900 max-w-[300px]">{meeting.feedback}</button>
      );
    }
    return (
      <button type="button" onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#F0803C] hover:bg-[#E06A26] text-white text-[13.5px] font-semibold shadow-sm">
        <Plus size={15} /> Add feedback
      </button>
    );
  }
  return (
    <div className="w-[300px]">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus placeholder="How did the meeting go?"
        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] text-slate-800 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
      <div className="mt-1.5 flex items-center gap-2">
        <button type="button" disabled={saving || !text.trim()}
          onClick={async () => { setSaving(true); const ok = await onSave(text.trim()); setSaving(false); if (ok) setEditing(false); }}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-60 text-white text-[12.5px] font-semibold">
          {saving && <Loader2 size={12} className="animate-spin" />} Save
        </button>
        <button type="button" onClick={() => setEditing(false)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
      </div>
    </div>
  );
}

export default function AeFeedback() {
  const router = useRouter();
  const actor = useAeActor();
  const { data, error, loading, reload, setData } = useAeData<Payload>("/api/ae/meetings");
  const [range, setRange] = useState("");
  const [sdr, setSdr] = useState("");
  const [outcome, setOutcome] = useState("");
  const [account, setAccount] = useState("");
  const [sort, setSort] = useState<{ key: "date" | "sdr"; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AeMeeting | null>(null);
  const [busy, setBusy] = useState("");
  const [now] = useState(() => Date.now());
  const [toast, showToast] = useToast();

  const base = useMemo(() => (data?.meetings || []).filter((m) => m.source === "sdr" && (m.status === "completed" || m.status === "no_show")), [data]);
  const sdrs = useMemo(() => Array.from(new Map(base.map((m) => [m.bookedByEmail || m.bookedByName, m.bookedByName])).entries())
    .map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), [base]);
  const accounts = useMemo(() => Array.from(new Set(base.map((m) => m.company).filter(Boolean))).sort().map((c) => ({ value: c, label: c })), [base]);
  const reasons = data?.reasons || [];

  const rows = base
    .filter((m) => !range || inRange(m.startAt, range, now))
    .filter((m) => !sdr || (m.bookedByEmail || m.bookedByName) === sdr)
    .filter((m) => !outcome || (outcome === "none" ? !m.outcome : m.outcome === outcome))
    .filter((m) => !account || m.company === account)
    .sort((a, b) => (sort.key === "sdr" ? a.bookedByName.localeCompare(b.bookedByName) * sort.dir || b.startAt - a.startAt : (a.startAt - b.startAt) * sort.dir));
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const anyFilter = !!(range || sdr || outcome || account);

  const replace = (fresh: AeMeeting) => setData((d) => (d ? { ...d, meetings: d.meetings.map((x) => (x.key === fresh.key ? fresh : x)) } : d));

  async function patch(m: AeMeeting, body: Record<string, unknown>, ok: string): Promise<string> {
    setBusy(m.key);
    const res = await aeSend<{ meeting?: AeMeeting }>("/api/ae/meetings", "PATCH", actor, { key: m.key, ...body });
    setBusy("");
    if (!res.ok || !res.data.meeting) { showToast("err", res.error || "Couldn't save your changes. Try again."); return res.error || "Couldn't save your changes. Try again."; }
    replace(res.data.meeting);
    showToast("ok", ok);
    return "";
  }

  const toggleSort = (key: "date" | "sdr") => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "date" ? -1 : 1 }));
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  if (loading && !data) return <div className="px-8 py-6"><PageLoader /></div>;

  return (
    <div className="px-8 pt-4 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Feedback</h1>
          <p className="text-[15px] text-slate-500 mt-1">Review meetings your SDRs booked so the team can qualify better and book stronger meetings.</p>
        </div>
        <p className="inline-flex items-center gap-2 text-[13px] text-slate-500 mt-3"><Info size={15} /> Your SDRs see this feedback.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <FilterPill icon label="Date Range" value={range} onChange={reset(setRange)} options={DATE_RANGES.slice(1).map((r) => ({ value: r, label: r }))} />
        <FilterPill label="SDR" value={sdr} onChange={reset(setSdr)} options={sdrs} />
        <FilterPill label="Meeting Outcome" value={outcome} onChange={reset(setOutcome)}
          options={[...OUTCOME_KEYS.map((k) => ({ value: k, label: OUTCOME_TEXT[k] })), { value: "none", label: "Awaiting outcome" }]} />
        <FilterPill label="Account" value={account} onChange={reset(setAccount)} options={accounts} />
        {anyFilter && (
          <button type="button" onClick={() => { setRange(""); setSdr(""); setOutcome(""); setAccount(""); setPage(1); }}
            className="text-[14px] font-semibold text-[#2563EB] hover:underline px-1">Clear filters</button>
        )}
      </div>

      {error && <p className="mb-4 text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5">{error} <button type="button" onClick={reload} className="font-semibold underline">Try again</button></p>}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-2 pb-4">
        {shown.length === 0 ? (
          <Empty
            title={base.length === 0 ? "No SDR meetings to review yet" : "No meetings match these filters"}
            text={base.length === 0 ? "After a meeting an SDR booked for you takes place, it appears here so you can share how it went." : "Try clearing a filter."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="text-left text-[13px] font-semibold text-slate-600 border-b border-slate-200">
                  <th className="px-3 py-3.5 font-semibold">Account</th>
                  <th className="px-3 py-3.5 font-semibold whitespace-nowrap"><SortHead label="Date and time" active={sort.key === "date"} onClick={() => toggleSort("date")} /></th>
                  <th className="px-3 py-3.5 font-semibold">Meeting</th>
                  <th className="px-3 py-3.5 font-semibold"><SortHead label="SDR" active={sort.key === "sdr"} onClick={() => toggleSort("sdr")} /></th>
                  <th className="px-3 py-3.5 font-semibold">Outcome</th>
                  <th className="px-3 py-3.5 font-semibold">Feedback</th>
                  <th className="px-3 py-3.5 font-semibold whitespace-nowrap">Disqualification reason</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((m) => {
                  const dq = m.outcome === "disqualified" || m.outcome === "not_qualified";
                  return (
                    <tr key={m.key} className="align-middle hover:bg-slate-50/50">
                      <td className="px-3 py-3.5">
                        <button type="button" onClick={() => router.push(`/ae/meetings/${encodeURIComponent(m.key)}`)} className="flex items-center gap-3 text-left">
                          <CompanyLogo name={m.company || m.title} domain={m.domain} size={36} />
                          <span className="font-semibold text-slate-900 text-[14px] hover:underline truncate max-w-[170px]">{m.company || "—"}</span>
                        </button>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <span className="block text-slate-900">{fmtDate(m.startAt)}</span>
                        <span className="block text-slate-500 text-[13px]">{fmtRange(m.startAt, m.durationMin)}</span>
                      </td>
                      <td className="px-3 py-3.5 text-slate-800 whitespace-nowrap">{m.meetingType || m.title}</td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2.5"><Avatar name={m.bookedByName || "SDR"} size={32} /><span className="text-slate-800">{m.bookedByName || "—"}</span></span>
                      </td>
                      <td className="px-3 py-3.5"><OutcomeBadge outcome={m.outcome} /></td>
                      <td className="px-3 py-3.5">
                        <InlineFeedback key={`${m.key}|${m.feedback}`} meeting={m}
                          onSave={async (text) => !(await patch(m, { action: "feedback", feedback: text }, "Feedback saved"))} />
                      </td>
                      <td className="px-3 py-3.5">
                        {dq ? (
                          <span className="relative inline-flex items-center">
                            <select value={m.disqualReason} disabled={busy === m.key}
                              onChange={(e) => void patch(m, { action: "feedback", feedback: m.feedback, disqualReason: e.target.value }, "Reason saved")}
                              className="appearance-none h-10 pl-3.5 pr-9 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-800 min-w-[200px] focus:outline-none focus:border-[#8B2E3A]">
                              <option value="">Select a reason</option>
                              {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                            <ChevronDown size={15} className="absolute right-3 text-slate-500 pointer-events-none" />
                          </span>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <button type="button" onClick={() => setEditing(m)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-[#2563EB] hover:bg-slate-50">
                          <Pencil size={13} /> Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <Pagination page={current} pages={pages} onChange={setPage}
            summary={`Showing ${(current - 1) * PER_PAGE + 1}–${Math.min(current * PER_PAGE, rows.length)} of ${rows.length} meetings`} />
        )}
      </section>

      {editing && (
        <FeedbackEdit meeting={editing} reasons={reasons} onClose={() => setEditing(null)}
          onSave={async (v) => {
            const problem = await patch(editing, { action: "outcome", ...v }, "Feedback saved");
            if (!problem) setEditing(null);
            return problem;
          }} />
      )}
      <Toast msg={toast} />
    </div>
  );
}
