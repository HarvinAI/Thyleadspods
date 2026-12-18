"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle, BarChart3, CalendarDays, Check, ChevronDown, ChevronRight, CircleCheck, Clock, Coins, Filter, Info, Pencil,
  Percent, Phone, Sparkles, Tag, Target, Trophy, TrendingUp, Users, Zap,
} from "lucide-react";
import { BarChart, ChartLegend, Delta, cx } from "@/components/enterprise/head/kit";
import { STAGE_TEXT, aeSend, inr, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import CoachingPlans from "@/components/enterprise/coaching/coaching-plans";
import { useSearchParams } from "next/navigation";

type Perf = {
  range: { year: number; q: number; start: number; end: number };
  quota: number;
  quotaFromTargets?: boolean;
  sources: string[];
  kpis: { attainment: number; revenue: number; revenueDelta: number; openPipeline: number; openCount: number; coverage: number; winRate: number; winRateDelta: number; avgDeal: number; avgDealDelta: number };
  stages: Array<{ stage: string; label: string; count: number; amount: number }>;
  forecast: { closedWon: number; commit: number; bestCase: number; gap: number };
  trend: Array<{ label: string; revenue: number; winRate: number; future: boolean }>;
  efficiency: { cycle: number; cycleDelta: number; velocity: number; velocityDelta: number };
  health: { stalled: number; slipped: number; risk: number; quiet: number };
  activity: { meetingsHeld: number; meetingsDelta: number; created: number; createdDelta: number; meetingToOpp: number; meetingToOppDelta: number; oppToWon: number; oppToWonDelta: number };
};

function Pick({ label, value, options, onChange, icon }: { label?: string; value: string; options: Array<{ k: string; t: string }>; onChange: (k: string) => void; icon?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.k === value)?.t || options[0]?.t || "";
  return (
    <div className="relative">
      {label && <span className="block text-[11.5px] font-semibold text-slate-500 mb-1">{label}</span>}
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center justify-between gap-3 h-10 min-w-[120px] px-3.5 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 hover:border-slate-300 whitespace-nowrap">
        <span className="inline-flex items-center gap-2">{icon}{shown}</span><ChevronDown size={14} className="text-slate-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 min-w-full bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
            {options.map((o) => (
              <button key={o.k} type="button" onClick={() => { onChange(o.k); setOpen(false); }} className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                {o.t}{o.k === value && <Check size={14} className="text-[#8B2E3A]" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({ icon, tone, label, value, children }: { icon: ReactNode; tone: string; label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 min-w-0">
      <div className="flex items-center gap-2.5">
        <span className={cx("w-9 h-9 rounded-xl grid place-items-center shrink-0", tone)}>{icon}</span>
        <span className="text-[13px] font-semibold text-slate-700 leading-tight">{label}</span>
      </div>
      <div className="mt-2.5 text-[26px] font-bold text-slate-900 tracking-tight leading-none">{value}</div>
      <div className="mt-2 text-[12.5px] text-slate-500">{children}</div>
    </div>
  );
}

function Panel({ title, right, children, className }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0", className)}>
      <header className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2">{title}</h3>
        {right}
      </header>
      {children}
    </section>
  );
}

const STAGE_COLORS = ["#A23B4A", "#B65463", "#CC7F8B", "#DDA3AC", "#EDCBD0", "#D6DBE3"];

function QuotaEditor({ quota, onSave }: { quota: number; onSave: (n: number) => Promise<boolean> }) {
  const [edit, setEdit] = useState<string | null>(null);
  if (edit === null) {
    return (
      <button type="button" onClick={() => setEdit(quota ? String(quota) : "")} className="inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-slate-800">
        {quota ? <>Quota {inr(quota)}</> : <span className="font-semibold text-[#8B2E3A]">Set quota</span>}<Pencil size={11} />
      </button>
    );
  }
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (await onSave(Number(edit.replace(/[^\d.]/g, "")) || 0)) setEdit(null); }} className="flex items-center gap-1.5">
      <span className="text-[12px] text-slate-500">₹</span>
      <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} inputMode="numeric" placeholder="10000000" className="w-28 h-7 px-2 rounded-lg border border-slate-200 text-[12.5px]" />
      <button type="submit" className="h-7 px-2 rounded-lg bg-[#8B2E3A] text-white text-[12px] font-semibold">Save</button>
      <button type="button" onClick={() => setEdit(null)} className="h-7 px-1.5 text-[12px] text-slate-500">Cancel</button>
    </form>
  );
}

export default function AePerformance() {
  const actor = useAeActor();
  const coachingId = useSearchParams()?.get("coaching") || undefined;
  const [now] = useState(() => new Date());
  const curQ = Math.floor(now.getMonth() / 3) + 1;
  const [period, setPeriod] = useState(`${now.getFullYear()}-${curQ}`);
  const [stage, setStage] = useState("");
  const [source, setSource] = useState("");
  const [accountType, setAccountType] = useState("");
  const [year, q] = period.split("-").map(Number);
  const qs = new URLSearchParams({ year: String(year), q: String(q), ...(stage ? { stage } : {}), ...(source ? { source } : {}), ...(accountType ? { accountType } : {}) }).toString();
  const { data, error, loading, setData } = useAeData<Perf>(`/api/ae/performance?${qs}`);
  const [msg, setMsg] = useState("");

  const periods = useMemo(() => {
    const out: Array<{ k: string; t: string }> = [];
    for (const y of [now.getFullYear(), now.getFullYear() - 1]) for (let i = 4; i >= 1; i--) {
      if (y === now.getFullYear() && i > curQ) continue;
      out.push({ k: `${y}-${i}`, t: `Q${i} ${y}` });
    }
    return out;
  }, [now, curQ]);

  async function saveQuota(n: number): Promise<boolean> {
    const r = await aeSend<{ quota: number }>("/api/ae/performance", "PATCH", actor, { quota: n });
    if (!r.ok) { setMsg(r.error); return false; }
    setData((d) => (d ? { ...d, quota: r.data.quota, kpis: { ...d.kpis, attainment: r.data.quota ? Math.round((d.kpis.revenue / r.data.quota) * 100) : 0, coverage: r.data.quota ? Math.round((d.kpis.openPipeline / Math.max(1, Math.max(0, r.data.quota - d.kpis.revenue) || r.data.quota)) * 10) / 10 : 0 }, forecast: { ...d.forecast, gap: Math.max(0, r.data.quota - d.kpis.revenue) } } : d));
    setMsg("");
    return true;
  }

  const range = data ? `${new Date(data.range.start).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} – ${new Date(data.range.end - 1).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : "";
  const k = data?.kpis;
  const totalPipe = data ? data.stages.filter((s) => s.stage !== "closed_won").reduce((a, s) => a + s.amount, 0) : 0;
  const totalCount = data ? data.stages.filter((s) => s.stage !== "closed_won").reduce((a, s) => a + s.count, 0) : 0;
  const maxStage = data ? Math.max(1, ...data.stages.map((s) => s.count)) : 1;
  const f = data?.forecast;
  const fMax = f ? Math.max(1, f.closedWon, f.commit, f.bestCase, f.gap) : 1;
  const insights = data ? [
    data.health.slipped > 0 && { tone: "bg-rose-50 border-rose-100", icon: <AlertCircle size={18} className="text-rose-500" />, title: `${data.health.slipped} opportunit${data.health.slipped === 1 ? "y has" : "ies have"} slipped`, body: "These deals are past their expected close date. Review and update them.", href: "/ae/opportunities?filter=slipped" },
    data.quota > 0 && k && k.coverage < 3 && { tone: "bg-amber-50 border-amber-100", icon: <BarChart3 size={18} className="text-amber-500" />, title: "Pipeline coverage is below target", body: `Current coverage is ${k.coverage}x. Aim for 3x to stay on track.`, href: "/ae/opportunities?filter=open" },
    !data.quota && { tone: "bg-amber-50 border-amber-100", icon: <Target size={18} className="text-amber-500" />, title: "Set your quarterly quota", body: "Set a quota to track attainment, coverage and the forecast gap.", href: "" },
    data.health.quiet > 0 && { tone: "bg-blue-50 border-blue-100", icon: <CircleCheck size={18} className="text-blue-500" />, title: `${data.health.quiet} deal${data.health.quiet === 1 ? " needs" : "s need"} follow-up`, body: "No activity in the last 14 days.", href: "/ae/opportunities?filter=quiet" },
  ].filter(Boolean) as Array<{ tone: string; icon: ReactNode; title: string; body: string; href: string }> : [];
  const maxRate = data ? Math.max(50, Math.ceil((Math.max(...data.trend.map((t) => t.winRate)) * 1.2) / 10) * 10) : 50;

  return (
    <div className="px-8 pt-4 pb-10 @container">
      <div className="flex items-end justify-between gap-4 flex-wrap mb-5">
        <div>
          <h1 className="text-[30px] font-bold text-slate-900 tracking-tight leading-tight">Analytics</h1>
          <p className="text-[14.5px] text-slate-500 mt-1">Track your performance, pipeline and key sales metrics.</p>
        </div>
        <div className="flex items-end gap-2.5 flex-wrap">
          <Pick value={period} options={periods} onChange={setPeriod} />
          <span className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 whitespace-nowrap"><CalendarDays size={15} className="text-slate-500" />{range || "—"}</span>
          <Pick label="Stage" value={stage} options={[{ k: "", t: "All" }, ...Object.entries(STAGE_TEXT).map(([kk, t]) => ({ k: kk, t }))]} onChange={setStage} />
          <Pick label="Source" value={source} options={[{ k: "", t: "All" }, ...(data?.sources || []).map((s) => ({ k: s, t: s }))]} onChange={setSource} />
          <Pick label="Account type" value={accountType} options={[{ k: "", t: "All" }, { k: "new", t: "New logo" }, { k: "existing", t: "Existing account" }]} onChange={setAccountType} />
        </div>
      </div>

      {msg && <p className="mb-3 text-[13px] text-rose-600">{msg}</p>}
      {loading && !data ? <p className="py-20 text-center text-[13px] text-slate-400">Loading analytics…</p>
        : error && !data ? <p className="py-20 text-center text-[13px] text-rose-600">{error}</p>
        : data && k && f ? (
          <>
            <div className="grid grid-cols-2 @min-[760px]:grid-cols-3 @min-[1180px]:grid-cols-6 gap-4 mb-5">
              <KpiCard icon={<Target size={18} />} tone="bg-orange-50 text-orange-500" label="Quota attainment" value={data.quota ? `${k.attainment}%` : "—"}>
                <div className="flex items-center justify-between gap-2"><span>{data.quota ? `${inr(k.revenue)} / ${inr(data.quota)}` : "No quota set"}</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#A23B4A]" style={{ width: `${Math.min(100, k.attainment)}%` }} /></div>
                <div className="mt-1.5">{data.quotaFromTargets ? <span className="text-[12.5px] text-slate-500">Set by your sales head from monthly targets</span> : <QuotaEditor quota={data.quota} onSave={saveQuota} />}</div>
              </KpiCard>
              <KpiCard icon={<Trophy size={18} />} tone="bg-amber-50 text-amber-600" label="Closed won revenue" value={inr(k.revenue)}><Delta value={k.revenueDelta} suffix="%" plain="vs. last quarter" /></KpiCard>
              <KpiCard icon={<Coins size={18} />} tone="bg-rose-50 text-rose-500" label="Open pipeline" value={inr(k.openPipeline)}>{k.openCount} opportunit{k.openCount === 1 ? "y" : "ies"}</KpiCard>
              <KpiCard icon={<BarChart3 size={18} />} tone="bg-orange-50 text-orange-500" label="Pipeline coverage" value={data.quota ? `${k.coverage}x` : "—"}>Target: 3x</KpiCard>
              <KpiCard icon={<Percent size={18} />} tone="bg-orange-50 text-orange-500" label="Win rate" value={`${k.winRate}%`}><Delta value={k.winRateDelta} suffix="%" plain="vs. last quarter" /></KpiCard>
              <KpiCard icon={<Tag size={18} />} tone="bg-orange-50 text-orange-500" label="Avg. deal size" value={inr(k.avgDeal)}><Delta value={k.avgDealDelta} suffix="%" plain="vs. last quarter" /></KpiCard>
            </div>

            <div className="grid gap-5 @min-[1100px]:grid-cols-[1.15fr_1fr_0.95fr] mb-5">
              <Panel title={<>Pipeline by stage <span title="Open opportunities by current stage. Closed won counts deals won this quarter."><Info size={15} className="text-slate-400" /></span></>}
                right={<span className="text-[12.5px] text-slate-500">Total pipeline: {inr(totalPipe)} · {totalCount} opportunities</span>}>
                <div className="space-y-3.5">
                  {data.stages.map((s, i) => (
                    <Link key={s.stage} href={s.stage === "closed_won" ? "/ae/opportunities?filter=won" : "/ae/opportunities"} className="flex items-center gap-3 group">
                      <span className="w-[92px] shrink-0 text-[13px] text-slate-700 group-hover:text-slate-900">{s.label}</span>
                      <span className="flex-1 h-7 rounded-md bg-slate-50 overflow-hidden">
                        <span className="block h-full rounded-md" style={{ width: `${s.count ? Math.max(4, (s.count / maxStage) * 100) : 0}%`, background: s.stage === "closed_won" ? STAGE_COLORS[5] : STAGE_COLORS[i] || STAGE_COLORS[4] }} />
                      </span>
                      <span className="w-6 text-right text-[13px] font-semibold text-slate-800 tabular-nums">{s.count}</span>
                      <span className="w-14 text-right text-[13px] text-slate-700 tabular-nums">{s.amount ? inr(s.amount) : "—"}</span>
                    </Link>
                  ))}
                </div>
              </Panel>

              <Panel title={<>Forecast vs. quota <span title="Closed won: deals won this quarter. Commit: Proposal and Negotiation. Best case: Evaluation and Solutioning. Remaining gap: quota minus closed won."><Info size={15} className="text-slate-400" /></span></>}
                right={<span className="text-[12.5px] text-slate-500">Quota: {data.quota ? inr(data.quota) : "Not set"}</span>}>
                <div className="h-[220px] flex items-end justify-around gap-3 border-b border-slate-200 px-2">
                  {[
                    { label: "Closed won", sub: "", v: f.closedWon, cls: "bg-[#A23B4A]" },
                    { label: "Commit", sub: "(High probability)", v: f.commit, cls: "bg-[#CC7F8B]" },
                    { label: "Best case", sub: "(Upside)", v: f.bestCase, cls: "bg-[#F8D3BE]" },
                    { label: "Remaining gap", sub: "", v: f.gap, cls: "bg-slate-200 border-2 border-dashed border-slate-400" },
                  ].map((b) => (
                    <div key={b.label} className="flex-1 flex flex-col items-center justify-end h-full max-w-[90px]">
                      <span className="text-[13px] font-bold text-slate-900 mb-1.5">{inr(b.v)}</span>
                      <span className={cx("w-full rounded-t-md", b.cls)} style={{ height: `${Math.max(2, (b.v / fMax) * 165)}px` }} />
                    </div>
                  ))}
                </div>
                <div className="flex justify-around gap-3 px-2 pt-2">
                  {[["Closed won", ""], ["Commit", "(High probability)"], ["Best case", "(Upside)"], ["Remaining gap", ""]].map(([a, b]) => (
                    <div key={a} className="flex-1 max-w-[90px] text-center"><p className="text-[12.5px] text-slate-700">{a}</p>{b && <p className="text-[11px] text-slate-500">{b}</p>}</div>
                  ))}
                </div>
              </Panel>

              <Panel title={<><Sparkles size={17} className="text-[#A23B4A]" /> AI insights</>}>
                {insights.length === 0 ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-100 text-[13px] text-emerald-800">Your pipeline is healthy. No slipped deals and all opportunities have recent activity.</div>
                ) : (
                  <ul className="space-y-3">
                    {insights.map((it) => {
                      const body = (
                        <>
                          <span className="w-9 h-9 rounded-full bg-white grid place-items-center shrink-0">{it.icon}</span>
                          <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-slate-900">{it.title}</span><span className="block text-[12.5px] text-slate-600 mt-0.5">{it.body}</span></span>
                          <ChevronRight size={16} className="text-slate-400 shrink-0 mt-2" />
                        </>
                      );
                      return (
                        <li key={it.title}>
                          {it.href ? <Link href={it.href} className={cx("flex items-start gap-3 p-3.5 rounded-xl border hover:brightness-[0.98]", it.tone)}>{body}</Link>
                            : <div className={cx("flex items-start gap-3 p-3.5 rounded-xl border", it.tone)}>{body}</div>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>

            <div className="grid gap-5 @min-[1100px]:grid-cols-[1.15fr_0.9fr_0.95fr_1fr]">
              <Panel title="Closed won and win rate trend">
                <ChartLegend items={[{ label: "Closed won revenue (₹L)", color: "#A23B4A" }, { label: "Win rate (%)", color: "var(--color-slate-800)" }]} />
                <div className="mt-3">
                  <BarChart labels={data.trend.map((t) => t.label)} series={[{ name: "Revenue", color: "#A23B4A", values: data.trend.map((t) => Math.round((t.revenue / 1e5) * 10) / 10) }]}
                    unit="" height={210} line={{ color: "var(--color-slate-800)", values: data.trend.map((t) => t.winRate), max: maxRate, unit: "%" }} />
                </div>
              </Panel>

              <Panel title="Sales efficiency">
                <div className="space-y-3">
                  <div className="p-4 rounded-xl border border-slate-100 flex items-start gap-3">
                    <span className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center shrink-0"><Clock size={18} /></span>
                    <div><p className="text-[13px] text-slate-600">Average sales cycle</p><p className="text-[22px] font-bold text-slate-900">{data.efficiency.cycle ? `${data.efficiency.cycle} days` : "—"}</p>
                      {data.efficiency.cycle > 0 && <Delta value={data.efficiency.cycleDelta} suffix="%" plain="vs. last quarter" invert />}</div>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-100 flex items-start gap-3">
                    <span className="w-10 h-10 rounded-full bg-orange-50 text-orange-500 grid place-items-center shrink-0"><Zap size={18} /></span>
                    <div><p className="text-[13px] text-slate-600">Pipeline velocity</p><p className="text-[22px] font-bold text-slate-900">{data.efficiency.velocity ? `${inr(data.efficiency.velocity)} / day` : "—"}</p>
                      {data.efficiency.velocity > 0 && <Delta value={data.efficiency.velocityDelta} suffix="%" plain="vs. last quarter" />}</div>
                  </div>
                  {!data.efficiency.cycle && <p className="text-[12px] text-slate-400">Sales cycle and velocity appear once you win deals this quarter.</p>}
                </div>
              </Panel>

              <Panel title="Pipeline health">
                <div className="space-y-3">
                  {[
                    { n: data.health.stalled, t: "Stalled deals", s: "No activity in 30+ days", tone: "bg-rose-50 text-rose-600", href: "/ae/opportunities?filter=stalled" },
                    { n: data.health.slipped, t: "Slipped close dates", s: "Past expected close date", tone: "bg-rose-50 text-rose-600", href: "/ae/opportunities?filter=slipped" },
                    { n: data.health.risk, t: "Deals at risk", s: "Low engagement or no champion", tone: "bg-emerald-50 text-emerald-600", href: "/ae/opportunities?filter=risk" },
                  ].map((h) => (
                    <Link key={h.t} href={h.href} className="p-3.5 rounded-xl border border-slate-100 flex items-center gap-3 hover:bg-slate-50">
                      <span className={cx("w-10 h-10 rounded-full grid place-items-center text-[16px] font-bold shrink-0", h.tone)}>{h.n}</span>
                      <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-semibold text-slate-900">{h.t}</span><span className="block text-[12px] text-slate-500">{h.s}</span></span>
                      <ChevronRight size={16} className="text-slate-400" />
                    </Link>
                  ))}
                </div>
              </Panel>

              <Panel title="Activity and conversion" right={<span className="text-[12.5px] text-slate-500">This quarter</span>}>
                <ul className="space-y-2.5">
                  {[
                    { icon: <Phone size={16} />, t: "Meetings held", v: String(data.activity.meetingsHeld), d: data.activity.meetingsDelta, suf: "%" },
                    { icon: <Users size={16} />, t: "Opportunities created", v: String(data.activity.created), d: data.activity.createdDelta, suf: "%" },
                    { icon: <Filter size={16} />, t: "Meeting to opportunity", v: `${data.activity.meetingToOpp}%`, d: data.activity.meetingToOppDelta, suf: "%" },
                    { icon: <TrendingUp size={16} />, t: "Opportunity to closed won", v: `${data.activity.oppToWon}%`, d: data.activity.oppToWonDelta, suf: "%" },
                  ].map((r) => (
                    <li key={r.t} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100">
                      <span className="text-slate-500">{r.icon}</span>
                      <span className="flex-1 text-[13.5px] text-slate-700">{r.t}</span>
                      <span className="text-[14px] font-bold text-slate-900 tabular-nums">{r.v}</span>
                      <span className="w-14 text-right"><Delta value={r.d} suffix={r.suf} /></span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </>
        ) : null}
      <CoachingPlans mode="member" title="My coaching" className="mt-5" openPlanId={coachingId} />
    </div>
  );
}
