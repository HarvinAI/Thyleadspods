"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, Loader2, Pencil, Plus, Square, Wand2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { Run } from "@/components/enterprise/data-building/build-view";
import { fmtCompact } from "@/lib/enterprise/data-building-rules";

const STATUS: Record<string, { label: string; cls: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  queued: { label: "Starting", cls: "bg-slate-100 text-slate-600", icon: Loader2 },
  running: { label: "Running", cls: "bg-indigo-50 text-indigo-700", icon: Loader2 },
  done: { label: "Ready to review", cls: "bg-emerald-50 text-emerald-700", icon: CheckCircle2 },
  partial: { label: "Ready (some steps failed)", cls: "bg-amber-50 text-amber-700", icon: CircleAlert },
  error: { label: "Failed", cls: "bg-rose-50 text-rose-600", icon: CircleAlert },
  cancelled: { label: "Stopped", cls: "bg-slate-100 text-slate-500", icon: Square },
};

export function useRuns(actor: string, version: number, limit = 20) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/data-building/builds?view=list&limit=${limit}&actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => r.json()).then((j: { runs?: Run[] }) => { if (!off) setRuns(j.runs || []); }).catch(() => { if (!off) setRuns([]); });
    return () => { off = true; };
  }, [actor, version, limit, tick]);
  useEffect(() => {
    if (!runs?.some((r) => r.status === "queued" || r.status === "running")) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 6000);
    return () => window.clearTimeout(t);
  }, [runs]);
  return runs;
}

const arr = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
function sizeText(min: number | null, max: number | null) {
  if (min == null && max == null) return "";
  if (min != null && max != null) return `${fmtCompact(min)}–${fmtCompact(max)} employees`;
  return min != null ? `${fmtCompact(min)}+ employees` : `Up to ${fmtCompact(max!)} employees`;
}
function revenueText(min: number | null, max: number | null) {
  if (min == null && max == null) return "";
  if (min != null && max != null) return `${fmtCompact(min, true)}–${fmtCompact(max, true)} revenue`;
  return min != null ? `${fmtCompact(min, true)}+ revenue` : `Up to ${fmtCompact(max!, true)} revenue`;
}

function summary(run: Run) {
  const st = STATUS[run.status] || STATUS.queued;
  const icp = run.icp || {};
  const titles = arr(icp.titles);
  const criteria = [arr(icp.industries).join(", "), arr(icp.locations).join(", "), sizeText(num(icp.sizeMin), num(icp.sizeMax)), revenueText(num(icp.revenueMin), num(icp.revenueMax))].filter(Boolean).join(" · ");
  const done = run.stages.filter((x) => x.status === "done" || x.status === "skipped" || x.status === "paused").length;
  return {
    st, titles, criteria: criteria || "Any company",
    live: run.status === "queued" || run.status === "running",
    pct: Math.round((done / Math.max(1, run.stages.length)) * 100),
    step: run.stages.find((x) => x.status === "running")?.label || "Queued",
    meta: [run.journey === "enrich" ? "Enriched data" : "From scratch", run.workspace, `${fmtAgo(run.createdAt)}${run.actorName ? ` by ${run.actorName}` : ""}`].filter(Boolean).join(" · "),
    stats: [
      { label: "Companies", value: run.counts.resultAccounts || 0, accent: false },
      { label: "People", value: run.counts.leadsFound || 0, accent: false },
      { label: "In Target List", value: run.addedToTal || 0, accent: true },
    ],
  };
}

function StatusPill({ run }: { run: Run }) {
  const st = STATUS[run.status] || STATUS.queued;
  const Icon = st.icon;
  const live = run.status === "queued" || run.status === "running";
  return <span className={cx("inline-flex items-center gap-1 h-5 px-1.5 rounded text-[11px] font-semibold whitespace-nowrap shrink-0", st.cls)}><Icon size={11} className={live ? "animate-spin" : ""} />{st.label}</span>;
}

function TitleChips({ titles, max = 2 }: { titles: string[]; max?: number }) {
  if (!titles.length) return null;
  return (
    <span className="inline-flex items-center gap-1 min-w-0">
      {titles.slice(0, max).map((t) => <span key={t} className="inline-flex items-center h-5 px-1.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium max-w-[150px] truncate">{t}</span>)}
      {titles.length > max && <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">+{titles.length - max}</span>}
    </span>
  );
}

function Progress({ pct, step }: { pct: number; step: string }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[11.5px] mb-1"><span className="text-slate-500 truncate">{step}</span><span className="text-slate-500 tabular-nums">{pct}%</span></div>
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#C94C1E] transition-all" style={{ width: `${Math.max(4, pct)}%` }} /></div>
    </div>
  );
}

const keyOpen = (onOpen: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };

function EditButton({ onEdit }: { onEdit: () => void }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(); }} onKeyDown={(e) => e.stopPropagation()} title="Edit ICP" aria-label="Edit ICP"
      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[12px] font-semibold text-slate-600 hover:text-[#C94C1E] hover:border-[#F0C9B5] hover:bg-[#FDF1EB] transition-colors">
      <Pencil size={13} />Edit ICP
    </button>
  );
}

