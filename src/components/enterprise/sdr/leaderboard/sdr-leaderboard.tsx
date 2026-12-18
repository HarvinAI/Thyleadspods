"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Crown, Download, Info, PartyPopper, Target, Trophy, Zap } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, DemoNote, SelectPill, cx } from "@/components/enterprise/head/kit";
import { DEMO_TOP_CAMPAIGNS, DEMO_TOP_INDUSTRIES } from "@/lib/enterprise/head-demo-ops";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";

type Row = {
  email: string; name: string; region: string; avatarUrl: string; happened: number; opps: number; reply: number;
  accounts: number; activity: number; trend: number; oppTrend: number;
};
type Resp = {
  me: { email: string; name: string }; from: string; to: string; teams: string[]; rows: Row[];
  recentWins: Array<{ company: string; contact: string; date: string; status: string }>; myHappened: number;
  topCampaigns: Array<{ name: string; positive: number }>; topIndustries: Array<{ name: string; meetings: number }>;
};

const METRICS = [
  { key: "happened", label: "Meetings held" },
  { key: "opps", label: "Opportunities" },
  { key: "reply", label: "Reply rate" },
] as const;
type MetricKey = (typeof METRICS)[number]["key"];
type SortKey = "happened" | "opps" | "reply" | "accounts" | "activity" | "trend";

const PERIODS = ["This month", "Last month", "This quarter", "This year"];
const VERSUS: Record<string, string> = { "This month": "from last month", "Last month": "from the month before", "This quarter": "from last quarter", "This year": "from last year" };
const PER_PAGE = 5;

function windowFor(period: string): { from: string; to: string } {
  const now = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const y = now.getFullYear(), m = now.getMonth();
  if (period === "Last month") return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  if (period === "This quarter") return { from: iso(new Date(y, Math.floor(m / 3) * 3, 1)), to: iso(new Date(y, Math.floor(m / 3) * 3 + 3, 0)) };
  if (period === "This year") return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) };
  return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
}

function rangeLabel(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00`), b = new Date(`${to}T00:00:00`);
  const sameYear = a.getFullYear() === b.getFullYear();
  const fa = a.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
  const fb = b.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${fa} – ${fb}`;
}

