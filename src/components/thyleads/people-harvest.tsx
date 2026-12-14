"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Pause, Play, RotateCcw, Trash2, Upload, UserSearch, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { parseTitleFile } from "@/lib/enterprise/title-file";

type Job = {
  country: string; minEmployees: number; status: "idle" | "running" | "paused" | "done" | "error" | "quota"; target: number; dailyCap: number; usedToday: number;
  companiesTotal: number | null; companiesDone: number; companiesWithPeople: number; current: string;
  fetched: number; inserted: number; pages: number; error: string; sleepUntil: string | null;
  startedAt: string | null; lastPageAt: string | null; finishedAt: string | null; titleCount: number; titlesChanged: boolean;
};
type Data = { keyConfigured: boolean; workerEnabled: boolean; titles: string[]; queries: number; companiesPerQuery: number; people: number; job: Job | null };

const API = "/api/admin/people-harvest";
const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");
const input = "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 focus:outline-none focus:border-slate-500";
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
  const cls = tone === "primary" ? "bg-[#8B2E3A] hover:bg-[#70232E] text-white border-transparent" : tone === "danger" ? "bg-white hover:bg-rose-50 text-rose-700 border-rose-200" : "bg-white hover:bg-slate-50 text-slate-700 border-slate-300";
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} title={title}
      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12.5px] font-semibold disabled:opacity-50 ${cls}`}>
      {busy && <Loader2 size={13} className="animate-spin" />}{children}
    </button>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-[11.5px] font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 text-[20px] font-bold text-slate-900 tabular-nums">{value}</p>
      {sub && <p className="text-[11.5px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function PeopleHarvest() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [replace, setReplace] = useState(false);
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState("100000");
  const [dailyCap, setDailyCap] = useState("10000");
  const [minEmployees, setMinEmployees] = useState("1");
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`${API}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setLoadError(j.error || "Couldn't load People Harvest."); return; }
      setData(j); setLoadError("");
    } catch { setLoadError("Network error"); }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (data?.job?.status !== "running") return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [data?.job?.status, load]);
  useEffect(() => {
    if (!data?.job) return;
    setTarget(String(data.job.target));
    setDailyCap(String(data.job.dailyCap));
    setMinEmployees(String(data.job.minEmployees || 1));
  }, [data?.job?.target, data?.job?.dailyCap, data?.job?.minEmployees]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = async (action: string, extra: Record<string, unknown> = {}, ok?: (j: Record<string, unknown>) => string) => {
    setBusy(action); setNotice(null);
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setNotice({ ok: false, text: j.error || "Something went wrong." });
      else if (ok) setNotice({ ok: true, text: ok(j) });
      await load();
    } catch { setNotice({ ok: false, text: "Network error" }); }
    finally { setBusy(""); }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const titles = parseTitleFile(await f.text());
    if (file.current) file.current.value = "";
    if (!titles.length) { setNotice({ ok: false, text: "No titles found in that file. Put the titles in a column named search_title (or Title), or in the first column." }); return; }
    await post("upload", { titles, replace }, (j) => `${n(j.added as number)} new title${j.added === 1 ? "" : "s"} saved${(j.updated as number) > 0 ? `, ${n(j.updated as number)} already there (details updated)` : ""}. The list now has ${n(j.total as number)}.`);
  };

  if (loadError && !data) return <div className="p-8"><p className="text-[13.5px] text-rose-700">{loadError}</p></div>;
  if (!data) return <PageLoader />;
  const job = data.job;
  const shown = filter.trim() ? data.titles.filter((t) => t.toLowerCase().includes(filter.trim().toLowerCase())) : data.titles;
  const st = job ? STATUS[job.status] : null;

  return (
    <div className="p-6 lg:p-8 max-w-[1100px] space-y-6">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center"><UserSearch size={20} /></span>
        <div>
          <h1 className="text-[20px] font-bold text-slate-900">People Harvest</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">Upload job titles, then find the people with those titles at the Indian companies in master_companies, using Blitz People Search.</p>
        </div>
      </div>

      {!data.keyConfigured && <p className="flex items-center gap-2 rounded-lg bg-amber-50 text-amber-800 px-3 py-2 text-[13px]"><AlertTriangle size={14} /> BLITZ_API_KEY is not set on the server, so the harvest can&apos;t run.</p>}
      {!data.workerEnabled && <p className="flex items-center gap-2 rounded-lg bg-amber-50 text-amber-800 px-3 py-2 text-[13px]"><AlertTriangle size={14} /> The worker is turned off (PEOPLE_HARVEST=off).</p>}
      {notice && (
        <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] ${notice.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}

      {/* 1. Titles */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[240px]">
            <h2 className="text-[15px] font-bold text-slate-900">1. Titles</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">A CSV or tab-separated file with one title per row, in a column named <b>search_title</b> (or Title); the other columns are kept with each title. Saved in the harvest DB, collection <code className="text-[12px]">finance_title</code>. Put a title in square brackets, e.g. <code className="text-[12px]">[CFO]</code>, to match it exactly.</p>
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 select-none cursor-pointer">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="w-4 h-4 accent-[#8B2E3A]" />
            Replace the current list
          </label>
          <input ref={file} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Btn tone="primary" busy={busy === "upload"} onClick={() => file.current?.click()}><Upload size={13} /> Upload CSV</Btn>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <p className="text-[13px] text-slate-700"><b className="tabular-nums">{n(data.titles.length)}</b> title{data.titles.length === 1 ? "" : "s"} saved{data.titles.length > 0 && <> · {n(data.queries)} search group{data.queries === 1 ? "" : "s"} (Blitz takes 50 titles per search)</>}</p>
          <div className="flex-1" />
          {data.titles.length > 8 && <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter titles" className={`${input} max-w-[220px] h-8`} />}
          {data.titles.length > 0 && <Btn tone="danger" busy={busy === "clearTitles"} onClick={() => { if (confirm(`Delete all ${data.titles.length} titles?`)) void post("clearTitles", {}, () => "All titles deleted."); }}><Trash2 size={13} /> Clear</Btn>}
        </div>
        {data.titles.length > 0 && (
          <div className="mt-3 max-h-[260px] overflow-y-auto rounded-lg border border-slate-100 p-2 flex flex-wrap gap-1.5">
            {shown.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-[#8B2E3A]/10 text-[#70232E] text-[12.5px] font-medium">
                {t}
                <button type="button" aria-label={`Remove ${t}`} onClick={() => void post("deleteTitle", { title: t })} className="p-0.5 rounded text-[#8B2E3A]/70 hover:text-[#70232E] hover:bg-[#8B2E3A]/15"><X size={12} /></button>
              </span>
            ))}
            {shown.length === 0 && <p className="text-[12.5px] text-slate-400 px-1">No titles match.</p>}
          </div>
        )}
      </section>

      {/* 2. Harvest */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-[240px]">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-slate-900">2. Find people at your Indian companies</h2>
              {st && <span className={`px-2 py-0.5 rounded-full text-[11.5px] font-semibold ${st.cls}`}>{st.label}</span>}
            </div>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              Goes through the companies in <code className="text-[12px]">master_companies</code> headquartered in India, biggest first, {data.companiesPerQuery} companies per Blitz search
              {data.queries > 1 && <> ({data.queries} searches per batch, one per 50 titles)</>}. Each person found uses <b>1 Blitz record</b>; a batch where nobody matches uses none.
              Companies without an employee count on LinkedIn are skipped. People are saved in <code className="text-[12px]">finance_people</code>, linked to their company.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="People in finance_people" value={n(data.people)} />
          <Stat label="Companies searched" value={n(job?.companiesDone)} sub={job ? `of ${n(job.companiesTotal)}${job.companiesTotal ? ` (${Math.floor((job.companiesDone / job.companiesTotal) * 100)}%)` : ""} · ${n(job.companiesWithPeople)} with people` : undefined} />
          <Stat label="Records used" value={n(job?.fetched)} sub={job ? `of ${n(job.target)} target · ${n(job.usedToday)} today` : undefined} />
          <Stat label="New people saved" value={n(job?.inserted)} sub={job?.lastPageAt ? `last page ${ago(job.lastPageAt)}` : undefined} />
        </div>

        {job && (
          <div className="text-[12.5px] text-slate-600 space-y-1">
            <p>Companies with at least {n(job.minEmployees)} employee{job.minEmployees === 1 ? "" : "s"} on LinkedIn · {n(job.pages)} Blitz searches so far</p>
            {job.current && job.status === "running" && <p>Now: {job.current}</p>}
            {job.sleepUntil && new Date(job.sleepUntil).getTime() > Date.now() && <p className="text-amber-700">Daily limit reached; continues {new Date(job.sleepUntil).toLocaleString("en-IN")}.</p>}
            {job.titlesChanged && <p className="text-amber-700">The title list changed since this harvest started ({n(job.titleCount)} titles then). Start again to use the new list.</p>}
            {job.error && <p className="text-rose-700">{job.error}</p>}
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-[150px]">
            <label className="block text-[12px] font-medium text-slate-600 mb-1" title="Used when you start; skips smaller companies">Min. employees</label>
            <input value={minEmployees} onChange={(e) => setMinEmployees(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" className={input} />
          </div>
          <div className="w-[180px]">
            <label className="block text-[12px] font-medium text-slate-600 mb-1">Total record limit</label>
            <input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" className={input} />
          </div>
          <div className="w-[180px]">
            <label className="block text-[12px] font-medium text-slate-600 mb-1">Records per day</label>
            <input value={dailyCap} onChange={(e) => setDailyCap(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" className={input} />
          </div>
          {job && (Number(target) !== job.target || Number(dailyCap) !== job.dailyCap) && (
            <Btn busy={busy === "limits"} onClick={() => void post("limits", { target: Number(target), dailyCap: Number(dailyCap) }, () => "Limits saved.")}>Save limits</Btn>
          )}
          <div className="flex-1" />
          {job?.status === "running" && <Btn busy={busy === "pause"} onClick={() => void post("pause")}><Pause size={13} /> Pause</Btn>}
          {job && ["paused", "error", "quota"].includes(job.status) && <Btn tone="primary" busy={busy === "resume"} onClick={() => void post("resume")}><Play size={13} /> Resume</Btn>}
          <Btn tone={job ? "light" : "primary"} busy={busy === "start"} disabled={!data.titles.length || !data.keyConfigured}
            title={!data.titles.length ? "Upload titles first" : undefined}
            onClick={() => {
              const msg = job
                ? `Start again from the biggest company with the ${data.titles.length} saved titles? Progress so far is reset (people already saved stay). Up to ${n(Number(target))} Blitz records may be used.`
                : `Start finding people with ${data.titles.length} titles at the Indian companies in master_companies (${n(Number(minEmployees) || 1)}+ employees)? Up to ${n(Number(target))} Blitz records may be used, at most ${n(Number(dailyCap))} a day.`;
              if (confirm(msg)) void post("start", { country: "IN", minEmployees: Number(minEmployees) || 1, target: Number(target), dailyCap: Number(dailyCap) }, () => "Harvest started.");
            }}>
            {job ? <><RotateCcw size={13} /> Start again</> : <><Play size={13} /> Start harvest</>}
          </Btn>
        </div>
      </section>
    </div>
  );
}
