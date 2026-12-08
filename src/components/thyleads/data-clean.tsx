"use client";

import { useCallback, useEffect, useState } from "react";
import { Eraser, Loader2, Pause, Play, Search, X } from "lucide-react";

type Reason = "no_website" | "social_only" | "self_employed" | "broken_weak";
type Status = {
  enabled: boolean; nonRelevantTotal: number; masterTotal: number;
  rules: { socialSites: string[]; minLinkedinEmployees: number; minFollowers: number; soleProprietorMax: number };
  state: {
    status: "idle" | "running" | "paused" | "done"; mode: "preview" | "move"; total: number; scanned: number;
    counts: Partial<Record<Reason | "matched" | "moved", number>>;
    startedAt: string | null; finishedAt: string | null; lastStepAt: string | null; updatedBy: string; error: string;
  };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");

// "Clean data" on the Data Harvest page (lib/enterprise/data-clean.ts): moves companies with no website, only a
// social link, a self-employed LinkedIn type, or a broken website plus a weak LinkedIn page from master_companies
// to non_relevent_accounts. Preview counts first without moving anything.
export default function DataCleanButton({ actor }: { actor: string }) {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/data-clean?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Couldn't load Clean data."); return; }
      setS(j); setErr("");
    } catch { setErr("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  const running = s?.state.status === "running";
  useEffect(() => {
    if (!running && !open) return;
    let stop = false;
    let t = 0;
    const tick = async () => { await load(); if (!stop) t = window.setTimeout(tick, open ? 5000 : 30000); };
    t = window.setTimeout(tick, open ? 5000 : 30000);
    return () => { stop = true; window.clearTimeout(t); };
  }, [running, open, load]);

  async function act(action: "preview" | "move" | "pause" | "resume") {
    setBusy(action); setErr("");
    try {
      const r = await fetch("/api/admin/data-clean", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      else if (j.note) setErr(String(j.note));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }

  const st = s?.state;
  const c = st?.counts || {};
  const moving = st?.mode === "move";
  const pct = st && st.total ? Math.min(100, Math.round((st.scanned / st.total) * 100)) : 0;
  const previewDone = st?.mode === "preview" && st.status === "done";
  const rules: Array<{ k: Reason; title: string; text: string }> = [
    { k: "no_website", title: "No website", text: "The company has no website (domain) at all." },
    { k: "social_only", title: "Only a social media link", text: "The website is a social, link-in-bio, messaging, short-link or Google business page (Facebook, Instagram, LinkedIn, X, YouTube, Linktree, WhatsApp, bit.ly, business.site…). The platforms' own company pages (LinkedIn, Google, Linktree…) are kept." },
    { k: "self_employed", title: "Self-employed / not a real business", text: `LinkedIn type is Self-Employed or Self-Owned, or Sole Proprietorship with fewer than ${s?.rules.soleProprietorMax ?? 10} employees on LinkedIn.` },
    { k: "broken_weak", title: "Broken website + weak LinkedIn", text: `The site scan found it dead (doesn't resolve, refuses connections, bad certificate, page not found) or parked / for sale, AND the LinkedIn page is weak: no LinkedIn ID, fewer than ${s?.rules.minLinkedinEmployees ?? 5} employees or fewer than ${s?.rules.minFollowers ?? 50} followers. Sites not scanned yet are left alone.` },
  ];
  const label = !st ? "" : st.status === "running" ? (moving ? "Moving companies" : "Previewing (counting only)")
    : st.status === "paused" ? `Paused (${moving ? "move" : "preview"})` : st.status === "done" ? `${moving ? "Clean" : "Preview"} finished${st.finishedAt ? ` ${new Date(st.finishedAt).toLocaleString("en-IN")}` : ""}` : "Not run yet";

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); void load(); }}
        className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-800 hover:bg-slate-50">
        {running ? <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" /> : <Eraser size={15} />}Clean data
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-[640px] max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-[15px] font-bold text-slate-900">Clean data</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"><X size={16} className="text-slate-500" /></button>
            </div>
            <div className="px-5 py-4 space-y-4">
              <p className="text-[12.5px] text-slate-500">Moves companies that aren&apos;t relevant right now out of the harvest database (<b>master_companies</b>) into <b>non_relevent_accounts</b>. Nothing is lost: each company is copied whole, with the reasons, before it&apos;s removed. Moved companies also leave Harvest Search, and the harvest and workforce sweep won&apos;t add them back. Checks every company in the database. Run <b>Preview</b> first to see the numbers.</p>

              <ol className="space-y-2">
                {rules.map((r, i) => (
                  <li key={r.k} className="flex gap-3 rounded-lg border border-slate-200 px-3 py-2">
                    <span className="text-[12px] font-bold text-slate-400 mt-0.5">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-slate-800">{r.title}</p>
                      <p className="text-[12px] text-slate-500">{r.text}</p>
                    </div>
                    <span className="text-[14px] font-bold text-slate-900 tabular-nums self-center" title={moving ? "Found in this run" : "Would be moved"}>{st && st.status !== "idle" ? n(c[r.k] || 0) : ""}</span>
                  </li>
                ))}
              </ol>

              {err && <p className="text-[12.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 break-words">{err}</p>}
              {!s && !err && <p className="text-[12.5px] text-slate-500 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" />Loading…</p>}

              {s && st && (
                <div className="rounded-xl border border-slate-200 px-4 py-3 space-y-2.5">
                  <p className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${running ? "text-blue-700" : "text-slate-600"}`}>
                    <span className={`w-2 h-2 rounded-full ${running ? "bg-blue-600 animate-pulse" : st.status === "done" ? "bg-emerald-500" : "bg-slate-300"}`} />{label}
                    {!s.enabled && <span className="text-amber-700 font-normal">· switched off on the server (DATA_CLEAN=off)</span>}
                  </p>
                  {st.status !== "idle" && (
                    <>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${moving ? "bg-[#8B2E3A]" : "bg-blue-600"}`} style={{ width: `${pct}%` }} /></div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border border-slate-200 px-3 py-2"><p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">Checked</p><p className="text-[15px] font-bold text-slate-900 tabular-nums">{n(st.scanned)} <span className="text-[11px] font-normal text-slate-400">of ~{n(st.total)}</span></p></div>
                        <div className="rounded-lg border border-slate-200 px-3 py-2" title="Companies matching at least one rule (a company can match several)"><p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">{moving ? "Matched" : "Would move"}</p><p className="text-[15px] font-bold text-slate-900 tabular-nums">{n(c.matched || 0)}</p></div>
                        <div className="rounded-lg border border-slate-200 px-3 py-2"><p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">Moved</p><p className="text-[15px] font-bold text-slate-900 tabular-nums">{moving ? n(c.moved || 0) : "—"}</p></div>
                      </div>
                    </>
                  )}
                  <p className="text-[12px] text-slate-500">In the harvest database: <b>{n(s.masterTotal)}</b> · in non_relevent_accounts: <b>{n(s.nonRelevantTotal)}</b>{st.error ? <span className="text-rose-700"> · {st.error}</span> : null}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {running ? (
                  <button type="button" onClick={() => void act("pause")} disabled={!!busy}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                    {busy === "pause" ? <Loader2 size={14} className="animate-spin" /> : <Pause size={14} />}Pause
                  </button>
                ) : (
                  <>
                    {st?.status === "paused" && (
                      <button type="button" onClick={() => void act("resume")} disabled={!!busy}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                        {busy === "resume" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}Resume
                      </button>
                    )}
                    <button type="button" onClick={() => void act("preview")} disabled={!!busy || !s}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                      {busy === "preview" ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}Preview (count only)
                    </button>
                    <button type="button" disabled={!!busy || !s}
                      onClick={() => {
                        const est = previewDone ? `\n\nThe last preview found ${n(c.matched || 0)} companies to move.` : "\n\nTip: run Preview first to see how many companies this moves.";
                        if (window.confirm(`Move every matching company from master_companies to non_relevent_accounts?${est}\n\nThey leave Harvest Search and won't be added back by the harvest.`)) void act("move");
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13px] font-semibold disabled:opacity-50">
                      {busy === "move" ? <Loader2 size={14} className="animate-spin" /> : <Eraser size={14} />}Start cleaning
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
