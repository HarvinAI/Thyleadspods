"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Pause, Play, RotateCcw, Trash2, Upload, UserSearch, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { parseTitleFile } from "@/lib/enterprise/title-file";

type Job = {
  country: string; minEmployees: number; status: "idle" | "running" | "paused" | "done" | "error" | "quota"; target: number; dailyCap: number; usedToday: number;
  companiesTotal: number | null; companiesDone: number; companiesWithPeople: number; current: string; phase: number; phases: JobPhase[];
  fetched: number; inserted: number; pages: number; error: string; sleepUntil: string | null;
  startedAt: string | null; lastPageAt: string | null; finishedAt: string | null; titleCount: number; titlesChanged: boolean;
};
type JobPhase = { priority: string; titleCount: number; queries: number; companiesDone: number; companiesWithPeople: number; fetched: number; inserted: number; done: boolean };
type Title = { title: string; priority: string };
type Priority = { priority: string; count: number; queries: number };
type Data = { keyConfigured: boolean; workerEnabled: boolean; titles: Title[]; priorities: Priority[]; companiesPerQuery: number; people: number; job: Job | null };
const pLabel = (p: string) => p || "No priority";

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

type CompanyRow = { _id: string; companyId: string; name: string; domain: string; linkedinUrl: string; employees: number | null; found: boolean; people: number; titles: string[]; searchedAt: string };
type CompanyPage = { priority: string; rows: CompanyRow[]; total: number; page: number; pageSize: number; found: number; none: number };

