"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, Loader2, Search, Users, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Checkbox, ColResizer, CompanyLinks, ScorePill, useColumnWidths } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { Run } from "@/components/enterprise/data-building/build-view";

type Item = { domain: string; name: string; score: number | null; passed: boolean; confidence: string; reason: string; industry: string; employees: string; location: string; searched: boolean; funding?: string; revenue?: string; linkedin?: string };
type Bucket = "all" | "strong" | "medium" | "weak";

const bucketOf = (i: Item): Exclude<Bucket, "all"> => (i.passed || (i.score ?? -1) >= 60 ? "strong" : (i.score ?? -1) >= 40 ? "medium" : "weak");
const BUCKETS: Array<{ key: Bucket; label: string; tone: string; dot: string }> = [
  { key: "all", label: "Total accounts", tone: "text-slate-900", dot: "bg-slate-400" },
  { key: "strong", label: "Strong fit", tone: "text-emerald-700", dot: "bg-emerald-500" },
  { key: "medium", label: "Medium fit", tone: "text-amber-700", dot: "bg-amber-500" },
  { key: "weak", label: "Weak fit", tone: "text-rose-700", dot: "bg-rose-500" },
];
const NO_FUNDING = "__none__";

const live = (s: string) => s === "queued" || s === "running";

export default function BuildPick({ ctx, runId, onDone, onPicked }: { ctx: Ctx; runId: string; onDone: () => void; onPicked?: (domains: string[]) => void }) {
  const cw = useColumnWidths("pick-accounts");
  const [run, setRun] = useState<Run | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [bucket, setBucket] = useState<Bucket>("all");
  const [funding, setFunding] = useState("");
  const [shown, setShown] = useState(100);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    const sp = new URLSearchParams({ actor: ctx.actor, view: "ranked", id: runId });
    fetch(`/api/data-building/builds?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json())
      .then((j: { run?: Run; items?: Item[] }) => { if (off) return; if (j.run) setRun(j.run); if (j.run) setItems(live(j.run.status) ? (j.items || []).filter((i) => i.score !== null) : j.items || []); })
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
    return (items || []).filter((i) => (bucket === "all" || bucketOf(i) === bucket)
      && (!funding || (funding === NO_FUNDING ? !i.funding : i.funding === funding))
      && (!s || i.name.toLowerCase().includes(s) || i.domain.includes(s) || i.industry.toLowerCase().includes(s)));
  }, [items, q, bucket, funding]);
  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { all: 0, strong: 0, medium: 0, weak: 0 };
    for (const i of items || []) { c.all += 1; c[bucketOf(i)] += 1; }
    return c;
  }, [items]);
  const fundings = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items || []) m.set(i.funding || NO_FUNDING, (m.get(i.funding || NO_FUNDING) || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => (a[0] === NO_FUNDING ? 1 : b[0] === NO_FUNDING ? -1 : b[1] - a[1]));
  }, [items]);
  const fits = (items || []).filter((i) => i.passed).length;
  const visible = list.slice(0, shown);
  const allVisibleOn = visible.length > 0 && visible.every((i) => picked.has(i.domain));
  const toggle = (d: string) => setPicked((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const topN = (n: number) => setPicked(new Set((items || []).slice(0, n).map((i) => i.domain)));

  async function resume() {
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "resume", id: runId }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    ctx.say(!!r?.ok, j.message || j.error || "Could not resume.");
    if (r?.ok) { setRun(null); setTick((x) => x + 1); }
  }

  async function go() {
    if (picked.size === 0) { ctx.say(false, "Select the accounts you want leads for."); return; }
    if (onPicked) { onPicked(Array.from(picked)); return; }
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "findLeads", id: runId, domains: Array.from(picked) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    ctx.say(!!r?.ok, j.message || j.error || "Could not start the lead search.");
    if (r?.ok) onDone();
  }

  const stillRunning = !!run && live(run.status);
  if (!run || (stillRunning && (items || []).length === 0)) {
    const stages = (run?.stages || []).filter((st) => st.key !== "find_leads" && st.key !== "enrich_leads");
    const done = stages.filter((st) => st.status === "done" || st.status === "skipped").length;
    const pct = stages.length ? Math.round((done / stages.length) * 100) : 0;
    const cur = stages.find((st) => st.status === "running");
    const found = Number(run?.counts?.discovered || 0);
    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-slate-900">Finding companies</h2>
            <p className="text-[13px] text-slate-500 mt-0.5">{cur ? `${cur.label}${cur.detail ? ` · ${cur.detail}` : ""}` : "Starting…"}</p>
          </div>
          <div className="text-right">
            <p className="text-[22px] font-semibold text-slate-900 tabular-nums leading-none">{found.toLocaleString()}</p>
            <p className="text-[12px] text-slate-500 mt-1">companies found</p>
          </div>
        </div>
        <div className="px-6 pt-4">
          <div className="flex items-center justify-between text-[12px] text-slate-500 mb-1.5"><span>{done} of {stages.length || "…"} steps</span><span className="tabular-nums">{pct}%</span></div>
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#C94C1E] transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
        </div>
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 px-6 py-4">
          {stages.map((st, i) => {
            const ok = st.status === "done" || st.status === "skipped";
            const now = st.status === "running";
            return (
              <li key={st.key} className="flex items-center gap-2">
                {i > 0 && <span className={cx("w-6 h-px", ok || now ? "bg-[#C94C1E]/40" : "bg-slate-200")} />}
                <span className={cx("w-5 h-5 rounded-full grid place-items-center text-[11px] font-semibold shrink-0", ok ? "bg-[#C94C1E] text-white" : now ? "border border-[#C94C1E] text-[#C94C1E]" : "border border-slate-300 text-slate-400")}>
                  {ok ? <Check size={11} strokeWidth={3} /> : i + 1}
                </span>
                <span className={cx("text-[12.5px] whitespace-nowrap", now ? "font-semibold text-slate-900" : ok ? "text-slate-600" : "text-slate-400")}>{st.label}</span>
                {now && <Loader2 size={12} className="animate-spin text-slate-400" />}
              </li>
            );
          })}
        </ol>
        <p className="px-6 pb-5 text-[12.5px] text-slate-500 border-t border-slate-100 pt-3">No people are searched yet. When scoring finishes, the companies appear here, best fit first, for you to pick from. You can leave this page; the list keeps running.</p>
      </div>
    );
  }

  if (run.status === "error" || run.status === "cancelled" || run.status === "draft") {
    return (
      <div className="bg-white rounded-xl border border-amber-200 px-6 py-5 flex flex-wrap items-center gap-3">
        <span className="inline-flex h-6 items-center rounded-md bg-amber-50 border border-amber-200 px-2 text-[11.5px] font-bold text-amber-700">DRAFT</span>
        <p className="flex-1 min-w-0 text-[13.5px] text-slate-700">{run.message || "This list stopped before it finished. Everything found so far is saved as a draft."}</p>
        <button type="button" onClick={() => void resume()} className="h-9 px-4 rounded-lg bg-[#C94C1E] text-white text-[13px] font-semibold hover:bg-[#A93D18]">Resume</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {stillRunning && (
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 flex items-center gap-2.5">
          <Loader2 size={14} className="animate-spin text-[#C94C1E] shrink-0" />
          <p className="min-w-0 flex-1 text-[13px] font-semibold text-slate-800 truncate">Still finding companies · {(items || []).length.toLocaleString()} so far</p>
          <span className="text-[12px] text-slate-500 truncate">{run.stages.find((st) => st.status === "running")?.label || ""}</span>
        </div>
      )}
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

      <div className="grid grid-cols-2 @min-[760px]:grid-cols-4 sm:grid-cols-4 gap-3">
        {BUCKETS.map((b) => {
          const active = bucket === b.key;
          return (
            <button key={b.key} type="button" onClick={() => { setBucket(active && b.key !== "all" ? "all" : b.key); setShown(100); }} aria-pressed={active}
              className={cx("text-left rounded-xl border px-4 py-3.5 transition-colors", active ? "border-[#C94C1E] bg-[#FEF6F1] ring-1 ring-[#C94C1E]/30" : "border-slate-200 bg-white hover:bg-slate-50")}>
              <p className="text-[12.5px] font-medium text-slate-500 flex items-center gap-1.5"><span className={cx("w-2 h-2 rounded-full", b.dot)} />{b.label}</p>
              <p className={cx("text-[24px] font-bold tabular-nums mt-1", b.tone)}>{counts[b.key].toLocaleString()}</p>
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-300 bg-white w-[280px] max-w-full focus-within:border-slate-900">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setShown(100); }} placeholder="Search companies or industry" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <span className="relative">
            <select value={funding} onChange={(e) => { setFunding(e.target.value); setShown(100); }} aria-label="Funding"
              className="appearance-none h-10 pl-3 pr-8 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-700 focus:outline-none focus:border-slate-900">
              <option value="">Funding: Any</option>
              {fundings.map(([f, n]) => <option key={f} value={f}>{f === NO_FUNDING ? "Not available" : f} ({n.toLocaleString()})</option>)}
            </select>
          </span>
          <span className="ml-auto text-[12.5px] text-slate-500">{list.length.toLocaleString()} shown</span>
        </div>
        <div className="overflow-auto max-h-[calc(100vh-280px)]">
          <table className="w-full min-w-[980px]">
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
              <th className="px-4 py-3 w-12 min-w-[48px] max-w-[48px] left-0 !z-20"><Checkbox label="Select all shown" checked={allVisibleOn} indeterminate={!allVisibleOn && visible.some((i) => picked.has(i.domain))}
                onChange={() => setPicked((s) => { const n = new Set(s); if (allVisibleOn) visible.forEach((i) => n.delete(i.domain)); else visible.forEach((i) => n.add(i.domain)); return n; })} /></th>
              <th className="px-4 py-3 left-12 !z-20 !shadow-[inset_-1px_0_0_#e2e8f0,inset_0_-1px_0_#e2e8f0]" style={cw.colStyle("company")}>Company<ColResizer {...cw.handle("company")} /></th><th className="px-4 py-3" style={cw.colStyle("fit")}>Fit<ColResizer {...cw.handle("fit")} /></th><th className="px-4 py-3" style={cw.colStyle("industry")}>Industry<ColResizer {...cw.handle("industry")} /></th><th className="px-4 py-3" style={cw.colStyle("employees")}>Employees<ColResizer {...cw.handle("employees")} /></th><th className="px-4 py-3" style={cw.colStyle("revenue")}>Revenue<ColResizer {...cw.handle("revenue")} /></th><th className="px-4 py-3" style={cw.colStyle("funding")}>Funding<ColResizer {...cw.handle("funding")} /></th><th className="px-4 py-3" style={cw.colStyle("location")}>Location<ColResizer {...cw.handle("location")} /></th><th className="px-4 py-3" style={cw.colStyle("why")}>Why<ColResizer {...cw.handle("why")} /></th>
            </tr></thead>
            <tbody>
              {visible.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-[13.5px] text-slate-500">No companies match.</td></tr>}
              {visible.map((i) => {
                const on = picked.has(i.domain);
                return (
                  <tr key={i.domain} onClick={() => toggle(i.domain)} className={cx("group border-t border-slate-100 text-[13px] cursor-pointer", on ? "bg-slate-50" : "hover:bg-slate-50")}>
                    <td className={cx("sticky left-0 z-[5] w-12 min-w-[48px] max-w-[48px] px-4 py-2.5", on ? "bg-slate-50" : "bg-white group-hover:bg-slate-50")} onClick={(e) => e.stopPropagation()}><Checkbox label={`Select ${i.name}`} checked={on} onChange={() => toggle(i.domain)} /></td>
                    <td className={cx("sticky left-12 z-[5] px-4 py-2.5 shadow-[inset_-1px_0_0_#e2e8f0]", on ? "bg-slate-50" : "bg-white group-hover:bg-slate-50")} style={cw.colStyle("company")}><span className="flex items-center gap-2.5 min-w-0"><Logo domain={i.domain} name={i.name} size={26} rounded="rounded-md" /><span className="min-w-0"><span className="flex items-center gap-1.5"><span className="font-semibold text-slate-900 truncate max-w-[200px]">{i.name}</span><CompanyLinks linkedin={i.linkedin} domain={i.domain} name={i.name} /></span><span className="block text-[11.5px] text-slate-400 truncate max-w-[220px]">{i.domain}{i.searched ? " · leads searched" : ""}</span></span></span></td>
                    <td className="px-4 py-2.5" style={cw.colStyle("fit")}><ScorePill n={i.score} reason={i.reason || ""} /></td>
                    <td className="px-4 py-2.5 text-slate-700 max-w-[200px] truncate" style={cw.colStyle("industry")}>{i.industry || "Not available"}</td>
                    <td className="px-4 py-2.5 text-slate-700 tabular-nums" style={cw.colStyle("employees")}>{i.employees || "Not available"}</td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap" style={cw.colStyle("revenue")}>{i.revenue || "Not available"}</td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap" style={cw.colStyle("funding")}>{i.funding || "Not available"}</td>
                    <td className="px-4 py-2.5 text-slate-700 max-w-[180px] truncate" style={cw.colStyle("location")}>{i.location || "Not available"}</td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-[320px] truncate" style={cw.colStyle("why")} title={i.reason}>{i.reason || "Not available"}</td>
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
            <p className="text-[12.5px] text-slate-500">{picked.size ? (onPicked ? "Next, choose the job titles, how many people per company and their location." : `Harvin finds people at ${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"} · 0.5 credit per lead found.`) : "Tick accounts in the list, or use Select strong fits / Top N above."}</p>
          </div>
          <button type="button" onClick={onDone} className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">{onPicked ? "Open the list" : "Skip for now"}</button>
          <button type="button" onClick={() => void go()} disabled={busy || picked.size === 0}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />}{onPicked ? "Next: lead details" : "Find leads"}{picked.size ? ` for ${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"}` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
