"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, Loader2, Mail, Pause, Phone, Play, RefreshCw, Search, Sparkles, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Chip = { kind: string; label: string };
type Company = { oid: string; name: string; domain: string; linkedinUrl: string; industry: string; country: string; city: string; employees: number | null; founded: number | null; tech: string[]; keywords: string[]; parentName: string; score: number; why: string[] };
type Person = { key: string; name: string; title: string; linkedin: string; hasEmail: boolean; hasPhone: boolean };
type Result = {
  parsed: { chips: Chip[]; ignored: string[] } | null; total: number; matched: number; companies: Company[]; nameMatches: Company[];
  people: Record<string, Person[]> | null; tookMs: { keyword: number; vector: number; merge: number; total: number };
};
type Status = {
  embedder: string; shards: number; rssBytes: number;
  sync: { status: string; loaded: number; liveEvents: number; lastEventAt: string | null; loadFinishedAt: string | null; error: string };
  people: { rows: number; error: string };
  totals: { companies: number; vectors: number; delta: number; diskBytes: number };
};

const EXAMPLES = [
  "B2B SaaS companies in India with 50-200 employees using AWS, with their CTOs and decision makers",
  "Payment gateways in Southeast Asia with more than 500 employees",
  "D2C skincare brands in India using Shopify",
  "Logistics companies in Europe with a team in India",
];
const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-US") : "—");
const gb = (b: number) => `${(b / 1e9).toFixed(2)} GB`;
const light = "h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50";
const CHIP: Record<string, string> = {
  text: "bg-slate-100 text-slate-700 border-slate-200", country: "bg-sky-50 text-sky-800 border-sky-200", staff: "bg-sky-50 text-sky-800 border-sky-200",
  employees: "bg-violet-50 text-violet-800 border-violet-200", revenue: "bg-violet-50 text-violet-800 border-violet-200", founded: "bg-violet-50 text-violet-800 border-violet-200",
  tech: "bg-emerald-50 text-emerald-800 border-emerald-200", people: "bg-amber-50 text-amber-800 border-amber-200", subsidiaries: "bg-slate-100 text-slate-700 border-slate-200",
  ignored: "bg-rose-50 text-rose-700 border-rose-200",
};

