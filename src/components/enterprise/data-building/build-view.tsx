"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clock, ExternalLink, Loader2, Search, Sparkles, Square, Users, Wand2, X,
} from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { LinkedInGlyph, Pager } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, ScorePill } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Stage = { key: string; label: string; status: "pending" | "running" | "done" | "skipped" | "error"; detail: string; startedAt: string | null; endedAt: string | null };
export type Run = {
  id: string; name: string; journey: "enrich" | "generate"; status: string; stages: Stage[]; counts: Record<string, number>; estimateMinutes: number;
  message: string; errors: string[]; createdAt: string | null; startedAt: string | null; finishedAt: string | null; workspace: string; actorName: string;
  addedToTal: number; batches: { total: number; done: number }; scoring: boolean;
};
type Cell = { value: string; state: "uploaded" | "enriched" | "estimated" | "missing" };
type Lead = { key: string; source: string; tier: string; name: string; fields: Record<string, Cell> };
type Item = {
  domain: string; name: string; source: string; score: number | null; confidence: string; reason: string; passed: boolean | null; excluded: string; inTal: boolean;
  fields: Record<string, Cell>; leads: Lead[];
};
type Results = {
  run: Run; accountFields: Array<{ key: string; label: string }>; leadFields: Array<{ key: string; label: string }>;
  counts: { all: number; fit: number; excluded: number; added: number }; total: number; page: number; pages: number; per: number; items: Item[];
};

const live = (s: string) => s === "queued" || s === "running";

function fmtDur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function Orb({ journey }: { journey: "enrich" | "generate" }) {
  const c = journey === "enrich" ? "#C94C1E" : "#4F46E5";
  return (
    <div className="relative w-40 h-40 mx-auto" aria-hidden>
      <span className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ background: c }} />
      <span className="absolute inset-4 rounded-full opacity-25 animate-pulse" style={{ background: c }} />
      <svg viewBox="0 0 160 160" className="absolute inset-0 animate-spin [animation-duration:6s]">
        <circle cx="80" cy="80" r="70" fill="none" stroke={c} strokeOpacity="0.25" strokeWidth="2" strokeDasharray="4 10" />
        <circle cx="80" cy="10" r="5" fill={c} />
      </svg>
      <svg viewBox="0 0 160 160" className="absolute inset-0 animate-spin [animation-duration:10s] [animation-direction:reverse]">
        <circle cx="80" cy="80" r="52" fill="none" stroke={c} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="20 14" />
        <circle cx="132" cy="80" r="4" fill={c} />
      </svg>
      <span className="absolute inset-[46px] rounded-full grid place-items-center text-white shadow-lg" style={{ background: c }}>
        {journey === "enrich" ? <Sparkles size={28} /> : <Wand2 size={28} />}
      </span>
    </div>
  );
}

