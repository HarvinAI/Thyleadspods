"use client";

import { useEffect, useState } from "react";
import { ChevronRight, FileSpreadsheet, Pencil, Plus, Search, Wand2, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { FilterSelect, ViewTabs } from "@/components/enterprise/data-building/candidates";
import type { Run } from "@/components/enterprise/data-building/build-view";
import { fmtCompact } from "@/lib/enterprise/data-building-rules";

const STATUS: Record<string, { label: string }> = {
  queued: { label: "Starting" },
  running: { label: "Running" },
  done: { label: "Ready to review" },
  partial: { label: "Ready, some steps failed" },
  error: { label: "Draft" },
  cancelled: { label: "Draft" },
  draft: { label: "Draft" },
};

const keyOpen = (onOpen: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };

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

export function summary(run: Run) {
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

type Kind = "all" | "enrich" | "generate";

const STATE_DOT: Record<string, string> = {
  done: "bg-emerald-500", partial: "bg-amber-500", draft: "bg-slate-300", error: "bg-slate-300", cancelled: "bg-slate-300",
};
const STATE_FILTERS = [
  { value: "ready", label: "Ready to review" },
  { value: "live", label: "Building" },
  { value: "draft", label: "Draft" },
];
const isDraft = (r: Run) => ["draft", "error", "cancelled"].includes(r.status);
const stateOf = (r: Run) => (r.status === "queued" || r.status === "running" ? "live" : isDraft(r) ? "draft" : "ready");

function Status({ run }: { run: Run }) {
  const s = summary(run);
  if (s.live) {
    return (
      <div className="min-w-[140px] max-w-[180px]">
        <div className="flex items-center justify-between gap-2 text-[12px] text-slate-600"><span className="truncate">{s.step}</span><span className="tabular-nums text-slate-500">{s.pct}%</span></div>
        <div className="mt-1 h-1 rounded-sm bg-slate-100 overflow-hidden"><div className="h-full bg-[#C94C1E] transition-all" style={{ width: `${Math.max(4, s.pct)}%` }} /></div>
      </div>
    );
  }
  return <span className="inline-flex items-center gap-2 whitespace-nowrap text-slate-700"><span className={cx("w-1.5 h-1.5 rounded-full", STATE_DOT[run.status] || "bg-slate-300")} />{s.st.label}</span>;
}

function Criteria({ run }: { run: Run }) {
  const s = summary(run);
  const parts = [s.criteria === "Any company" ? "" : s.criteria, s.titles.length ? `${s.titles.slice(0, 2).join(", ")}${s.titles.length > 2 ? ` +${s.titles.length - 2}` : ""}` : ""].filter(Boolean);
  return <p className="text-[12px] text-slate-500 truncate" title={[s.criteria, s.titles.join(", ")].filter(Boolean).join(" · ")}>{parts.length ? parts.join(" · ") : "Any company"}</p>;
}

export default function BuildsList({ ctx, onStart }: { ctx: Ctx; onStart: (j?: "enrich" | "generate") => void }) {
  const runs = useRuns(ctx.actor, ctx.version, 50);
  const [kind, setKind] = useState<Kind>("all");
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const open = (id: string) => ctx.go("builds", { build: id });
  const all = runs || [];
  const counts = { all: all.length, enrich: all.filter((r) => r.journey === "enrich").length, generate: all.filter((r) => r.journey !== "enrich").length };
  const needle = q.trim().toLowerCase();
  const rows = all.filter((r) => (kind === "all" || (kind === "enrich" ? r.journey === "enrich" : r.journey !== "enrich"))
    && (!state || stateOf(r) === state)
    && (!needle || `${r.name} ${r.actorName || ""} ${summary(r).criteria}`.toLowerCase().includes(needle)));
  const th = "px-4 h-10 text-left text-[12px] font-medium text-slate-500 whitespace-nowrap";

  if (runs && runs.length === 0) {
    return (
      <div className="bg-white rounded-lg border border-slate-200">
        <EmptyState icon={<Wand2 size={24} />} title="No lists yet" body="Enrich a file you already have, or create a new list from your Target Profile."
          action={<><Btn variant="primary" size="sm" onClick={() => onStart("generate")}>Create a list</Btn><Btn size="sm" onClick={() => onStart("enrich")}>Enrich my data</Btn></>} />
      </div>
    );
  }

  return (
    <section className="bg-white rounded-lg border border-slate-200 min-w-0">
      <ViewTabs value={kind} onChange={setKind} tabs={[
        { key: "all", label: "All lists", count: runs ? counts.all : undefined },
        { key: "generate", label: "New lists", count: runs ? counts.generate : undefined },
        { key: "enrich", label: "Enrichments", count: runs ? counts.enrich : undefined },
      ]} />
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 min-h-[53px]">
        <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-white w-[260px] max-w-full focus-within:border-slate-400">
          <Search size={15} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search lists" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
        </label>
        <FilterSelect label="Status" value={state} onChange={setState} allLabel="Any" width={170}
          options={STATE_FILTERS.map((o) => ({ ...o, count: all.filter((r) => stateOf(r) === o.value).length }))} />
        {(q || state) && <button type="button" onClick={() => { setQ(""); setState(""); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
        <div className="ml-auto flex items-center gap-1.5">
          <Btn size="sm" onClick={() => onStart("enrich")} icon={<FileSpreadsheet size={14} />}>Enrich my data</Btn>
          <Btn variant="primary" size="sm" onClick={() => onStart("generate")} icon={<Plus size={14} />}>New list</Btn>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead className="border-b border-slate-200">
            <tr>
              <th className={th}>Name</th>
              <th className={cx(th, "w-[110px]")}>Type</th>
              <th className={cx(th, "w-[190px]")}>Status</th>
              <th className={cx(th, "w-[180px]")}>Created</th>
              <th className={cx(th, "w-[100px] text-right")}>Companies</th>
              <th className={cx(th, "w-[90px] text-right")}>People</th>
              <th className={cx(th, "w-[120px] text-right")}>In Target List</th>
              <th className={cx(th, "w-[84px]")}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {runs === null && [0, 1, 2, 3, 4].map((i) => <tr key={i} className="border-t border-slate-100"><td colSpan={8} className="px-4 py-2.5"><div className="h-9 rounded-md skln" /></td></tr>)}
            {runs && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-[13px] text-slate-500">No lists match these filters.</td></tr>}
            {rows.map((r) => {
              const s = summary(r);
              const go = () => open(r.id);
              return (
                <tr key={r.id} tabIndex={0} onClick={go} onKeyDown={keyOpen(go)} className="group border-t border-slate-100 first:border-t-0 cursor-pointer hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
                  <td className="px-4 py-2.5 max-w-0">
                    <p className="font-medium text-slate-900 truncate" title={r.name}>{r.name}</p>
                    <Criteria run={r} />
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{r.journey === "enrich" ? "Enrichment" : "New list"}</td>
                  <td className="px-4 py-2.5"><Status run={r} /></td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                    {fmtAgo(r.createdAt)}{r.actorName ? <span className="block text-[12px] text-slate-400 truncate max-w-[160px]">{r.actorName}</span> : null}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{s.stats[0].value.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{s.stats[1].value.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{s.stats[2].value ? s.stats[2].value.toLocaleString() : <span className="text-slate-300">0</span>}</td>
                  <td className="px-4 py-2.5">
                    <span className="flex items-center justify-end gap-1">
                      {r.profileId && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); ctx.editProfile(r.profileId!); }} onKeyDown={(e) => e.stopPropagation()} title="Edit Target Profile" aria-label="Edit Target Profile"
                          className="w-7 h-7 grid place-items-center rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-slate-900 hover:bg-slate-100 transition-opacity">
                          <Pencil size={14} />
                        </button>
                      )}
                      {isDraft(r) ? <span className="text-[12.5px] font-medium text-[#C94C1E] whitespace-nowrap">Resume</span> : <ChevronRight size={15} className="text-slate-400" />}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {runs && runs.length >= 50 && <p className="px-4 py-2.5 border-t border-slate-200 text-[12px] text-slate-500">Showing your 50 most recent lists.</p>}
    </section>
  );
}
