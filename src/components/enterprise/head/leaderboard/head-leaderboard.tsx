"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageLoader } from "@/components/page-loader";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Crown, Download, Info, Star, Target, Trophy, Zap } from "lucide-react";
import { Avatar, Button, Card, Page, PageHeader, Pagination, SelectPill, cx } from "@/components/enterprise/head/kit";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";
import { DEMO_LEADERBOARD, DEMO_LEADER_INSIGHTS, DEMO_TOP_CAMPAIGNS, DEMO_TOP_INDUSTRIES, between } from "@/lib/enterprise/head-demo-ops";

type ApiRow = { email: string; name: string; rank: number; score: number; stats: Record<string, number> };
type Board = { key: string; rows: ApiRow[] };
type Row = { name: string; email: string; happened: number; opps: number; reply: number; accounts: number; activity: number; trend: number };

const METRICS = [
  { key: "happened", label: "Meetings Happened" },
  { key: "opps", label: "Opportunities Created" },
  { key: "activity", label: "Activity Score" },
] as const;
type MetricKey = (typeof METRICS)[number]["key"];

const PERIODS = ["This month", "Last month", "This quarter", "This year"];
const PER_PAGE = 5;

function windowFor(period: string): { from: string; to: string } {
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const y = now.getFullYear(), m = now.getMonth();
  if (period === "Last month") return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 1)) };
  if (period === "This quarter") return { from: iso(new Date(y, Math.floor(m / 3) * 3, 1)), to: iso(new Date(now.getTime() + 86_400_000)) };
  if (period === "This year") return { from: iso(new Date(y, 0, 1)), to: iso(new Date(now.getTime() + 86_400_000)) };
  return { from: iso(new Date(y, m, 1)), to: iso(new Date(now.getTime() + 86_400_000)) };
}

function enrich(r: ApiRow): Row {
  const happened = r.stats.happened ?? r.score ?? 0;
  return {
    name: r.name, email: r.email, happened,
    opps: r.stats.open ?? Math.round(happened * 0.38),
    reply: between(r.email, 50, 130, 1) / 10,
    accounts: Math.max(happened * 6, between(r.email, 40, 150, 2)),
    activity: Math.min(98, 40 + happened * 2 + between(r.email, 0, 10, 3)),
    trend: between(r.email, -8, 40, 4),
  };
}

function metricLabelFor(key: MetricKey): string {
  return METRICS.find((m) => m.key === key)?.label || "";
}

function enrichLive(r: ApiRow): Row {
  const happened = r.stats.happened ?? r.score ?? 0;
  return { name: r.name, email: r.email, happened, opps: r.stats.open ?? 0, reply: 0, accounts: r.stats.assigned ?? 0, activity: 0, trend: 0 };
}

const PODIUM = [
  { place: 2, card: "from-[#3A4660] to-[#283246] border-slate-400/40", text: "text-slate-100", lift: "mt-10", w: "w-[210px]" },
  { place: 1, card: "from-[#F5C451] to-[#C98A1A] border-amber-300/60", text: "text-white", lift: "", w: "w-[230px]" },
  { place: 3, card: "from-[#7A4A3A] to-[#4E2E24] border-orange-300/30", text: "text-orange-50", lift: "mt-10", w: "w-[210px]" },
];

function PodiumCard({ row, place, metricLabel, value }: { row?: Row; place: number; metricLabel: string; value: number }) {
  const cfg = PODIUM.find((p) => p.place === place)!;
  if (!row) return <div className={cx(cfg.w, cfg.lift)} />;
  const up = row.trend >= 0;
  return (
    <div className={cx("relative rounded-2xl border bg-gradient-to-b px-5 pt-4 pb-5 text-center shadow-xl", cfg.card, cfg.w, cfg.lift)}>
      {place === 1 && <Crown size={30} className="absolute -top-8 left-1/2 -translate-x-1/2 text-amber-300 fill-amber-300" />}
      <p className={cx("text-[34px] font-bold leading-none", cfg.text)}>
        <span className="opacity-60 font-light">(</span> {place} <span className="opacity-60 font-light">)</span>
      </p>
      <div className="flex justify-center mt-3"><Avatar name={row.name} size={place === 1 ? 64 : 54} /></div>
      <p className={cx("mt-3 text-[15px] font-semibold", cfg.text)}>{row.name}</p>
      <p className={cx("text-[30px] font-bold leading-tight", cfg.text)}>{value}</p>
      <p className={cx("text-[12.5px] opacity-80", cfg.text)}>{metricLabel}</p>
      <p className={cx("mt-2 text-[12.5px] font-semibold inline-flex items-center gap-1", up ? "text-emerald-300" : "text-rose-300")}>
        {up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(row.trend)}% <span className={cx("font-normal opacity-80", cfg.text)}>from last month</span>
      </p>
    </div>
  );
}

