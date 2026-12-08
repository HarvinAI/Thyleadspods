"use client";

import { withBase } from "@/lib/base-path";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Copy, Download, Headphones, Pause, Play, Search, X } from "lucide-react";
import { Avatar, Pagination, cx, type Tone } from "@/components/enterprise/head/kit";
import { BOX, BTN, BTN_PRIMARY, Dot, FIELD, Metrics, Notice, Switch } from "@/components/enterprise/head/dialer/ui";
import { classifyOutcome } from "@/lib/enterprise/sdr-demo-dialer";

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
const OUTCOME_DOT: Partial<Record<Tone, string>> = { purple: "bg-violet-500", green: "bg-emerald-500", red: "bg-rose-500", amber: "bg-amber-500", slate: "bg-slate-400" };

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
      if (!r.ok) { setError(j.error || "Couldn't load call logs. Try again."); setData({ demo: false, team: [], calls: [], truncated: false, errors: [] }); return; }
      setData(j as Payload);
    } catch {
      setError("Couldn't load call logs. Try again.");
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
    audio.current.src = c.recording.startsWith("http") ? withBase(`/api/dialer/recording?u=${encodeURIComponent(c.recording)}`) : c.recording;
    void audio.current.play().then(() => setPlaying(c.id)).catch(() => { setPlaying(""); say("Couldn't play this recording."); });
  }

  function say(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(""), 3000);
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text).then(() => say("Copied"), () => say("Couldn't copy. Try again."));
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

  if (!data) return <div className="space-y-4" aria-busy><div className="h-[96px] rounded-lg skln" /><div className="h-[480px] rounded-lg skln" /></div>;

  const rangeLabel = RANGES.find((r) => r.days === days)?.label || "Last 30 days";
  const anyFilter = !!q || sdr !== "All SDRs" || outcome !== OUTCOMES[0] || direction !== DIRECTIONS[0] || onlyRecorded;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <Switch options={RANGES.map((r) => ({ key: String(r.days), label: r.label }))} value={String(days)} onChange={(v) => setDays(Number(v))} />
        <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className={cx(BTN, "ml-auto")}>
          <Download size={13} />Export
        </button>
      </div>

      {data.demo && <Notice tone="warn">Sample calls shown. Connect your calling line to see real activity.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {data.errors.length > 0 && <Notice tone="warn">Some calls couldn&apos;t be loaded: {data.errors.slice(0, 3).join(", ")}</Notice>}

      <Metrics items={[
        { label: "Calls", value: stats.total.toLocaleString(), sub: rangeLabel },
        { label: "Connected", value: stats.connected.toLocaleString(), sub: `${stats.rate}% connect rate` },
        { label: "Average talk time", value: fmtDur(stats.avg), sub: "Per connected call" },
        { label: "Total talk time", value: fmtDur(stats.talk), sub: "Across the team" },
        { label: "Meetings booked", value: stats.meetings.toLocaleString(), sub: stats.total ? `${Math.round((stats.meetings / stats.total) * 1000) / 10}% of calls` : "From calls" },
      ]} />

      <section className={cx(BOX, "flex flex-col")}>
        <div className="px-5 py-3 flex items-center gap-2 flex-wrap border-b border-slate-200">
          <label className={cx(FIELD, "inline-flex items-center gap-1.5 flex-1 min-w-[220px] max-w-[360px]")}>
            <Search size={13} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contact, company, number or notes"
              className="flex-1 min-w-0 bg-transparent text-[12.5px] placeholder:text-slate-400 focus:outline-none" />
            {q && <button type="button" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={13} /></button>}
          </label>
          <select value={sdr} onChange={(e) => setSdr(e.target.value)} className={FIELD} aria-label="SDR">
            {sdrOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className={FIELD} aria-label="Outcome">
            {OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <select value={direction} onChange={(e) => setDirection(e.target.value)} className={FIELD} aria-label="Direction">
            {DIRECTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <button type="button" onClick={() => setOnlyRecorded((v) => !v)} aria-pressed={onlyRecorded}
            className={cx(BTN, onlyRecorded && "border-slate-400 bg-slate-100 text-slate-900")}>
            <Headphones size={13} />With recording
          </button>
          {anyFilter && (
            <button type="button" onClick={() => { setQ(""); setSdr("All SDRs"); setOutcome(OUTCOMES[0]); setDirection(DIRECTIONS[0]); setOnlyRecorded(false); }}
              className="h-8 px-2 rounded-md text-[12.5px] text-slate-500 hover:text-slate-900 hover:bg-slate-100">Clear</button>
          )}
          <span className="ml-auto text-[12.5px] text-slate-500 tabular-nums">{filtered.length.toLocaleString()} call{filtered.length === 1 ? "" : "s"}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-[13px]">
            <thead>
              <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                <th className="pl-5 pr-3 font-medium">When</th>
                <th className="px-3 font-medium">SDR</th>
                <th className="px-3 font-medium">Contact</th>
                <th className="px-3 font-medium">Outcome</th>
                <th className="px-3 font-medium text-right">Duration</th>
                <th className="px-3 font-medium">Recording</th>
                <th className="pl-3 pr-5 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-14 text-center">
                  <p className="text-[13.5px] text-slate-700">{calls.length ? "No calls match" : "No calls yet"}</p>
                  <p className="text-[12.5px] text-slate-500 mt-1">{calls.length ? "Try a different filter or a longer date range." : "Your team hasn't logged any calls in this period."}</p>
                </td></tr>
              )}
              {rows.map((c) => {
                const w = fmtWhen(c.at);
                return (
                  <tr key={c.id} onClick={() => setOpen(c)} className="h-[52px] cursor-pointer hover:bg-slate-50">
                    <td className="pl-5 pr-3 whitespace-nowrap">
                      <p className="text-slate-900">{w.day}</p>
                      <p className="text-[11.5px] text-slate-500 inline-flex items-center gap-1" title={c.direction === "in" ? "Inbound" : "Outbound"}>
                        {c.direction === "in" ? <ArrowDownLeft size={11} className="text-sky-600" /> : <ArrowUpRight size={11} className="text-slate-400" />}{w.time}
                      </p>
                    </td>
                    <td className="px-3"><span className="flex items-center gap-2 min-w-0"><Avatar name={c.sdrName} size={24} /><span className="truncate text-slate-800">{c.sdrName}</span></span></td>
                    <td className="px-3 max-w-[240px]">
                      <p className="font-medium text-slate-900 truncate">{c.name || c.number || "Unknown"}</p>
                      <p className="text-[11.5px] text-slate-500 truncate">{[c.title, c.company].filter(Boolean).join(", ") || c.number}</p>
                    </td>
                    <td className="px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-slate-800"><Dot className={OUTCOME_DOT[outcomeTone(c.outcome)] || "bg-slate-400"} />{c.outcome}</span>
                      {c.reason && <p className="text-[11.5px] text-slate-500 truncate max-w-[160px]">{c.reason}</p>}
                    </td>
                    <td className="px-3 whitespace-nowrap text-right tabular-nums text-slate-700">{fmtDur(c.durationSec)}</td>
                    <td className="px-3" onClick={(e) => e.stopPropagation()}>
                      {c.recording ? (
                        <button type="button" onClick={() => play(c)} title={playing === c.id ? "Pause" : "Play recording"}
                          className={cx("w-7 h-7 rounded-full grid place-items-center border", playing === c.id ? "bg-[var(--primary)] border-transparent text-white" : "border-slate-200 text-slate-600 hover:bg-slate-100")}>
                          {playing === c.id ? <Pause size={12} /> : <Play size={12} />}
                        </button>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="pl-3 pr-5 max-w-[220px]"><p className="text-slate-600 truncate" title={c.notes}>{c.notes || <span className="text-slate-300">—</span>}</p></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 pb-4 border-t border-slate-200 flex items-end justify-between gap-3 flex-wrap">
          <div className="flex-1 min-w-0">
            <Pagination page={page} pages={pages} onChange={setPage}
              summary={`${filtered.length ? (page - 1) * per + 1 : 0}–${Math.min(page * per, filtered.length)} of ${filtered.length.toLocaleString()} calls`} />
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-500 pb-1">
            Rows
            <select value={per} onChange={(e) => setPer(Number(e.target.value))} className={FIELD}>
              {PER_PAGE.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        {data.truncated && <p className="px-5 pb-4 text-[12px] text-slate-500">Only the most recent calls in this range were loaded. Choose a shorter range to see all calls.</p>}
      </section>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setOpen(null)}>
          <div className="absolute inset-0 bg-slate-900/30" />
          <aside className="relative w-full max-w-[440px] h-full bg-white shadow-2xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-[15px] font-semibold text-slate-900">Call details</h3>
              <button type="button" onClick={() => setOpen(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <div className="px-6 py-5 space-y-5">
              <div className="flex items-start gap-3">
                <Avatar name={open.name || open.number} size={48} />
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-slate-900 truncate">{open.name || "Unknown contact"}</p>
                  <p className="text-[13px] text-slate-500 truncate">{[open.title, open.company].filter(Boolean).join(" · ") || "No company on record"}</p>
                  <button type="button" onClick={() => copy(open.number)} className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-slate-700 hover:text-[#8B2E3A]">
                    {open.number} <Copy size={12} />
                  </button>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                <div><dt className="text-slate-500">When</dt><dd className="font-medium text-slate-900">{fmtWhen(open.at).day}, {fmtWhen(open.at).time}</dd></div>
                <div><dt className="text-slate-500">SDR</dt><dd className="font-medium text-slate-900">{open.sdrName}</dd></div>
                <div><dt className="text-slate-500">Direction</dt><dd className="font-medium text-slate-900">{open.direction === "in" ? "Inbound" : "Outbound"}</dd></div>
                <div><dt className="text-slate-500">Duration</dt><dd className="font-medium text-slate-900">{fmtDur(open.durationSec)}</dd></div>
                <div><dt className="text-slate-500">Outcome</dt><dd className="font-medium text-slate-900 inline-flex items-center gap-1.5"><Dot className={OUTCOME_DOT[outcomeTone(open.outcome)] || "bg-slate-400"} />{open.outcome}</dd></div>
                <div><dt className="text-slate-500">Reason</dt><dd className="font-medium text-slate-900">{open.reason || "—"}</dd></div>
              </dl>
              <div>
                <p className="text-[13px] font-semibold text-slate-900 mb-1.5">Notes</p>
                <p className="text-[13px] text-slate-700 whitespace-pre-wrap rounded-md bg-slate-50 border border-slate-200 p-3 min-h-[60px]">{open.notes || "No notes were logged for this call."}</p>
              </div>
              <div>
                <p className="text-[13px] font-semibold text-slate-900 mb-1.5">Recording</p>
                {open.recording ? (
                  <button type="button" onClick={() => play(open)}
                    className={playing === open.id ? BTN_PRIMARY : BTN}>
                    {playing === open.id ? <Pause size={13} /> : <Play size={13} />}{playing === open.id ? "Pause recording" : "Play recording"}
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
