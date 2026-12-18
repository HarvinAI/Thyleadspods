"use client";

import Link from "next/link";
import { PageLoader } from "@/components/page-loader";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, BarChart3, BookOpen, Check, ChevronRight, Database, Download, Info, Lightbulb, Loader2, MessageSquare, PlayCircle, Target, TrendingDown, TrendingUp, UserPlus, Users, UserCircle, Settings2, X, GraduationCap } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { OneOnOnesCard } from "@/components/enterprise/head/team/one-on-ones";
import {
  Card, ChartLegend, Donut, ExportButton, HealthBadge, Kpi, KpiRow, LineChart, Page, PageHeader, PersonCell,
  SearchBox, SelectPill, Table, Td, TONE, ViewLink, cx, pctTone, type Tone,
} from "@/components/enterprise/head/kit";
import { COACHING_PRIORITIES, TEAM_INSIGHTS, TEAM_KPI, TEAM_TREND, TEAM_WEEKS } from "@/lib/enterprise/head-demo-team";
import { useTeam, tenureLabel, type TeamSdr } from "@/components/enterprise/head/team/use-team";
import CoachingPlans from "@/components/enterprise/coaching/coaching-plans";

type ColKey = "territory" | "tenure" | "goal" | "activity" | "connect" | "meetings" | "accepted" | "pipeline" | "health";
const COLS: Array<{ key: ColKey; label: string }> = [
  { key: "territory", label: "Territory" }, { key: "tenure", label: "Tenure" }, { key: "goal", label: "Goal %" },
  { key: "activity", label: "Activity %" }, { key: "connect", label: "Connect %" }, { key: "meetings", label: "Meetings" },
  { key: "accepted", label: "Accepted %" }, { key: "pipeline", label: "Pipeline (₹L)" }, { key: "health", label: "Health" },
];

function tenureBucket(m: number): string {
  return m < 3 ? "0–3 months" : m < 6 ? "3–6 months" : m < 12 ? "6–12 months" : "12+ months";
}

