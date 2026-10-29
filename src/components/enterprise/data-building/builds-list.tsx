"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, FilePen, FileSpreadsheet, Loader2, Pencil, Plus, Wand2 } from "lucide-react";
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
  error: { label: "Draft", cls: "bg-amber-50 text-amber-700", icon: FilePen },
  cancelled: { label: "Draft", cls: "bg-amber-50 text-amber-700", icon: FilePen },
  draft: { label: "Draft", cls: "bg-amber-50 text-amber-700", icon: FilePen },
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
  const chips = s.criteria.split(" · ").filter(Boolean);
  return (
    <li role="button" tabIndex={0} onClick={onOpen} onKeyDown={keyOpen(onOpen)}
      className="group flex flex-col bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0 cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#F0C9B5] hover:shadow-[0_6px_24px_rgba(15,23,42,0.06)] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/30">
      <div className="flex items-start gap-3 min-w-0">
        <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", run.journey === "enrich" ? "bg-[#FBEEE7] text-[#C94C1E]" : "bg-indigo-50 text-indigo-600")}>
          {run.journey === "enrich" ? <FileSpreadsheet size={18} /> : <Wand2 size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-900 truncate">{run.name}</h3>
            <StatusPill run={run} />
          </div>
          <p className="text-[12px] text-slate-500 truncate mt-0.5">{s.meta}</p>
        </div>
        {onEdit && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(); }} onKeyDown={(e) => e.stopPropagation()} title="Edit ICP" aria-label="Edit ICP"
            className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#C94C1E] hover:border-[#F0C9B5] hover:bg-[#FDF1EB] shrink-0 transition-colors">
            <Pencil size={14} />
          </button>
        )}
      </div>
      {(chips.length > 0 || s.titles.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 mt-3.5 min-w-0">
          {chips.map((c) => <span key={c} className="inline-flex items-center h-6 px-2 rounded-md bg-slate-50 border border-slate-200 text-[11.5px] font-medium text-slate-600 max-w-[200px] truncate">{c}</span>)}
          <TitleChips titles={s.titles} />
        </div>
      )}
      <div className="mt-auto pt-4">
        {s.live ? <div className="pt-1"><Progress pct={s.pct} step={s.step} /></div> : (
          <div className="flex items-end gap-3">
            <dl className="grid grid-cols-3 gap-2 flex-1">
              {s.stats.map((x) => (
                <div key={x.label} className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 whitespace-nowrap">{x.label}</dt>
                  <dd className={cx("text-[16px] font-bold tabular-nums mt-0.5", x.accent ? "text-[#C94C1E]" : "text-slate-900")}>{x.value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
            <span className="inline-flex items-center gap-1 h-9 px-3 rounded-lg text-[12.5px] font-semibold text-[#C94C1E] bg-[#FBEEE7] border border-[#F0C9B5] group-hover:bg-[#F8E2D6] whitespace-nowrap shrink-0">{["draft", "error", "cancelled"].includes(run.status) ? "Resume draft" : "Open list"}<ChevronRight size={14} /></span>
          </div>
        )}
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
        <ul className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-4">
          {runs.map((r) => <RunRow key={r.id} run={r} onOpen={() => open(r.id)} onEdit={r.profileId ? () => ctx.editProfile(r.profileId!) : undefined} />)}
        </ul>
      )}
    </div>
  );
}
