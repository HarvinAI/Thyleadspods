"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Database, Globe2, Loader2, Pause, Pencil, Play, Plus, RotateCcw, Search, Sprout, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import TechFinderPanel from "@/components/thyleads/tech-finder-panel";
import CorpLinksPanel from "@/components/thyleads/corp-links-panel";
import WorkforcePanel from "@/components/thyleads/workforce-panel";

type Filters = { company?: { industry?: { include?: string[] }; keywords?: { include?: string[] }; hq?: { country_code?: string[] } } };
type Job = {
  key: string; label: string; filters: Filters; target: number; status: "idle" | "running" | "paused" | "done" | "error" | "quota";
  totalResults: number | null; fetched: number; inserted: number; pages: number; error: string; slice?: number;
  startedAt: string | null; lastPageAt: string | null; finishedAt: string | null;
  // Country harvest only
  mode?: "category" | "country"; minEmployees?: number; dailyCap?: number; usedToday?: number; sleepUntil?: string | null;
  country?: { slices: number; done: number; toCount: number; toWalk: number; split: number; capped: number; countryTotal: number | null; gap: number; unreachable: number; current: string };
  // Category jobs once they use adaptive slices (null before their first step under the new slicing)
  category?: { slices: number; done: number; toCount: number; toWalk: number; split: number; capped: number; sliced: number | null; noBand: number; gap: number; unreachable: number; current: string } | null;
};
type Data = { workerEnabled: boolean; keyConfigured: boolean; slices: number; maxTarget: number; master: { total: number; perCategory: Record<string, number> }; jobs: Job[] };
type Draft = { key: string; label: string; industries: string; keywords: string; countries: string; target: string; editing: boolean };
type CountryDraft = { country: string; label: string; minEmployees: string; dailyCap: string; target: string };

