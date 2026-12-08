"use client";

import { useCallback, useEffect, useState } from "react";
import { Cpu, Loader2, Pause, Play, RefreshCw } from "lucide-react";

type Outcome = "found" | "none" | "blocked" | "dead" | "failed";
type Status = {
  enabled: boolean; total: number; remaining: number | null;
  state: {
    status: "idle" | "running" | "paused"; concurrency: number; waiting: boolean; scanned: number; counts: Partial<Record<Outcome, number>>; lastBatchAt: string | null; error: string;
    kwDocs: number; keywords: number; rebuild: { status: "idle" | "running" | "done"; done: number; finishedAt: string | null } | null;
  };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");

// Start/pause the harvest tech finder (lib/enterprise/tech-finder.ts) and watch its progress.
export default function TechFinderPanel({ actor }: { actor: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [conc, setConc] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/tech-finder?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Couldn't load the tech finder."); return; }
      setS(j); setErr("");
      setConc((c) => c || String(j.state.concurrency));
    } catch { setErr("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  const running = s?.state.status === "running" || s?.state.rebuild?.status === "running";
  useEffect(() => {
    if (!running) return;
    let stop = false;
    let t = 0;
    const tick = async () => { await load(); if (!stop) t = window.setTimeout(tick, 15000); };
    t = window.setTimeout(tick, 15000);
    return () => { stop = true; window.clearTimeout(t); };
  }, [running, load]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action); setErr("");
    try {
      const r = await fetch("/api/admin/tech-finder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      else if (j.note) setErr(String(j.note));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }

  // Always visible: a loading card while the status loads, and the reason if it can't.
  if (!s) {
    return (
      <section className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${err ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}>
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Cpu size={16} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold text-slate-900">Tech &amp; keyword finder</p>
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
  const rb = st.rebuild;
  const rebuilding = rb?.status === "running";
  const scanning = st.status === "running";
  const c = st.counts || {};
  const label = !s.enabled ? "Switched off on the server" : rebuilding ? `Rebuilding keywords: ${n(rb?.done)} of ${n(st.kwDocs)} companies` : scanning ? (st.waiting ? "Up to date, waiting for new companies" : "Running") : st.status === "paused" ? "Paused" : "Not started";
  const dot = rebuilding ? "bg-violet-600 animate-pulse" : scanning ? (st.waiting ? "bg-emerald-500" : "bg-blue-600 animate-pulse") : "bg-slate-300";
  const concurrency = Math.max(1, Math.min(20, Math.round(Number(conc) || 5)));
  const tiles: Array<{ k: string; v: string; title?: string }> = [
    { k: "Waiting to scan", v: n(s.remaining), title: "Companies with a website that haven't been scanned yet (refreshes every 2 minutes)" },
    { k: "Scans done", v: n(st.scanned) },
    { k: "Technologies found", v: n(c.found) },
    { k: "Nothing detected", v: n(c.none) },
    { k: "Blocked", v: n(c.blocked), title: "The site blocks automated visits (bot protection, 403, 429, 503)" },
    { k: "Dead sites", v: n(c.dead), title: "Domain doesn't resolve, refuses connections, or returns 4xx" },
    { k: "Failed", v: n(c.failed), title: `Timeouts and temporary errors; retried up to 3 times, 6 hours apart` },
    { k: "Keywords built", v: n(st.keywords), title: "Companies that got a keyword list (from their website, or from Blitz specialties/about when the site couldn't be read)" },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Cpu size={16} /></span>
        <div className="flex-1 min-w-[260px]">
          <p className="text-[14px] font-bold text-slate-900">Tech &amp; keyword finder</p>
          <p className="text-[12px] text-slate-500">Reads each harvested company&apos;s homepage once and saves its technologies (<b>tech</b>), its self-description (<b>site</b>: title, meta, headings, menu, structured data) and up to 15 keywords for what it does (<b>keywords</b>), weighted so phrases every company uses count for little. Free: no Blitz records, credits or AI. New companies are picked up automatically while it&apos;s running; companies scanned before keywords existed are read once more. It waits whenever a Data Building list is scanning, so live lists come first.</p>
          <p className={`mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${running ? "text-blue-700" : "text-slate-500"}`}>
            <span className={`w-2 h-2 rounded-full ${dot}`} />{label}{st.lastBatchAt && scanning && !rebuilding && !st.waiting ? <span className="font-normal text-slate-400">· last batch {new Date(st.lastBatchAt).toLocaleTimeString("en-IN")}</span> : null}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Homepages scanned at the same time. Higher is faster but loads the server more.">Sites at once</span>
            <input type="number" min={1} max={20} value={conc} onChange={(e) => setConc(e.target.value)}
              onBlur={() => { if (scanning && concurrency !== st.concurrency) void act("concurrency", { concurrency }); }}
              className="mt-1 h-8 w-[84px] rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-800 focus:outline-none focus:border-slate-500" />
          </label>
          <button type="button" onClick={() => { if (window.confirm(`Recompute the keyword lists of ${n(st.kwDocs)} companies with the latest phrase counts? No websites are fetched; it takes a few minutes and pauses scanning meanwhile.`)) void act("rebuild"); }}
            disabled={!!busy || rebuilding || !st.kwDocs} title="Run after many new companies were added: early lists were scored against a smaller set of companies."
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {busy === "rebuild" || rebuilding ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Rebuild keywords
          </button>
          {scanning ? (
            <button type="button" onClick={() => void act("pause")} disabled={!!busy}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === "pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause tech finder
            </button>
          ) : (
            <button type="button" onClick={() => void act("start", { concurrency })} disabled={!!busy || !s.enabled}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold disabled:opacity-50">
              {busy === "start" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}{st.status === "paused" ? "Resume tech finder" : "Start tech finder"}
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {tiles.map((t) => (
          <div key={t.k} title={t.title} className="rounded-lg border border-slate-200 px-3 py-2">
            <p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">{t.k}</p>
            <p className="text-[16px] font-bold text-slate-900 tabular-nums">{t.v}</p>
          </div>
        ))}
      </div>
      {rb?.status === "done" && rb.finishedAt && <p className="text-[12px] text-emerald-700">Keywords rebuilt for {n(rb.done)} companies ({new Date(rb.finishedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}).</p>}
      {(err || st.error) && <p className="text-[12px] text-rose-600 break-words">{err || st.error}</p>}
    </section>
  );
}