export function RunCard({ run, onOpen, onEdit }: { run: Run; onOpen: () => void; onEdit?: () => void }) {
  const s = summary(run);
  return (
    <article role="button" tabIndex={0} onClick={onOpen} onKeyDown={keyOpen(onOpen)}
      className="group bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col gap-2.5 min-w-0 cursor-pointer hover:border-slate-300 hover:shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/30">
      <div className="flex items-center gap-2 min-w-0">
        <h3 className="text-[14.5px] font-semibold text-slate-900 truncate">{run.name}</h3>
        <StatusPill run={run} />
      </div>
      <p className="text-[12px] text-slate-500 truncate -mt-1.5">{s.meta}</p>
      <p className="text-[12.5px] text-slate-700 truncate" title={s.criteria}>{s.criteria}</p>
      <TitleChips titles={s.titles} />
      <div className="mt-auto pt-2.5 border-t border-slate-100">
        {s.live ? <Progress pct={s.pct} step={s.step} /> : (
          <div className="flex items-end justify-between gap-3">
            <dl className="flex gap-4">
              {s.stats.map((x) => <div key={x.label}><dt className="text-[10.5px] uppercase tracking-wide text-slate-400">{x.label}</dt><dd className={cx("text-[14px] font-semibold tabular-nums", x.accent ? "text-[#C94C1E]" : "text-slate-900")}>{x.value.toLocaleString()}</dd></div>)}
            </dl>
            {onEdit && <span className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"><EditButton onEdit={onEdit} /></span>}
          </div>
        )}
      </div>
    </article>
  );
}

function RunRow({ run, onOpen, onEdit }: { run: Run; onOpen: () => void; onEdit?: () => void }) {
  const s = summary(run);
  return (
    <li role="button" tabIndex={0} onClick={onOpen} onKeyDown={keyOpen(onOpen)}
      className="group flex flex-col @min-[760px]:flex-row @min-[760px]:items-center gap-3 @min-[760px]:gap-6 px-5 py-4 cursor-pointer hover:bg-slate-50/70 transition-colors focus:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C94C1E]/30">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cx("w-1.5 h-1.5 rounded-full shrink-0", run.journey === "enrich" ? "bg-[#C94C1E]" : "bg-indigo-500")} />
          <h3 className="text-[14.5px] font-semibold text-slate-900 truncate">{run.name}</h3>
          <StatusPill run={run} />
        </div>
        <p className="text-[12px] text-slate-500 truncate pl-3.5">{s.meta}</p>
        <div className="flex items-center gap-2 min-w-0 pl-3.5">
          <p className="text-[12.5px] text-slate-700 truncate min-w-0" title={s.criteria}>{s.criteria}</p>
          <TitleChips titles={s.titles} />
        </div>
      </div>
      <div className="flex items-center gap-4 shrink-0 pl-3.5 @min-[760px]:pl-0">
        {s.live ? <div className="w-[260px] max-w-full"><Progress pct={s.pct} step={s.step} /></div> : (
          <dl className="grid grid-cols-3 gap-5 @min-[760px]:w-[290px]">
            {s.stats.map((x) => <div key={x.label} className="@min-[760px]:text-right"><dd className={cx("text-[15px] font-semibold tabular-nums", x.accent ? "text-[#C94C1E]" : "text-slate-900")}>{x.value.toLocaleString()}</dd><dt className="text-[11px] text-slate-400 whitespace-nowrap">{x.label}</dt></div>)}
          </dl>
        )}
        <div className="flex items-center gap-1 w-[96px] justify-end">
          {onEdit && <span className="opacity-100 @min-[760px]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"><EditButton onEdit={onEdit} /></span>}
          <ChevronRight size={16} className="text-slate-300 group-hover:text-slate-500 shrink-0" />
        </div>
      </div>
    </li>
  );
}

export default function BuildsList({ ctx, onStart }: { ctx: Ctx; onStart: (j?: "enrich" | "generate") => void }) {
  const runs = useRuns(ctx.actor, ctx.version, 50);
  const open = (id: string) => ctx.go("builds", { build: id });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-[14px] text-slate-500">Every enrichment and generation you&apos;ve run. Open one to review its results and add accounts to your Target List.</p>
        <Btn variant="primary" onClick={() => onStart()} icon={<Plus size={17} />} className="h-11 px-5">Build New List</Btn>
      </div>
      {runs === null && <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100">{[0, 1, 2].map((i) => <div key={i} className="h-[84px] px-5 py-4"><div className="h-full rounded-lg bg-slate-100 animate-pulse" /></div>)}</div>}
      {runs && runs.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <EmptyState icon={<Wand2 size={26} />} title="No builds yet" body="Enrich a sheet you already have, or generate companies and people from scratch."
            action={<><Btn variant="primary" onClick={() => onStart("enrich")}>Enrich my data</Btn><Btn onClick={() => onStart("generate")}>Generate from scratch</Btn></>} />
        </div>
      )}
      {runs && runs.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="hidden @min-[760px]:flex items-center gap-6 px-5 h-10 border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span className="flex-1 pl-3.5">List</span>
            <span className="w-[290px] grid grid-cols-3 gap-5 text-right"><span>Companies</span><span>People</span><span>In TAL</span></span>
            <span className="w-[96px]" />
          </div>
          <ul className="divide-y divide-slate-100">
            {runs.map((r) => <RunRow key={r.id} run={r} onOpen={() => open(r.id)} onEdit={r.profileId ? () => ctx.editProfile(r.profileId!) : undefined} />)}
          </ul>
        </div>
      )}
    </div>
  );
}
