"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Network, Pause, Play, RefreshCw } from "lucide-react";

type Counts = { linked: number | null; external: number | null; candidate: number | null; none: number | null; unchecked: number | null; reread: number | null; unkeyed: number | null };
type Recent = { name: string; domain: string; status: string; parent: string; parentDomain: string; relation: string; confidence: number | null; ultimate: string; evidence: string[] };
type Status = {
  enabled: boolean; counts: Counts | null; recent: Recent[];
  state: {
    status: "idle" | "running" | "paused"; waiting: boolean; checked: number; keyed: number; lastBatchAt: string | null; error: string;
    rollup: { at: string | null; parents: number; linked: number; cycles: number } | null;
    recheck: { status: "running" | "done"; done: number; finishedAt: string | null } | null;
  };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");
const RELATION: Record<string, string> = {
  subsidiary: "Subsidiary", division: "Division", group: "Group company", acquired: "Acquired", regional: "Regional page",
  brand: "Brand page", duplicate: "Duplicate page", redirect: "Site redirects", owner: "Copyright owner",
};

// Start/pause the parent company finder (lib/enterprise/corp-links.ts) and check what it found.
export default function CorpLinksPanel({ actor }: { actor: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/corp-links?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Couldn't load the parent company finder."); return; }
      setS(j); setErr("");
    } catch { setErr("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  const running = s?.state.status === "running" || s?.state.recheck?.status === "running";
  useEffect(() => {
    if (!running) return;
    let stop = false;
    let t = 0;
    const tick = async () => { await load(); if (!stop) t = window.setTimeout(tick, 15000); };
    t = window.setTimeout(tick, 15000);
    return () => { stop = true; window.clearTimeout(t); };
  }, [running, load]);

  async function act(action: string) {
    setBusy(action); setErr("");
    try {
      const r = await fetch("/api/admin/corp-links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      else if (j.note) setErr(String(j.note));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }

  if (!s) {
    return (
      <section className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${err ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}>
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Network size={16} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold text-slate-900">Parent company finder</p>
          {err ? (
            <p className="text-[12.5px] text-rose-700 break-words">{err} <button type="button" onClick={() => void load()} className="ml-1 font-semibold underline">Try again</button></p>
          ) : (
            <p className="text-[12.5px] text-slate-500 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" />Loading…</p>
          )}
        </div>
      </section>
    );
  }

  const st = s.state;
  const c = s.counts;
  const rc = st.recheck;
  const rechecking = rc?.status === "running";
  const active = st.status === "running";
  const keying = active && !!c?.unkeyed;
  const label = !s.enabled ? "Switched off on the server"
    : rechecking ? `Preparing a full re-check: ${n(rc?.done)} companies reset`
    : active ? (keying ? `Indexing company names (${n(c?.unkeyed)} left)` : st.waiting ? "Up to date, waiting for new or re-read companies" : "Running")
    : st.status === "paused" ? "Paused" : "Not started";
  const dot = rechecking ? "bg-violet-600 animate-pulse" : active ? (st.waiting ? "bg-emerald-500" : "bg-blue-600 animate-pulse") : "bg-slate-300";
  const tiles: Array<{ k: string; v: string; title?: string }> = [
    { k: "Linked to a company", v: n(c?.linked), title: "Parent found and it is one of your harvested companies" },
    { k: "Parent not harvested", v: n(c?.external), title: "Confident parent (name/domain kept) that isn't in the harvest yet; linked automatically once it's harvested" },
    { k: "Weak hints", v: n(c?.candidate), title: "A single weak signal (e.g. an unknown redirect or copyright owner). Kept separately, not treated as a parent" },
    { k: "No parent signal", v: n(c?.none) },
    { k: "Parent companies", v: n(st.rollup?.parents), title: "Harvested companies that have at least one linked subsidiary (updated after each round)" },
    { k: "Not checked yet", v: n(c?.unchecked), title: "Includes companies whose website the tech finder hasn't read yet" },
    { k: "Waiting for re-read", v: n(c?.reread), title: "Sites read before parent signals existed. The tech finder reads them once more (keep it running); until then they wait here" },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Network size={16} /></span>
        <div className="flex-1 min-w-[260px]">
          <p className="text-[14px] font-bold text-slate-900">Parent company finder</p>
          <p className="text-[12px] text-slate-500">Finds each harvested company&apos;s parent from what is already stored: where its website redirects, the page&apos;s declared owner (schema.org parentOrganization), its footer copyright, phrases like &ldquo;a subsidiary of&rdquo; or &ldquo;part of the X Group&rdquo; in the about text, and LinkedIn pages that share one website. Saved on the company as <b>corp</b> (parent, ultimate parent, relation, confidence and evidence). Free: no Blitz records, credits, AI or extra website visits. Needs the tech finder to have read the site; parents harvested later are linked automatically.</p>
          <p className={`mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${running ? "text-blue-700" : "text-slate-500"}`}>
            <span className={`w-2 h-2 rounded-full ${dot}`} />{label}{st.lastBatchAt && active && !st.waiting ? <span className="font-normal text-slate-400">· last batch {new Date(st.lastBatchAt).toLocaleTimeString("en-IN")}</span> : null}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <button type="button" onClick={() => { if (window.confirm("Check every company again with the current rules? No websites are fetched; existing results stay visible until each company is re-checked.")) void act("recheck"); }}
            disabled={!!busy || rechecking} title="Run after the matching rules change, or after a large harvest so earlier companies can match new parents by name."
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {busy === "recheck" || rechecking ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Re-check all
          </button>
          {active ? (
            <button type="button" onClick={() => void act("pause")} disabled={!!busy}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === "pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause
            </button>
          ) : (
            <button type="button" onClick={() => void act("start")} disabled={!!busy || !s.enabled}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold disabled:opacity-50">
              {busy === "start" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}{st.status === "paused" ? "Resume parent finder" : "Start parent finder"}
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {tiles.map((t) => (
          <div key={t.k} title={t.title} className="rounded-lg border border-slate-200 px-3 py-2">
            <p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">{t.k}</p>
            <p className="text-[16px] font-bold text-slate-900 tabular-nums">{t.v}</p>
          </div>
        ))}
      </div>
      {s.recent.length > 0 && (
        <details className="rounded-lg border border-slate-200">
          <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold text-slate-700">Latest parents found ({s.recent.length})</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-left text-slate-500">
                <tr><th className="px-3 py-1.5 font-semibold">Company</th><th className="px-3 py-1.5 font-semibold">Parent</th><th className="px-3 py-1.5 font-semibold">Relation</th><th className="px-3 py-1.5 font-semibold">Confidence</th><th className="px-3 py-1.5 font-semibold">Evidence</th></tr>
              </thead>
              <tbody>
                {s.recent.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-1.5"><p className="font-semibold text-slate-800">{r.name}</p><p className="text-slate-400">{r.domain}</p></td>
                    <td className="px-3 py-1.5">
                      <p className="font-semibold text-slate-800">{r.parent}{r.status === "external" && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700">not harvested</span>}</p>
                      <p className="text-slate-400">{r.parentDomain}{r.ultimate ? ` · top: ${r.ultimate}` : ""}</p>
                    </td>
                    <td className="px-3 py-1.5 text-slate-700">{RELATION[r.relation] || r.relation}</td>
                    <td className="px-3 py-1.5 tabular-nums text-slate-700">{r.confidence !== null ? `${Math.round(r.confidence * 100)}%` : "—"}</td>
                    <td className="px-3 py-1.5 text-slate-500 max-w-[420px]">{r.evidence.map((e, j) => <p key={j} className="truncate" title={e}>{e}</p>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {rc?.status === "done" && rc.finishedAt && <p className="text-[12px] text-emerald-700">Full re-check queued for {n(rc.done)} companies ({new Date(rc.finishedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}).</p>}
      {(err || st.error) && <p className="text-[12px] text-rose-600 break-words">{err || st.error}</p>}
    </section>
  );
}