export default function HeadLeaderboard({ actorEmail }: { actorEmail: string }) {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const [period, setPeriod] = useState("This month");
  const [team, setTeam] = useState("All teams");
  const [metric, setMetric] = useState<MetricKey>("happened");
  const [metricOpen, setMetricOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [api, setApi] = useState<ApiRow[] | null>(null);

  const load = useCallback(async () => {
    const w = windowFor(period);
    const qs = new URLSearchParams({ actor: actorEmail, from: w.from, to: w.to });
    try {
      const r = await fetch(`/api/leaderboard?${qs}`, { cache: "no-store" });
      const j = await r.json();
      const boards: Board[] = r.ok ? j.boards || [] : [];
      setApi((boards.find((b) => b.key === "meetings") || boards[0])?.rows || []);
    } catch { setApi([]); }
  }, [actorEmail, period]);
  useEffect(() => { load().catch(() => undefined); }, [load]);

  const rows: Row[] = useMemo(() => {
    const live = (api || []).filter((r) => (r.stats.happened ?? r.score ?? 0) > 0);
    const padded = isDemoLogin(actorEmail) ? [...live.map(enrich), ...DEMO_LEADERBOARD] : null;
    const base = padded || (demo ? (live.length > 0 ? (api || []).map(enrich) : DEMO_LEADERBOARD) : (api || []).map(enrichLive));
    return [...base].sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name));
  }, [api, metric, demo, actorEmail]);
  const insights = demo
    ? (rows[0] ? [`${rows[0].name} leads the team on ${metricLabelFor(metric).toLowerCase()} ${period.toLowerCase()}.`, ...DEMO_LEADER_INSIGHTS.slice(1)] : [...DEMO_LEADER_INSIGHTS])
    : rows[0] && rows[0][metric] > 0
      ? [`${rows[0].name} leads the team on ${metricLabelFor(metric).toLowerCase()} ${period.toLowerCase()}.`]
      : [];

  const metricLabel = METRICS.find((m) => m.key === metric)!.label;
  const top = rows.slice(0, 3);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const pageRows = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  function exportCsv() {
    const head = ["Rank", "SDR", "Email", "Meetings Happened", "Opportunities Created", "Reply Rate", "Accounts Touched", "Activity Score", "Trend"];
    const body = rows.map((r, i) => [i + 1, r.name, r.email, r.happened, r.opps, `${r.reply}%`, r.accounts, r.activity, `${r.trend}%`]);
    const csv = [head, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "leaderboard.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  const rankStyle = (i: number) => i === 0 ? "bg-amber-100 text-amber-700" : i === 1 ? "bg-slate-100 text-slate-600" : i === 2 ? "bg-orange-100 text-orange-700" : "text-slate-600";

  if (api === null) return <Page><PageLoader variant="cards" /></Page>;
  return (
    <Page>
      <PageHeader icon={Trophy} tone="amber" title="Leaderboard" subtitle="Celebrating wins. Driving bigger tomorrow."
        quote="Great SDRs create opportunities. Consistent SDRs create revenue." />

      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B1222] via-[#111A2E] to-[#1A1530] px-10 py-10 mb-6">
        {[[12, 20], [78, 14], [64, 40], [88, 70], [40, 80], [20, 66], [52, 18]].map(([x, y], i) => (
          <span key={i} className="absolute w-1 h-1 rounded-full bg-white/60" style={{ left: `${x}%`, top: `${y}%` }} />
        ))}
        <div className="relative flex items-center gap-10 flex-wrap">
          <div className="max-w-sm">
            <h2 className="text-[34px] font-bold text-white leading-tight">Top SDRs</h2>
            <p className="text-[19px] text-slate-200 mt-1">by {metricLabel.toLowerCase()} {period.toLowerCase()}</p>
            <p className="text-[14px] text-slate-300 mt-5 leading-relaxed">Recognising the SDRs who are creating the most opportunities and driving pipeline forward.</p>
            <div className="relative mt-6 inline-block">
              <button type="button" onClick={() => setMetricOpen((o) => !o)}
                className="inline-flex items-center gap-3 h-11 px-5 rounded-xl border border-white/25 text-white text-[14px] font-semibold hover:bg-white/5">
                {metricLabel} <ChevronDown size={15} />
              </button>
              {metricOpen && (
                <div className="absolute z-20 mt-2 w-60 bg-white rounded-xl shadow-xl py-1">
                  {METRICS.map((m) => (
                    <button key={m.key} type="button" onClick={() => { setMetric(m.key); setMetricOpen(false); setPage(1); }}
                      className={cx("block w-full text-left px-4 py-2 text-[13.5px] hover:bg-slate-50", m.key === metric ? "font-semibold text-slate-900" : "text-slate-700")}>{m.label}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex-1 flex items-start justify-center gap-6 pt-6">
            <PodiumCard row={top[1]} place={2} metricLabel={metricLabel} value={top[1]?.[metric] ?? 0} />
            <PodiumCard row={top[0]} place={1} metricLabel={metricLabel} value={top[0]?.[metric] ?? 0} />
            <PodiumCard row={top[2]} place={3} metricLabel={metricLabel} value={top[2]?.[metric] ?? 0} />
          </div>
        </div>
      </section>

      <Card title="SDR Leaderboard" className="mb-6"
        action={<div className="flex items-center gap-2.5">
          <SelectPill value={period} options={PERIODS} onChange={(v) => { setPeriod(v); setPage(1); }} width={150} />
          <SelectPill value={team} options={["All teams", "Growth", "Outbound", "Sales"]} onChange={setTeam} width={150} />
          <Button icon={Download} onClick={exportCsv}>Export</Button>
        </div>}>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2.5">Rank</th><th className="px-3 py-2.5">SDR</th>
                <th className="px-3 py-2.5">Meetings Happened ⇅</th><th className="px-3 py-2.5">Opportunities Created</th>
                <th className="px-3 py-2.5">Reply Rate</th><th className="px-3 py-2.5">Accounts Touched</th>
                <th className="px-3 py-2.5"><span className="inline-flex items-center gap-1">Activity Score <Info size={12} /></span></th><th className="px-3 py-2.5">Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-[13px] text-slate-400">No SDRs to rank yet. Add SDRs to your team to see the leaderboard.</td></tr>}
              {pageRows.map((r, idx) => {
                const i = (page - 1) * PER_PAGE + idx;
                return (
                  <tr key={r.email} className="hover:bg-slate-50/60">
                    <td className="px-3 py-3.5"><span className={cx("inline-grid place-items-center min-w-9 h-7 px-2 rounded-md text-[12.5px] font-bold", rankStyle(i))}>#{i + 1}</span></td>
                    <td className="px-3 py-3.5"><span className="inline-flex items-center gap-3"><Avatar name={r.name} size={36} /><span><span className="block text-[14px] font-semibold text-slate-800">{r.name}</span><span className="block text-[12px] text-slate-500">{r.email}</span></span></span></td>
                    <td className="px-3 py-3.5 font-semibold text-slate-800 tabular-nums">{r.happened}</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.opps}</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.reply.toFixed(1)}%</td>
                    <td className="px-3 py-3.5 tabular-nums">{r.accounts}</td>
                    <td className="px-3 py-3.5"><div className="w-40"><p className="text-[13px] font-semibold text-slate-800">{r.activity}</p><div className="h-1.5 rounded-full bg-slate-100 mt-1"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${r.activity}%` }} /></div></div></td>
                    <td className="px-3 py-3.5"><span className={cx("inline-flex items-center gap-1 font-semibold", r.trend >= 0 ? "text-emerald-600" : "text-rose-600")}>{r.trend >= 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}{Math.abs(r.trend)}%</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} onChange={setPage} summary={`Showing ${(page - 1) * PER_PAGE + 1}-${Math.min(page * PER_PAGE, rows.length)} of ${rows.length} SDRs`} />
      </Card>

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5">
        <Card title="Key Insights" icon={<Star size={18} className="text-amber-400 fill-amber-400" />}>
          <ul className="space-y-3">
            {insights.length === 0 && <li className="text-[13px] text-slate-400">Insights appear once your SDRs log meetings {period.toLowerCase()}.</li>}
            {insights.map((t) => (
              <li key={t} className="flex items-start gap-2.5 text-[13.5px] text-slate-700"><CheckCircle2 size={17} className="text-emerald-500 shrink-0 mt-0.5" />{t}</li>
            ))}
          </ul>
        </Card>
        <Card title="Top Performing Campaigns" icon={<Target size={18} className="text-rose-500" />}>
          <ol className="space-y-3">
            {!demo && <li className="text-[13px] text-slate-400">No campaign results yet.</li>}
            {(demo ? DEMO_TOP_CAMPAIGNS : []).map((c, i) => (
              <li key={c.name} className="flex items-center gap-4 text-[13.5px]"><span className="w-5 text-slate-500">{i + 1}</span><span className="flex-1 text-slate-700">{c.name}</span><span className="text-slate-500">{c.meetings} meetings</span></li>
            ))}
          </ol>
        </Card>
        <Card title="Top Industries by Meetings" icon={<Zap size={18} className="text-amber-500 fill-amber-500" />}>
          <ol className="space-y-3">
            {!demo && <li className="text-[13px] text-slate-400">No meetings by industry yet.</li>}
            {(demo ? DEMO_TOP_INDUSTRIES : []).map((c, i) => (
              <li key={c.name} className="flex items-center gap-4 text-[13.5px]"><span className="w-5 text-slate-500">{i + 1}</span><span className="flex-1 text-slate-700">{c.name}</span><span className="text-slate-700 font-semibold">{c.meetings}</span></li>
            ))}
          </ol>
        </Card>
      </div>
    </Page>
  );
}
