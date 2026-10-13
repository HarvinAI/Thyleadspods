"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, CalendarCheck, CalendarDays, Clock, Download, Lightbulb, Loader2, Phone, PhoneMissed } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { ChartLegend, DemoNote, Donut, LineChart, Tabs, cx } from "@/components/enterprise/head/kit";
import type { SdrCallRow } from "@/lib/enterprise/sdr-demo-dialer";
import { Dropdown, downloadCsv, fmtTalk } from "./dialer-ui";

type Totals = { total: number; connected: number; unanswered: number; talkSec: number; meetings: number };
type Payload = {
  demo: boolean; sample: boolean; truncated: boolean; days: number;
  range: { from: string; to: string };
  current: Totals; previous: Totals;
  series: Array<{ date: string; total: number; connected: number; meetings: number }>;
  outcomes: Record<string, number>;
  reasons: Array<{ reason: string; count: number }>;
  calls: SdrCallRow[];
};

const RANGES: Record<string, number> = { "Last 7 Days": 7, "Last 30 Days": 30, "Last 90 Days": 90 };
const OUTCOME_COLORS: Record<string, string> = { Connected: "#3FB37F", Unanswered: "#E5546A", Voicemail: "#8B5CF6", "Wrong Number": "#93C5FD", Others: "#A3AAB5" };
const SERIES = [
  { key: "total", name: "Total Calls", color: "#F2763A" },
  { key: "connected", name: "Connected", color: "#3FB37F" },
  { key: "meetings", name: "Meetings Booked", color: "#8B5CF6" },
] as const;

function pct(a: number, b: number): number {
  return b > 0 ? (a / b) * 100 : 0;
}

function change(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : iso;
}

