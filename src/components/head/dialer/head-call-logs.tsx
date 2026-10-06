"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft, ArrowUpRight, CalendarCheck, Clock, Copy, Download, Headphones, Pause, Phone, PhoneCall, Play, Search, Timer, X,
} from "lucide-react";
import { Avatar, Badge, Kpi, Pagination, SelectPill, cx, type Tone } from "@/components/head/kit";
import { PageLoader } from "@/components/page-loader";
import { classifyOutcome } from "@/lib/sdr-demo-dialer";

type CallRow = {
  id: string; callId: string; name: string; number: string; company: string; title: string; at: string | null;
  durationSec: number; answered: boolean; outcome: string; reason: string; recording: string; direction: "in" | "out"; notes: string;
  sdrEmail: string; sdrName: string;
};
type Payload = { demo: boolean; team: Array<{ email: string; name: string; role: string }>; calls: CallRow[]; truncated: boolean; errors: string[] };

const RANGES: Array<{ label: string; days: number }> = [
  { label: "Today", days: 1 }, { label: "Last 7 days", days: 7 }, { label: "Last 30 days", days: 30 }, { label: "Last 90 days", days: 90 },
];
const OUTCOMES = ["All outcomes", "Connected", "Meeting Booked", "Not Interested", "Left Voicemail", "No Answer", "Wrong Number"];
const DIRECTIONS = ["All directions", "Outbound", "Inbound"];
const PER_PAGE = [25, 50, 100];

function outcomeTone(o: string): Tone {
  const k = o.toLowerCase();
  if (k.includes("meeting")) return "purple";
  if (k === "connected") return "green";
  if (k.includes("not interested") || k.includes("wrong")) return "red";
  if (k.includes("voicemail")) return "amber";
  return "slate";
}

function fmtDur(sec: number): string {
  if (!sec) return "—";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

function fmtWhen(iso: string | null): { day: string; time: string } {
  if (!iso) return { day: "—", time: "" };
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = same(d, today) ? "Today" : same(d, y) ? "Yesterday" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return { day, time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) };
}

function csvCell(v: string): string { return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }

export default function HeadCallLogs({ actorEmail }: { actorEmail: string }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [sdr, setSdr] = useState("All SDRs");
  const [outcome, setOutcome] = useState(OUTCOMES[0]);
  const [direction, setDirection] = useState(DIRECTIONS[0]);
  const [onlyRecorded, setOnlyRecorded] = useState(false);
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [open, setOpen] = useState<CallRow | null>(null);
  const [playing, setPlaying] = useState("");
  const [toast, setToast] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`/api/head/calls?actor=${encodeURIComponent(actorEmail)}&days=${days}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Could not load call logs."); setData({ demo: false, team: [], calls: [], truncated: false, errors: [] }); return; }
      setData(j as Payload);
    } catch {
      setError("Could not load call logs.");
      setData({ demo: false, team: [], calls: [], truncated: false, errors: [] });
    }
  }, [actorEmail, days]);

  useEffect(() => { setData(null); void load(); }, [load]);
  useEffect(() => { setPage(1); }, [q, sdr, outcome, direction, onlyRecorded, days, per]);
  useEffect(() => () => { audio.current?.pause(); }, []);

  const calls = useMemo(() => data?.calls || [], [data]);
  const sdrOptions = useMemo(() => ["All SDRs", ...Array.from(new Set(calls.map((c) => c.sdrName))).sort()], [calls]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return calls.filter((c) => {
      if (sdr !== "All SDRs" && c.sdrName !== sdr) return false;
      if (outcome !== OUTCOMES[0] && c.outcome !== outcome) return false;
      if (direction === "Outbound" && c.direction !== "out") return false;
      if (direction === "Inbound" && c.direction !== "in") return false;
      if (onlyRecorded && !c.recording) return false;
      if (!needle) return true;
      return [c.name, c.company, c.title, c.sdrName, c.notes].some((v) => v.toLowerCase().includes(needle))
        || (!!digits && c.number.replace(/\D/g, "").includes(digits));
    });
  }, [calls, q, sdr, outcome, direction, onlyRecorded]);

  const stats = useMemo(() => {
    const total = filtered.length;
    const connected = filtered.filter((c) => classifyOutcome(c) === "Connected").length;
    const talk = filtered.reduce((s, c) => s + (c.answered ? c.durationSec : 0), 0);
    const meetings = filtered.filter((c) => c.outcome.toLowerCase().includes("meeting")).length;
    return { total, connected, rate: total ? Math.round((connected / total) * 1000) / 10 : 0, talk, avg: connected ? Math.round(talk / connected) : 0, meetings };
  }, [filtered]);

  const pages = Math.max(1, Math.ceil(filtered.length / per));
  const rows = filtered.slice((page - 1) * per, page * per);

  function play(c: CallRow) {
    if (!c.recording) return;
    if (playing === c.id) { audio.current?.pause(); setPlaying(""); return; }
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.onended = () => setPlaying("");
    }
    audio.current.src = c.recording.startsWith("http") ? `/api/dialer/recording?u=${encodeURIComponent(c.recording)}` : c.recording;
    void audio.current.play().then(() => setPlaying(c.id)).catch(() => { setPlaying(""); say("This recording could not be played."); });
  }

  function say(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(""), 3000);
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text).then(() => say("Copied"), () => say("Could not copy"));
  }

  function exportCsv() {
    const head = ["Date", "Time", "SDR", "Contact", "Title", "Company", "Number", "Direction", "Outcome", "Reason", "Duration (s)", "Notes", "Recording"];
    const body = filtered.map((c) => {
      const w = fmtWhen(c.at);
      return [w.day, w.time, c.sdrName, c.name, c.title, c.company, c.number, c.direction === "in" ? "Inbound" : "Outbound", c.outcome, c.reason, String(c.durationSec), c.notes, c.recording];
    });
    const csv = [head, ...body].map((r) => r.map((v) => csvCell(String(v ?? ""))).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `call-logs-last-${days}-days.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!data) return <PageLoader variant="list" />;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-[22px] font-bold text-slate-900 tracking-tight">Call Logs</h2>
          <p className="text-[13.5px] text-slate-500 mt-0.5">Every call your team made, with outcomes, notes and recordings.</p>
        </div>
        <div className="flex items-center gap-2.5">
          <SelectPill value={RANGES.find((r) => r.days === days)?.label || "Last 30 days"} options={RANGES.map((r) => r.label)}
            onChange={(v) => setDays(RANGES.find((r) => r.label === v)?.days || 30)} width={150} />
          <button type="button" onClick={exportCsv} disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <Download size={15} /> Export
          </button>
        </div>
      </div>

      {data.demo && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[12.5px] text-amber-800">Sample calls. This workspace&apos;s calling line isn&apos;t connected, so these are for illustration.</div>
      )}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[12.5px] text-rose-700">{error}</div>}
      {data.errors.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[12.5px] text-amber-800">Some calls could not be loaded: {data.errors.slice(0, 3).join(" · ")}</div>
      )}

      <div className="grid grid-cols-2 @min-[960px]:grid-cols-3 @min-[1300px]:grid-cols-5 gap-4">
        <Kpi icon={PhoneCall} tone="orange" value={stats.total.toLocaleString()} label="Total Calls" sub={RANGES.find((r) => r.days === days)?.label} />
        <Kpi icon={Phone} tone="green" value={stats.connected.toLocaleString()} label="Connected" sub={`${stats.rate}% connect rate`} />
        <Kpi icon={Timer} tone="blue" value={fmtDur(stats.avg)} label="Avg Talk Time" sub="per connected call" />
        <Kpi icon={Clock} tone="purple" value={fmtDur(stats.talk)} label="Total Talk Time" sub="across the team" />
        <Kpi icon={CalendarCheck} tone="amber" value={stats.meetings.toLocaleString()} label="Meetings Booked" sub={stats.total ? `${Math.round((stats.meetings / stats.total) * 1000) / 10}% of calls` : "from calls"} />
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="p-4 flex items-center gap-2.5 flex-wrap border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[380px] focus-within:border-[#C94C1E]">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contact, company, number or notes..."
              className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            {q && <button type="button" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <SelectPill value={sdr} options={sdrOptions} onChange={setSdr} width={160} />
          <SelectPill value={outcome} options={OUTCOMES} onChange={setOutcome} width={165} />
          <SelectPill value={direction} options={DIRECTIONS} onChange={setDirection} width={150} />
          <button type="button" onClick={() => setOnlyRecorded((v) => !v)}
            className={cx("inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border text-[13px] font-semibold",
              onlyRecorded ? "border-[#C94C1E]/40 bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
            <Headphones size={15} /> With recording
          </button>
          <span className="ml-auto text-[12.5px] text-slate-500">{filtered.length.toLocaleString()} call{filtered.length === 1 ? "" : "s"}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-50/70">
                <th className="px-4 py-3">Date &amp; Time</th>
                <th className="px-4 py-3">SDR</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Recording</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No calls match</p>
                  <p className="text-[12.5px] text-slate-500 mt-1">{calls.length ? "Try a different filter or a longer date range." : "Your team hasn't logged any calls in this period yet."}</p>
                </td></tr>
              )}
              {rows.map((c) => {
                const w = fmtWhen(c.at);
                return (
                  <tr key={c.id} onClick={() => setOpen(c)} className="cursor-pointer hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap"><p className="font-semibold text-slate-800">{w.day}</p><p className="text-[12px] text-slate-500">{w.time}</p></td>
                    <td className="px-4 py-3"><span className="flex items-center gap-2 min-w-0"><Avatar name={c.sdrName} size={28} /><span className="truncate text-slate-800">{c.sdrName}</span></span></td>
                    <td className="px-4 py-3 max-w-[260px]">
                      <p className="font-semibold text-slate-900 truncate">{c.name || c.number || "Unknown"}</p>
                      <p className="text-[12px] text-slate-500 truncate">{[c.title, c.company].filter(Boolean).join(" · ") || c.number}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={cx("inline-flex items-center gap-1 text-[12.5px] font-medium", c.direction === "in" ? "text-sky-700" : "text-slate-600")}>
                        {c.direction === "in" ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}{c.direction === "in" ? "Inbound" : "Outbound"}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={outcomeTone(c.outcome)}>{c.outcome}</Badge>
                      {c.reason && <p className="text-[11.5px] text-slate-500 mt-1 truncate max-w-[160px]">{c.reason}</p>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-700">{fmtDur(c.durationSec)}</td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      {c.recording ? (
                        <button type="button" onClick={() => play(c)} title={playing === c.id ? "Pause" : "Play recording"}
                          className={cx("w-8 h-8 rounded-full grid place-items-center border", playing === c.id ? "bg-[#C94C1E] border-[#C94C1E] text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                          {playing === c.id ? <Pause size={14} /> : <Play size={14} />}
                        </button>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3 max-w-[240px]"><p className="text-slate-600 truncate" title={c.notes}>{c.notes || <span className="text-slate-300">—</span>}</p></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-4 pb-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex-1 min-w-0">
            <Pagination page={page} pages={pages} onChange={setPage}
              summary={`Showing ${filtered.length ? (page - 1) * per + 1 : 0}–${Math.min(page * per, filtered.length)} of ${filtered.length.toLocaleString()} calls`} />
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-500">
            Rows per page
            <select value={per} onChange={(e) => setPer(Number(e.target.value))} className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700">
              {PER_PAGE.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        {data.truncated && <p className="px-4 pb-4 text-[12px] text-slate-400">Only the most recent calls in this range could be loaded. Pick a shorter range to see everything.</p>}
      </section>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setOpen(null)}>
          <div className="absolute inset-0 bg-slate-900/30" />
          <aside className="relative w-full max-w-[440px] h-full bg-white shadow-2xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-[16px] font-bold text-slate-900">Call details</h3>
              <button type="button" onClick={() => setOpen(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <div className="px-6 py-5 space-y-5">
              <div className="flex items-start gap-3">
                <Avatar name={open.name || open.number} size={48} />
                <div className="min-w-0">
                  <p className="text-[16px] font-bold text-slate-900 truncate">{open.name || "Unknown contact"}</p>
                  <p className="text-[13px] text-slate-500 truncate">{[open.title, open.company].filter(Boolean).join(" · ") || "No company on record"}</p>
                  <button type="button" onClick={() => copy(open.number)} className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-slate-700 hover:text-[#C94C1E]">
                    {open.number} <Copy size={12} />
                  </button>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                <div><dt className="text-slate-500">When</dt><dd className="font-medium text-slate-900">{fmtWhen(open.at).day}, {fmtWhen(open.at).time}</dd></div>
                <div><dt className="text-slate-500">SDR</dt><dd className="font-medium text-slate-900">{open.sdrName}</dd></div>
                <div><dt className="text-slate-500">Direction</dt><dd className="font-medium text-slate-900">{open.direction === "in" ? "Inbound" : "Outbound"}</dd></div>
                <div><dt className="text-slate-500">Duration</dt><dd className="font-medium text-slate-900">{fmtDur(open.durationSec)}</dd></div>
                <div><dt className="text-slate-500">Outcome</dt><dd className="mt-0.5"><Badge tone={outcomeTone(open.outcome)}>{open.outcome}</Badge></dd></div>
                <div><dt className="text-slate-500">Reason</dt><dd className="font-medium text-slate-900">{open.reason || "—"}</dd></div>
              </dl>
              <div>
                <p className="text-[13px] font-semibold text-slate-900 mb-1.5">Notes</p>
                <p className="text-[13px] text-slate-700 whitespace-pre-wrap rounded-xl bg-slate-50 border border-slate-100 p-3 min-h-[60px]">{open.notes || "No notes were logged for this call."}</p>
              </div>
              <div>
                <p className="text-[13px] font-semibold text-slate-900 mb-1.5">Recording</p>
                {open.recording ? (
                  <button type="button" onClick={() => play(open)}
                    className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold", playing === open.id ? "bg-[#C94C1E] text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50")}>
                    {playing === open.id ? <Pause size={15} /> : <Play size={15} />}{playing === open.id ? "Pause recording" : "Play recording"}
                  </button>
                ) : <p className="text-[13px] text-slate-500">No recording for this call.</p>}
              </div>
            </div>
          </aside>
        </div>
      )}

      {toast && <div className="fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lg bg-slate-900 text-white text-[13px]">{toast}</div>}
    </div>
  );
}
