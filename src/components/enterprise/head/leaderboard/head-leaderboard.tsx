"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Download } from "lucide-react";
import { Avatar, Pagination, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";
import { DEMO_LEADERBOARD, DEMO_LEADER_INSIGHTS, DEMO_TOP_CAMPAIGNS, DEMO_TOP_INDUSTRIES, between } from "@/lib/enterprise/head-demo-ops";

type ApiRow = { email: string; name: string; rank: number; score: number; stats: Record<string, number> };
type Board = { key: string; rows: ApiRow[] };
type Row = { name: string; email: string; happened: number; opps: number; reply: number; accounts: number; activity: number; trend: number };
type SortKey = Exclude<keyof Row, "name" | "email">;

const BOX = "bg-white border border-slate-200 rounded-lg min-w-0";

const COLUMNS: Array<{ key: SortKey; label: string; short: string; estimated?: boolean; fmt?: (v: number) => string }> = [
  { key: "happened", label: "Meetings held", short: "meetings held" },
  { key: "opps", label: "Opportunities", short: "opportunities" },
  { key: "accounts", label: "Accounts touched", short: "accounts touched" },
  { key: "reply", label: "Reply rate", short: "reply rate", estimated: true, fmt: (v) => `${v.toFixed(1)}%` },
  { key: "activity", label: "Activity score", short: "activity score", estimated: true },
  { key: "trend", label: "Change", short: "change", estimated: true },
];

const RANK_BY: SortKey[] = ["happened", "opps", "activity"];
const PERIODS = ["This month", "Last month", "This quarter", "This year"];
const PER_PAGE = 10;
const MEDAL = ["bg-amber-400", "bg-slate-400", "bg-orange-400"];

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

function enrichLive(r: ApiRow): Row {
  const happened = r.stats.happened ?? r.score ?? 0;
  return { name: r.name, email: r.email, happened, opps: r.stats.open ?? 0, reply: 0, accounts: r.stats.assigned ?? 0, activity: 0, trend: 0 };
}

function fmtNum(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(1);
}

function Section({ title, meta, action, children, className, flush }: {
  title: string; meta?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={cx(BOX, "flex flex-col", className)}>
      <header className="flex items-center justify-between gap-3 min-h-12 py-2 px-5 border-b border-slate-200 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h2>
          {meta && <span className="text-[12.5px] text-slate-500 truncate">{meta}</span>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cx("flex-1 min-h-0", !flush && "px-5 py-4")}>{children}</div>
    </section>
  );
}

function Switch<T extends string>({ options, value, onChange }: { options: Array<{ key: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex items-center h-8 p-0.5 rounded-md border border-slate-200 bg-slate-50">
      {options.map((o) => (
        <button key={o.key} type="button" onClick={() => onChange(o.key)} aria-pressed={value === o.key}
          className={cx("h-full px-3 rounded-[5px] text-[12.5px] whitespace-nowrap",
            value === o.key ? "bg-white text-slate-900 font-medium shadow-[0_0_0_1px_var(--color-slate-200)]" : "text-slate-500 hover:text-slate-900")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Change({ v }: { v: number }) {
  if (v === 0) return <span className="text-slate-400">No change</span>;
  const Icon = v > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cx("inline-flex items-center gap-0.5 font-medium tabular-nums", v > 0 ? "text-emerald-600" : "text-rose-600")}>
      <Icon size={11} strokeWidth={2.5} />{Math.abs(v)}%
    </span>
  );
}

const STEP = [
  { h: "h-[132px]", step: "bg-[linear-gradient(180deg,#E0632F_0%,#C94C1E_100%)] border-[#F08A5D]/40", num: "text-white", avatar: 56, ring: "ring-amber-300" },
  { h: "h-[96px]", step: "bg-white/[0.07] border-white/10", num: "text-white/70", avatar: 44, ring: "ring-slate-300/70" },
  { h: "h-[68px]", step: "bg-white/[0.05] border-white/10", num: "text-white/60", avatar: 44, ring: "ring-orange-300/70" },
];

function Step({ row, place, value, label }: { row?: Row; place: number; value: string; label: string }) {
  const cfg = STEP[place];
  return (
    <div className="flex-1 min-w-0 max-w-[200px] flex flex-col items-center justify-end">
      {row ? (
        <>
          <span className={cx("rounded-full ring-2 ring-offset-2 ring-offset-[#1a1310]", cfg.ring)}><Avatar name={row.name} size={cfg.avatar} /></span>
          <p className="mt-2.5 text-[13.5px] font-medium text-white truncate max-w-full px-1">{row.name}</p>
          <p className="text-[12px] text-white/55 tabular-nums">{value} {label}</p>
        </>
      ) : <p className="text-[12px] text-white/35 pb-2">Open spot</p>}
      <div className={cx("mt-3 w-full rounded-t-md border border-b-0 grid place-items-center", cfg.h, cfg.step)}>
        <span className={cx("text-[30px] font-semibold tabular-nums leading-none", cfg.num)}>{place + 1}</span>
      </div>
    </div>
  );
}

function Spotlight({ rows, metric, label, total, period, rankBy, onRankBy }: {
  rows: Row[]; metric: SortKey; label: string; total: number; period: string; rankBy: SortKey[]; onRankBy: (k: SortKey) => void;
}) {
  const [first, second, third] = rows;
  const lead = first && first[metric] > 0 ? first : undefined;
  const gap = lead && second ? lead[metric] - second[metric] : 0;
  const active = rows.filter((r) => r[metric] > 0).length;
  const avg = rows.length ? total / rows.length : 0;
  const v = (r?: Row) => (r ? fmtNum(r[metric]) : "");
  const stats = [
    { k: metric === "activity" ? "Team average" : "Team total", v: metric === "activity" ? fmtNum(Math.round(avg)) : fmtNum(total) },
    { k: "SDRs ranked", v: String(rows.length) },
    { k: "With results", v: String(active) },
    ...(metric === "activity" ? [] : [{ k: "Average per SDR", v: fmtNum(Math.round(avg * 10) / 10) }]),
  ];
  return (
    <section className="theme-static relative overflow-hidden rounded-xl border border-[#3a2418] bg-[linear-gradient(135deg,#1f140f_0%,#15161b_55%,#121419_100%)]">
      <div aria-hidden className="pointer-events-none absolute -top-40 right-[12%] w-[520px] h-[420px] rounded-full bg-[radial-gradient(closest-side,rgba(224,99,47,0.28),transparent)]" />
      <div className="relative grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-8 px-8 pt-7">
        <div className="min-w-0 pb-7 flex flex-col">
          <p className="text-[13px] text-[#F3A27C]">Top performer, {period.toLowerCase()}</p>
          {lead ? (
            <>
              <h2 className="mt-2 text-[28px] leading-tight font-semibold text-white tracking-tight truncate">{lead.name}</h2>
              <p className="mt-4 flex items-baseline gap-2.5">
                <span className="text-[56px] leading-none font-semibold text-white tabular-nums tracking-tight">{fmtNum(lead[metric])}</span>
                <span className="text-[14px] text-white/60">{label}</span>
              </p>
              <p className="mt-3 text-[13px] text-white/60">
                {second ? (gap > 0 ? `${fmtNum(gap)} ahead of ${second.name}` : `Tied with ${second.name}`) : "The only SDR with results so far"}
              </p>
            </>
          ) : (
            <>
              <h2 className="mt-2 text-[24px] leading-tight font-semibold text-white tracking-tight">No one on the board yet</h2>
              <p className="mt-2 text-[13px] text-white/60 max-w-sm">The top three appear here as soon as your SDRs start holding meetings.</p>
            </>
          )}
          {rankBy.length > 1 && (
            <div className="mt-auto pt-6 flex items-center gap-2.5 flex-wrap">
              <span className="text-[12.5px] text-white/50">Rank by</span>
              <div className="inline-flex items-center h-8 p-0.5 rounded-md bg-white/[0.06] border border-white/10">
                {rankBy.map((k) => (
                  <button key={k} type="button" onClick={() => onRankBy(k)} aria-pressed={metric === k}
                    className={cx("h-full px-3 rounded-[5px] text-[12.5px] whitespace-nowrap", metric === k ? "bg-white text-slate-900 font-medium" : "text-white/65 hover:text-white")}>
                    {COLUMNS.find((c) => c.key === k)!.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-end justify-center gap-3 @min-[1100px]:gap-4 min-w-0">
          <Step row={second} place={1} value={v(second)} label={label} />
          <Step row={lead} place={0} value={v(lead)} label={label} />
          <Step row={third} place={2} value={v(third)} label={label} />
        </div>
      </div>
      <dl className="relative grid grid-cols-2 @min-[900px]:grid-cols-4 border-t border-white/10 bg-black/20">
        {stats.map((st) => (
          <div key={st.k} className="px-8 py-3.5 flex items-baseline justify-between gap-3 @min-[900px]:block">
            <dt className="text-[12px] text-white/50">{st.k}</dt>
            <dd className="text-[17px] font-semibold text-white tabular-nums @min-[900px]:mt-0.5">{st.v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RankList({ items, unit, empty }: { items: Array<{ name: string; meetings: number }>; unit: string; empty: string }) {
  if (items.length === 0) return <p className="px-5 py-6 text-[13px] text-slate-400">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((c, i) => (
        <li key={c.name} className="flex items-center gap-3 px-5 h-11 text-[13px]">
          <span className="w-4 text-slate-400 tabular-nums">{i + 1}</span>
          <span className="flex-1 min-w-0 truncate text-slate-800">{c.name}</span>
          <span className="w-24 text-right text-slate-900 tabular-nums">{c.meetings} <span className="text-slate-500">{unit}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="h-[330px] rounded-xl skln" />
      <div className={cx(BOX, "h-[460px] skln")} />
    </div>
  );
}

export default function HeadLeaderboard({ actorEmail }: { actorEmail: string }) {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const estimates = demo || isDemoLogin(actorEmail);
  const [period, setPeriod] = useState("This month");
  const [sort, setSort] = useState<SortKey>("happened");
  const [asc, setAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [api, setApi] = useState<ApiRow[] | null>(null);

  useEffect(() => {
    let alive = true;
    const w = windowFor(period);
    const qs = new URLSearchParams({ actor: actorEmail, from: w.from, to: w.to });
    fetch(`/api/leaderboard?${qs}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        const boards: Board[] = r.ok ? j.boards || [] : [];
        if (alive) setApi((boards.find((b) => b.key === "meetings") || boards[0])?.rows || []);
      })
      .catch(() => { if (alive) setApi([]); });
    return () => { alive = false; };
  }, [actorEmail, period]);

  const columns = COLUMNS.filter((c) => estimates || !c.estimated);
  const rankBy = RANK_BY.filter((k) => columns.some((c) => c.key === k));
  const metric: SortKey = rankBy.includes(sort) ? sort : "happened";
  const metricCol = COLUMNS.find((c) => c.key === metric)!;
  const sortCol = COLUMNS.find((c) => c.key === sort)!;

  const live = (api || []).filter((r) => (r.stats.happened ?? r.score ?? 0) > 0);
  const padded = isDemoLogin(actorEmail) ? [...live.map(enrich), ...DEMO_LEADERBOARD] : null;
  const base = padded || (demo ? (live.length > 0 ? (api || []).map(enrich) : DEMO_LEADERBOARD) : (api || []).map(enrichLive));
  const ranked = [...base].sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name));
  const placeOf = new Map(ranked.map((r, i) => [r.email, i]));
  const rows = sort === metric && !asc
    ? ranked
    : [...ranked].sort((a, b) => (asc ? a[sort] - b[sort] : b[sort] - a[sort]) || a.name.localeCompare(b.name));

  const total = ranked.reduce((s, r) => s + r[metric], 0);
  const leaderValue = ranked[0]?.[metric] || 0;
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const pageRows = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const periodLower = period.toLowerCase();

  const highlights = demo
    ? (ranked[0] ? [`${ranked[0].name} leads the team on ${metricCol.short} ${periodLower}.`, ...DEMO_LEADER_INSIGHTS.slice(1)] : [...DEMO_LEADER_INSIGHTS])
    : ranked[0] && ranked[0][metric] > 0
      ? [`${ranked[0].name} leads the team on ${metricCol.short} ${periodLower}.`]
      : [];

  function sortBy(key: SortKey) {
    setPage(1);
    if (key === sort) { setAsc((a) => !a); return; }
    setSort(key);
    setAsc(false);
  }

  function exportCsv() {
    const head = ["Rank", "SDR", "Email", ...columns.map((c) => c.label)];
    const body = ranked.map((r, i) => [i + 1, r.name, r.email, ...columns.map((c) => c.key === "reply" || c.key === "trend" ? `${r[c.key]}%` : r[c.key])]);
    const csv = [head, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "leaderboard.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap pb-2">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-tight font-semibold text-slate-900 tracking-tight">Leaderboard</h1>
            <p className="text-[13px] text-slate-500 mt-1">SDRs ranked by {metricCol.short}, {periodLower}</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Switch options={PERIODS.map((p) => ({ key: p, label: p }))} value={period} onChange={(p) => { setPeriod(p); setApi(null); setPage(1); }} />
            <button type="button" onClick={exportCsv} disabled={ranked.length === 0}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none">
              <Download size={13} />Export
            </button>
            <HeadCorner />
          </div>
        </div>

        {api === null ? <Skeleton /> : (
          <>
            <Spotlight rows={ranked} metric={metric} label={metricCol.short} total={total} period={period} rankBy={rankBy}
              onRankBy={(k) => { setSort(k); setAsc(false); setPage(1); }} />

            <Section title="Rankings" meta={`${ranked.length} ${ranked.length === 1 ? "SDR" : "SDRs"}`} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                      <th className="pl-5 pr-2 font-medium w-14">Rank</th>
                      <th className="px-3 font-medium">SDR</th>
                      {columns.map((c) => {
                        const on = sort === c.key;
                        const Icon = asc ? ChevronUp : ChevronDown;
                        return (
                          <th key={c.key} className={cx("px-3 font-medium text-right whitespace-nowrap", c.key === metric && "w-[200px]")}>
                            <button type="button" onClick={() => sortBy(c.key)}
                              className={cx("inline-flex items-center gap-1 hover:text-slate-900", on ? "text-slate-900" : "text-slate-500")}>
                              {c.label}
                              <Icon size={12} className={on ? "opacity-100" : "opacity-0"} />
                            </button>
                          </th>
                        );
                      })}
                      <th className="pr-5 w-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pageRows.length === 0 && (
                      <tr><td colSpan={columns.length + 3} className="px-5 py-12 text-center">
                        <p className="text-[13.5px] text-slate-700">No SDRs to rank {periodLower}</p>
                        <p className="text-[12.5px] text-slate-500 mt-1">Rankings appear once SDRs on your team hold meetings.</p>
                      </td></tr>
                    )}
                    {pageRows.map((r) => {
                      const place = placeOf.get(r.email) ?? 0;
                      return (
                        <tr key={r.email} className="h-[52px] hover:bg-slate-50">
                          <td className="pl-5 pr-2">
                            <span className="inline-flex items-center gap-2 tabular-nums text-slate-700">
                              <span className={cx("w-1.5 h-1.5 rounded-full", place < 3 && ranked[place][metric] > 0 ? MEDAL[place] : "bg-transparent")} />
                              {place + 1}
                            </span>
                          </td>
                          <td className="px-3">
                            <span className="inline-flex items-center gap-2.5 min-w-0">
                              <Avatar name={r.name} size={28} />
                              <span className="min-w-0">
                                <span className="block text-[13px] font-medium text-slate-900 truncate">{r.name}</span>
                                <span className="block text-[11.5px] text-slate-500 truncate">{r.email}</span>
                              </span>
                            </span>
                          </td>
                          {columns.map((c) => {
                            const v = r[c.key];
                            if (c.key === "trend") return <td key={c.key} className="px-3 text-right"><Change v={v} /></td>;
                            if (c.key === metric) {
                              return (
                                <td key={c.key} className="px-3">
                                  <span className="flex items-center justify-end gap-3">
                                    <span className="w-24 h-1 rounded-full bg-slate-100 overflow-hidden">
                                      <span className="block h-full rounded-full bg-[var(--primary)]" style={{ width: `${leaderValue > 0 ? (v / leaderValue) * 100 : 0}%` }} />
                                    </span>
                                    <span className="w-10 text-right font-semibold text-slate-900 tabular-nums">{c.fmt ? c.fmt(v) : fmtNum(v)}</span>
                                  </span>
                                </td>
                              );
                            }
                            return <td key={c.key} className="px-3 text-right text-slate-700 tabular-nums">{c.fmt ? c.fmt(v) : fmtNum(v)}</td>;
                          })}
                          <td className="pr-5" />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {pages > 1 && (
                <div className="px-5 pb-4 border-t border-slate-200">
                  <Pagination page={page} pages={pages} onChange={setPage}
                    summary={`${(page - 1) * PER_PAGE + 1}–${Math.min(page * PER_PAGE, rows.length)} of ${rows.length} SDRs, sorted by ${sortCol.short}`} />
                </div>
              )}
            </Section>

            <div className="grid grid-cols-1 @min-[1100px]:grid-cols-3 gap-4 items-start">
              <Section title="Highlights" flush>
                {highlights.length === 0
                  ? <p className="px-5 py-6 text-[13px] text-slate-400">Highlights appear once your SDRs hold meetings {periodLower}.</p>
                  : (
                    <ul className="divide-y divide-slate-100">
                      {highlights.map((t) => <li key={t} className="px-5 py-3 text-[13px] leading-relaxed text-slate-700">{t}</li>)}
                    </ul>
                  )}
              </Section>
              <Section title="Top campaigns" meta="by meetings" flush>
                <RankList items={demo ? DEMO_TOP_CAMPAIGNS : []} unit="mtgs" empty="No campaign results yet." />
              </Section>
              <Section title="Top industries" meta="by meetings" flush>
                <RankList items={demo ? DEMO_TOP_INDUSTRIES : []} unit="mtgs" empty="No meetings by industry yet." />
              </Section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
