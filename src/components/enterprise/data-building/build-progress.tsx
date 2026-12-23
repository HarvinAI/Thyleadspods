"use client";

import { useEffect, useState } from "react";
import { Loader2, Square } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { stagesOf } from "@/components/enterprise/data-building/build-stages";

type Stage = { key: string; label: string; status: "pending" | "running" | "done" | "skipped" | "error" | "paused"; detail: string; startedAt: string | null; endedAt: string | null };
export type Run = {
  saved?: boolean; favorite?: boolean;
  id: string; name: string; journey: "enrich" | "generate"; status: string; stages: Stage[]; counts: Record<string, number>; estimateMinutes: number;
  message: string; errors: string[]; createdAt: string | null; startedAt: string | null; finishedAt: string | null; workspace: string; actorName: string; projectId?: string;
  addedToTal: number; batches: { total: number; done: number }; scoring: boolean; profileId?: string; icp?: Record<string, unknown>; leadMode?: string; followUp?: string[]; columnsOnly?: boolean; columnJob?: { labels: string[]; total: number; pct: number; finishing: boolean } | null;
  discover?: { batch: number; exhausted: boolean; totalMatches: number; size: number } | null;
  stoppedByUser?: boolean;
  fields?: { accounts?: string[]; leads?: string[] };
  uploads?: { leads?: { kept?: number } | null };
  forCompany?: string;
  forCompanyId?: string;
};

export const live = (s: string) => s === "queued" || s === "running";

function fmtDur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const STATUS_TEXT: Record<Stage["status"], { label: string; cls: string }> = {
  done: { label: "Completed", cls: "text-emerald-700 bg-emerald-50" },
  running: { label: "In progress", cls: "text-blue-700 bg-blue-50" },
  pending: { label: "Waiting", cls: "text-slate-500 bg-slate-100" },
  skipped: { label: "Skipped", cls: "text-slate-500 bg-slate-100" },
  error: { label: "Failed", cls: "text-rose-700 bg-rose-50" },
  paused: { label: "Paused", cls: "text-amber-800 bg-amber-50" },
};

const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });


export function Progress({ run, onCancel, cancelling }: { run: Run; onCancel: () => void; cancelling: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  const started = run.startedAt ? new Date(run.startedAt).getTime() : run.createdAt ? new Date(run.createdAt).getTime() : now;
  const elapsed = now - started;
  const stages = stagesOf(run);
  const done = stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const pct = Math.round((done / Math.max(1, stages.length)) * 100);
  const eta = started + Math.max(run.estimateMinutes * 60000, elapsed + 30000);
  const current = stages.find((s) => s.status === "running") || stages.find((s) => s.status === "pending");
  const stat = (k: string, v: string) => <div className="min-w-0"><p className="text-[12px] text-slate-500">{k}</p><p className="text-[14.5px] font-semibold text-slate-900 mt-0.5 truncate">{v}</p></div>;
  return (
    <div className="space-y-5">
      <section className="bg-white rounded-xl border border-slate-200 px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{run.status === "queued" ? "Queued" : "Running"}</p>
            <p className="text-[17px] font-semibold text-slate-900 mt-1">{current ? `Step ${Math.min(stages.length, done + 1)} of ${stages.length}: ${current.label}` : "Finishing up"}</p>
            {current?.detail && <p className="text-[13px] text-slate-500 mt-1">{current.detail}</p>}
          </div>
          <button type="button" onClick={onCancel} disabled={cancelling} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Square size={13} />Stop</button>
        </div>
        <div className="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-slate-900 transition-all duration-700" style={{ width: `${Math.max(3, pct)}%` }} /></div>
        <div className="mt-4 grid grid-cols-2 @min-[700px]:grid-cols-5 gap-4">
          {stat("Progress", `${pct}%`)}
          {stat("Started", clock(started))}
          {stat("Elapsed", fmtDur(elapsed))}
          {stat("Estimated finish", clock(eta))}
          {stat("Batches", `${run.batches.done} of ${run.batches.total || "–"}`)}
        </div>
        <p className="mt-4 text-[12.5px] text-slate-500">This runs in the background, so you can leave this page. Time depends on the number of companies and how busy the enrichment service is.</p>
      </section>
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="px-5 py-3 w-12">#</th><th className="px-5 py-3">Step</th><th className="px-5 py-3 w-36">Status</th><th className="px-5 py-3">Details</th><th className="px-5 py-3 w-28">Started</th><th className="px-5 py-3 w-28">Duration</th>
            </tr></thead>
            <tbody>
              {stagesOf(run).map((s, i) => {
                const st = STATUS_TEXT[s.status];
                const began = s.startedAt || (s.status === "done" ? s.endedAt : null);
                const dur = began ? (s.endedAt ? new Date(s.endedAt).getTime() : now) - new Date(began).getTime() : 0;
                return (
                  <tr key={s.key} className="border-t border-slate-100 text-[13.5px]">
                    <td className="px-5 py-3 text-slate-400 tabular-nums">{i + 1}</td>
                    <td className={cx("px-5 py-3 font-medium", s.status === "pending" ? "text-slate-400" : "text-slate-900")}>{s.label}</td>
                    <td className="px-5 py-3"><span className={cx("inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[12px] font-medium", st.cls)}>{s.status === "running" && <Loader2 size={12} className="animate-spin" />}{st.label}</span></td>
                    <td className="px-5 py-3 text-slate-600">{s.detail || ""}</td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">{began ? clock(new Date(began).getTime()) : "Not started"}</td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">{began ? fmtDur(dur) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