export default function HarvinSearch() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const admin = user?.role === "superadmin";
  const [q, setQ] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [suggest, setSuggest] = useState<Company[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  const loadStatus = useCallback(async () => {
    if (!actor || !admin) return;
    try {
      const r = await fetch(`/api/admin/harvin-search?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok) setStatus(j); else setErr(j.error || "Couldn't load the search status.");
    } catch { setErr("Couldn't reach the search service."); }
  }, [actor, admin]);
  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => {
    if (status?.sync.status !== "loading") return;
    const t = window.setInterval(() => void loadStatus(), 8_000);
    return () => window.clearInterval(t);
  }, [status?.sync.status, loadStatus]);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/admin/harvin-search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j.error || "Something went wrong. Try again."));
    return j;
  }

  async function run(text = q, offset = 0) {
    if (!text.trim()) return;
    setOpen(false); setBusy("search"); setErr("");
    try {
      const j = await post({ action: "search", q: text, limit: 25, offset }) as Result;
      setResult((prev) => (offset && prev ? { ...j, companies: [...prev.companies, ...j.companies], people: { ...(prev.people || {}), ...(j.people || {}) } } : j));
    } catch (e) { setErr(e instanceof Error ? e.message : "Search failed. Try again."); }
    finally { setBusy(""); }
  }

  function onType(v: string) {
    setQ(v);
    if (timer.current) window.clearTimeout(timer.current);
    if (v.trim().length < 2 || v.trim().split(/\s+/).length > 4) { setSuggest([]); return; }
    timer.current = window.setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/harvin-search?actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(v.trim())}`, { cache: "no-store" });
        const j = await r.json();
        if (r.ok) { setSuggest(j.hits || []); setOpen(true); }
      } catch { setSuggest([]); }
    }, 150);
  }

  async function syncAction(action: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action); setErr("");
    try { await post({ action }); await loadStatus(); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't update the sync."); }
    finally { setBusy(""); }
  }

  const st = status?.sync;
  const syncLabel = !st ? "" : st.status === "loading" ? `Indexing companies: ${n(st.loaded)} so far.`
    : st.status === "live" ? "Live. Every change in the harvest database is indexed within seconds."
    : st.status === "paused" ? "Sync is paused." : st.status === "error" ? "Sync stopped with an error." : "Not indexed yet.";

  return (
    <div className="p-6 space-y-5 max-w-[1280px] @container">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center"><Sparkles size={18} /></span>
        <div className="flex-1 min-w-[260px]">
          <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Harvin Search {admin && <span className="ml-1 align-middle text-[11px] font-semibold uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">Test</span>}</h1>
          <p className="text-[12px] text-slate-500">Describe the companies you want in plain English, or type a company name. Filters, typo-tolerant names and lookalikes in one search. No credits are used.</p>
        </div>
      </div>

      {status && (
        <section className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex-1 min-w-[260px]">
            <p className="text-[13px] font-semibold text-slate-800">{syncLabel}</p>
            <p className="text-[12px] text-slate-500 tabular-nums">{n(status.totals.companies)} companies · {n(status.totals.vectors - status.totals.delta)} in the vector index{status.totals.delta ? ` + ${n(status.totals.delta)} recent` : ""} · {n(status.people.rows)} contacts · {status.shards} shards · {gb(status.totals.diskBytes)} on disk · {Math.round(status.rssBytes / 1e6)} MB memory · {status.embedder}</p>
            {(st?.error || status.people.error) && <p className="text-[12px] text-rose-600 break-words">{st?.error || status.people.error}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {st?.status === "loading" || st?.status === "live" ? (
              <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-pause")}>{busy === "sync-pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause sync</button>
            ) : (
              <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-resume")}>{busy === "sync-resume" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}Resume sync</button>
            )}
            <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-full", "Re-index every company in the harvest database? Search keeps working while it runs.")}>{busy === "sync-full" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Re-index all</button>
          </div>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <form className="relative" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => onType(e.target.value)} onFocus={() => suggest.length && setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            placeholder="Describe the companies you want, or type a company name"
            className="w-full h-11 pl-9 pr-28 rounded-lg border border-slate-300 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-400" />
          <button type="submit" disabled={busy === "search" || !q.trim()} className="absolute right-1.5 top-1.5 h-8 px-4 rounded-md bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy === "search" ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}Search
          </button>
          {open && suggest.length > 0 && (
            <ul className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
              {suggest.map((s) => (
                <li key={s.oid}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(s.name); void run(s.name); }} className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-3">
                    <Building2 size={14} className="text-slate-400 shrink-0" />
                    <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-slate-800">{s.name} <span className="font-normal text-slate-500">{s.domain}</span></span>
                    <span className="text-[12px] text-slate-500 tabular-nums">{s.country} · {n(s.employees)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => { setQ(e); void run(e); }} className="text-[12px] px-2.5 py-1 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 text-left">{e}</button>)}
        </div>
      </section>

      {err && <p className="text-[13px] text-rose-600">{err}</p>}

      {result && (
        <section className="space-y-3">
          {result.parsed && result.parsed.chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-slate-500">Searched for</span>
              {result.parsed.chips.map((c, i) => <span key={i} className={`text-[12px] font-semibold px-2 py-0.5 rounded-md border ${CHIP[c.kind] || CHIP.text}`}>{c.label}</span>)}
            </div>
          )}
          {result.parsed?.ignored?.map((t) => <p key={t} className="text-[12px] text-rose-600">Not applied: {t}.</p>)}
          {result.nameMatches?.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-[12px] font-semibold text-slate-500 mb-1">Companies with this name</p>
              <div className="flex flex-wrap gap-2">{result.nameMatches.map((c) => <span key={c.oid} className="text-[13px] text-slate-800"><b>{c.name}</b> <span className="text-slate-500">{c.domain} · {c.country}</span></span>)}</div>
            </div>
          )}
          <p className="text-[14px] font-bold text-slate-900 tabular-nums">{n(result.total)} companies match the filters <span className="text-[12px] font-normal text-slate-500">· {n(result.matched)} ranked · showing {n(result.companies.length)} · {result.tookMs.total} ms</span></p>
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2 font-semibold">Company</th><th className="px-3 py-2 font-semibold">Location</th><th className="px-3 py-2 font-semibold text-right">Employees</th>
                  <th className="px-3 py-2 font-semibold">Technologies</th><th className="px-3 py-2 font-semibold">Why it matched</th>
                </tr>
              </thead>
              <tbody>
                {result.companies.map((c) => {
                  const ppl = result.people?.[c.domain] || [];
                  return (
                    <tr key={c.oid} className="border-b border-slate-100 align-top">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-[12px] text-slate-500">{c.domain}{c.industry ? ` · ${c.industry}` : ""}{c.parentName ? ` · part of ${c.parentName}` : ""}</p>
                        {c.keywords.length > 0 && <p className="text-[12px] text-slate-500 mt-0.5 line-clamp-1">{c.keywords.slice(0, 5).join(", ")}</p>}
                        {ppl.length > 0 && (
                          <ul className="mt-2 space-y-1">
                            {ppl.map((p) => (
                              <li key={p.key} className="flex items-center gap-2 text-[12.5px]">
                                <Users size={12} className="text-slate-400" />
                                <span className="font-semibold text-slate-800">{p.name}</span><span className="text-slate-500">{p.title}</span>
                                {p.hasEmail && <Mail size={12} className="text-emerald-600" aria-label="Email available" />}
                                {p.hasPhone && <Phone size={12} className="text-emerald-600" aria-label="Phone available" />}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{[c.city, c.country].filter(Boolean).join(", ") || "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{n(c.employees)}</td>
                      <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1 max-w-[260px]">{c.tech.slice(0, 6).map((t) => <span key={t} className="text-[11.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{t}</span>)}{c.tech.length > 6 && <span className="text-[11.5px] text-slate-500">+{c.tech.length - 6}</span>}</div></td>
                      <td className="px-3 py-2.5 text-[12px] text-slate-500">{c.why.join(" · ")}</td>
                    </tr>
                  );
                })}
                {result.companies.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-[13px] text-slate-500">No companies match. Remove a filter or describe the companies differently.</td></tr>}
              </tbody>
            </table>
          </div>
          {result.companies.length < Math.min(result.matched, 500) && (
            <button type="button" className={light} disabled={!!busy} onClick={() => void run(q, result.companies.length)}>{busy === "search" ? <Loader2 size={13} className="animate-spin" /> : null}Show more</button>
          )}
        </section>
      )}
    </div>
  );
}