export default function SdrCallAnalytics() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [range, setRange] = useState("Last 30 Days");
  const [grain, setGrain] = useState("Daily");
  const [reasonView, setReasonView] = useState("All Reasons");
  const [tab, setTab] = useState("overview");
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/sdr/dialer/analytics?actor=${encodeURIComponent(actor)}&days=${RANGES[range]}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Could not load call analytics."); setData(null); return; }
      setData(j as Payload);
    } catch { setError("Could not load call analytics."); } finally { setLoading(false); }
  }, [actor, range]);
  useEffect(() => { void load(); }, [load]);

  const trend = useMemo(() => {
    const rows = data?.series || [];
    if (grain === "Daily") return { labels: rows.map((r) => shortDay(r.date)), rows };
    const weeks: Array<{ date: string; total: number; connected: number; meetings: number }> = [];
    for (let i = 0; i < rows.length; i += 7) {
      const chunk = rows.slice(i, i + 7);
      weeks.push({
        date: chunk[0].date,
        total: chunk.reduce((a, r) => a + r.total, 0),
        connected: chunk.reduce((a, r) => a + r.connected, 0),
        meetings: chunk.reduce((a, r) => a + r.meetings, 0),
      });
    }
    return { labels: weeks.map((w) => `Wk ${shortDay(w.date)}`), rows: weeks };
  }, [data, grain]);

  const reasonsTotal = (data?.reasons || []).reduce((a, r) => a + r.count, 0);
  const reasons = useMemo(() => {
    const sorted = [...(data?.reasons || [])].sort((a, b) => b.count - a.count);
    const pinnedOther = sorted.filter((r) => r.reason !== "Other");
    const other = sorted.find((r) => r.reason === "Other");
    const ordered = other ? [...pinnedOther, other] : pinnedOther;
    if (reasonView === "Top 3 Reasons") return sorted.slice(0, 3);
    if (reasonView === "Top 5 Reasons") return sorted.slice(0, 5);
    return ordered;
  }, [data, reasonView]);

  const insights = useMemo(() => buildInsights(data), [data]);

  const exportCsv = () => {
    if (!data) return;
    const rows: Array<Array<string | number>> = [["Date", "Time", "Contact", "Number", "Company", "Outcome", "Reason", "Talk time (sec)", "Direction"]];
    for (const c of data.calls) {
      const d = c.at ? new Date(c.at) : null;
      rows.push([
        d ? d.toLocaleDateString("en-CA") : "", d ? d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "",
        c.name, c.number, c.company, c.outcome, c.reason, c.durationSec, c.direction === "in" ? "Incoming" : "Outgoing",
      ]);
    }
    downloadCsv(`call-analytics-${range.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const cur = data?.current;
  const prev = data?.previous;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <Link href="/dialer" className="inline-flex items-center gap-2 text-[14px] font-medium text-slate-700 hover:text-slate-900"><ArrowLeft size={16} />Back to Dialer</Link>
      <div className="mt-3 flex items-start justify-between gap-x-6 gap-y-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">Call Analytics</h1>
          <p className="text-[14px] text-slate-500 mt-1">Track your calling activity, conversation outcomes and key insights to improve your connect rate.</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Dropdown value={range} options={Object.keys(RANGES)} onChange={setRange} className="w-[200px] [&>button]:h-11 [&>button]:rounded-xl [&>button]:text-[13.5px]"
            icon={<CalendarDays size={16} className="text-slate-500" />} />
          <button type="button" onClick={exportCsv} disabled={!data || data.calls.length === 0}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <Download size={16} />Export
          </button>
        </div>
      </div>

      <Tabs className="mt-4 mb-5" tabs={[{ key: "overview", label: "Overview" }]} value={tab} onChange={setTab} />

      {loading && !data ? (
        <div className="py-24 grid place-items-center text-slate-400"><Loader2 size={22} className="animate-spin" /></div>
      ) : error ? (
        <div className="py-16 text-center">
          <p className="text-[14px] text-rose-600">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-3 h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Try again</button>
        </div>
      ) : data && cur && prev ? (
        <div className={cx("transition-opacity", loading && "opacity-60")}>
          {(data.demo || data.sample) && <div className="-mt-2 mb-3"><DemoNote>{data.demo ? "Sample workspace data" : "Sample data. No calls on your line in this period yet."}</DemoNote></div>}

          <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-3 @min-[1450px]:grid-cols-5 gap-4 mb-4">
            <KpiCard icon={Phone} tone="orange" label="Total Calls" value={cur.total.toLocaleString()} delta={change(cur.total, prev.total)} />
            <KpiCard icon={Phone} tone="green" label="Connected" value={cur.connected.toLocaleString()} sub={`${pct(cur.connected, cur.total).toFixed(1)}% connect rate`} delta={change(cur.connected, prev.connected)} />
            <KpiCard icon={PhoneMissed} tone="red" label="Unanswered" value={cur.unanswered.toLocaleString()} sub={`${pct(cur.unanswered, cur.total).toFixed(1)}%`} delta={change(cur.unanswered, prev.unanswered)} invert />
            <KpiCard icon={Clock} tone="blue" label="Total Talk Time" value={fmtTalk(cur.talkSec)}
              sub={`Avg. ${cur.connected > 0 ? `${Math.floor(cur.talkSec / cur.connected / 60)}m ${Math.round((cur.talkSec / cur.connected) % 60)}s` : "0m"} per call`} delta={change(cur.talkSec, prev.talkSec)} />
            <KpiCard icon={CalendarCheck} tone="purple" label="Meetings Booked" value={cur.meetings.toLocaleString()} sub={`${pct(cur.meetings, cur.total).toFixed(1)}% of total calls`} delta={change(cur.meetings, prev.meetings)} />
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-4 mb-4">
            <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-slate-900">Calling Activity Trend</h3>
                  <p className="text-[12.5px] text-slate-500 mt-0.5">Total calls, connected calls and meetings booked over time.</p>
                </div>
                <div className="flex items-center gap-4 flex-wrap">
                  <ChartLegend items={SERIES.map((s) => ({ label: s.name, color: s.color }))} />
                  <Dropdown value={grain} options={["Daily", "Weekly"]} onChange={setGrain} className="w-[108px]" />
                </div>
              </div>
              <div className="mt-4">
                <LineChart height={250} labels={trend.labels} showDots={trend.rows.length <= 45}
                  series={SERIES.map((s) => ({ name: s.name, color: s.color, area: true, values: trend.rows.map((r) => r[s.key]) }))} />
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0 @container">
              <h3 className="text-[16px] font-bold text-slate-900">Call Outcomes</h3>
              <div className="mt-4 flex flex-col @min-[420px]:flex-row items-center gap-6 @min-[420px]:gap-8">
                <Donut size={190} thickness={26} center={cur.total.toLocaleString()} sub="Total Calls"
                  segments={Object.keys(OUTCOME_COLORS).map((k) => ({ value: data.outcomes[k] || 0, color: OUTCOME_COLORS[k] }))} />
                <ul className="flex-1 w-full space-y-3.5 min-w-0">
                  {Object.keys(OUTCOME_COLORS).map((k) => (
                    <li key={k} className="flex items-center gap-3 text-[13.5px]">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: OUTCOME_COLORS[k] }} />
                      <span className="flex-1 text-slate-700 truncate">{k}</span>
                      <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">{data.outcomes[k] || 0} <span className="font-normal text-slate-500">({pct(data.outcomes[k] || 0, cur.total).toFixed(1)}%)</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>

          <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5">
            <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.9fr)_minmax(280px,1fr)] gap-5">
              <div className="min-w-0">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-bold text-slate-900">Reasons for No Connection</h3>
                    <p className="text-[12.5px] text-slate-500 mt-0.5">Classification of calls where the prospect did not proceed. (Total: {reasonsTotal} call{reasonsTotal === 1 ? "" : "s"})</p>
                  </div>
                  <Dropdown value={reasonView} options={["All Reasons", "Top 3 Reasons", "Top 5 Reasons"]} onChange={setReasonView} className="w-[150px]" />
                </div>
                {reasonsTotal === 0 ? (
                  <p className="py-16 text-center text-[13px] text-slate-500">No Not Interested reasons logged in this period. Pick a reason when you mark a call Not Interested and it shows up here.</p>
                ) : (
                  <ReasonBars rows={reasons.map((r) => ({ label: r.reason, value: r.count, share: pct(r.count, reasonsTotal) }))} />
                )}
              </div>
              <div className="rounded-2xl bg-[#FFF6F0] border border-[#FDE4D3] p-5">
                <h3 className="text-[16px] font-bold text-[#C94C1E] flex items-center gap-2"><Lightbulb size={20} className="text-amber-500" />Key Insights</h3>
                <ol className="mt-4 space-y-4">
                  {insights.map((t, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-full bg-white border border-[#FDE4D3] text-[12.5px] font-bold text-[#C94C1E] grid place-items-center shrink-0">{i + 1}</span>
                      <p className="text-[13.5px] text-slate-700 leading-relaxed">{t}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>
          {data.truncated && <p className="mt-3 text-[11.5px] text-slate-400">Showing the most recent 2,000 calls in this period.</p>}
        </div>
      ) : null}
    </div>
  );
}

const KPI_TONE: Record<string, string> = {
  orange: "bg-orange-50 text-[#E8622C]", green: "bg-emerald-50 text-emerald-600", red: "bg-rose-50 text-rose-500",
  blue: "bg-blue-50 text-blue-600", purple: "bg-violet-50 text-violet-600",
};

function KpiCard({ icon: Icon, tone, label, value, sub, delta, invert }: {
  icon: LucideIcon; tone: keyof typeof KPI_TONE; label: string; value: string; sub?: string; delta: number | null; invert?: boolean;
}) {
  const good = delta === null ? true : invert ? delta <= 0 : delta >= 0;
  const Arrow = delta !== null && delta < 0 ? ArrowDown : ArrowUp;
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 flex items-start gap-3.5 min-w-0">
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", KPI_TONE[tone])}><Icon size={22} /></span>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-slate-700">{label}</p>
        <p className="text-[24px] leading-tight font-bold text-slate-900 tracking-tight truncate">{value}</p>
        {sub && <p className="text-[12px] text-slate-500 leading-snug">{sub}</p>}
        {delta === null ? (
          <p className="text-[12px] text-slate-400 mt-0.5">No data for the previous period</p>
        ) : (
          <p className={cx("text-[12px] font-semibold mt-0.5 inline-flex items-center gap-1", good ? "text-emerald-600" : "text-rose-600")}>
            <Arrow size={12} strokeWidth={2.5} />{Math.abs(delta)}% <span className="font-normal">from last period</span>
          </p>
        )}
      </div>
    </div>
  );
}

function wrapLabel(label: string, max = 16): string[] {
  const words = label.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max && line) { lines.push(line); line = w; } else line = `${line} ${w}`.trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

function ReasonBars({ rows }: { rows: Array<{ label: string; value: number; share: number }> }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => { const w = Math.round(e[0]?.contentRect.width || 0); if (w > 0) setW(Math.max(300, w)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 280, L = 36, R = 8, T = 40, B = 44;
  const maxV = Math.max(1, ...rows.map((r) => r.value));
  const top = Math.ceil((maxV * 1.15) / 5) * 5 || 5;
  const band = (W - L - R) / Math.max(1, rows.length);
  const bw = Math.min(110, band * 0.66);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const ticks = 5;
  return (
    <div ref={box} className="w-full mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full h-auto">
        {Array.from({ length: ticks + 1 }).map((_, i) => {
          const v = (top * i) / ticks;
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#EEF2F7" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#94A3B8">{Math.round(v)}</text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const cx0 = L + band * i + band / 2;
          const lines = wrapLabel(r.label, band < 90 ? 11 : 18);
          return (
            <g key={r.label}>
              <rect x={cx0 - bw / 2} y={y(r.value)} width={bw} height={Math.max(0, y(0) - y(r.value))} rx="4" fill="#F7C6A8" />
              <text x={cx0} y={y(r.value) - 20} textAnchor="middle" fontSize="14" fontWeight="700" fill="#0F172A">{r.value}</text>
              <text x={cx0} y={y(r.value) - 6} textAnchor="middle" fontSize="11" fill="#64748B">{r.share.toFixed(1)}%</text>
              {lines.map((ln, j) => <text key={j} x={cx0} y={H - B + 18 + j * 14} textAnchor="middle" fontSize="11.5" fill="#475569">{ln}</text>)}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function buildInsights(data: Payload | null): string[] {
  if (!data) return [];
  const out: string[] = [];
  const cur = data.current;
  const total = data.reasons.reduce((a, r) => a + r.count, 0);
  const sorted = [...data.reasons].filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  if (sorted[0]) {
    out.push(`${pct(sorted[0].count, total).toFixed(1)}% of Not Interested calls (${sorted[0].count} call${sorted[0].count === 1 ? "" : "s"}) gave "${sorted[0].reason}" as the reason.`);
  }
  if (sorted.length >= 3) {
    const share = pct(sorted[1].count + sorted[2].count, total);
    out.push(`"${sorted[1].reason}" and "${sorted[2].reason}" together account for ${share.toFixed(1)}% of objections.`);
  }

  const byHour = new Map<string, { calls: number; connected: number }>();
  const byDay = new Map<string, { calls: number; connected: number }>();
  for (const c of data.calls) {
    const t = Date.parse(c.at || "");
    if (!Number.isFinite(t)) continue;
    const d = new Date(t);
    const h = d.getHours();
    const slot = h < 12 ? "mornings (before noon)" : h < 15 ? "early afternoons (12-3 PM)" : h < 18 ? "late afternoons (3-6 PM)" : "evenings (after 6 PM)";
    const day = d.toLocaleDateString("en-US", { weekday: "long" });
    const conn = c.answered || /connected|meeting|not interested|call back/i.test(c.outcome);
    for (const [map, key] of [[byHour, slot], [byDay, day]] as Array<[Map<string, { calls: number; connected: number }>, string]>) {
      const row = map.get(key) || { calls: 0, connected: 0 };
      row.calls += 1;
      if (conn) row.connected += 1;
      map.set(key, row);
    }
  }
  const best = (m: Map<string, { calls: number; connected: number }>) =>
    Array.from(m.entries()).filter(([, v]) => v.calls >= 5).sort((a, b) => pct(b[1].connected, b[1].calls) - pct(a[1].connected, a[1].calls))[0];
  const slot = best(byHour);
  const overall = pct(cur.connected, cur.total);
  if (slot && pct(slot[1].connected, slot[1].calls) > overall) {
    out.push(`You connect best in ${slot[0]}: ${pct(slot[1].connected, slot[1].calls).toFixed(0)}% versus ${overall.toFixed(0)}% overall. Block that time for your queue.`);
  }
  const day = best(byDay);
  if (out.length < 3 && day && pct(day[1].connected, day[1].calls) > overall) {
    out.push(`${day[0]}s give you the highest connect rate (${pct(day[1].connected, day[1].calls).toFixed(0)}%).`);
  }
  if (out.length < 3 && cur.connected > 0) {
    out.push(`${pct(cur.meetings, cur.connected).toFixed(1)}% of connected calls turned into a booked meeting (${cur.meetings} of ${cur.connected}).`);
  }
  if (out.length < 3 && cur.total > 0) {
    out.push(`${pct(cur.unanswered, cur.total).toFixed(1)}% of calls went unanswered. Try leaving a voicemail and following up by email the same day.`);
  }
  if (out.length < 3) out.push("Consider refining your value proposition and targeting to address the top objections.");
  return out.slice(0, 3);
}
