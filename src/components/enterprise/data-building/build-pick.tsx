"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, Search, Users, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Checkbox, ScorePill } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { Run } from "@/components/enterprise/data-building/build-view";

type Item = { domain: string; name: string; score: number | null; passed: boolean; confidence: string; reason: string; industry: string; employees: string; location: string; searched: boolean };

const live = (s: string) => s === "queued" || s === "running";

export default function BuildPick({ ctx, runId, onDone }: { ctx: Ctx; runId: string; onDone: () => void }) {
  const [run, setRun] = useState<Run | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [onlyFit, setOnlyFit] = useState(false);
  const [shown, setShown] = useState(100);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    const sp = new URLSearchParams({ actor: ctx.actor, view: "ranked", id: runId });
    fetch(`/api/data-building/builds?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json())
      .then((j: { run?: Run; items?: Item[] }) => { if (off) return; if (j.run) setRun(j.run); if (j.run && !live(j.run.status)) setItems(j.items || []); })
      .catch(() => null);
    return () => { off = true; };
  }, [ctx.actor, runId, tick]);
  useEffect(() => {
    if (run && !live(run.status)) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 4000);
    return () => window.clearTimeout(t);
  }, [run, tick]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((i) => (!onlyFit || i.passed) && (!s || i.name.toLowerCase().includes(s) || i.domain.includes(s) || i.industry.toLowerCase().includes(s)));
  }, [items, q, onlyFit]);
  const fits = (items || []).filter((i) => i.passed).length;
  const visible = list.slice(0, shown);
  const allVisibleOn = visible.length > 0 && visible.every((i) => picked.has(i.domain));
  const toggle = (d: string) => setPicked((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const topN = (n: number) => setPicked(new Set((items || []).slice(0, n).map((i) => i.domain)));

  async function go() {
    if (picked.size === 0) { ctx.say(false, "Select the accounts you want leads for."); return; }
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "findLeads", id: runId, domains: Array.from(picked) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    ctx.say(!!r?.ok, j.message || j.error || "Could not start the lead search.");
    if (r?.ok) onDone();
  }

  if (!run || live(run.status)) {
    const stages = run?.stages || [];
    const done = stages.filter((s) => s.status === "done" || s.status === "skipped").length;
    const pct = stages.length ? Math.round((done / stages.length) * 100) : 5;
    const cur = stages.find((s) => s.status === "running");
    return (
      <div className="bg-white rounded-xl border border-slate-200 px-6 py-8">
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 rounded-xl bg-slate-100 grid place-items-center shrink-0"><Loader2 size={20} className="animate-spin text-slate-700" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold text-slate-900">Scoring your companies</h2>
            <p className="text-[13px] text-slate-500 mt-0.5">{cur ? `${cur.label}${cur.detail ? ` · ${cur.detail}` : ""}` : "Starting…"}</p>
            <div className="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-slate-900 transition-all duration-700" style={{ width: `${Math.max(5, pct)}%` }} /></div>
            <p className="text-[12.5px] text-slate-500 mt-3">No leads are searched yet. When scoring finishes, the accounts appear here, best fit first, for you to choose from. You can leave this page; the build keeps running and you can pick accounts from its results page later.</p>
          </div>
        </div>
      </div>
    );
  }

  if (run.status === "error" || run.status === "cancelled") {
    return <div className="bg-white rounded-xl border border-rose-200 px-6 py-5 text-[13.5px] text-rose-700">{run.message || "Scoring couldn't finish."}</div>;
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 grid place-items-center shrink-0"><CheckCircle2 size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold text-slate-900">{(items || []).length.toLocaleString()} accounts scored · {fits.toLocaleString()} strong fit{fits === 1 ? "" : "s"}</p>
          <p className="text-[12.5px] text-slate-500">Choose the companies to find people for. Harvin finds the number of people you chose at each, following your job titles.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {fits > 0 && <button type="button" onClick={() => setPicked(new Set((items || []).filter((i) => i.passed).map((i) => i.domain)))} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Select strong fits ({fits})</button>}
          {[25, 50, 100].filter((n) => n < (items || []).length).map((n) => <button key={n} type="button" onClick={() => topN(n)} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Top {n}</button>)}
          {picked.size > 0 && <button type="button" onClick={() => setPicked(new Set())} className="h-9 px-3 rounded-lg text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-300 bg-white w-[280px] max-w-full focus-within:border-slate-900">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setShown(100); }} placeholder="Search companies or industry" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          {[["all", "All accounts"], ["fit", "Strong fit only"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setOnlyFit(k === "fit"); setShown(100); }}
              className={cx("h-9 px-3.5 rounded-full border text-[12.5px] font-semibold", (k === "fit") === onlyFit ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{l}</button>
          ))}
          <span className="ml-auto text-[12.5px] text-slate-500">{list.length.toLocaleString()} shown</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-3 w-12"><Checkbox label="Select all shown" checked={allVisibleOn} indeterminate={!allVisibleOn && visible.some((i) => picked.has(i.domain))}
                onChange={() => setPicked((s) => { const n = new Set(s); if (allVisibleOn) visible.forEach((i) => n.delete(i.domain)); else visible.forEach((i) => n.add(i.domain)); return n; })} /></th>
              <th className="px-3 py-3">Company</th><th className="px-3 py-3">Fit</th><th className="px-3 py-3">Industry</th><th className="px-3 py-3">Employees</th><th className="px-3 py-3">Location</th><th className="px-3 py-3">Why</th>
            </tr></thead>
            <tbody>
              {visible.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-[13.5px] text-slate-500">No companies match.</td></tr>}
              {visible.map((i) => {
                const on = picked.has(i.domain);
                return (
                  <tr key={i.domain} onClick={() => toggle(i.domain)} className={cx("border-t border-slate-100 text-[13px] cursor-pointer", on ? "bg-slate-50" : "hover:bg-slate-50/60")}>
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}><Checkbox label={`Select ${i.name}`} checked={on} onChange={() => toggle(i.domain)} /></td>
                    <td className="px-3 py-2.5"><span className="flex items-center gap-2.5 min-w-0"><Logo domain={i.domain} name={i.name} size={26} rounded="rounded-md" /><span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[220px]">{i.name}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[220px]">{i.domain}{i.searched ? " · leads searched" : ""}</span></span></span></td>
                    <td className="px-3 py-2.5"><span className="inline-flex items-center gap-2"><ScorePill n={i.score} />{i.passed && <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">Strong fit</span>}</span></td>
                    <td className="px-3 py-2.5 text-slate-700 max-w-[200px] truncate">{i.industry || "Not available"}</td>
                    <td className="px-3 py-2.5 text-slate-700 tabular-nums">{i.employees || "Not available"}</td>
                    <td className="px-3 py-2.5 text-slate-700 max-w-[180px] truncate">{i.location || "Not available"}</td>
                    <td className="px-3 py-2.5 text-slate-500 max-w-[320px] truncate" title={i.reason}>{i.reason || "Not available"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {list.length > shown && <button type="button" onClick={() => setShown((n) => n + 100)} className="w-full py-3 border-t border-slate-100 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">Show {Math.min(100, list.length - shown)} more</button>}
      </div>

      <div className="sticky bottom-4 z-30">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-5 py-3.5 shadow-[0_12px_40px_rgba(15,23,42,0.18)]">
          <span className="w-9 h-9 rounded-lg bg-slate-100 grid place-items-center shrink-0"><Users size={16} className="text-slate-700" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-slate-900">{picked.size ? `${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"} selected` : "Select accounts to find leads for"}</p>
            <p className="text-[12.5px] text-slate-500">{picked.size ? `Up to ${(picked.size * 5).toLocaleString()} leads, 5 per account · up to ${picked.size.toLocaleString()} credit${picked.size === 1 ? "" : "s"}, 1 per account with leads found.` : "Tick accounts in the list, or use Select strong fits / Top N above."}</p>
          </div>
          <button type="button" onClick={onDone} className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Skip for now</button>
          <button type="button" onClick={() => void go()} disabled={busy || picked.size === 0}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />}Find leads{picked.size ? ` for ${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"}` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