function CompanyResults({ actor, priorities, companiesTotal, refreshKey }: { actor: string; priorities: string[]; companiesTotal: number | null; refreshKey: number }) {
  const [priority, setPriority] = useState(priorities[0] ?? "");
  const [status, setStatus] = useState<"found" | "none" | "all">("found");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [res, setRes] = useState<CompanyPage | null>(null);
  const [err, setErr] = useState("");
  const pick = priorities.includes(priority) ? priority : priorities[0] ?? "";
  const params = useCallback((extra: Record<string, string> = {}) => new URLSearchParams({ actor, view: "companies", priority: pick, status, q: q.trim(), ...extra }).toString(), [actor, pick, status, q]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${API}?${params({ page: String(page) })}`, { cache: "no-store" });
        const j = await r.json();
        if (!live) return;
        if (!r.ok) setErr(j.error || "Couldn't load companies."); else { setRes(j); setErr(""); }
      } catch { if (live) setErr("Network error"); }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [params, page, refreshKey]);
  const searched = res ? res.found + res.none : 0;
  const pages = res ? Math.max(1, Math.ceil(res.total / res.pageSize)) : 1;
  const tab = (key: "found" | "none" | "all", label: string, count?: number) => (
    <button type="button" onClick={() => { setStatus(key); setPage(1); }}
      className={`h-8 px-3 rounded-lg border text-[12.5px] font-semibold ${status === key ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[#70232E]" : "border-slate-200 text-slate-600 bg-white hover:bg-slate-50"}`}>
      {label}{typeof count === "number" ? <span className="ml-1 font-normal tabular-nums">{n(count)}</span> : null}
    </button>
  );
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <div>
        <h2 className="text-[15px] font-bold text-slate-900">3. Companies: found or not</h2>
        <p className="text-[12.5px] text-slate-500 mt-0.5">Every company searched so far, per priority, with how many people with those titles were found there. Saved in <code className="text-[12px]">finance_persona_companies</code>; a company appears once its batch is finished.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {priorities.length > 1 && (
          <select value={pick} onChange={(e) => { setPriority(e.target.value); setPage(1); }} className={`${input} h-8 w-[140px]`}>
            {priorities.map((p) => <option key={p || "none"} value={p}>{pLabel(p)}</option>)}
          </select>
        )}
        {tab("found", "Found", res?.found)}
        {tab("none", "No one found", res?.none)}
        {tab("all", "All searched", searched)}
        {typeof companiesTotal === "number" && <span className="text-[12px] text-slate-500 px-1">Not searched yet: {n(Math.max(0, companiesTotal - searched))}</span>}
        <div className="flex-1" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Company or domain" className={`${input} h-8 max-w-[200px]`} />
        <a href={`${API}?${params({ format: "csv" })}`} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[12.5px] font-semibold text-slate-700">Download CSV</a>
      </div>
      {err && <p className="text-[12.5px] text-rose-700">{err}</p>}
      <div className="rounded-lg border border-slate-100 overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11.5px] text-slate-500 border-b border-slate-100">
            <th className="px-3 py-2 font-semibold">Company</th><th className="px-3 py-2 font-semibold">Domain</th><th className="px-3 py-2 font-semibold text-right">Employees</th>
            <th className="px-3 py-2 font-semibold">Result</th><th className="px-3 py-2 font-semibold">Titles found</th><th className="px-3 py-2 font-semibold">Company ID</th>
          </tr></thead>
          <tbody>
            {(res?.rows || []).map((c) => (
              <tr key={c._id} className="border-b border-slate-50 align-top">
                <td className="px-3 py-1.5 text-slate-800">{c.linkedinUrl ? <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="hover:underline">{c.name || "?"}</a> : c.name || "?"}</td>
                <td className="px-3 py-1.5 text-slate-600">{c.domain}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{n(c.employees)}</td>
                <td className="px-3 py-1.5">{c.found ? <span className="text-emerald-700 font-semibold">{n(c.people)} {c.people === 1 ? "person" : "people"}</span> : <span className="text-slate-400">No one</span>}</td>
                <td className="px-3 py-1.5 text-slate-600">{c.titles.join(" · ")}</td>
                <td className="px-3 py-1.5 font-mono text-[11px] text-slate-400">{c.companyId}</td>
              </tr>
            ))}
            {res && res.rows.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">{searched ? "No companies match." : "No companies searched yet for this priority."}</td></tr>}
          </tbody>
        </table>
      </div>
      {res && res.total > res.pageSize && (
        <div className="flex items-center gap-2 text-[12.5px] text-slate-600">
          <Btn onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>Previous</Btn>
          <span>Page {page} of {n(pages)} · {n(res.total)} companies</span>
          <Btn onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages}>Next</Btn>
        </div>
      )}
    </section>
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
  const [pasted, setPasted] = useState("");
  const [pastePriority, setPastePriority] = useState("");
  const [target, setTarget] = useState("100000");
  const [dailyCap, setDailyCap] = useState("10000");
  const [minEmployees, setMinEmployees] = useState("1");
  const [skip, setSkip] = useState<string[]>([]);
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

  const pastedTitles = Array.from(new Set(pasted.split(/\r?\n/).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean)));
  const addPasted = async () => {
    const priority = pastePriority.trim().toUpperCase();
    const titles = pastedTitles.map((title) => ({ title, meta: priority ? { collection_priority: priority } : {} }));
    let ok = false;
    await post("upload", { titles, replace }, (j) => { ok = true; return `${n(j.added as number)} new title${j.added === 1 ? "" : "s"} saved${(j.updated as number) > 0 ? `, ${n(j.updated as number)} already there (updated)` : ""}. The list now has ${n(j.total as number)}.`; });
    if (ok) setPasted("");
  };

  if (loadError && !data) return <div className="p-8"><p className="text-[13.5px] text-rose-700">{loadError}</p></div>;
  if (!data) return <PageLoader />;
  const job = data.job;
  const q = filter.trim().toLowerCase();
  const shown = q ? data.titles.filter((t) => t.title.toLowerCase().includes(q) || t.priority.toLowerCase() === q) : data.titles;
  const picked = data.priorities.filter((p) => !skip.includes(p.priority));
  const pickedTitles = picked.reduce((a, p) => a + p.count, 0);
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

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[240px]">
            <h2 className="text-[15px] font-bold text-slate-900">1. Titles</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">A CSV or tab-separated file with one title per row, in a column named <b>search_title</b> (or Title); the other columns are kept with each title. Saved in the harvest DB, collection <code className="text-[12px]">finance_title</code>. Put a title in square brackets, e.g. <code className="text-[12px]">[CFO]</code>, to match it exactly.</p>
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 select-none cursor-pointer">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="w-4 h-4 accent-[var(--select)]" />
            Replace the current list
          </label>
          <input ref={file} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Btn tone="primary" busy={busy === "upload"} onClick={() => file.current?.click()}><Upload size={13} /> Upload CSV</Btn>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 p-3">
          <label className="block text-[12px] font-medium text-slate-600 mb-1">Or type / paste titles, one per line</label>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={5} placeholder={"CFO\nHead of Finance\nAccounts Payable Manager"}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] text-slate-800 font-mono focus:outline-none focus:border-slate-500" />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-[12px] font-medium text-slate-600" htmlFor="paste-priority">Priority</label>
              <input id="paste-priority" value={pastePriority} onChange={(e) => setPastePriority(e.target.value)} placeholder="e.g. P1 (optional)" className={`${input} h-8 w-[140px]`} />
            </div>
            <span className="text-[12px] text-slate-500">{pastedTitles.length ? `${n(pastedTitles.length)} title${pastedTitles.length === 1 ? "" : "s"}` : ""}{replace && pastedTitles.length ? " · replaces the current list" : ""}</span>
            <div className="flex-1" />
            <Btn tone="primary" busy={busy === "upload"} disabled={!pastedTitles.length} onClick={() => void addPasted()}>Add titles</Btn>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <p className="text-[13px] text-slate-700"><b className="tabular-nums">{n(data.titles.length)}</b> title{data.titles.length === 1 ? "" : "s"} saved{data.priorities.length > 0 && <> · {data.priorities.map((p) => `${pLabel(p.priority)}: ${n(p.count)}`).join(" · ")}</>}</p>
          <div className="flex-1" />
          {data.titles.length > 8 && <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter titles" className={`${input} max-w-[220px] h-8`} />}
          {data.titles.length > 0 && <Btn tone="danger" busy={busy === "clearTitles"} onClick={() => { if (confirm(`Delete all ${data.titles.length} titles?`)) void post("clearTitles", {}, () => "All titles deleted."); }}><Trash2 size={13} /> Clear</Btn>}
        </div>
        {data.titles.length > 0 && (
          <div className="mt-3 max-h-[260px] overflow-y-auto rounded-lg border border-slate-100 p-2 flex flex-wrap gap-1.5">
            {shown.map(({ title: t, priority }) => (
              <span key={t} className="inline-flex items-center gap-1 h-6 pl-1 pr-1 rounded-md bg-[#8B2E3A]/10 text-[#70232E] text-[12.5px] font-medium">
                {priority && <span className="px-1 rounded bg-white/70 text-[10.5px] font-bold text-[#8B2E3A]">{priority}</span>}
                <span className={priority ? "" : "pl-1"}>{t}</span>
                <button type="button" aria-label={`Remove ${t}`} onClick={() => void post("deleteTitle", { title: t })} className="p-0.5 rounded text-[#8B2E3A]/70 hover:text-[#70232E] hover:bg-[#8B2E3A]/15"><X size={12} /></button>
              </span>
            ))}
            {shown.length === 0 && <p className="text-[12.5px] text-slate-400 px-1">No titles match.</p>}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-[240px]">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-slate-900">2. Find people at your Indian companies</h2>
              {st && <span className={`px-2 py-0.5 rounded-full text-[11.5px] font-semibold ${st.cls}`}>{st.label}</span>}
            </div>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              Runs priority by priority: every company in <code className="text-[12px]">master_companies</code> headquartered in India is searched for the P1 titles first, then again for P2, and so on
              (titles without a priority go last). Companies go biggest first, {data.companiesPerQuery} per Blitz search, up to 50 titles per search. Each person found uses <b>1 Blitz record</b>; a batch where nobody matches uses none.
              Companies without an employee count on LinkedIn are skipped. People are saved in <code className="text-[12px]">finance_persona</code>, each with its company ID (the master_companies <code className="text-[12px]">_id</code>).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="People in finance_persona" value={n(data.people)} />
          <Stat label={job?.phases?.length ? `Companies searched (${pLabel(job.phases[job.phase]?.priority || "")})` : "Companies searched"} value={n(job?.companiesDone)} sub={job ? `of ${n(job.companiesTotal)}${job.companiesTotal ? ` (${Math.floor((job.companiesDone / job.companiesTotal) * 100)}%)` : ""} · ${n(job.companiesWithPeople)} with people` : undefined} />
          <Stat label="Records used" value={n(job?.fetched)} sub={job ? `of ${n(job.target)} target · ${n(job.usedToday)} today` : undefined} />
          <Stat label="New people saved" value={n(job?.inserted)} sub={job?.lastPageAt ? `last page ${ago(job.lastPageAt)}` : undefined} />
        </div>

        {job && (
          <div className="text-[12.5px] text-slate-600 space-y-1">
            {job.phases?.length > 0 && (
              <div className="rounded-lg border border-slate-100 divide-y divide-slate-100 mb-2">
                {job.phases.map((p, i) => {
                  const now = i === job.phase && !p.done && job.status !== "done";
                  return (
                    <div key={p.priority || "none"} className={`flex flex-wrap items-center gap-x-4 gap-y-0.5 px-3 py-2 ${now ? "bg-blue-50/50" : ""}`}>
                      <span className="w-[92px] font-semibold text-slate-800">{pLabel(p.priority)}</span>
                      <span className="w-[120px] text-slate-500">{n(p.titleCount)} title{p.titleCount === 1 ? "" : "s"}{p.queries > 1 ? ` · ${p.queries} searches` : ""}</span>
                      <span className={`w-[84px] font-medium ${p.done ? "text-emerald-700" : now ? "text-blue-700" : "text-slate-400"}`}>{p.done ? "Done" : now ? (job.status === "running" ? "Running" : "Current") : i < job.phase ? "Stopped" : "Waiting"}</span>
                      <span className="text-slate-600">{n(p.companiesDone)} companies · {n(p.companiesWithPeople)} with people · {n(p.fetched)} records · {n(p.inserted)} new people</span>
                    </div>
                  );
                })}
              </div>
            )}
            <p>Companies with at least {n(job.minEmployees)} employee{job.minEmployees === 1 ? "" : "s"} on LinkedIn · {n(job.pages)} Blitz searches so far</p>
            {job.current && job.status === "running" && <p>Now: {job.current}</p>}
            {job.sleepUntil && new Date(job.sleepUntil).getTime() > Date.now() && <p className="text-amber-700">Daily limit reached; continues {new Date(job.sleepUntil).toLocaleString("en-IN")}.</p>}
            {job.titlesChanged && <p className="text-amber-700">The titles changed since this harvest started ({n(job.titleCount)} titles then). Start again to use the new list.</p>}
            {job.error && <p className="text-rose-700">{job.error}</p>}
          </div>
        )}

        {data.priorities.length > 1 && (
          <div>
            <p className="text-[12px] font-medium text-slate-600 mb-1.5">Priorities to run, in this order (used when you start)</p>
            <div className="flex flex-wrap gap-2">
              {data.priorities.map((p) => {
                const on = !skip.includes(p.priority);
                return (
                  <label key={p.priority || "none"} className={`inline-flex items-center gap-2 h-8 px-3 rounded-lg border text-[12.5px] cursor-pointer select-none ${on ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[#70232E] font-semibold" : "border-slate-200 text-slate-500"}`}>
                    <input type="checkbox" checked={on} onChange={() => setSkip((s) => (on ? [...s, p.priority] : s.filter((x) => x !== p.priority)))} className="w-3.5 h-3.5 accent-[var(--select)]" />
                    {pLabel(p.priority)} <span className="font-normal text-slate-500">{n(p.count)}</span>
                  </label>
                );
              })}
            </div>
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
          <Btn tone={job ? "light" : "primary"} busy={busy === "start"} disabled={!picked.length || !data.keyConfigured}
            title={!data.titles.length ? "Upload titles first" : undefined}
            onClick={() => {
              const msg = job
                ? `Start again from the biggest company with ${n(pickedTitles)} titles (${picked.map((p) => pLabel(p.priority)).join(" → ")})? Progress so far is reset (people already saved stay). Up to ${n(Number(target))} Blitz records may be used.`
                : `Start finding people with ${n(pickedTitles)} titles (${picked.map((p) => pLabel(p.priority)).join(" → ")}) at the Indian companies in master_companies (${n(Number(minEmployees) || 1)}+ employees)? Up to ${n(Number(target))} Blitz records may be used, at most ${n(Number(dailyCap))} a day.`;
              if (confirm(msg)) void post("start", { country: "IN", priorities: picked.map((p) => p.priority), minEmployees: Number(minEmployees) || 1, target: Number(target), dailyCap: Number(dailyCap) }, () => "Harvest started.");
            }}>
            {job ? <><RotateCcw size={13} /> Start again</> : <><Play size={13} /> Start harvest</>}
          </Btn>
        </div>
      </section>

      {job && job.phases?.length > 0 && (
        <CompanyResults actor={actor} priorities={job.phases.map((p) => p.priority)} companiesTotal={job.companiesTotal} refreshKey={job.companiesDone + job.phase * 1_000_000} />
      )}
    </div>
  );
}
