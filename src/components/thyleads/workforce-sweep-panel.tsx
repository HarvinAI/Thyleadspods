"use client";

import { useCallback, useEffect, useState } from "react";
import { Layers, Loader2, Pause, Play } from "lucide-react";

type Band = { key: string; label: string; total: number | null; fetched: number; finished: boolean; started: boolean; unreachable: number; paused: boolean; position: number };
type Status = {
  enabled: boolean; keySet: boolean; reserve: number; parallel: number; rps: number; bands: Band[];
  db: { key: string; total: number | null; checked: number; finished: boolean; paused: boolean; position: number };
  state: {
    status: "idle" | "running" | "paused" | "done"; waiting: "" | "daily_cap" | "all_paused"; phase: "db" | "search"; currentRow: string | null; country: string; minEmployees: number; refreshDays: number; dailyCap: number;
    usedToday: number; recordsUsed: number; searchRecords: number; workforceRecords: number; current: string;
    counts: { dbChecked?: number; companies?: number; inserted?: number; updated?: number; noLinkedin?: number; found?: number; notFound?: number; failed?: number; skippedFresh?: number; missed?: number; mismatch?: number };
    top: Record<string, number>; recordsRemaining: number | null; nextResetAt: string; lastStepAt: string | null; finishedAt: string | null; error: string;
  };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");

// Start/pause the workforce sweep (lib/enterprise/workforce-sweep.ts): every company Blitz has with its HQ in one
// country, biggest employee band first, saved to the harvest DB with where its staff are.
export default function WorkforceSweepPanel({ actor }: { actor: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [country, setCountry] = useState("");
  const [minEmp, setMinEmp] = useState("");
  const [cap, setCap] = useState("");
  const [refresh, setRefresh] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/workforce-sweep?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) { setErr(j?.error || `Couldn't load the workforce sweep (server answered ${r.status}${r.status === 504 || r.status === 502 ? ", timed out" : ""}).`); return; }
      setS(j); setErr("");
      setCountry((v) => v || j.state.country);
      setMinEmp((v) => v || String(j.state.minEmployees));
      setCap((v) => v || String(j.state.dailyCap));
      setRefresh((v) => v || String(j.state.refreshDays));
    } catch { setErr("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  const running = s?.state.status === "running";
  useEffect(() => {
    if (!running) return;
    let stop = false;
    let t = 0;
    const tick = async () => { await load(); if (!stop) t = window.setTimeout(tick, 15000); };
    t = window.setTimeout(tick, 15000);
    return () => { stop = true; window.clearTimeout(t); };
  }, [running, load]);

  const opts = () => ({ country, minEmployees: Number(minEmp) || 1, dailyCap: Number(cap) || undefined, refreshDays: refresh === "" ? undefined : Number(refresh) });
  async function act(action: string) {
    setBusy(action); setErr("");
    try {
      const r = await fetch("/api/admin/workforce-sweep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, ...opts() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      else if (j.note) setErr(String(j.note));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }
  const saveOnBlur = () => { if (running) void act("settings"); };
  // Per batch: start now (front of the queue) / pause; or every batch at once.
  async function rowAct(action: "row_start" | "row_pause" | "pause_all" | "resume_all", key = "") {
    setBusy(`${action}:${key}`); setErr("");
    try {
      const r = await fetch("/api/admin/workforce-sweep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, key }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }

  if (!s) {
    return (
      <section className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${err ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}>
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Layers size={16} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold text-slate-900">Workforce sweep by country</p>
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
  const c = st.counts || {};
  const restart = st.status === "done" || country.toUpperCase() !== st.country || (Number(minEmp) || 1) !== st.minEmployees;
  const label = !s.enabled ? "Switched off on the server" : !s.keySet ? "BLITZ_API_KEY isn't set on the server"
    : running ? (st.waiting === "daily_cap" ? `Today's limit reached (${n(st.dailyCap)} records); continues tomorrow (UTC)` : st.waiting === "all_paused" ? "Waiting: every unfinished batch is paused (start one below)" : `Running${st.current ? `: ${st.current}` : ""}`)
    : st.status === "done" ? `Finished${st.finishedAt ? ` ${new Date(st.finishedAt).toLocaleDateString("en-IN")}` : ""}` : st.status === "paused" ? "Paused" : "Not started";
  const dot = running ? (st.waiting ? "bg-emerald-500" : "bg-blue-600 animate-pulse") : st.status === "done" ? "bg-emerald-500" : "bg-slate-300";
  const topList = Object.entries(st.top || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const tiles: Array<{ k: string; v: string; title?: string }> = [
    { k: "Checked in DB", v: n(c.dbChecked), title: "Step 1: companies already in the database that were checked (fetched or already fresh)" },
    { k: "From search", v: n(c.companies), title: "Step 2: companies returned by the Blitz search so far" },
    { k: "New / updated", v: `${n(c.inserted)} / ${n(c.updated)}`, title: "Saved to the harvest database: new companies / existing ones updated" },
    { k: "Workforce found", v: n(c.found) },
    { k: "Not in Blitz", v: n(c.notFound), title: "Blitz has no employees for the company; costs 0 records" },
    { k: "Staff mostly abroad", v: n(c.mismatch), title: "Most employees (of those with a known location) are outside the HQ country" },
    { k: "Already fresh", v: n(c.skippedFresh), title: `Workforce fetched in the last ${n(st.refreshDays)} days, so not fetched again` },
    { k: "Records today", v: `${n(st.usedToday)} / ${n(st.dailyCap)}`, title: "Search + workforce records spent today (UTC)" },
    { k: "Records used", v: n(st.recordsUsed), title: `This sweep in total: ${n(st.searchRecords)} on search, ${n(st.workforceRecords)} on workforce` },
  ];
  const input = "mt-1 h-8 rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-800 focus:outline-none focus:border-slate-500";

  return (
    <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Layers size={16} /></span>
        <div className="flex-1 min-w-[260px]">
          <p className="text-[14px] font-bold text-slate-900">Workforce sweep by country</p>
          <p className="text-[12px] text-slate-500">Fetches the <b>workforce</b> (which countries the staff are in) of every company with its <b>HQ in the country below</b> and saves it in the harvest database. <b>Step 1:</b> companies of that country already in the database, biggest first: 1 Blitz record each, no search. <b>Step 2:</b> Blitz search for the rest, biggest first: 501+, 401–500, 301–400, 201–300, 101–200 employees, then 10 at a time (91–100 … 11–20), then 1–10, down to the lowest band you set; each company is saved (new ones added, existing ones updated) with its workforce, up to 2 records per company. <b>At most 2 tries per company</b>, then it moves on. {s.parallel} calls at a time, up to {s.rps} per second. Stops at the daily limit and whenever Blitz reports fewer than {n(s.reserve)} records left.</p>
          <p className={`mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${running && !st.waiting ? "text-blue-700" : "text-slate-500"}`}>
            <span className={`w-2 h-2 rounded-full ${dot}`} />{label}{st.lastStepAt && running && !st.waiting ? <span className="font-normal text-slate-400">· last page {new Date(st.lastStepAt).toLocaleTimeString("en-IN")}</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="HQ country, 2-letter code">HQ country</span>
            <input type="text" value={country} maxLength={2} onChange={(e) => setCountry(e.target.value.toUpperCase())} className={`${input} w-[64px] block uppercase`} />
          </label>
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Lowest employee count to reach; the sweep stops after the band containing it">Down to (employees)</span>
            <input type="number" min={1} value={minEmp} onChange={(e) => setMinEmp(e.target.value)} className={`${input} w-[96px] block`} />
          </label>
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Most Blitz records this may spend per day (UTC), search and workforce together">Records / day</span>
            <input type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} onBlur={saveOnBlur} className={`${input} w-[96px] block`} />
          </label>
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Don't fetch the workforce again for a company fetched within this many days (0 = always fetch)">Skip if fresh (days)</span>
            <input type="number" min={0} value={refresh} onChange={(e) => setRefresh(e.target.value)} onBlur={saveOnBlur} className={`${input} w-[96px] block`} />
          </label>
          {running ? (
            <button type="button" onClick={() => void act("pause")} disabled={!!busy}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === "pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause
            </button>
          ) : (
            <button type="button" disabled={!!busy || !s.enabled || !s.keySet || !/^[A-Z]{2}$/.test(country)}
              onClick={() => {
                const what = restart && st.status !== "idle" ? `Start a NEW sweep for ${country} (progress of the current one is reset)?` : st.status === "paused" ? `Resume the ${st.country} sweep?` : `Start the ${country} workforce sweep?`;
                if (window.confirm(`${what}\n\nUp to ${n(Number(cap) || st.dailyCap)} Blitz records a day: 1 per company already in the database, up to 2 for companies found by search.`)) void act("start");
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold disabled:opacity-50">
              {busy === "start" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}{st.status === "paused" && !restart ? "Resume" : "Start sweep"}
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2">
        {tiles.map((t) => (
          <div key={t.k} title={t.title} className="rounded-lg border border-slate-200 px-3 py-2">
            <p className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">{t.k}</p>
            <p className="text-[16px] font-bold text-slate-900 tabular-nums">{t.v}</p>
          </div>
        ))}
      </div>
      {topList.length > 0 && (
        <p className="text-[12.5px] text-slate-600"><b>Most staff in</b> (companies with workforce found): {topList.map(([k, v]) => `${k} ${n(v)}`).join(" · ")}</p>
      )}
      {s.bands.length > 0 && (
        <details className="rounded-lg border border-slate-200" open={running || st.status === "paused"}>
          <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold text-slate-700">Batches (step 1 {s.db.finished ? "finished" : "not finished"} · {s.bands.filter((b) => b.finished).length} of {s.bands.length} search bands finished) · <span className="font-normal text-slate-500">Start now moves a batch to the front; Pause skips it</span></summary>
          <div className="flex flex-wrap gap-2 px-3 pb-2">
            <button type="button" onClick={() => void rowAct("pause_all")} disabled={!!busy} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Pause size={12} />Pause all batches</button>
            <button type="button" onClick={() => void rowAct("resume_all")} disabled={!!busy} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Play size={12} />Resume all batches</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-left text-slate-500">
                <tr><th className="px-3 py-1.5 font-semibold">Batch</th><th className="px-3 py-1.5 font-semibold">Companies</th><th className="px-3 py-1.5 font-semibold">Done</th><th className="px-3 py-1.5 font-semibold w-[30%]">Progress</th><th className="px-3 py-1.5 font-semibold text-right">Control</th></tr>
              </thead>
              <tbody>
                {[
                  { key: s.db.key, label: "Step 1: already in the database", total: s.db.total, done: s.db.checked, started: s.db.checked > 0, finished: s.db.finished, paused: s.db.paused, position: s.db.position, unreachable: 0, title: "Companies of this country in the harvest database with a LinkedIn URL; 1 record each" },
                  ...s.bands.map((b) => ({ key: b.key, label: `Step 2: ${b.label}`, total: b.started ? b.total : null, done: b.fetched, started: b.started, finished: b.finished, paused: b.paused, position: b.position, unreachable: b.unreachable, title: "Blitz search for this employee band; up to 2 records per company" })),
                ].map((r) => {
                  const pct = r.finished ? 100 : r.total ? Math.min(100, Math.round((100 * r.done) / r.total)) : 0;
                  const current = running && st.currentRow === r.key && !st.waiting;
                  const btn = "inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold disabled:opacity-50";
                  return (
                    <tr key={r.key} className={`border-t border-slate-100 ${current ? "bg-blue-50/70" : r.paused && !r.finished ? "bg-slate-50 text-slate-400" : ""}`}>
                      <td className="px-3 py-1.5" title={r.title}>
                        <p className={`font-semibold ${r.paused && !r.finished ? "text-slate-500" : "text-slate-800"}`}>{r.label}</p>
                        <p className="text-[11px] text-slate-400">{r.finished ? "Finished" : current ? "Working on it now" : r.paused ? "Paused" : `Queue #${r.position + 1}`}</p>
                      </td>
                      <td className="px-3 py-1.5 tabular-nums text-slate-700">{n(r.total)}{r.unreachable ? <span className="text-amber-700" title="Over Blitz's per-search cap even after splitting"> ({n(r.unreachable)} unreachable)</span> : null}</td>
                      <td className="px-3 py-1.5 tabular-nums text-slate-700">{n(r.done)}</td>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${r.finished ? "bg-emerald-500" : r.paused ? "bg-slate-300" : "bg-[#8B2E3A]"}`} style={{ width: `${pct}%` }} /></div>
                          <span className="tabular-nums text-slate-500 w-10 text-right">{r.started || r.finished ? `${pct}%` : ""}</span>
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap">
                        {r.finished ? <span className="text-[12px] font-semibold text-emerald-700">Done</span> : (
                          <span className="inline-flex gap-1.5">
                            {!current && (
                              <button type="button" onClick={() => void rowAct("row_start", r.key)} disabled={!!busy || !s.enabled || !s.keySet} title="Unpause this batch and work on it next (after the batch in progress)"
                                className={`${btn} bg-[#8B2E3A] hover:bg-[#70232E] text-white`}>{busy === `row_start:${r.key}` ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}Start now</button>
                            )}
                            {!r.paused && (
                              <button type="button" onClick={() => void rowAct("row_pause", r.key)} disabled={!!busy} title="Skip this batch until it's started again"
                                className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>{busy === `row_pause:${r.key}` ? <Loader2 size={12} className="animate-spin" /> : <Pause size={12} />}Pause</button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {(c.missed || c.failed) ? <p className="text-[12px] text-amber-700">{n(c.missed)} companies were saved without a workforce (today&apos;s limit or a stop mid-page; the workforce finder can fill these later) and {n(c.failed)} failed twice (not retried).</p> : null}
      {(err || st.error) && <p className="text-[12px] text-rose-600 break-words">{err || st.error}</p>}
    </section>
  );
}