function exportCsv(rows: TeamSdr[], name = "team.csv") {
  const head = ["SDR", "Email", "Territory", "Tenure (months)", "Goal %", "Activity %", "Connect %", "Meetings", "Accepted %", "Pipeline (₹L)", "Health"];
  const body = rows.map((r) => [r.name, r.email, r.territory, r.tenureMonths, r.goalPct, r.activityPct, r.connectPct, r.meetings, r.acceptedPct, r.pipelineL, r.health]);
  const csv = [head, ...body].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

const INSIGHT_ICON: Record<string, { icon: typeof TrendingDown; tone: Tone }> = {
  down: { icon: TrendingDown, tone: "red" }, up: { icon: TrendingUp, tone: "green" }, idea: { icon: Lightbulb, tone: "amber" }, team: { icon: Users, tone: "purple" },
};

function EmptyNote({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-8 px-4 text-center">
      <p className="text-[13.5px] font-semibold text-slate-700">{title}</p>
      <p className="text-[12.5px] text-slate-500 mt-1">{text}</p>
    </div>
  );
}

function liveInsights(sdrs: TeamSdr[]): Array<{ kind: string; title: string; body: string }> {
  const out: Array<{ kind: string; title: string; body: string }> = [];
  const withTarget = sdrs.filter((s) => s.target > 0);
  const atRisk = sdrs.filter((s) => s.health === "At Risk");
  if (atRisk.length) out.push({ kind: "down", title: `${atRisk.length} SDR${atRisk.length === 1 ? " is" : "s are"} at risk`, body: atRisk.slice(0, 3).map((s) => s.name).join(", ") + " are below 70% of their monthly goal." });
  const top = [...withTarget].sort((a, b) => b.goalPct - a.goalPct)[0];
  if (top && top.goalPct > 0) out.push({ kind: "up", title: `${top.name.split(" ")[0]} leads the team`, body: `${top.goalPct}% of monthly goal with ${top.meetings} meeting${top.meetings === 1 ? "" : "s"} booked.` });
  const noTarget = sdrs.filter((s) => !s.target);
  if (noTarget.length) out.push({ kind: "idea", title: `${noTarget.length} SDR${noTarget.length === 1 ? " has" : "s have"} no monthly target`, body: "Set targets in Team settings to track goal attainment." });
  return out;
}

export default function TeamPage() {
  const router = useRouter();
  const { user } = useAuth();
  const actor = user?.email || "";
  const { sdrs, loading: teamLoading, demo } = useTeam();
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachPreset, setCoachPreset] = useState("");
  const [oneOpen, setOneOpen] = useState(false);
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgText, setMsgText] = useState("");
  const [msgBusy, setMsgBusy] = useState(false);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [territory, setTerritory] = useState("All Territories");
  const [tenure, setTenure] = useState("All Tenures");
  const [health, setHealth] = useState("All Health");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  const [hiddenFor, setHiddenFor] = useState("");
  const [customize, setCustomize] = useState(false);
  const colsKey = `head.team.cols.${actor || "me"}`;
  if (actor && hiddenFor !== actor) {
    setHiddenFor(actor);
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(colsKey) : null;
      if (raw) setHidden(new Set((JSON.parse(raw) as ColKey[]).filter((k) => COLS.some((c) => c.key === k))));
    } catch {}
  }
  const toggleCol = (k: ColKey) => setHidden((h) => {
    const n = new Set(h);
    if (n.has(k)) n.delete(k); else n.add(k);
    try { window.localStorage.setItem(colsKey, JSON.stringify(Array.from(n))); } catch {}
    return n;
  });
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 3500);
    return () => clearTimeout(t);
  }, [flash]);

  const total = sdrs.length;
  const healthy = sdrs.filter((s) => s.health === "Healthy").length;
  const watch = sdrs.filter((s) => s.health === "Watch").length;
  const atRisk = sdrs.filter((s) => s.health === "At Risk").length;
  const goalAvg = total ? Math.round(sdrs.reduce((a, s) => a + s.goalPct, 0) / total) : demo ? TEAM_KPI.goalPct : 0;
  const pipelineCr = sdrs.reduce((a, s) => a + s.pipelineL, 0) / 100;
  const insights = demo ? TEAM_INSIGHTS.map((it) => ({ kind: it.kind as string, title: it.title as string, body: it.body as string })) : liveInsights(sdrs);

  const rows = useMemo(() => sdrs.filter((s) => {
    if (q && !`${s.name} ${s.email} ${s.territory}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (territory !== "All Territories" && s.territory !== territory) return false;
    if (tenure !== "All Tenures" && tenureBucket(s.tenureMonths) !== tenure) return false;
    if (health !== "All Health" && s.health !== health) return false;
    return true;
  }), [sdrs, q, territory, tenure, health]);

  const territories = ["All Territories", ...Array.from(new Set(sdrs.map((s) => s.territory)))];
  const show = (k: ColKey) => !hidden.has(k);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.email));
  const openSdr = (s: TeamSdr) => router.push(`/team/${encodeURIComponent(s.email)}`);
  const picked = sdrs.filter((s) => selected.has(s.email));
  const clearSel = () => setSelected(new Set());
  const coachFor = (email: string) => { setCoachPreset(email); setCoachOpen(true); };
  async function sendMessage() {
    if (!msgText.trim() || !picked.length) return;
    setMsgBusy(true);
    const r = await fetch("/api/enterprise/team-message", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, emails: picked.map((p) => p.email), message: msgText.trim() }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setMsgBusy(false);
    if (!r?.ok) { setFlash({ ok: false, text: j.error || "Couldn't send the message. Try again." }); return; }
    setFlash({ ok: true, text: `Message sent to ${j.sent} ${j.sent === 1 ? "person" : "people"}.` });
    setMsgText(""); setMsgOpen(false);
  }
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);

  if (teamLoading) return <Page><PageLoader variant="cards" /></Page>;
  return (
    <Page>
      <PageHeader
        breadcrumb={[{ label: "Command Center", href: "/" }, { label: "Team" }]}
        icon={Users} tone="blue" title="Team" subtitle="Track your SDR team's performance, health and growth."
        right={<ExportButton onClick={() => exportCsv(rows)} />}
      />

      <KpiRow cols={5}>
        <Kpi icon={Users} tone="blue" value={total} label="Total SDRs" delta={demo ? { value: TEAM_KPI.sdrsDelta, suffix: "", plain: "vs last month" } : undefined} sub={demo ? undefined : total ? "In your team" : "No SDRs added yet"} />
        <Kpi icon={Target} tone="green" value={healthy} label="On target" sub={<span><b className="text-emerald-600">{pct(healthy)}%</b> of team</span>} />
        <Kpi icon={AlertTriangle} tone="red" value={atRisk} label="At risk" sub={<span><b className="text-rose-600">{pct(atRisk)}%</b> of team</span>} />
        <Kpi icon={BarChart3} tone="purple" value={`${goalAvg}%`} label="Team goal attainment" delta={demo ? { value: TEAM_KPI.goalDelta, suffix: "%", plain: "vs last month" } : undefined} sub={demo ? undefined : "This month"} />
        <Kpi icon={Database} tone="blue" value={`₹${(demo ? pipelineCr || TEAM_KPI.pipelineCr : pipelineCr).toFixed(1)}Cr`} label="Pipeline created" delta={demo ? { value: TEAM_KPI.pipelineDelta, suffix: "%", plain: "vs last month" } : undefined} sub={demo ? undefined : "This month"} />
      </KpiRow>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1250px]:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1.1fr)] gap-5 mb-5 min-w-0">
        <Card
          className="@min-[820px]:col-span-2 @min-[1250px]:col-span-1"
          title={<span className="inline-flex items-center gap-1.5">Team performance trend <Info size={14} className="text-slate-400" /></span>}
          action={<SelectPill options={["Last 8 Weeks", "Last 4 Weeks", "Last 12 Weeks"]} value="Last 8 Weeks" />}
        >
          <ChartLegend items={[
            { label: "Goal attainment %", color: "#3B82F6" }, { label: "Meetings booked", color: "#8B5CF6" },
            { label: "AE acceptance %", color: "#22C55E" }, { label: "Pipeline created (₹L)", color: "#F59E0B" },
          ]} />
          {demo ? (
            <div className="mt-2">
              <LineChart
                labels={TEAM_WEEKS} max={100} unit="%" rightAxis={{ max: 80 }} height={280}
                series={[
                  { name: "goal", color: "#3B82F6", values: TEAM_TREND.goal },
                  { name: "meetings", color: "#8B5CF6", values: TEAM_TREND.meetings },
                  { name: "accepted", color: "#22C55E", values: TEAM_TREND.accepted },
                  { name: "pipeline", color: "#F59E0B", values: TEAM_TREND.pipeline.map((v) => Math.round((v / 80) * 100)) },
                ]}
              />
            </div>
          ) : (
            <EmptyNote title="No trend yet" text="Weekly trends appear once your SDRs have a few weeks of activity." />
          )}
        </Card>

        <Card title="Team health">
          <div className="flex items-center justify-center gap-6 flex-wrap py-3">
            <Donut size={170} thickness={24} center={total} sub={<span className="text-[14px] text-slate-600">SDRs</span>}
              segments={[{ value: healthy, color: "#22C55E" }, { value: watch, color: "#F59E0B" }, { value: atRisk, color: "#EF4444" }]} />
            <ul className="space-y-3 text-[13.5px] text-slate-700 whitespace-nowrap">
              <li className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-emerald-500" /><b>{healthy}</b> Healthy ({pct(healthy)}%)</li>
              <li className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-amber-500" /><b>{watch}</b> Watch ({pct(watch)}%)</li>
              <li className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-rose-500" /><b>{atRisk}</b> At Risk ({pct(atRisk)}%)</li>
            </ul>
          </div>
        </Card>

        <Card title={<span className="inline-flex items-center gap-2"><Lightbulb size={17} className="text-violet-600" />AI insights</span>} action={<ViewLink>View all</ViewLink>}>
          {insights.length === 0 && <EmptyNote title="No insights yet" text="Insights appear once your SDRs start booking meetings." />}
          <ul className="space-y-2.5">
            {insights.map((it) => {
              const meta = INSIGHT_ICON[it.kind] || INSIGHT_ICON.team;
              const Icon = meta.icon;
              return (
                <li key={it.title} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50/80">
                  <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", TONE[meta.tone].bg, TONE[meta.tone].fg)}><Icon size={17} /></span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-slate-800 leading-snug">{it.title}</p>
                    <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug">{it.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <div className="min-w-0 mb-5">
        <Card bodyClassName="pt-4" className="min-w-0">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-[16px] font-bold text-slate-900">SDR performance</h3>
            <div className="relative">
              <button type="button" onClick={() => setCustomize((o) => !o)} className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 hover:bg-slate-50">
                <Settings2 size={14} /> Columns{hidden.size ? ` (${COLS.length - hidden.size}/${COLS.length})` : ""}
              </button>
              {customize && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setCustomize(false)} />
                  <div className="absolute right-0 mt-1 z-40 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
                    <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1"><Settings2 size={11} />Columns</p>
                    {COLS.map((c) => (
                      <button key={c.key} type="button"
                        onClick={() => toggleCol(c.key)}
                        className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">
                        <span className={cx("w-4 h-4 rounded border grid place-items-center", show(c.key) ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "border-slate-300")}>{show(c.key) && <Check size={11} />}</span>
                        {c.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap mb-3">
            <SearchBox placeholder="Search SDRs…" value={q} onChange={setQ} className="flex-1 min-w-[200px] max-w-[360px]" />
            <SelectPill options={territories} value={territory} onChange={setTerritory} width={150} />
            <SelectPill options={["All Tenures", "0–3 months", "3–6 months", "6–12 months", "12+ months"]} value={tenure} onChange={setTenure} width={140} />
            <SelectPill options={["All Health", "Healthy", "Watch", "At Risk"]} value={health} onChange={setHealth} width={130} />
          </div>
          {picked.length > 0 && (
            <div className="mb-3 rounded-xl border border-[#E9C3C8] bg-[#FAEFF1] px-3.5 py-2.5 flex items-center gap-2 flex-wrap">
              <span className="text-[13px] font-semibold text-[#8B2E3A] mr-1">{picked.length} selected</span>
              <button type="button" onClick={() => exportCsv(picked, `team-selected-${picked.length}.csv`)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Download size={13} />Export</button>
              <button type="button" onClick={() => coachFor(picked[0].email)} title={picked.length > 1 ? `Starts with ${picked[0].name}. You can choose any teammate in the form.` : undefined}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Lightbulb size={13} className="text-violet-600" />Coaching plan</button>
              <button type="button" onClick={() => setMsgOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><MessageSquare size={13} />Message</button>
              <Link href="/members#monthly-targets" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Target size={13} />Set targets</Link>
              <button type="button" onClick={clearSel} className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800"><X size={13} />Clear</button>
              {msgOpen && (
                <div className="w-full flex items-center gap-2 pt-1">
                  <input value={msgText} onChange={(e) => setMsgText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void sendMessage(); }}
                    placeholder={`Message to ${picked.length === 1 ? picked[0].name : `${picked.length} SDRs`} (sent as an in-app notification)`} maxLength={500}
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] focus:outline-none focus:border-[#8B2E3A]/60" />
                  <button type="button" onClick={() => void sendMessage()} disabled={msgBusy || !msgText.trim()} className="h-9 px-3.5 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">
                    {msgBusy && <Loader2 size={13} className="animate-spin" />}Send
                  </button>
                </div>
              )}
            </div>
          )}
          {flash && <p className={cx("mb-3 text-[12.5px] px-3 py-2 rounded-lg", flash.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>{flash.text}</p>}
          <Table head={[
            <input key="all" type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.email)))} className="accent-[var(--select)]" />,
            "SDR", ...COLS.filter((c) => show(c.key)).map((c) => c.label),
          ]}>
            {rows.map((s) => (
              <tr key={s.email} onClick={() => openSdr(s)} className="cursor-pointer hover:bg-slate-50/80">
                <Td><input type="checkbox" checked={selected.has(s.email)} onClick={(e) => e.stopPropagation()}
                  onChange={() => setSelected((p) => { const n = new Set(p); if (n.has(s.email)) n.delete(s.email); else n.add(s.email); return n; })} className="accent-[var(--select)]" /></Td>
                <Td><Link href={`/team/${encodeURIComponent(s.email)}`} onClick={(e) => e.stopPropagation()}><PersonCell name={s.name} /></Link></Td>
                {show("territory") && <Td>{s.territory}</Td>}
                {show("tenure") && <Td>{tenureLabel(s.tenureMonths)}</Td>}
                {show("goal") && <Td className={cx("font-semibold", pctTone(s.goalPct))}>{s.goalPct}%</Td>}
                {show("activity") && <Td className={cx("font-semibold", pctTone(s.activityPct, 95, 75))}>{s.activityPct}%</Td>}
                {show("connect") && <Td>{s.connectPct}%</Td>}
                {show("meetings") && <Td>{s.meetings}</Td>}
                {show("accepted") && <Td className={cx("font-semibold", pctTone(s.acceptedPct, 80, 60))}>{s.acceptedPct}%</Td>}
                {show("pipeline") && <Td>{s.pipelineL}</Td>}
                {show("health") && <Td><HealthBadge status={s.health} /></Td>}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={12} className="px-3 py-10 text-center text-[13px] text-slate-400">
                {total === 0
                  ? <span>No SDRs on your team yet. <Link href="/members" className="text-[#8B2E3A] font-semibold hover:underline">Add SDRs</Link> to see their performance here.</span>
                  : "No SDRs match these filters."}
              </td></tr>
            )}
          </Table>
        </Card>
      </div>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1250px]:grid-cols-3 gap-5 items-start min-w-0">
          <CoachingPlans mode="head" limit={5} presetMember={coachPreset || undefined} openCreate={coachOpen} onCreateHandled={() => setCoachOpen(false)} />
          <OneOnOnesCard openCreate={oneOpen} onCreateHandled={() => setOneOpen(false)} />
          {demo && (
          <Card title="Coaching priorities" action={<ViewLink>View all</ViewLink>}>
            <ul className="space-y-3.5">
              {(demo ? COACHING_PRIORITIES : []).map((c, i) => (
                <li key={c.label} className="flex items-center gap-3">
                  <span className={cx("w-7 h-7 rounded-full grid place-items-center text-[12px] font-bold shrink-0", TONE[c.tone].bg, TONE[c.tone].fg)}>{i + 1}</span>
                  <span className="w-[118px] text-[13px] text-slate-700 shrink-0 leading-tight">{c.label}</span>
                  <span className="flex-1 h-5 rounded bg-slate-100 overflow-hidden"><span className="block h-full rounded" style={{ width: `${(c.sdrs / 5) * 100}%`, background: c.color }} /></span>
                  <span className="w-14 text-right text-[13px] text-slate-700">{c.sdrs} SDRs</span>
                </li>
              ))}
            </ul>
          </Card>
          )}
          <Card title="Quick actions" className="@min-[820px]:col-span-2 @min-[1250px]:col-span-1">
            <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1250px]:grid-cols-1 gap-2">
              {[
                { icon: UserCircle, tone: "orange" as Tone, label: "Create 1:1", desc: "Schedule a check-in with a teammate", onClick: () => setOneOpen(true) },
                { icon: GraduationCap, tone: "purple" as Tone, label: "Create coaching plan", desc: "Set a skill goal with clear steps", onClick: () => { setCoachPreset(""); setCoachOpen(true); } },
                { icon: PlayCircle, tone: "blue" as Tone, label: "Review calls", desc: "Listen to your team's calls", href: "/dialer?tab=calls" },
                { icon: Target, tone: "green" as Tone, label: "Adjust targets", desc: "Set monthly targets for SDRs and AEs", href: "/members#monthly-targets" },
                { icon: UserPlus, tone: "teal" as Tone, label: "Assign accounts", desc: "Assign any account to an SDR", href: "/accounts" },
                { icon: BookOpen, tone: "amber" as Tone, label: "Share best practices", desc: "Create a template for your team", href: "/templates?new=1" },
              ].map((a) => {
                const Icon = a.icon;
                const body = (
                  <>
                    <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", TONE[a.tone].bg, TONE[a.tone].fg)}><Icon size={16} /></span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-[13px] font-semibold text-slate-800 truncate">{a.label}</span>
                      <span className="block text-[11.5px] text-slate-500 truncate">{a.desc}</span>
                    </span>
                    <ChevronRight size={15} className="text-slate-300 group-hover:text-slate-500 shrink-0" />
                  </>
                );
                const cls = "group flex items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors";
                return a.href
                  ? <Link key={a.label} href={a.href} className={cls}>{body}</Link>
                  : <button key={a.label} type="button" onClick={a.onClick} className={cls}>{body}</button>;
              })}
            </div>
          </Card>
      </div>
    </Page>
  );
}