function relDay(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - d.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return `${diff} days ago`;
  if (diff < 0) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const fmt = (k: MetricKey | SortKey, v: number) => (k === "reply" ? `${v.toFixed(1)}%` : String(v));

const PODIUM: Record<number, { card: string; text: string; lift: string; w: string; ring: string }> = {
  1: { card: "from-[#F7CB5C] via-[#E7A93A] to-[#C98A1A] border-amber-200/70 shadow-[0_20px_60px_-15px_rgba(245,180,60,0.55)]", text: "text-white", lift: "", w: "w-[200px] @min-[1250px]:w-[230px]", ring: "ring-4 ring-white/40" },
  2: { card: "from-[#46536E] to-[#283246] border-slate-400/40", text: "text-slate-100", lift: "mt-12", w: "w-[180px] @min-[1250px]:w-[210px]", ring: "ring-2 ring-white/20" },
  3: { card: "from-[#7A4A3A] to-[#4A2A20] border-orange-300/30", text: "text-orange-50", lift: "mt-12", w: "w-[180px] @min-[1250px]:w-[210px]", ring: "ring-2 ring-white/20" },
};

function PersonAvatar({ row, size }: { row: Row; size: number }) {
  if (row.avatarUrl) {
    return <img src={row.avatarUrl} alt={row.name} width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  }
  return <Avatar name={row.name} size={size} />;
}

function PodiumCard({ row, place, metric, label, versus, isMe }: { row?: Row; place: number; metric: MetricKey; label: string; versus: string; isMe: boolean }) {
  const cfg = PODIUM[place];
  if (!row) return <div className={cx(cfg.w, cfg.lift)} />;
  const trend = metric === "opps" ? row.oppTrend : row.trend;
  const up = trend >= 0;
  return (
    <div className={cx("relative rounded-2xl border bg-gradient-to-b px-4 pt-4 pb-5 text-center", cfg.card, cfg.w, cfg.lift)}>
      {place === 1 && <Crown size={32} className="absolute -top-9 left-1/2 -translate-x-1/2 text-amber-300 fill-amber-300 drop-shadow" />}
      {isMe && <span className="absolute top-3 right-3 px-1.5 py-0.5 rounded-md bg-white/20 text-[10.5px] font-bold text-white">You</span>}
      <p className={cx("text-[30px] font-bold leading-none", cfg.text)}>
        <span className="opacity-50 font-light">❨</span> {place} <span className="opacity-50 font-light">❩</span>
      </p>
      <div className="flex justify-center mt-3"><span className={cx("rounded-full", cfg.ring)}><PersonAvatar row={row} size={place === 1 ? 62 : 52} /></span></div>
      <p className={cx("mt-3 text-[14.5px] font-semibold truncate", cfg.text)}>{row.name}</p>
      <p className={cx("text-[30px] font-bold leading-tight tabular-nums", cfg.text)}>{fmt(metric, row[metric])}</p>
      <p className={cx("text-[12.5px] opacity-85", cfg.text)}>{label}</p>
      {metric !== "reply" && (
        <p className="mt-2 text-[12px] font-semibold inline-flex items-center gap-1 flex-wrap justify-center">
          <span className={cx("inline-flex items-center gap-0.5", up ? "text-emerald-300" : "text-rose-300", place === 1 && (up ? "text-emerald-900" : "text-rose-900"))}>
            {up ? <ArrowUp size={12} strokeWidth={2.6} /> : <ArrowDown size={12} strokeWidth={2.6} />}{Math.abs(trend)}%
          </span>
          <span className={cx("font-normal opacity-85", cfg.text)}>{versus}</span>
        </p>
      )}
    </div>
  );
}

export default function SdrLeaderboard() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const demo = isDemoCompanyUser(user);
  const [period, setPeriod] = useState("This month");
  const [periodOpen, setPeriodOpen] = useState(false);
  const [team, setTeam] = useState("All teams");
  const [metric, setMetric] = useState<MetricKey>("happened");
  const [metricOpen, setMetricOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "happened", dir: -1 });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [winsAll, setWinsAll] = useState(false);

  const win = windowFor(period);

  const load = useCallback(async () => {
    if (!actor) return;
    const w = windowFor(period);
    const qs = new URLSearchParams({ actor, from: w.from, to: w.to });
    if (team !== "All teams") qs.set("team", team);
    try {
      const r = await fetch(`/api/sdr/leaderboard?${qs}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't load the leaderboard. Try again."); return; }
      setData(j as Resp); setError("");
    } catch { setError("Couldn't load the leaderboard. Try again."); }
  }, [actor, period, team]);
  useEffect(() => { void load(); }, [load]);

  const meEmail = data?.me.email || "";
  const metricLabel = METRICS.find((m) => m.key === metric)!.label;

  const byMetric = useMemo(() => [...(data?.rows || [])].sort((a, b) => b[metric] - a[metric] || b.activity - a.activity || a.name.localeCompare(b.name)), [data, metric]);
  const ranked = useMemo(() => {
    const base = [...(data?.rows || [])].sort((a, b) => b.happened - a.happened || b.activity - a.activity || a.name.localeCompare(b.name));
    const rankOf = new Map(base.map((r, i) => [r.email, i + 1]));
    const sorted = [...base].sort((a, b) => (a[sort.key] - b[sort.key]) * sort.dir || (rankOf.get(a.email)! - rankOf.get(b.email)!));
    return sorted.map((r) => ({ ...r, rank: rankOf.get(r.email)! }));
  }, [data, sort]);

  const top = byMetric.slice(0, 3);
  const pages = Math.max(1, Math.ceil(ranked.length / PER_PAGE));
  const pageRows = ranked.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const myRank = ranked.find((r) => r.email === meEmail)?.rank;

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === -1 ? 1 : -1 } : { key, dir: -1 }));
    setPage(1);
  }

  function exportCsv() {
    const head = ["Rank", "SDR", "Email", "Meetings held", "Opportunities created", "Reply rate", "Accounts touched", "Activity score", "Trend"];
    const body = ranked.map((r) => [r.rank, r.name, r.email, r.happened, r.opps, `${r.reply}%`, r.accounts, r.activity, `${r.trend}%`]);
    const csv = [head, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `sdr-leaderboard-${win.from}-to-${win.to}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const rankStyle = (rank: number) => rank === 1 ? "bg-amber-100 text-amber-700 border-amber-200" : rank === 2 ? "bg-slate-100 text-slate-600 border-slate-200" : rank === 3 ? "bg-orange-100 text-orange-700 border-orange-200" : "bg-white text-slate-600 border-transparent";

  const sortHead = (k: SortKey, children: string) => (
    <th key={k} className="px-3 py-3">
      <button type="button" onClick={() => toggleSort(k)} className={cx("inline-flex items-center gap-1 uppercase tracking-wide whitespace-nowrap hover:text-slate-800", sort.key === k && "text-slate-800")}>
        {children}
        {sort.key === k ? (sort.dir === -1 ? <ArrowDown size={12} /> : <ArrowUp size={12} />) : <ArrowUpDown size={12} className="opacity-60" />}
      </button>
    </th>
  );

  const wins = data?.recentWins || [];
  const winText = (w: Resp["recentWins"][number]) => {
    const who = w.company || w.contact || "a prospect";
    if (["opportunity", "contractSent"].includes(w.status)) return `Opportunity opened with ${who}`;
    if (w.status === "dealWon") return `Deal won with ${who}`;
    if (["signupInitiated", "signupCompleted", "firstTransactionDone"].includes(w.status)) return `Sign-up progressed with ${who}`;
    return `Meeting held with ${who}`;
  };

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-5 flex-wrap mb-5">
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-500 grid place-items-center shrink-0"><Trophy size={28} strokeWidth={1.8} /></span>
          <div className="min-w-0">
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Leaderboard</h1>
            <p className="text-[15px] text-slate-500 mt-0.5">See how your team ranks on activity, meetings and pipeline.</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-3 ml-auto">
          <div className="relative">
            <button type="button" onClick={() => setPeriodOpen((o) => !o)}
              className="inline-flex items-center gap-2.5 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-800 hover:border-slate-300">
              <CalendarDays size={16} className="text-[#8B2E3A]" />{rangeLabel(win.from, win.to)}<ChevronDown size={14} className="text-slate-400" />
            </button>
            {periodOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setPeriodOpen(false)} />
                <div className="absolute right-0 z-40 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                  {PERIODS.map((p) => {
                    const w = windowFor(p);
                    return (
                      <button key={p} type="button" onClick={() => { setPeriod(p); setPeriodOpen(false); setPage(1); }}
                        className={cx("w-full flex items-center justify-between gap-3 px-3.5 py-2 text-[13px] hover:bg-slate-50 text-left", p === period ? "font-semibold text-slate-900" : "text-slate-700")}>
                        {p}<span className="text-[11.5px] text-slate-400 font-normal">{rangeLabel(w.from, w.to)}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <p className="hidden @min-[820px]:block max-w-md text-right text-[14.5px] text-slate-500 leading-relaxed">Great SDRs create opportunities. Consistent SDRs create revenue.</p>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</div>}

      <section className="@container relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B1222] via-[#111A2E] to-[#1A1530] px-8 @min-[1060px]:px-10 py-9 mb-6">
        <div className="pointer-events-none absolute -bottom-40 left-1/2 -translate-x-1/2 w-[900px] h-[300px] rounded-[50%] border border-white/5" />
        {[[12, 20], [78, 14], [64, 40], [92, 26], [88, 70], [40, 80], [20, 66], [52, 18], [70, 85], [33, 35]].map(([x, y], i) => (
          <span key={i} className={cx("absolute rounded-full bg-white", i % 3 === 0 ? "w-1 h-1 opacity-70" : "w-0.5 h-0.5 opacity-50")} style={{ left: `${x}%`, top: `${y}%` }} />
        ))}
        <div className="relative flex items-center gap-8 flex-wrap @min-[1250px]:flex-nowrap">
          <div className="max-w-sm shrink-0">
            <h2 className="text-[32px] font-bold text-white leading-tight">Top SDRs</h2>
            <p className="text-[18px] text-slate-200 mt-1">by {metricLabel.toLowerCase()} {period.toLowerCase()}</p>
            <p className="text-[14px] text-slate-300 mt-5 leading-relaxed">Recognizing the SDRs creating the most opportunities and moving pipeline forward.</p>
            {myRank && <p className="mt-3 text-[13px] text-amber-200">You are #{myRank} of {ranked.length} on meetings held.</p>}
            <div className="relative mt-6 inline-block">
              <button type="button" onClick={() => setMetricOpen((o) => !o)}
                className="inline-flex items-center gap-3 h-11 px-5 rounded-xl border border-white/25 text-white text-[14px] font-semibold hover:bg-white/5">
                {metricLabel} <ChevronDown size={15} />
              </button>
              {metricOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMetricOpen(false)} />
                  <div className="absolute z-40 mt-2 w-60 bg-white rounded-xl shadow-xl py-1">
                    {METRICS.map((m) => (
                      <button key={m.key} type="button" onClick={() => { setMetric(m.key); setMetricOpen(false); }}
                        className={cx("block w-full text-left px-4 py-2 text-[13.5px] hover:bg-slate-50", m.key === metric ? "font-semibold text-slate-900" : "text-slate-700")}>{m.label}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="flex-1 min-w-0 flex items-start justify-center gap-4 @min-[1250px]:gap-6 pt-8">
            {!data && !error ? (
              <div className="h-[260px] grid place-items-center text-slate-400 text-[13px]">Loading…</div>
            ) : top.length === 0 ? (
              <div className="h-[220px] grid place-items-center text-slate-300 text-[14px]">No SDRs on this team yet.</div>
            ) : (
              <>
                <PodiumCard row={top[1]} place={2} metric={metric} label={metricLabel} versus={VERSUS[period]} isMe={top[1]?.email === meEmail} />
                <PodiumCard row={top[0]} place={1} metric={metric} label={metricLabel} versus={VERSUS[period]} isMe={top[0]?.email === meEmail} />
                <PodiumCard row={top[2]} place={3} metric={metric} label={metricLabel} versus={VERSUS[period]} isMe={top[2]?.email === meEmail} />
              </>
            )}
          </div>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] mb-6 min-w-0">
        <header className="flex items-center justify-between gap-3 flex-wrap px-5 pt-4 pb-3">
          <h3 className="text-[17px] font-bold text-slate-900">SDR leaderboard</h3>
          <div className="flex items-center gap-2.5 flex-wrap">
            <SelectPill value={period} options={PERIODS} onChange={(v) => { setPeriod(v); setPage(1); }} width={150} />
            <SelectPill value={team} options={["All teams", ...(data?.teams || [])]} onChange={(v) => { setTeam(v); setPage(1); }} width={160} />
            <button type="button" onClick={exportCsv} disabled={ranked.length === 0}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <Download size={15} />Export
            </button>
          </div>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[960px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-y border-slate-200 bg-slate-50/50">
                <th className="px-5 py-3">Rank</th>
                <th className="px-3 py-3">SDR</th>
                {sortHead("happened", "Meetings held")}
                {sortHead("opps", "Opportunities created")}
                {sortHead("reply", "Reply rate")}
                {sortHead("accounts", "Accounts touched")}
                <th className="px-3 py-3">
                  <span className="inline-flex items-center gap-1 group relative">
                    <button type="button" onClick={() => toggleSort("activity")} className={cx("inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800", sort.key === "activity" && "text-slate-800")}>
                      Activity score{sort.key === "activity" ? (sort.dir === -1 ? <ArrowDown size={12} /> : <ArrowUp size={12} />) : null}
                    </button>
                    <Info size={13} className="text-slate-400" />
                    <span className="pointer-events-none absolute left-0 top-6 z-20 hidden group-hover:block w-64 rounded-lg bg-slate-900 px-3 py-2 text-[11.5px] normal-case tracking-normal font-normal text-white shadow-lg">
                      Relative to the team leader: 45% meetings held, 25% opportunities, 15% accounts touched, 15% reply rate.
                    </span>
                  </span>
                </th>
                {sortHead("trend", "Trend")}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!data && !error && Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}><td colSpan={8} className="px-5 py-4"><div className="h-7 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
              ))}
              {data && ranked.length === 0 && <tr><td colSpan={8} className="px-5 py-10 text-center text-slate-400">No SDRs in this team.</td></tr>}
              {pageRows.map((r) => {
                const mine = r.email === meEmail;
                return (
                  <tr key={r.email} className={cx(mine ? "bg-orange-50/50" : "hover:bg-slate-50/60")}>
                    <td className="px-5 py-3.5"><span className={cx("inline-grid place-items-center min-w-10 h-7 px-2 rounded-md border text-[12.5px] font-bold", rankStyle(r.rank))}>#{r.rank}</span></td>
                    <td className="px-3 py-3.5">
                      <span className="flex items-center gap-3 min-w-0">
                        <PersonAvatar row={r} size={36} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2 text-[14px] font-semibold text-slate-800">
                            <span className="truncate max-w-[180px]">{r.name}</span>
                            {mine && <span className="px-1.5 py-px rounded border border-slate-300 bg-white text-[10px] font-semibold text-slate-600">You</span>}
                          </span>
                          <span className="block text-[12px] text-slate-500 truncate max-w-[220px]">{r.email}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3.5 font-semibold text-slate-900 tabular-nums">{r.happened}</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.opps}</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.reply.toFixed(1)}%</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.accounts}</td>
                    <td className="px-3 py-3.5">
                      <div className="w-40">
                        <p className="text-[13px] font-semibold text-slate-800 tabular-nums">{r.activity}</p>
                        <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${r.activity}%` }} /></div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <span className={cx("inline-flex items-center gap-1 font-semibold", r.trend >= 0 ? "text-emerald-600" : "text-rose-600")}>
                        {r.trend >= 0 ? <ArrowUp size={13} strokeWidth={2.6} /> : <ArrowDown size={13} strokeWidth={2.6} />}{Math.abs(r.trend)}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-4">
          <span className="text-[13px] text-slate-500">
            {ranked.length === 0 ? "No SDRs" : `Showing ${(page - 1) * PER_PAGE + 1}-${Math.min(page * PER_PAGE, ranked.length)} of ${ranked.length} SDRs`}
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="w-9 h-9 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={15} /></button>
            {Array.from({ length: pages }, (_, i) => i + 1).slice(Math.max(0, Math.min(page - 3, pages - 5)), Math.max(0, Math.min(page - 3, pages - 5)) + 5).map((n) => (
              <button key={n} type="button" onClick={() => setPage(n)}
                className={cx("w-9 h-9 rounded-lg text-[13px] font-semibold", n === page ? "border border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "text-slate-600 hover:bg-slate-50")}>{n}</button>
            ))}
            <button type="button" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} className="w-9 h-9 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={15} /></button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <header className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2"><PartyPopper size={19} className="text-amber-500" />Recent wins</h3>
            {wins.length > 3
              ? <button type="button" onClick={() => setWinsAll((v) => !v)} className="text-[13px] font-semibold text-blue-600 hover:text-blue-700">{winsAll ? "Show less" : "View all"}</button>
              : <Link href="/meetings" className="text-[13px] font-semibold text-blue-600 hover:text-blue-700">View all</Link>}
          </header>
          {wins.length === 0 ? (
            <p className="text-[13px] text-slate-500 py-3">No meetings held {period.toLowerCase()} yet. Your next one will appear here.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(winsAll ? wins : wins.slice(0, 3)).map((w, i) => (
                <li key={`${w.company}-${w.date}-${i}`} className="flex items-center gap-3 py-2 text-[13.5px]">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-slate-700">{winText(w)}</span>
                  <span className="text-[12.5px] text-slate-400 whitespace-nowrap">{relDay(w.date)}</span>
                </li>
              ))}
              {(data?.myHappened || 0) > 0 && (
                <li className="flex items-center gap-3 py-2 text-[13.5px]">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-slate-700">{data!.myHappened} meeting{data!.myHappened === 1 ? "" : "s"} {period.toLowerCase()}</span>
                  <span className="text-[12.5px] text-slate-400 whitespace-nowrap">Well done</span>
                </li>
              )}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2 mb-3"><Target size={19} className="text-rose-500" />Top campaigns</h3>
          {!demo && (!data || data.topCampaigns.length === 0) && (
            <p className="text-[13px] text-slate-500 py-3">No campaign replies recorded {period.toLowerCase()} yet. Your best campaigns will appear here once replies come in.</p>
          )}
          <ol className="space-y-3">
            {(data && data.topCampaigns.length > 0
              ? data.topCampaigns.map((c) => ({ name: c.name, value: `${c.positive} positive repl${c.positive === 1 ? "y" : "ies"}` }))
              : demo ? DEMO_TOP_CAMPAIGNS.map((c) => ({ name: c.name, value: `${c.meetings} meetings` })) : []
            ).map((c, i) => (
              <li key={c.name} className="flex items-center gap-4 text-[13.5px]">
                <span className="w-6 h-6 rounded-full bg-slate-100 grid place-items-center text-[12px] font-semibold text-slate-600 shrink-0">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate text-slate-700">{c.name}</span>
                <span className="text-slate-500 whitespace-nowrap">{c.value}</span>
              </li>
            ))}
          </ol>
          {demo && data && data.topCampaigns.length === 0 && <DemoNote>Sample data. No campaign replies recorded yet.</DemoNote>}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2 mb-3"><Zap size={19} className="text-amber-500 fill-amber-500" />Top industries by meetings</h3>
          {!demo && (!data || data.topIndustries.length === 0) && (
            <p className="text-[13px] text-slate-500 py-3">No industries tagged on {period.toLowerCase()}&apos;s meetings yet.</p>
          )}
          <ol className="space-y-3">
            {(data && data.topIndustries.length > 0 ? data.topIndustries : demo ? DEMO_TOP_INDUSTRIES : []).map((c, i) => (
              <li key={c.name} className="flex items-center gap-4 text-[13.5px]">
                <span className="w-6 h-6 rounded-full bg-slate-100 grid place-items-center text-[12px] font-semibold text-slate-600 shrink-0">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate text-slate-700">{c.name}</span>
                <span className="text-slate-800 font-semibold tabular-nums">{c.meetings}</span>
              </li>
            ))}
          </ol>
          {demo && data && data.topIndustries.length === 0 && <DemoNote>Sample data. No industries tagged on this period&apos;s meetings yet.</DemoNote>}
        </section>
      </div>
    </div>
  );
}
