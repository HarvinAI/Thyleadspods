"use client";

import { useEffect, useState } from "react";
import { Building2, CheckCircle2, CircleAlert, Loader2, Plus, Square, Wand2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { Run } from "@/components/enterprise/data-building/build-view";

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

export function RunCard({ run, onOpen }: { run: Run; onOpen: () => void }) {
  const st = STATUS[run.status] || STATUS.queued;
  const Icon = st.icon;
  const done = run.stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const pct = Math.round((done / Math.max(1, run.stages.length)) * 100);
  const live = run.status === "queued" || run.status === "running";
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-white rounded-2xl border border-slate-200/80 px-5 py-4 hover:border-slate-300 hover:shadow-sm transition-all">
      <div className="flex flex-wrap items-center gap-3">
        <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", run.journey === "enrich" ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-indigo-50 text-indigo-600")}>{run.journey === "enrich" ? <Building2 size={18} /> : <Wand2 size={18} />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-slate-900 truncate">{run.name}</p>
          <p className="text-[12.5px] text-slate-500 truncate">{run.journey === "enrich" ? "Enrich existing data" : "Generated from scratch"}{run.workspace ? ` · ${run.workspace}` : ""} · {run.actorName} · {fmtAgo(run.createdAt)}</p>
        </div>
        <span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[12.5px] font-semibold", st.cls)}><Icon size={13} className={live ? "animate-spin" : ""} />{st.label}</span>
      </div>
      {live ? (
        <div className="mt-3">
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={cx("h-full rounded-full", run.journey === "enrich" ? "bg-[#C94C1E]" : "bg-indigo-600")} style={{ width: `${Math.max(4, pct)}%` }} /></div>
          <p className="mt-1.5 text-[12px] text-slate-500">{run.stages.find((s) => s.status === "running")?.label || "Queued"}</p>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-slate-600">
          <span><b className="text-slate-900">{(run.counts.resultAccounts || 0).toLocaleString()}</b> accounts</span>
          <span><b className="text-slate-900">{(run.counts.leadsFound || 0).toLocaleString()}</b> leads found</span>
          <span><b className="text-slate-900">{(run.counts.fieldsFilled || 0).toLocaleString()}</b> fields filled</span>
          <span><b className="text-[#C94C1E]">{(run.addedToTal || 0).toLocaleString()}</b> added to Active TAL</span>
        </div>
      )}
    </button>
  );
}

export default function BuildsList({ ctx, onStart }: { ctx: Ctx; onStart: (j?: "enrich" | "generate") => void }) {
  const runs = useRuns(ctx.actor, ctx.version, 50);
  const open = (id: string) => ctx.go("builds", { build: id });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-[14px] text-slate-500">Every enrichment and generation you&apos;ve run. Open one to review its results and add accounts to your Active TAL.</p>
        <Btn variant="primary" onClick={() => onStart()} icon={<Plus size={17} />} className="h-11 px-5">New build</Btn>
      </div>
      {runs === null && <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-slate-100 animate-pulse" />)}</div>}
      {runs && runs.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <EmptyState icon={<Wand2 size={26} />} title="No builds yet" body="Enrich a sheet you already have, or generate accounts and leads from scratch."
            action={<><Btn variant="primary" onClick={() => onStart("enrich")}>Enrich my data</Btn><Btn onClick={() => onStart("generate")}>Generate from scratch</Btn></>} />
        </div>
      )}
      <div className="grid grid-cols-1 @min-[1000px]:grid-cols-2 gap-4">
        {(runs || []).map((r) => <RunCard key={r.id} run={r} onOpen={() => open(r.id)} />)}
      </div>
    </div>
  );
}
