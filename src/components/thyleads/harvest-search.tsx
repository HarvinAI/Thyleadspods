"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, Pause, Play, RefreshCw, Search, SearchCode } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import IcpForm, { EMPTY_ICP, targetingErrors, withFreeCriteria, type IcpDraft } from "@/components/enterprise/data-building/icp-form";

// Harvest Search (superadmin test page): the Data Building "New list" Target companies form, run against our own
// harvest DB (master_companies). No Leadgen, no Blitz, no credits. Solr when configured, else MongoDB.

type Hit = {
  id: string; name: string; domain: string; linkedinUrl: string; industry: string; employees: number | null; size: string; revenue: string;
  country: string; city: string; foundedYear: number | null; type: string; tech: string[]; keywords: string[]; parent: string; staffTop: string; categories: string[];
};
type Result = { engine: "solr" | "mongo"; total: number | null; atLeast?: number; hits: Hit[]; tookMs: number; page: number; note?: string; criteria: { ignored: string[]; unknownLocations: string[]; countries: string[] } };
type Sync = {
  configured: boolean; enabled: boolean; mongo: number; solr: number | string | null;
  state: { status: "idle" | "loading" | "live" | "paused" | "error"; loaded: number; liveEvents: number; lastEventAt: string | null; loadStartedAt: string | null; loadFinishedAt: string | null; error: string };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");
const btn = "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12.5px] font-semibold disabled:opacity-50";
const light = `${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const primary = `${btn} border-transparent bg-[#C94C1E] hover:bg-[#A93D18] text-white`;

function csv(hits: Hit[]) {
  const cols: Array<[string, (h: Hit) => unknown]> = [
    ["Company", (h) => h.name], ["Domain", (h) => h.domain], ["LinkedIn", (h) => h.linkedinUrl], ["Industry", (h) => h.industry],
    ["Employees (LinkedIn)", (h) => h.employees ?? ""], ["Size", (h) => h.size], ["Revenue", (h) => h.revenue], ["Country", (h) => h.country], ["City", (h) => h.city],
    ["Founded", (h) => h.foundedYear ?? ""], ["Type", (h) => h.type], ["Technologies", (h) => h.tech.join("; ")], ["Keywords", (h) => h.keywords.join("; ")],
    ["Parent company", (h) => h.parent], ["Most staff in", (h) => h.staffTop], ["Harvest categories", (h) => h.categories.join("; ")],
  ];
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [cols.map(([k]) => q(k)).join(","), ...hits.map((h) => cols.map(([, f]) => q(f(h))).join(","))].join("\n");
}

export default function HarvestSearch() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [icp, setIcp] = useState<IcpDraft>(() => withFreeCriteria({ ...EMPTY_ICP }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sync, setSync] = useState<Sync | null>(null);
  // Exact total for MongoDB searches, fetched after the results (broad counts can take a while on 8M companies).
  const [counting, setCounting] = useState<{ id: number; state: "running" | "done" | "failed"; total?: number | null; error?: string } | null>(null);

  const loadSync = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/harvest-search?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok) setSync(j); else setErr(j.error || "Couldn't load the search status.");
    } catch { /* the form still works without the status card */ }
  }, [actor]);
  useEffect(() => { void loadSync(); }, [loadSync]);
  const syncing = sync?.state.status === "loading";
  useEffect(() => {
    if (!syncing) return;
    const t = window.setInterval(() => void loadSync(), 10_000);
    return () => window.clearInterval(t);
  }, [syncing, loadSync]);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/admin/harvest-search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (j.error) throw new Error(String(j.error));
      // No JSON body: the request was cut off before the app answered (a proxy/gateway timeout, or a restart).
      throw new Error(r.status === 502 || r.status === 504 ? `The server took too long to answer (HTTP ${r.status}). Try fewer filters at once, or pick industries or countries.` : `Something went wrong (HTTP ${r.status}).`);
    }
    return j;
  }

  async function search(more = false) {
    const e = targetingErrors(icp);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(more ? "more" : "search"); setErr("");
    try {
      const j = (await post({ action: "search", icp, offset: more && result ? result.hits.length : 0 })) as Result;
      if (more && result) {
        // Keep the total already found for this search (exact, or the count still running).
        setResult({ ...j, total: result.total ?? j.total, atLeast: result.atLeast, hits: [...result.hits, ...j.hits] });
      } else {
        setResult(j);
        if (j.total === null && j.engine === "mongo") void countExact();
        else setCounting(null);
      }
    } catch (x) { setErr(x instanceof Error ? x.message : "Search failed"); } finally { setBusy(""); }
  }

  async function countExact() {
    const id = Date.now();
    setCounting({ id, state: "running" });
    try {
      const j = (await post({ action: "count", icp })) as { total: number | null; error?: string };
      setCounting((c) => (c && c.id === id ? { id, state: j.total === null ? "failed" : "done", total: j.total, error: j.error } : c));
      if (j.total !== null) setResult((r) => (r ? { ...r, total: j.total } : r));
    } catch (x) {
      setCounting((c) => (c && c.id === id ? { id, state: "failed", error: x instanceof Error ? x.message : "Count failed" } : c));
    }
  }

  async function syncAction(action: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action); setErr("");
    try { await post({ action }); await loadSync(); } catch (x) { setErr(x instanceof Error ? x.message : "Failed"); } finally { setBusy(""); }
  }

  function download() {
    if (!result) return;
    const blob = new Blob([csv(result.hits)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(icp.name || "harvest-search").replace(/[^\w-]+/g, "-").slice(0, 60)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const st = sync?.state;
  const solrLabel = !sync ? "" : !sync.configured ? "Solr isn't set up (no SOLR_URL), so searches run on MongoDB directly."
    : st?.status === "loading" ? `Copying companies into Solr: ${n(st.loaded)} of ~${n(sync.mongo)}`
    : st?.status === "live" ? "Solr is live and follows every change in the harvest database."
    : st?.status === "paused" ? "Solr sync is paused." : "Solr is set up but not filled yet. Click Load all companies.";

  return (
    <div className="p-6 space-y-5 max-w-[1280px] @container">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><SearchCode size={18} /></span>
        <div className="flex-1 min-w-[260px]">
          <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Harvest Search <span className="ml-1 align-middle text-[11px] font-semibold uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">Test</span></h1>
          <p className="text-[12px] text-slate-500">The Create a new list form, searched against our own harvest database only. No Leadgen, no Blitz records, no credits.</p>
        </div>
      </div>

      {sync && (
        <section className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[260px]">
            <p className="text-[13px] font-semibold text-slate-800">Search engine: {sync.configured && (st?.status === "live" || st?.status === "loading") ? "Solr" : "MongoDB (direct)"}</p>
            <p className="text-[12px] text-slate-500">{solrLabel} Harvest DB: {n(sync.mongo)} companies{sync.configured ? ` · Solr: ${typeof sync.solr === "number" ? n(sync.solr) : sync.solr || "—"}` : ""}.</p>
            {st?.error && <p className="text-[12px] text-rose-600 break-words">{st.error}</p>}
          </div>
          {sync.configured && (
            <div className="flex flex-wrap gap-2">
              {(st?.status === "loading" || st?.status === "live") ? (
                <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-pause")}>{busy === "sync-pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause sync</button>
              ) : st?.status === "paused" ? (
                <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-resume")}>{busy === "sync-resume" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}Resume sync</button>
              ) : null}
              <button type="button" className={light} disabled={!!busy} onClick={() => void syncAction("sync-full", `Copy all ${n(sync.mongo)} harvest companies into Solr from scratch? The Solr copy is emptied first; searches use MongoDB until it's filled again.`)}>
                {busy === "sync-full" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{st?.loadFinishedAt ? "Reload all companies" : "Load all companies"}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl px-5 py-4">
        <IcpForm value={icp} onChange={setIcp} errors={errors} variant="targeting" noCredits />
        <div className="flex justify-end pt-4 mt-2 border-t border-slate-100">
          <button type="button" className={`${primary} h-9 px-4`} disabled={!!busy} onClick={() => void search(false)}>
            {busy === "search" ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}Find companies
          </button>
        </div>
      </section>

      {err && <p className="text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-4 py-2.5 break-words">{err}</p>}

      {result && (
        <section className="bg-white border border-slate-200 rounded-xl">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-200">
            <div className="flex-1 min-w-[240px]">
              <p className="text-[14px] font-bold text-slate-900">{result.total !== null ? n(result.total) : result.atLeast ? `${n(result.atLeast)}+` : "—"} matching companies{" "}
                {result.total === null && counting?.state === "running" && <span className="text-[12px] font-normal text-indigo-600">(counting the exact total…)</span>}
                {result.total === null && counting?.state === "failed" && <span className="text-[12px] font-normal text-amber-700">({counting.error || "exact count failed"} <button type="button" className="underline" onClick={() => void countExact()}>Try again</button>)</span>}
                {" "}<span className="text-[12px] font-normal text-slate-400">· showing {n(result.hits.length)} · {result.engine === "solr" ? "Solr" : "MongoDB"} · {result.tookMs} ms</span></p>
              {result.criteria.ignored.length > 0 && <p className="text-[12px] text-amber-700">Not in the harvest data, so not filtered: {result.criteria.ignored.join(", ")}.</p>}
              {result.criteria.unknownLocations.length > 0 && <p className="text-[12px] text-amber-700">Locations not recognised (skipped): {result.criteria.unknownLocations.join(", ")}.</p>}
              {result.note && <p className="text-[12px] text-amber-700">{result.note}</p>}
            </div>
            <button type="button" className={light} disabled={result.hits.length === 0} onClick={download}><Download size={13} />Download CSV</button>
          </div>
          {result.hits.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] text-slate-500">No companies in the harvest database match. Try fewer filters, or harvest the category first.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-2 font-semibold">Company</th><th className="px-3 py-2 font-semibold">Industry</th>
                    <th className="px-3 py-2 font-semibold text-right">Employees</th><th className="px-3 py-2 font-semibold">Revenue</th>
                    <th className="px-3 py-2 font-semibold">HQ</th><th className="px-3 py-2 font-semibold">Technologies</th>
                    <th className="px-3 py-2 font-semibold">Keywords</th><th className="px-3 py-2 font-semibold">Parent / staff</th>
                  </tr>
                </thead>
                <tbody>
                  {result.hits.map((h) => (
                    <tr key={h.id} className="border-b border-slate-100 last:border-b-0 align-top">
                      <td className="px-4 py-2 max-w-[240px]">
                        <p className="font-semibold text-slate-900 truncate" title={h.name}>{h.name || "—"}</p>
                        <p className="text-slate-400 truncate">
                          {h.domain ? <a href={`https://${h.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{h.domain}</a> : "no website"}
                          {h.linkedinUrl && <> · <a href={h.linkedinUrl} target="_blank" rel="noreferrer" className="hover:underline">LinkedIn</a></>}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-slate-700 max-w-[180px]">{h.industry || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">{n(h.employees)}<p className="text-slate-400">{h.size}</p></td>
                      <td className="px-3 py-2 text-slate-700">{h.revenue || "—"}</td>
                      <td className="px-3 py-2 text-slate-700">{[h.city, h.country].filter(Boolean).join(", ") || "—"}{h.foundedYear ? <p className="text-slate-400">Founded {h.foundedYear}</p> : null}</td>
                      <td className="px-3 py-2 text-slate-600 max-w-[200px]"><p className="line-clamp-2" title={h.tech.join(", ")}>{h.tech.join(", ") || "—"}</p></td>
                      <td className="px-3 py-2 text-slate-600 max-w-[220px]"><p className="line-clamp-2" title={h.keywords.join(", ")}>{h.keywords.join(", ") || "—"}</p></td>
                      <td className="px-3 py-2 text-slate-600">{h.parent ? <p>Parent: {h.parent}</p> : null}{h.staffTop ? <p>Most staff: {h.staffTop}</p> : null}{!h.parent && !h.staffTop ? "—" : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.hits.length > 0 && (result.total === null || result.hits.length < result.total) && (
            <div className="flex justify-center px-4 py-3 border-t border-slate-100">
              <button type="button" className={light} disabled={!!busy} onClick={() => void search(true)}>{busy === "more" ? <Loader2 size={13} className="animate-spin" /> : null}Load {result.page} more</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
