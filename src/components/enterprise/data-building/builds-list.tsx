"use client";

import { useEffect, useState } from "react";
import { Building2, CheckCircle2, CircleAlert, Loader2, Pencil, Plus, Square, Wand2 } from "lucide-react";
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
function range(min: number | null, max: number | null, money?: boolean) {
  if (min == null && max == null) return "Any";
  return `${min != null ? fmtCompact(min, money) : "Any"} – ${max != null ? fmtCompact(max, money) : "Any"}`;
}

export function RunCard({ run, onOpen, onEdit }: { run: Run; onOpen: () => void; onEdit?: () => void }) {
  const st = STATUS[run.status] || STATUS.queued;
  const Icon = st.icon;
  const done = run.stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const pct = Math.round((done / Math.max(1, run.stages.length)) * 100);
  const live = run.status === "queued" || run.status === "running";
  const icp = run.icp || {};
  const industries = arr(icp.industries), locations = arr(icp.locations), titles = arr(icp.titles), tech = arr(icp.technologies);
  const description = String(icp.description || icp.customerProfile || "").trim();
  const chips = [...titles.map((t) => ({ k: `t:${t}`, label: t, strong: true })), ...tech.map((t) => ({ k: `x:${t}`, label: t, strong: false }))];
  return (
    <article role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 flex flex-col min-w-0 cursor-pointer hover:border-slate-300 hover:shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/30">
      <div className="flex items-start gap-3">
        <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", run.journey === "enrich" ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-indigo-50 text-indigo-600")}>{run.journey === "enrich" ? <Building2 size={18} /> : <Wand2 size={18} />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[17px] font-bold text-slate-900 truncate max-w-full">{run.name}</h3>
            <span className={cx("inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11.5px] font-bold", st.cls)}><Icon size={12} className={live ? "animate-spin" : ""} />{st.label}</span>
          </div>
          <p className="text-[12.5px] text-slate-500 mt-0.5 truncate">{run.journey === "enrich" ? "Enrich existing data" : "Generated from scratch"}{run.workspace ? ` · ${run.workspace}` : ""}</p>
        </div>
      </div>
      {description && <p className="text-[13px] text-slate-500 mt-3 line-clamp-2">{description}</p>}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-[12.5px]">
        <div className="min-w-0"><dt className="text-slate-400">Industry</dt><dd className="text-slate-800 font-medium truncate">{industries.join(", ") || "Any"}</dd></div>
        <div className="min-w-0"><dt className="text-slate-400">Location</dt><dd className="text-slate-800 font-medium truncate">{locations.join(", ") || "Any"}</dd></div>
        <div className="min-w-0"><dt className="text-slate-400">Company size</dt><dd className="text-slate-800 font-medium truncate">{range(num(icp.sizeMin), num(icp.sizeMax))}</dd></div>
        <div className="min-w-0"><dt className="text-slate-400">Revenue</dt><dd className="text-slate-800 font-medium truncate">{range(num(icp.revenueMin), num(icp.revenueMax), true)}</dd></div>
      </dl>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {chips.slice(0, 5).map((c) => <span key={c.k} className={cx("inline-flex items-center h-6 px-2 rounded-md text-[11.5px] font-semibold max-w-[200px] truncate", c.strong ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600")}>{c.label}</span>)}
          {chips.length > 5 && <span className="inline-flex items-center h-6 px-2 rounded-md bg-slate-100 text-slate-500 text-[11.5px] font-semibold">+{chips.length - 5} more</span>}
        </div>
      )}

      <div className="mt-auto pt-4">
        {live ? (
          <>
            <div className="flex items-baseline justify-between text-[12.5px] mb-1.5"><span className="text-slate-500">{run.stages.find((x) => x.status === "running")?.label || "Queued"}</span><span className="text-slate-500 tabular-nums">{pct}%</span></div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={cx("h-full rounded-full", run.journey === "enrich" ? "bg-[#C94C1E]" : "bg-indigo-600")} style={{ width: `${Math.max(4, pct)}%` }} /></div>
          </>
        ) : (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-slate-500">
            <span><b className="text-slate-800 tabular-nums">{(run.counts.resultAccounts || 0).toLocaleString()}</b> companies</span>
            <span><b className="text-slate-800 tabular-nums">{(run.counts.leadsFound || 0).toLocaleString()}</b> people found</span>
            <span><b className="text-[#C94C1E] tabular-nums">{(run.addedToTal || 0).toLocaleString()}</b> in Target List</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100">
          <span className="text-[12px] text-slate-400 truncate">Created {fmtAgo(run.createdAt)}{run.actorName ? ` · ${run.actorName}` : ""}</span>
          {onEdit && (
            <span className="shrink-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <Btn variant="soft" onClick={onEdit} icon={<Pencil size={14} />} className="h-9 px-3 text-[12.5px]">Edit ICP</Btn>
            </span>
          )}
        </div>
      </div>
    </article>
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
      {runs === null && <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-slate-100 animate-pulse" />)}</div>}
      {runs && runs.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <EmptyState icon={<Wand2 size={26} />} title="No builds yet" body="Enrich a sheet you already have, or generate companies and people from scratch."
            action={<><Btn variant="primary" onClick={() => onStart("enrich")}>Enrich my data</Btn><Btn onClick={() => onStart("generate")}>Generate from scratch</Btn></>} />
        </div>
      )}
      <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 @min-[1400px]:grid-cols-3 gap-5">
        {(runs || []).map((r) => <RunCard key={r.id} run={r} onOpen={() => open(r.id)} onEdit={r.profileId ? () => ctx.editProfile(r.profileId!) : undefined} />)}
      </div>
    </div>
  );
}