const CAP = 50_000; // Blitz's limit for one search
const DEFAULT_TARGET = 200_000;
const EMPTY: Draft = { key: "", label: "", industries: "", keywords: "", countries: "", target: String(DEFAULT_TARGET), editing: false };
const EMPTY_COUNTRY: CountryDraft = { country: "IN", label: "", minEmployees: "1", dailyCap: "10000", target: "5000000" };
const MAX_COUNTRY_TARGET = 20_000_000;
const input = "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 focus:outline-none focus:border-slate-500";
const area = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] text-slate-800 focus:outline-none focus:border-slate-500";
const split = (s: string) => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");
const ago = (iso: string | null) => {
  if (!iso) return "";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

const STATUS: Record<Job["status"], { label: string; cls: string }> = {
  idle: { label: "Not started", cls: "bg-slate-100 text-slate-600" },
  running: { label: "Running", cls: "bg-blue-50 text-blue-700" },
  paused: { label: "Paused", cls: "bg-amber-50 text-amber-700" },
  done: { label: "Done", cls: "bg-emerald-50 text-emerald-700" },
  error: { label: "Error", cls: "bg-rose-50 text-rose-700" },
  quota: { label: "Out of records", cls: "bg-orange-50 text-orange-700" },
};

function Btn({ children, onClick, busy, tone = "light", disabled, title }: { children: React.ReactNode; onClick: () => void; busy?: boolean; tone?: "light" | "primary" | "danger"; disabled?: boolean; title?: string }) {
  const cls = tone === "primary" ? "bg-[#C94C1E] hover:bg-[#A93D18] text-white border-transparent" : tone === "danger" ? "bg-white hover:bg-rose-50 text-rose-700 border-rose-200" : "bg-white hover:bg-slate-50 text-slate-700 border-slate-300";
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} title={title}
      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12.5px] font-semibold disabled:opacity-50 ${cls}`}>
      {busy && <Loader2 size={13} className="animate-spin" />}{children}
    </button>
  );
}

export default function DataHarvest() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [seedCountries, setSeedCountries] = useState("");
  const [seedTarget, setSeedTarget] = useState(String(DEFAULT_TARGET));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [countryDraft, setCountryDraft] = useState<CountryDraft | null>(null);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/admin/blitz-harvest?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setLoadError(j.error || "Couldn't load the harvest."); return; }
      setData(j); setLoadError("");
    } catch { setLoadError("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  const live = !!data?.jobs.some((j) => j.status === "running");
  useEffect(() => {
    if (!live) return;
    let stop = false;
    let t = 0;
    const tick = async () => { await load(); if (!stop) t = window.setTimeout(tick, 15000); };
    t = window.setTimeout(tick, 15000);
    return () => { stop = true; window.clearTimeout(t); };
  }, [live, load]);

  async function act(tag: string, body: Record<string, unknown>, done?: (j: Record<string, unknown>) => string) {
    setBusy(tag); setNotice(null);
    try {
      const r = await fetch("/api/admin/blitz-harvest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setNotice({ ok: false, text: String(j.error || "Something went wrong.") });
      else {
        const msg = [done ? done(j) : "", j.note ? String(j.note) : ""].filter(Boolean).join(" ");
        if (msg) setNotice({ ok: !j.note, text: msg });
      }
      await load();
      return r.ok;
    } catch { setNotice({ ok: false, text: "Network error" }); return false; } finally { setBusy(""); }
  }

  const probe = (body: Record<string, unknown>, tag: string) => act(tag, { action: "probe", ...body }, (j) => {
    const totals = (j.totals || {}) as Record<string, number | string>;
    const bad = Object.entries(totals).filter(([, v]) => typeof v !== "number");
    return bad.length ? `Some categories failed: ${bad.map(([k, v]) => `${k} (${v})`).join(", ")}` : "Match counts updated.";
  });

  async function saveDraft() {
    if (!draft) return;
    const ok = await act("save", {
      action: "upsert", key: draft.key, label: draft.label, industries: split(draft.industries), keywords: split(draft.keywords),
      countries: split(draft.countries).map((c) => c.toUpperCase()), target: Number(draft.target) || DEFAULT_TARGET,
    }, () => (draft.editing ? "Category updated." : "Category added."));
    if (ok) setDraft(null);
  }

  async function saveCountry() {
    if (!countryDraft) return;
    const ok = await act("country", {
      action: "country", country: countryDraft.country.trim().toUpperCase(), label: countryDraft.label.trim(),
      minEmployees: Number(countryDraft.minEmployees) || 1, dailyCap: Number(countryDraft.dailyCap) || 10000, target: Number(countryDraft.target) || 5000000,
    }, () => "Country harvest added. Click Count to see how many companies match, then Start.");
    if (ok) setCountryDraft(null);
  }

  function edit(j: Job) {
    const c = j.filters.company || {};
    setDraft({
      key: j.key, label: j.label, industries: (c.industry?.include || []).join("\n"), keywords: (c.keywords?.include || []).join(", "),
      countries: (c.hq?.country_code || []).join(", "), target: String(j.target), editing: true,
    });
  }

  if (!data && !loadError) return <PageLoader />;
  if (!data) return <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{loadError}</div>;

  const jobs = data.jobs;
  const totalFetched = jobs.reduce((s, j) => s + j.fetched, 0);
  const totalNew = jobs.reduce((s, j) => s + j.inserted, 0);
  const anyStartable = jobs.some((j) => ["idle", "paused", "quota", "error"].includes(j.status));
  const allDone = jobs.length > 0 && jobs.every((j) => j.status === "done");

  return (
    <div className="p-6 space-y-5 max-w-[1280px]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Database size={18} /></span>
        <div className="flex-1 min-w-[260px]">
          <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Data Harvest</h1>
          <p className="text-[12px] text-slate-500">Pulls companies by category from Blitz into the master companies database. Each company costs 1 Blitz record. Each category is searched in {data.slices} slices (company size × sales region), and any slice still over Blitz&apos;s 50,000-per-search limit is split further (industry, founded year, employee count).</p>
        </div>
        {jobs.length > 0 && (
          <div className="flex items-center gap-3">
            <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${live ? "text-blue-700" : "text-slate-500"}`}>
              <span className={`w-2 h-2 rounded-full ${live ? "bg-blue-600 animate-pulse" : "bg-slate-300"}`} />
              {live ? "Harvest running" : allDone ? "Harvest finished" : "Harvest paused"}
            </span>
            {live ? (
              <button type="button" onClick={() => void act("pause-all", { action: "pause", all: true }, (j) => `Harvest paused (${Number(j.paused) || 0} categor${Number(j.paused) === 1 ? "y" : "ies"}).`)} disabled={!!busy}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60">
                {busy === "pause-all" ? <Loader2 size={15} className="animate-spin" /> : <Pause size={15} />}Pause harvest
              </button>
            ) : (
              <button type="button" onClick={() => void act("start-all", { action: "start", all: true }, (j) => `Harvest started (${Number(j.started) || 0} categor${Number(j.started) === 1 ? "y" : "ies"}).`)} disabled={!!busy || !anyStartable || !data.keyConfigured}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-60">
                {busy === "start-all" ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}Start harvest
              </button>
            )}
          </div>
        )}
      </div>

      {!data.workerEnabled && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>The harvest is switched off on the server (<b>BLITZ_HARVEST=off</b>). Remove that setting and redeploy to let it run.</span>
        </div>
      )}
      {!data.keyConfigured && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /><span><b>BLITZ_API_KEY</b> isn&apos;t set on the server, so no searches can run.</span>
        </div>
      )}
      {notice && (
        <div className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-[13px] ${notice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <TechFinderPanel actor={actor} />
      <CorpLinksPanel actor={actor} />
      <WorkforcePanel actor={actor} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { k: "Companies stored", v: n(data.master.total) },
          { k: "Fetched by harvest", v: n(totalFetched) },
          { k: "New companies added", v: n(totalNew) },
          { k: "Categories running", v: `${jobs.filter((j) => j.status === "running").length} of ${jobs.length}` },
        ].map((s) => (
          <div key={s.k} className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11.5px] font-semibold text-slate-500 uppercase tracking-wide">{s.k}</p>
            <p className="text-[20px] font-bold text-slate-900 tabular-nums mt-0.5">{s.v}</p>
          </div>
        ))}
      </div>

      <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-[12px] font-semibold text-slate-600">Countries for default categories</span>
          <input value={seedCountries} onChange={(e) => setSeedCountries(e.target.value)} placeholder="Worldwide, or e.g. IN, US, AE" className={`${input} mt-1 w-[260px]`} />
        </label>
        <label className="block">
          <span className="text-[12px] font-semibold text-slate-600">Target per category</span>
          <input type="number" min={50} max={data.maxTarget} step={50} value={seedTarget} onChange={(e) => setSeedTarget(e.target.value)} className={`${input} mt-1 w-[140px]`} />
        </label>
        <Btn busy={busy === "seed"} onClick={() => void act("seed", { action: "seed", countries: split(seedCountries).map((c) => c.toUpperCase()), target: Number(seedTarget) || DEFAULT_TARGET }, (j) => `${Number(j.created) || 0} new categor${Number(j.created) === 1 ? "y" : "ies"} added; categories that haven't started were updated.`)}>
          <Sprout size={13} />Add default categories
        </Btn>
        <Btn disabled={jobs.length === 0} busy={busy === "target-all"} title="Applies this target to every category; finished ones that can go further become Paused"
          onClick={() => { const t = Number(seedTarget) || DEFAULT_TARGET; if (window.confirm(`Set the target of all ${jobs.length} categories to ${n(t)}? Up to ${n(t * jobs.length)} Blitz records in total.`)) void act("target-all", { action: "target", all: true, target: t }, (j) => `Target set to ${n(Number(j.target))} on ${Number(j.updated) || 0} categories; ${Number(j.reopened) || 0} finished ones reopened. Click Start harvest to continue.`); }}>
          Apply target to all
        </Btn>
        <span className="flex-1" />
        <Btn disabled={jobs.length === 0} busy={busy === "probe-all"} onClick={() => void probe({ all: true }, "probe-all")} title="Costs at most 1 Blitz record per category"><Search size={13} />Count matches</Btn>
        <Btn onClick={() => setDraft({ ...EMPTY })}><Plus size={13} />Add category</Btn>
        <Btn onClick={() => setCountryDraft({ ...EMPTY_COUNTRY })} title="Every company headquartered in one country, any industry"><Globe2 size={13} />Add country harvest</Btn>
      </section>

      {jobs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl px-5 py-12 text-center text-[13px] text-slate-500">
          No categories yet. Click <b>Add default categories</b> to create the standard set (Fintech, SaaS, EdTech, Logistics, Banking, Energy and more), or add your own.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2.5 font-semibold">Category</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 font-semibold w-[240px]">Progress</th>
                <th className="px-3 py-2.5 font-semibold text-right">Matches</th>
                <th className="px-3 py-2.5 font-semibold text-right">New</th>
                <th className="px-3 py-2.5 font-semibold text-right">Stored</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => {
                const c = j.filters.company || {};
                const isCountry = j.mode === "country";
                const cs = j.country;
                const cat = j.category;
                // A match count under the cap is exact; at or above it Blitz may be reporting its cap, so aim for the target.
                // A country job's count is the whole country (it's split into slices that each fit), so it's always exact.
                const goal = isCountry || cat ? (j.totalResults != null ? Math.min(j.target, j.totalResults) : j.target) : j.totalResults != null && j.totalResults < CAP ? Math.min(j.target, j.totalResults) : j.target;
                const sleeping = isCountry && !!j.sleepUntil && new Date(j.sleepUntil).getTime() > Date.now();
                const slice = typeof j.slice === "number" ? j.slice : null;
                const pct = goal > 0 ? Math.min(100, Math.round((j.fetched / goal) * 100)) : j.status === "done" ? 100 : 0;
                const st = STATUS[j.status] || STATUS.idle;
                // A job that finished below its target can continue (more slices may now be reachable).
                const canStart = ["idle", "paused", "quota", "error"].includes(j.status) || (j.status === "done" && j.fetched < j.target && (j.totalResults == null || j.totalResults > j.fetched));
                const canPause = j.status === "running" || j.status === "quota";
                return (
                  <tr key={j.key} className="border-b border-slate-100 last:border-b-0 align-top">
                    <td className="px-4 py-3 max-w-[330px]">
                      <p className="font-semibold text-slate-900">{j.label} <span className="text-[11.5px] font-normal text-slate-400">{j.key}</span></p>
                      {isCountry ? (
                        <>
                          <p className="text-[12px] text-slate-500 mt-0.5">Country harvest: every company headquartered in <b>{c.hq?.country_code?.join(", ")}</b>, any industry, {n(j.minEmployees)}+ LinkedIn employees.</p>
                          <p className="text-[12px] text-slate-500 mt-0.5">Records today {n(j.usedToday)} of {n(j.dailyCap)} · Target {n(j.target)}</p>
                        </>
                      ) : (
                        <>
                          <p className="text-[12px] text-slate-500 mt-0.5 line-clamp-2" title={(c.industry?.include || []).join(", ")}>{(c.industry?.include || []).join(", ")}</p>
                          {!!c.keywords?.include?.length && <p className="text-[12px] text-slate-500 mt-0.5">Keywords: {c.keywords.include.join(", ")}</p>}
                          <p className="text-[12px] text-slate-500 mt-0.5">{c.hq?.country_code?.length ? `Countries: ${c.hq.country_code.join(", ")}` : "Worldwide"} · Target {n(j.target)}</p>
                        </>
                      )}
                      {j.error && <p className="text-[12px] text-rose-600 mt-1 break-words">{j.error}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold ${st.cls}`}>
                        {j.status === "running" && !sleeping && <Loader2 size={11} className="animate-spin" />}{sleeping ? "Daily limit reached" : st.label}
                      </span>
                      {sleeping && <p className="text-[11.5px] text-slate-400 mt-1">Continues {new Date(j.sleepUntil as string).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
                      {j.lastPageAt && <p className="text-[11.5px] text-slate-400 mt-1">Last page {ago(j.lastPageAt)}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${j.status === "done" ? "bg-emerald-500" : "bg-[#C94C1E]"}`} style={{ width: `${pct}%` }} /></div>
                      <p className="text-[12px] text-slate-600 mt-1 tabular-nums">{n(j.fetched)} of {n(goal)} · {pct}% · {n(j.pages)} pages</p>
                      {!isCountry && !cat && slice !== null && j.status !== "done" && <p className="text-[11.5px] text-slate-400 tabular-nums">Slice {Math.min(slice + 1, data.slices)} of {data.slices}</p>}
                      {!isCountry && cat && cat.slices > 0 && (
                        <>
                          <p className="text-[11.5px] text-slate-400 tabular-nums" title="32 slices (company size × sales region); any over 50,000 is split by industry, then founded year, then employee count">
                            Slices: {n(cat.done)} done · {n(cat.toWalk)} to fetch · {n(cat.toCount)} to count · {n(cat.split)} split
                          </p>
                          {cat.current && j.status !== "done" && <p className="text-[11.5px] text-slate-400 truncate" title={cat.current}>Now: {cat.current}</p>}
                          {cat.noBand > 0 && <p className="text-[11.5px] text-slate-400" title="Companies Blitz has no company size or sales region for: none of the 32 slices can select them">No size/region on Blitz: {n(cat.noBand)}</p>}
                          {cat.unreachable > 0 && <p className="text-[11.5px] text-slate-400" title="Companies in slices that can't be split further (no founded year or employee count on file, or one tiny slice still over 50,000)">Unreachable: {n(cat.unreachable)}</p>}
                          {cat.gap !== 0 && <p className="text-[11.5px] text-amber-700" title="When a slice is split by industry, its parts should add up to it">Split check: {n(Math.abs(cat.gap))} companies {cat.gap > 0 ? "missing between" : "counted twice across"} slices</p>}
                        </>
                      )}
                      {isCountry && cs && cs.slices > 0 && (
                        <>
                          <p className="text-[11.5px] text-slate-400 tabular-nums" title="Slices are cut by employee count, then industry, then founded year until each fits Blitz's 50,000 limit">
                            Slices: {n(cs.done)} done · {n(cs.toWalk)} to fetch · {n(cs.toCount)} to count · {n(cs.split)} split
                          </p>
                          {cs.current && j.status !== "done" && <p className="text-[11.5px] text-slate-400 truncate" title={cs.current}>Now: {cs.current}</p>}
                          {cs.gap !== 0 && <p className="text-[11.5px] text-amber-700" title="When a slice is split, its parts should add up to it. A difference means Blitz's range edges behave differently than expected">Split check: {n(Math.abs(cs.gap))} companies {cs.gap > 0 ? "missing between" : "counted twice across"} slices</p>}
                          {cs.unreachable > 0 && <p className="text-[11.5px] text-slate-400" title="Companies in slices that can't be split further (no founded year on file, or one tiny slice still over 50,000)">Unreachable: {n(cs.unreachable)}</p>}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{n(j.totalResults)}{isCountry && j.totalResults === CAP ? "+" : ""}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{n(j.inserted)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{n(data.master.perCategory[j.label])}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canStart && <Btn tone="primary" busy={busy === `start:${j.key}`} onClick={() => void act(`start:${j.key}`, { action: "start", key: j.key })}><Play size={12} />{j.status === "idle" ? "Start" : j.status === "done" ? "Continue" : "Resume"}</Btn>}
                        {canPause && <Btn busy={busy === `pause:${j.key}`} onClick={() => void act(`pause:${j.key}`, { action: "pause", key: j.key })}><Pause size={12} />Pause</Btn>}
                        <Btn busy={busy === `probe:${j.key}`} onClick={() => void probe({ key: j.key }, `probe:${j.key}`)} title="Costs at most 1 Blitz record"><Search size={12} />Count</Btn>
                        {isCountry && (
                          <Btn busy={busy === `cap:${j.key}`} title="Most Blitz records this harvest may spend per day (UTC)"
                            onClick={() => {
                              const raw = window.prompt(`Records per day for ${j.label} (currently ${n(j.dailyCap)}):`, String(j.dailyCap || 10000));
                              if (raw == null) return;
                              const v = Math.round(Number(raw.replace(/[,_\s]/g, "")));
                              if (!Number.isFinite(v) || v < 1) { setNotice({ ok: false, text: "Enter a number of records, e.g. 10000." }); return; }
                              void act(`cap:${j.key}`, { action: "dailyCap", key: j.key, dailyCap: v }, (r) => `${j.label} may now use ${n(Number(r.dailyCap))} records a day.`);
                            }}>
                            Daily limit
                          </Btn>
                        )}
                        <Btn busy={busy === `target:${j.key}`} title={`Change how many companies ${j.label} aims for (max ${n(isCountry ? MAX_COUNTRY_TARGET : data.maxTarget)})`}
                          onClick={() => {
                            const maxT = isCountry ? MAX_COUNTRY_TARGET : data.maxTarget;
                            const raw = window.prompt(`New target for ${j.label} (currently ${n(j.target)}, max ${n(maxT)}):`, String(j.target));
                            if (raw == null) return;
                            const t = Math.round(Number(raw.replace(/[,_\s]/g, "")));
                            if (!Number.isFinite(t) || t < 50 || t > maxT) { setNotice({ ok: false, text: `Enter a number between 50 and ${n(maxT)}.` }); return; }
                            void act(`target:${j.key}`, { action: "target", key: j.key, target: t }, (r) => `${j.label} target set to ${n(Number(r.target))}.${Number(r.reopened) ? " It was finished, so it's now Paused: click Resume to continue." : ""}`);
                          }}>
                          Target
                        </Btn>
                        {!isCountry && j.fetched === 0 && j.status !== "running" && <Btn onClick={() => edit(j)}><Pencil size={12} />Edit</Btn>}
                        {j.status !== "running" && j.fetched > 0 && (
                          <Btn busy={busy === `reset:${j.key}`} onClick={() => { if (window.confirm(`Start ${j.label} over from the first page? Companies already stored stay, but fetching them again uses Blitz records again.`)) void act(`reset:${j.key}`, { action: "reset", key: j.key }, () => `${j.label} reset.`); }}><RotateCcw size={12} />Reset</Btn>
                        )}
                        {j.status !== "running" && (
                          <Btn tone="danger" busy={busy === `delete:${j.key}`} onClick={() => { if (window.confirm(`Delete the ${j.label} category? Companies already stored stay in the database.`)) void act(`delete:${j.key}`, { action: "delete", key: j.key }, () => `${j.label} deleted.`); }}><Trash2 size={12} /></Btn>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[12px] text-slate-500">
        Blitz returns at most 50,000 companies per search, so each category is walked slice by slice; a slice over that limit is counted (1 record) and split until every part fits. When Blitz records run low, every category pauses so live Data Building lists keep working; resume after the monthly reset.
        {live && " This page refreshes every 5 seconds while a category is running."}
      </p>

      {countryDraft && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setCountryDraft(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-[560px] max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-[15px] font-bold text-slate-900">Add country harvest</h2>
              <button type="button" onClick={() => setCountryDraft(null)} aria-label="Close"><X size={16} className="text-slate-500" /></button>
            </div>
            <div className="px-5 py-4 space-y-3.5">
              <p className="text-[12.5px] text-slate-500">Fetches every company headquartered in the country, in any industry. The search is cut into slices (employee count, then industry, then founded year) so each stays under Blitz&apos;s 50,000 limit. Each company costs 1 Blitz record, including ones already stored from other categories.</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Country code</span>
                  <input value={countryDraft.country} maxLength={2} onChange={(e) => setCountryDraft({ ...countryDraft, country: e.target.value.toUpperCase() })} placeholder="IN" className={`${input} mt-1 uppercase`} />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Name (optional)</span>
                  <input value={countryDraft.label} onChange={(e) => setCountryDraft({ ...countryDraft, label: e.target.value })} placeholder="India (all companies)" className={`${input} mt-1`} />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Min LinkedIn employees</span>
                  <input type="number" min={1} value={countryDraft.minEmployees} onChange={(e) => setCountryDraft({ ...countryDraft, minEmployees: e.target.value })} className={`${input} mt-1`} />
                  <span className="mt-1 block text-[11.5px] text-slate-400">1 = every company. 11 skips the many 1-10 person companies and costs far fewer records.</span>
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Records per day</span>
                  <input type="number" min={1} value={countryDraft.dailyCap} onChange={(e) => setCountryDraft({ ...countryDraft, dailyCap: e.target.value })} className={`${input} mt-1`} />
                  <span className="mt-1 block text-[11.5px] text-slate-400">Stops for the day at this many (UTC). Changeable later.</span>
                </label>
                <label className="block col-span-2">
                  <span className="text-[12px] font-semibold text-slate-600">Target (total companies)</span>
                  <input type="number" min={50} max={MAX_COUNTRY_TARGET} value={countryDraft.target} onChange={(e) => setCountryDraft({ ...countryDraft, target: e.target.value })} className={`${input} mt-1`} />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200">
              <Btn onClick={() => setCountryDraft(null)}>Cancel</Btn>
              <Btn tone="primary" busy={busy === "country"} disabled={!/^[A-Za-z]{2}$/.test(countryDraft.country.trim())} onClick={() => void saveCountry()}>Add country harvest</Btn>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setDraft(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-[620px] max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-[15px] font-bold text-slate-900">{draft.editing ? `Edit ${draft.label}` : "Add category"}</h2>
              <button type="button" onClick={() => setDraft(null)} aria-label="Close"><X size={16} className="text-slate-500" /></button>
            </div>
            <div className="px-5 py-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Name</span>
                  <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value, key: draft.editing ? draft.key : e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") })} placeholder="EdTech" className={`${input} mt-1`} />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-slate-600">Target</span>
                  <input type="number" min={50} max={data.maxTarget} step={50} value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} className={`${input} mt-1`} />
                </label>
              </div>
              <label className="block">
                <span className="text-[12px] font-semibold text-slate-600">Blitz industries</span>
                <textarea rows={5} value={draft.industries} onChange={(e) => setDraft({ ...draft, industries: e.target.value })} placeholder={"One per line, exactly as Blitz names them, e.g.\nE-Learning Providers\nEducation Administration Programs"} className={`${area} mt-1`} />
                <span className="mt-1 block text-[11.5px] text-slate-400">Must match Blitz&apos;s industry list exactly, or the search fails. A company matches if it&apos;s in any of these.</span>
              </label>
              <label className="block">
                <span className="text-[12px] font-semibold text-slate-600">Keywords (optional)</span>
                <input value={draft.keywords} onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} placeholder="edtech, online learning" className={`${input} mt-1`} />
                <span className="mt-1 block text-[11.5px] text-slate-400">Narrows the industries: a company must also match one of these keywords.</span>
              </label>
              <label className="block">
                <span className="text-[12px] font-semibold text-slate-600">Countries (optional)</span>
                <input value={draft.countries} onChange={(e) => setDraft({ ...draft, countries: e.target.value })} placeholder="Worldwide, or e.g. IN, US" className={`${input} mt-1`} />
              </label>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200">
              <Btn onClick={() => setDraft(null)}>Cancel</Btn>
              <Btn tone="primary" busy={busy === "save"} disabled={!draft.label.trim() || !draft.key || split(draft.industries).length === 0} onClick={() => void saveDraft()}>{draft.editing ? "Save" : "Add category"}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
