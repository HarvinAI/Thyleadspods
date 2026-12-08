"use client";

import { useCallback, useEffect, useState } from "react";
import { Globe2, Loader2, Pause, Play } from "lucide-react";

type Recent = { name: string; domain: string; hq: string; total: number | null; top: string; topShare: number | null; hqShare: number | null; spread: string };
type Status = {
  enabled: boolean; keySet: boolean; reserve: number; remaining: number | null; recent: Recent[];
  state: {
    status: "idle" | "running" | "paused"; waiting: "" | "done" | "daily_cap"; dailyCap: number; minEmployees: number; excludeCountries: string[];
    usedToday: number; recordsUsed: number; checked: number; counts: { found?: number; not_found?: number; failed?: number; mismatch?: number };
    recordsRemaining: number | null; nextResetAt: string; lastBatchAt: string | null; error: string;
  };
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");

// Start/pause the workforce finder (lib/enterprise/workforce-finder.ts): which country each company's staff are in.
export default function WorkforcePanel({ actor }: { actor: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [cap, setCap] = useState("");
  const [minEmp, setMinEmp] = useState("");
  const [exclude, setExclude] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/workforce-finder?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Couldn't load the workforce finder."); return; }
      setS(j); setErr("");
      setCap((v) => v || String(j.state.dailyCap));
      setMinEmp((v) => v || String(j.state.minEmployees));
      setExclude((v) => v || (j.state.excludeCountries || []).join(", "));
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

  const opts = () => ({ dailyCap: Number(cap) || undefined, minEmployees: Number(minEmp) || 0, excludeCountries: exclude });
  async function act(action: string) {
    setBusy(action); setErr("");
    try {
      const r = await fetch("/api/admin/workforce-finder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, ...opts() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(String(j.error || "Something went wrong."));
      else if (j.note) setErr(String(j.note));
      await load();
    } catch { setErr("Network error"); } finally { setBusy(""); }
  }
  const saveOnBlur = () => { if (running) void act("settings"); };

  if (!s) {
    return (
      <section className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${err ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}>
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Globe2 size={16} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold text-slate-900">Workforce location finder</p>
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
  const label = !s.enabled ? "Switched off on the server" : !s.keySet ? "BLITZ_API_KEY isn't set on the server"
    : running ? (st.waiting === "daily_cap" ? `Today's limit reached (${n(st.dailyCap)} records); continues tomorrow (UTC)` : st.waiting === "done" ? "Up to date, waiting for new companies" : "Running")
    : st.status === "paused" ? "Paused" : "Not started";
  const dot = running ? (st.waiting ? "bg-emerald-500" : "bg-blue-600 animate-pulse") : "bg-slate-300";
  const tiles: Array<{ k: string; v: string; title?: string }> = [
    { k: "Waiting", v: n(s.remaining), title: "Companies in scope not fetched yet (refreshes every 2 minutes)" },
    { k: "Checked", v: n(st.checked) },
    { k: "Found", v: n(c.found) },
    { k: "Not in Blitz", v: n(c.not_found), title: "Blitz has no employees for the company; costs 0 records" },
    { k: "Staff mostly abroad", v: n(c.mismatch), title: "Most employees (of those with a known location) are outside the HQ country" },
    { k: "Records today", v: `${n(st.usedToday)} / ${n(st.dailyCap)}` },
    { k: "Records used", v: n(st.recordsUsed), title: "Blitz records spent by this finder in total" },
    { k: "Blitz records left", v: n(st.recordsRemaining), title: `This billing cycle, as last reported by Blitz. Stops below ${n(s.reserve)} (kept for live lists).${st.nextResetAt ? ` Resets ${new Date(st.nextResetAt).toLocaleDateString("en-IN")}.` : ""}` },
  ];
  const input = "mt-1 h-8 rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-800 focus:outline-none focus:border-slate-500";

  return (
    <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center shrink-0"><Globe2 size={16} /></span>
        <div className="flex-1 min-w-[260px]">
          <p className="text-[14px] font-bold text-slate-900">Workforce location finder</p>
          <p className="text-[12px] text-slate-500">Asks Blitz which countries each company&apos;s employees are in and saves it as <b>workforce</b> (top country, share in the HQ country, a <b>hqMismatch</b> flag when most staff are outside the HQ country, and the per-country split). <b>Costs 1 Blitz record per company found</b> (0 when Blitz doesn&apos;t know it), from the same monthly allowance as the harvest, so it stops at the daily limit below and whenever Blitz reports fewer than {n(s.reserve)} records left. Each company is fetched once and refreshed after 6 months. Only companies with a known HQ country outside the excluded countries.</p>
          <p className={`mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${running && !st.waiting ? "text-blue-700" : "text-slate-500"}`}>
            <span className={`w-2 h-2 rounded-full ${dot}`} />{label}{st.lastBatchAt && running && !st.waiting ? <span className="font-normal text-slate-400">· last batch {new Date(st.lastBatchAt).toLocaleTimeString("en-IN")}</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Most Blitz records this may spend per day (UTC)">Records / day</span>
            <input type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} onBlur={saveOnBlur} className={`${input} w-[96px] block`} />
          </label>
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="Skip companies with fewer LinkedIn employees (0 = all). Small companies are almost always in one country.">Min employees</span>
            <input type="number" min={0} value={minEmp} onChange={(e) => setMinEmp(e.target.value)} onBlur={saveOnBlur} className={`${input} w-[96px] block`} />
          </label>
          <label className="block">
            <span className="text-[11.5px] font-semibold text-slate-600" title="HQ countries to skip, as 2-letter codes separated by commas">Skip HQ countries</span>
            <input type="text" value={exclude} onChange={(e) => setExclude(e.target.value)} onBlur={saveOnBlur} placeholder="IN" className={`${input} w-[110px] block uppercase`} />
          </label>
          {running ? (
            <button type="button" onClick={() => void act("pause")} disabled={!!busy}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === "pause" ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}Pause
            </button>
          ) : (
            <button type="button" onClick={() => { if (window.confirm(`Start spending Blitz records on workforce locations? Up to ${n(Number(cap) || st.dailyCap)} records a day, 1 per company found.`)) void act("start"); }} disabled={!!busy || !s.enabled || !s.keySet}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold disabled:opacity-50">
              {busy === "start" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}{st.status === "paused" ? "Resume" : "Start workforce finder"}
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
      {s.recent.length > 0 && (
        <details className="rounded-lg border border-slate-200">
          <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold text-slate-700">Latest companies with staff mostly outside their HQ country ({s.recent.length})</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-left text-slate-500">
                <tr><th className="px-3 py-1.5 font-semibold">Company</th><th className="px-3 py-1.5 font-semibold">HQ</th><th className="px-3 py-1.5 font-semibold">Most staff in</th><th className="px-3 py-1.5 font-semibold">In HQ country</th><th className="px-3 py-1.5 font-semibold">Employees</th><th className="px-3 py-1.5 font-semibold">Split</th></tr>
              </thead>
              <tbody>
                {s.recent.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-3 py-1.5"><p className="font-semibold text-slate-800">{r.name}</p><p className="text-slate-400">{r.domain}</p></td>
                    <td className="px-3 py-1.5 text-slate-700">{r.hq}</td>
                    <td className="px-3 py-1.5 font-semibold text-slate-800">{r.top} {r.topShare !== null ? `${Math.round(r.topShare)}%` : ""}</td>
                    <td className="px-3 py-1.5 tabular-nums text-slate-700">{r.hqShare !== null ? `${Math.round(r.hqShare)}%` : "—"}</td>
                    <td className="px-3 py-1.5 tabular-nums text-slate-700">{n(r.total)}</td>
                    <td className="px-3 py-1.5 text-slate-500">{r.spread}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {(err || st.error) && <p className="text-[12px] text-rose-600 break-words">{err || st.error}</p>}
    </section>
  );
}