function Progress({ ctx, run, onCancel, cancelling }: { ctx: Ctx; run: Run; onCancel: () => void; cancelling: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  const started = run.startedAt ? new Date(run.startedAt).getTime() : run.createdAt ? new Date(run.createdAt).getTime() : now;
  const elapsed = now - started;
  const done = run.stages.filter((s) => s.status === "done" || s.status === "skipped").length;
  const pct = Math.round((done / Math.max(1, run.stages.length)) * 100);
  const remaining = Math.max(0, run.estimateMinutes * 60000 - elapsed);
  const current = run.stages.find((s) => s.status === "running") || run.stages.find((s) => s.status === "pending");
  void ctx;
  return (
    <div className="grid grid-cols-1 @min-[1000px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-6 items-start">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center overflow-hidden">
        <Orb journey={run.journey} />
        <p className="mt-6 text-[20px] font-bold text-slate-900">{run.status === "queued" ? "Starting your build…" : current?.label || "Finishing up…"}</p>
        <p className="mt-1.5 text-[13.5px] text-slate-500 min-h-[20px]">{current?.detail || "This runs in the background. You can leave and come back any time."}</p>
        <div className="mt-6 h-2.5 rounded-full bg-slate-100 overflow-hidden">
          <div className={cx("h-full rounded-full transition-all duration-700", run.journey === "enrich" ? "bg-[#C94C1E]" : "bg-indigo-600")} style={{ width: `${Math.max(4, pct)}%` }} />
        </div>
        <div className="mt-3 flex items-center justify-between text-[12.5px] text-slate-500">
          <span>{pct}% · step {Math.min(run.stages.length, done + 1)} of {run.stages.length}</span>
          <span className="tabular-nums">{fmtDur(elapsed)} elapsed</span>
        </div>
        <div className="mt-6 grid grid-cols-3 gap-3 text-left">
          {[
            ["Estimated total", `~${run.estimateMinutes < 60 ? `${run.estimateMinutes} min` : `${Math.round(run.estimateMinutes / 6) / 10} h`}`],
            ["Time left", remaining > 0 ? `~${fmtDur(remaining)}` : "Almost done"],
            ["Batches", `${run.batches.done}/${run.batches.total || "–"}`],
          ].map(([k, v]) => <div key={k} className="rounded-xl bg-slate-50 px-3 py-2.5"><p className="text-[11.5px] text-slate-500">{k}</p><p className="text-[15px] font-bold text-slate-900 mt-0.5">{v}</p></div>)}
        </div>
        <p className="mt-5 text-[12px] text-slate-400">The time depends on how many accounts there are and how busy the enrichment service is. It&apos;s measured live, so the estimate gets better as each batch finishes.</p>
        <button type="button" onClick={onCancel} disabled={cancelling} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-50"><Square size={13} />Stop this build</button>
      </section>
      <section className="bg-white rounded-2xl border border-slate-200/80 p-6">
        <h3 className="text-[16px] font-bold text-slate-900 mb-4">What Harvin is doing</h3>
        <ol className="space-y-1">
          {run.stages.map((s, i) => (
            <li key={s.key} className={cx("flex gap-4 rounded-xl px-3 py-3 transition-colors", s.status === "running" && (run.journey === "enrich" ? "bg-[#FFF7F3]" : "bg-indigo-50/60"))}>
              <span className={cx("w-8 h-8 rounded-full grid place-items-center shrink-0 text-[13px] font-bold",
                s.status === "done" ? "bg-emerald-500 text-white" : s.status === "skipped" ? "bg-slate-200 text-slate-500" : s.status === "error" ? "bg-rose-500 text-white"
                  : s.status === "running" ? (run.journey === "enrich" ? "bg-[#C94C1E] text-white" : "bg-indigo-600 text-white") : "bg-slate-100 text-slate-400")}>
                {s.status === "done" ? <Check size={16} strokeWidth={3} /> : s.status === "running" ? <Loader2 size={16} className="animate-spin" /> : s.status === "error" ? <X size={15} /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cx("text-[14px] font-semibold", s.status === "pending" ? "text-slate-400" : "text-slate-900")}>{s.label}</p>
                {s.detail && <p className="text-[12.5px] text-slate-500 mt-0.5">{s.detail}</p>}
              </div>
              {s.startedAt && s.endedAt && <span className="text-[11.5px] text-slate-400 whitespace-nowrap self-center">{fmtDur(new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime())}</span>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function CellView({ c, link }: { c: Cell | undefined; link?: boolean }) {
  if (!c || c.state === "missing") return <span className="text-slate-300" title="Not available">—</span>;
  const href = /^https?:\/\//i.test(c.value) ? c.value : `https://${c.value}`;
  const body = link ? <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-indigo-600 hover:underline"><LinkedInGlyph size={14} />Open</a> : <span className="truncate">{c.value}</span>;
  return (
    <span className={cx("inline-flex items-center gap-1.5 max-w-[200px] rounded-md px-1.5 py-0.5 -mx-1.5",
      c.state === "enriched" ? "bg-indigo-50 text-indigo-800" : c.state === "estimated" ? "bg-amber-50 text-amber-800" : "text-slate-700")}
      title={c.state === "enriched" ? `Filled by Harvin: ${c.value}` : c.state === "estimated" ? `AI estimate, not saved: ${c.value}` : c.value}>
      {c.state === "enriched" && <Sparkles size={11} className="shrink-0" />}
      {body}
      {c.state === "estimated" && <span className="text-[10px] font-bold uppercase">est.</span>}
    </span>
  );
}

const SHOW_ACCT = ["category", "business_type", "employee_count", "location", "country", "company_linkedin_url"];

function ResultsView({ ctx, id, run }: { ctx: Ctx; id: string; run: Run }) {
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [data, setData] = useState<Results | null>(null);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => {
    let off = false;
    const sp = new URLSearchParams({ actor: ctx.actor, view: "results", id, q: debQ, filter, page: String(page), per: String(per) });
    fetch(`/api/data-building/builds?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).then((j: Results) => { if (!off && j.items) setData(j); }).catch(() => null);
    return () => { off = true; };
  }, [ctx.actor, id, debQ, filter, page, per, tick]);

  const items = data?.items || [];
  const selectable = items.filter((i) => !i.inTal && !i.excluded);
  const allOn = selectable.length > 0 && selectable.every((i) => picked.has(i.domain));
  const leadsMoving = Array.from(picked.values()).reduce((a, b) => a + b, 0);
  const fields = useMemo(() => (data?.accountFields || []).filter((f) => SHOW_ACCT.includes(f.key)), [data]);
  const c = data?.counts;
  const leadsFound = run.counts.leadsFound || 0;

  async function add(all = false) {
    if (!all && picked.size === 0) { ctx.say(false, "Select the accounts you want in your Active TAL."); return; }
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "addToTal", id, domains: Array.from(picked.keys()), all }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    ctx.say(!!r?.ok, j.message || j.error || "Could not add these accounts.");
    if (r?.ok) { setPicked(new Map()); setTick((t) => t + 1); ctx.refresh(); }
  }

  const kpi = (label: string, value: number | string, tone = "text-slate-900") => (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-5 py-4 min-w-0"><p className="text-[13px] text-slate-500 truncate">{label}</p><p className={cx("text-[26px] font-bold leading-none mt-2 tabular-nums", tone)}>{typeof value === "number" ? value.toLocaleString() : value}</p></div>
  );

  return (
    <div>
      <div className="grid grid-cols-2 @min-[800px]:grid-cols-3 @min-[1100px]:grid-cols-6 gap-4 mb-5">
        {kpi("Accounts", c?.all ?? "…")}
        {kpi("Strong ICP fit", c?.fit ?? "…", "text-emerald-600")}
        {kpi("Leads found", leadsFound, "text-indigo-600")}
        {kpi("Fields filled", run.counts.fieldsFilled || 0, "text-indigo-600")}
        {kpi(run.journey === "enrich" ? "LinkedIn profiles filled" : "Excluded", run.journey === "enrich" ? run.counts.linkedinFilled || 0 : c?.excluded ?? 0)}
        {kpi("Added to Active TAL", c?.added ?? 0, "text-[#C94C1E]")}
      </div>
      {run.message && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-800 flex items-center gap-2"><CircleAlert size={15} />{run.message}</p>}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[360px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts or domains…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
          </label>
          {[["all", "All accounts"], ["fit", "Strong fit"], ["pending", "Not in TAL yet"], ["excluded", "Excluded"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setFilter(k); setPage(1); }}
              className={cx("h-9 px-3.5 rounded-full border text-[13px] font-semibold", filter === k ? "border-[#C94C1E] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{l}</button>
          ))}
          <div className="ml-auto flex items-center gap-3 text-[12px] text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-indigo-100" />Filled by Harvin</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-100" />AI estimate (not saved)</span>
            <span className="inline-flex items-center gap-1.5"><span className="text-slate-300">—</span>Unavailable</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full" style={{ minWidth: 760 + fields.length * 140 }}>
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 bg-slate-50/70 border-b border-slate-200">
              <th className="px-3 py-3 w-12"><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && selectable.some((i) => picked.has(i.domain))}
                onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) selectable.forEach((i) => n.delete(i.domain)); else selectable.forEach((i) => n.set(i.domain, i.leads.length)); return n; })} /></th>
              <th className="px-3 py-3">Company</th><th className="px-3 py-3">Fit</th>
              {fields.map((f) => <th key={f.key} className="px-3 py-3 whitespace-nowrap">{f.label}</th>)}
              <th className="px-3 py-3">Leads</th><th className="px-3 py-3">Status</th>
            </tr></thead>
            <tbody>
              {!data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={fields.length + 5} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
              {data && items.length === 0 && <tr><td colSpan={fields.length + 5} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No accounts here.</td></tr>}
              {items.map((a) => {
                const on = picked.has(a.domain);
                const isOpen = open.has(a.domain);
                const can = !a.inTal && !a.excluded;
                return (
                  <FragmentRow key={a.domain}>
                    <tr className={cx("border-b border-slate-100 align-middle", on && "bg-[#FFFAF7]")}>
                      <td className="px-3 py-3">{can ? <Checkbox label={`Select ${a.name}`} checked={on} onChange={() => setPicked((m) => { const n = new Map(m); if (on) n.delete(a.domain); else n.set(a.domain, a.leads.length); return n; })} /> : <span className="w-[18px] inline-block" />}</td>
                      <td className="px-3 py-3"><span className="flex items-center gap-3 min-w-0"><Logo domain={a.domain} name={a.name} size={32} rounded="rounded-lg" /><span className="min-w-0"><span className="block text-[14px] font-semibold text-slate-900 truncate max-w-[220px]">{a.name}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[220px]">{a.domain}{a.source === "from_leads" ? " · from your leads" : a.source === "discovered" ? " · discovered" : ""}</span></span></span></td>
                      <td className="px-3 py-3" title={a.reason}><span className="inline-flex items-center gap-2"><ScorePill n={a.score} />{a.confidence && <span className="text-[11.5px] text-slate-400 capitalize">{a.confidence}</span>}</span></td>
                      {fields.map((f) => <td key={f.key} className="px-3 py-3 text-[13px]"><CellView c={a.fields[f.key]} link={f.key === "company_linkedin_url"} /></td>)}
                      <td className="px-3 py-3">
                        <button type="button" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(a.domain)) n.delete(a.domain); else n.add(a.domain); return n; })} disabled={a.leads.length === 0}
                          className={cx("inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12.5px] font-semibold", a.leads.length ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-100" : "bg-slate-50 text-slate-400")}>
                          <Users size={13} />{a.leads.length}{a.leads.length > 0 && (isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                        </button>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {a.inTal ? <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-50 text-emerald-700 text-[12.5px] font-semibold"><CheckCircle2 size={13} />In Active TAL</span>
                          : a.excluded ? <span className="inline-flex items-center h-7 px-2.5 rounded-lg bg-rose-50 text-rose-600 text-[12.5px] font-semibold">{a.excluded}</span>
                            : <span className="inline-flex items-center h-7 px-2.5 rounded-lg bg-slate-100 text-slate-600 text-[12.5px] font-semibold">Recommendation</span>}
                      </td>
                    </tr>
                    {isOpen && a.leads.length > 0 && (
                      <tr className="bg-slate-50/60 border-b border-slate-100">
                        <td />
                        <td colSpan={fields.length + 4} className="px-3 py-3">
                          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                            <table className="w-full">
                              <thead><tr className="text-left text-[12px] font-semibold text-slate-500 bg-slate-50"><th className="px-3 py-2">Lead</th><th className="px-3 py-2">Title</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">LinkedIn</th><th className="px-3 py-2">Source</th></tr></thead>
                              <tbody>
                                {a.leads.map((l) => (
                                  <tr key={l.key} className="border-t border-slate-100 text-[13px]">
                                    <td className="px-3 py-2"><span className="flex items-center gap-2"><Avatar name={l.name} size={24} /><span className="font-semibold text-slate-800">{l.name || "—"}</span></span></td>
                                    <td className="px-3 py-2"><CellView c={l.fields.job_title} /></td>
                                    <td className="px-3 py-2"><CellView c={l.fields.email} /></td>
                                    <td className="px-3 py-2"><CellView c={l.fields.linkedin_url} link /></td>
                                    <td className="px-3 py-2"><span className={cx("inline-flex h-6 px-2 items-center rounded-md text-[11.5px] font-semibold", l.source === "found" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600")}>{l.source === "found" ? `Found${l.tier ? ` · ${l.tier}` : ""}` : "Your sheet"}</span></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} accounts`} />}
      </section>

      <div className="sticky bottom-4 z-30 mt-5" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        <div>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 backdrop-blur px-5 py-3.5 shadow-[0_12px_40px_rgba(15,23,42,0.18)]">
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-bold text-slate-900">{picked.size ? `${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"} selected` : "Select the accounts you want to work"}</p>
              <p className="text-[12.5px] text-slate-500">{picked.size ? `${leadsMoving.toLocaleString()} lead${leadsMoving === 1 ? "" : "s"} move with them. Unselected accounts stay in New Recommendations.` : "Their leads move with them. Everything else stays in New Recommendations."}</p>
            </div>
            {(c?.fit || 0) > 0 && <Btn onClick={() => add(true)} busy={busy} className="h-11">Add all strong fits</Btn>}
            <Btn variant="primary" onClick={() => add(false)} busy={busy} disabled={picked.size === 0} className="h-11 px-6">Add Selected Accounts to Active TAL</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export default function BuildView({ ctx, id, onBack }: { ctx: Ctx; id: string; onBack: () => void }) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [showProgress, setShowProgress] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/data-building/builds?view=run&id=${encodeURIComponent(id)}&actor=${encodeURIComponent(ctx.actor)}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (off) return; if (!r.ok) setError(j.error || "Could not load this build."); else setRun(j.run); })
      .catch(() => { if (!off) setError("Could not load this build."); });
    return () => { off = true; };
  }, [ctx.actor, id, tick]);
  useEffect(() => {
    if (!run || !live(run.status)) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 4000);
    return () => window.clearTimeout(t);
  }, [run, tick]);

  async function cancel() {
    setCancelling(true);
    await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "cancel", id }) }).catch(() => null);
    setCancelling(false);
    setTick((x) => x + 1);
  }

  const running = run ? live(run.status) : false;
  return (
    <div className="max-w-[1600px]">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800 mb-2"><ArrowLeft size={15} />All builds</button>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-700">{error}</p>}
      {!run && !error && <div className="h-80 rounded-2xl bg-slate-100 animate-pulse" />}
      {run && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0", run.journey === "enrich" ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-indigo-50 text-indigo-600")}>{run.journey === "enrich" ? <Building2 size={21} /> : <Wand2 size={21} />}</span>
              <div className="min-w-0">
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400">{run.journey === "enrich" ? "Enrich existing data" : "Generate from scratch"}{run.workspace ? ` · ${run.workspace}` : ""}</p>
                <h1 className="text-[26px] leading-tight font-bold text-slate-900 tracking-tight truncate">{running ? run.name : `Results: ${run.name}`}</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!running && <Btn onClick={() => setShowProgress((s) => !s)} icon={<Clock size={15} />}>{showProgress ? "Hide steps" : "Show steps"}</Btn>}
              {!running && <Btn onClick={() => ctx.go("candidates")} icon={<ExternalLink size={15} />}>New Recommendations</Btn>}
            </div>
          </div>
          {running && <Progress ctx={ctx} run={run} onCancel={cancel} cancelling={cancelling} />}
          {!running && run.status === "cancelled" && <p className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13.5px] text-slate-700">{run.message || "This build was stopped."}</p>}
          {!running && run.status === "error" && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-700">{run.message || "This build couldn't finish."} {run.errors[0] ? `(${run.errors[0]})` : ""}</p>}
          {!running && showProgress && <div className="mb-6"><StepsList run={run} /></div>}
          {!running && <ResultsView ctx={ctx} id={id} run={run} />}
        </>
      )}
    </div>
  );
}

function StepsList({ run }: { run: Run }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
      <ol className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-x-6 gap-y-2">
        {run.stages.map((s) => (
          <li key={s.key} className="flex items-start gap-3 text-[13.5px]">
            {s.status === "done" ? <CheckCircle2 size={17} className="text-emerald-500 mt-0.5 shrink-0" /> : s.status === "error" ? <CircleAlert size={17} className="text-rose-500 mt-0.5 shrink-0" /> : <CircleAlert size={17} className="text-slate-300 mt-0.5 shrink-0" />}
            <span><b className="text-slate-800">{s.label}</b>{s.detail ? <span className="text-slate-500"> · {s.detail}</span> : null}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
