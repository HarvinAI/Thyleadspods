"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { CREDIT_RATES, FREE_LEADS_PER_COMPANY, creditsLabel, peopleCredits } from "@/lib/enterprise/pricing";
import { PeoplePerCompany, peopleCap } from "@/components/enterprise/data-building/people-per-company";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { countriesFromProfile, titlesFromProfile } from "@/components/enterprise/data-building/build-wizard";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useFloating } from "@/components/enterprise/data-building/dropdown";
import { createPortal } from "react-dom";
import {
  ArrowLeft, Ban, CheckCircle2, Star, Bookmark, ChevronDown, ChevronRight, CircleAlert, Clock, Download, Gauge, Loader2, Pencil, RotateCw, Play, Search, Square, UserCog, Users, X,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { stagesOf } from "@/components/enterprise/data-building/build-stages";
import { CellLoading } from "@/components/enterprise/cell-loading";
import AssignModal, { type AssignRow } from "@/components/enterprise/data-building/assign-modal";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { LinkedInGlyph, Modal, Pager } from "@/components/enterprise/sdr/accounts/ui";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import WatchlistButton from "@/components/enterprise/data-building/watchlist-button";
import { Btn, Checkbox, ColResizer, EnrichColumnsButton, SortLabel, EnrichCompanies, CompanyLinks, LinkedInLink, PersonAvatar, ScorePill, SelectAllBar, useColumnWidths } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { RevealSignalsCell } from "@/components/enterprise/reveal-signals";
import { EnrichButton, type EnrichLead } from "@/components/enterprise/enrich-leads";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { TitlesField } from "@/components/enterprise/data-building/icp-form";
import { titleSlot } from "@/lib/enterprise/title-match";
import { TableShell, TagInput } from "@/components/enterprise/data-building/shared";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";
import { ACCOUNT_FIELDS, DEFAULT_TITLES, ENRICH_COLUMNS, ENRICH_COLUMN_KEYS, LEAD_FIELDS } from "@/lib/enterprise/build-fields";
import { nameParts } from "@/lib/enterprise/person-name";
import { FilterSidebar, FilterToggleButton, LeadFilterSidebar, chipsFor, companyFilterCols, moreFilterCols, parseFilters, countActive, serializeFilters, type AccountFilters, type FacetCounts, type LeadFilters } from "@/components/enterprise/data-building/filter-sidebar";
import { ActivityLoader } from "@/components/enterprise/table-loading";

type Stage = { key: string; label: string; status: "pending" | "running" | "done" | "skipped" | "error" | "paused"; detail: string; startedAt: string | null; endedAt: string | null };
export type Run = {
  saved?: boolean; favorite?: boolean;
  id: string; name: string; journey: "enrich" | "generate"; status: string; stages: Stage[]; counts: Record<string, number>; estimateMinutes: number;
  message: string; errors: string[]; createdAt: string | null; startedAt: string | null; finishedAt: string | null; workspace: string; actorName: string; projectId?: string;
  addedToTal: number; batches: { total: number; done: number }; scoring: boolean; profileId?: string; icp?: Record<string, unknown>; leadMode?: string; followUp?: string[]; columnsOnly?: boolean; columnJob?: { labels: string[]; total: number; pct: number; finishing: boolean } | null;
  discover?: { batch: number; exhausted: boolean; totalMatches: number; size: number } | null;
  stoppedByUser?: boolean;
  fields?: { accounts?: string[]; leads?: string[] };
  uploads?: { leads?: { kept?: number } | null };
  forCompany?: string;
  forCompanyId?: string;
};
type Cell = { value: string; state: "uploaded" | "enriched" | "estimated" | "missing" | "queued" | "untried" };
type Lead = { key: string; source: string; tier: string; name: string; photo?: string; fields: Record<string, Cell> };
type Item = {
  domain: string; name: string; source: string; score: number | null; confidence: string; reason: string; passed: boolean | null; excluded: string; inTal: boolean; searched?: boolean;
  fields: Record<string, Cell>; leads: Lead[];
};
type Cover = { key: string; label: string; before: number; harvin: number; total: number };
type Results = {
  coverage?: { accounts: Cover[]; leads: Cover[]; accountTotal: number; leadTotal: number };
  run: Run; accountFields: Array<{ key: string; label: string; extra?: boolean; inRun?: boolean }>; leadFields: Array<{ key: string; label: string }>;
  counts: { all: number; fit: number; medium?: number; low?: number; notRelevant?: number; review?: number; excluded: number; added: number }; filteredLeads?: number | null; total: number; page: number; pages: number; per: number; locked?: boolean; items: Item[];
  facets?: FacetCounts;
};

const live = (s: string) => s === "queued" || s === "running";

const NUMERIC_FIELDS = new Set(["employee_count", "annual_revenue", "mau", "store_count"]);

function fmtDur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const STATUS_TEXT: Record<Stage["status"], { label: string; cls: string }> = {
  done: { label: "Completed", cls: "text-emerald-700 bg-emerald-50" },
  running: { label: "In progress", cls: "text-blue-700 bg-blue-50" },
  pending: { label: "Waiting", cls: "text-slate-500 bg-slate-100" },
  skipped: { label: "Skipped", cls: "text-slate-500 bg-slate-100" },
  error: { label: "Failed", cls: "text-rose-700 bg-rose-50" },
  paused: { label: "Paused", cls: "text-amber-800 bg-amber-50" },
};

const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });


function ProgressStrip({ run, onCancel, cancelling, showSteps, onToggleSteps }: { run: Run; onCancel: () => void; cancelling: boolean; showSteps: boolean; onToggleSteps: () => void }) {
  const stages = stagesOf(run);
  const done = stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const pct = Math.round((done / Math.max(1, stages.length)) * 100);
  const current = stages.find((s) => s.status === "running") || stages.find((s) => s.status === "pending");
  return (
    <section className="mb-4 bg-white rounded-xl border border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Loader2 size={15} className="animate-spin text-[#8B2E3A] shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-slate-900 truncate">{run.status === "queued" ? "Queued" : current ? `Step ${Math.min(stages.length, done + 1)} of ${stages.length}: ${current.label}` : "Finishing up"}<span className="ml-2 font-medium text-slate-500 tabular-nums">{pct}%</span></p>
          {current?.detail && <p className="text-[12px] text-slate-500 truncate">{current.detail}</p>}
        </div>
        <span className="text-[12px] text-slate-500">{current?.key === "find_leads" || current?.key === "enrich_leads" ? "People appear below as they're found" : "Accounts appear below when ready"}</span>
        <button type="button" onClick={onToggleSteps} className="h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">{showSteps ? "Hide steps" : "Show steps"}</button>
        <button type="button" onClick={onCancel} disabled={cancelling} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Square size={12} />Stop</button>
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-slate-900 transition-all duration-700" style={{ width: `${Math.max(3, pct)}%` }} /></div>
    </section>
  );
}

function ColumnJobBar({ job, onCancel, cancelling }: { job: NonNullable<Run["columnJob"]>; onCancel: () => void; cancelling: boolean }) {
  const what = job.labels.length > 2 ? `${job.labels.slice(0, -1).join(", ")} and ${job.labels[job.labels.length - 1]}` : job.labels.join(" and ");
  const pct = job.finishing ? 100 : job.pct;
  return (
    <section className="mb-4 bg-white rounded-xl border border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Loader2 size={15} className="animate-spin text-[#8B2E3A] shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-slate-900 truncate">{job.finishing ? `Adding ${what} to the list` : `Enriching ${what}`}<span className="ml-2 font-medium text-slate-500 tabular-nums">{pct}%</span></p>
          <p className="text-[12px] text-slate-500 truncate">{job.total.toLocaleString()} {job.total === 1 ? "company" : "companies"}{" · values appear in the column as they're found"}</p>
        </div>
        <button type="button" onClick={onCancel} disabled={cancelling} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Square size={12} />Stop</button>
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-slate-900 transition-all duration-700" style={{ width: `${Math.max(3, pct)}%` }} /></div>
    </section>
  );
}

export function Progress({ run, onCancel, cancelling }: { run: Run; onCancel: () => void; cancelling: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  const started = run.startedAt ? new Date(run.startedAt).getTime() : run.createdAt ? new Date(run.createdAt).getTime() : now;
  const elapsed = now - started;
  const stages = stagesOf(run);
  const done = stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const pct = Math.round((done / Math.max(1, stages.length)) * 100);
  const eta = started + Math.max(run.estimateMinutes * 60000, elapsed + 30000);
  const current = stages.find((s) => s.status === "running") || stages.find((s) => s.status === "pending");
  const stat = (k: string, v: string) => <div className="min-w-0"><p className="text-[12px] text-slate-500">{k}</p><p className="text-[14.5px] font-semibold text-slate-900 mt-0.5 truncate">{v}</p></div>;
  return (
    <div className="space-y-5">
      <section className="bg-white rounded-xl border border-slate-200 px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{run.status === "queued" ? "Queued" : "Running"}</p>
            <p className="text-[17px] font-semibold text-slate-900 mt-1">{current ? `Step ${Math.min(stages.length, done + 1)} of ${stages.length}: ${current.label}` : "Finishing up"}</p>
            {current?.detail && <p className="text-[13px] text-slate-500 mt-1">{current.detail}</p>}
          </div>
          <button type="button" onClick={onCancel} disabled={cancelling} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Square size={13} />Stop</button>
        </div>
        <div className="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-slate-900 transition-all duration-700" style={{ width: `${Math.max(3, pct)}%` }} /></div>
        <div className="mt-4 grid grid-cols-2 @min-[700px]:grid-cols-5 gap-4">
          {stat("Progress", `${pct}%`)}
          {stat("Started", clock(started))}
          {stat("Elapsed", fmtDur(elapsed))}
          {stat("Estimated finish", clock(eta))}
          {stat("Batches", `${run.batches.done} of ${run.batches.total || "–"}`)}
        </div>
        <p className="mt-4 text-[12.5px] text-slate-500">This runs in the background, so you can leave this page. Time depends on the number of companies and how busy the enrichment service is.</p>
      </section>
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="px-5 py-3 w-12">#</th><th className="px-5 py-3">Step</th><th className="px-5 py-3 w-36">Status</th><th className="px-5 py-3">Details</th><th className="px-5 py-3 w-28">Started</th><th className="px-5 py-3 w-28">Duration</th>
            </tr></thead>
            <tbody>
              {stagesOf(run).map((s, i) => {
                const st = STATUS_TEXT[s.status];
                const began = s.startedAt || (s.status === "done" ? s.endedAt : null);
                const dur = began ? (s.endedAt ? new Date(s.endedAt).getTime() : now) - new Date(began).getTime() : 0;
                return (
                  <tr key={s.key} className="border-t border-slate-100 text-[13.5px]">
                    <td className="px-5 py-3 text-slate-400 tabular-nums">{i + 1}</td>
                    <td className={cx("px-5 py-3 font-medium", s.status === "pending" ? "text-slate-400" : "text-slate-900")}>{s.label}</td>
                    <td className="px-5 py-3"><span className={cx("inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[12px] font-medium", st.cls)}>{s.status === "running" && <Loader2 size={12} className="animate-spin" />}{st.label}</span></td>
                    <td className="px-5 py-3 text-slate-600">{s.detail || ""}</td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">{began ? clock(new Date(began).getTime()) : "Not started"}</td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">{began ? fmtDur(dur) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const Filling = createContext<Set<string>>(new Set());
const RetryCell = createContext<((domain: string, key: string) => void) | null>(null);

function fillingKeys(run: Run, accountKeys: string[]): Set<string> {
  if (!live(run.status) || run.columnsOnly || run.followUp?.length) return new Set();
  const acct = ACCOUNT_FIELDS.filter((f) => f.enrichable && accountKeys.includes(f.key) && !ENRICH_COLUMN_KEYS.includes(f.key)).map((f) => f.key);
  const lead = LEAD_FIELDS.filter((f) => f.enrichable && (run.fields?.leads || []).includes(f.key)).map((f) => `lead:${f.key}`);
  return new Set([...acct, ...lead]);
}

function Enriching() {
  return <CellLoading />;
}

function CellView({ c, link, k, domain }: { c: Cell | undefined; link?: boolean; k?: string; domain?: string }) {
  const filling = useContext(Filling);
  const retry = useContext(RetryCell);
  if (c?.state === "queued") return <Enriching />;
  if (c?.state === "untried") return <span className="text-[13px] text-slate-300">—</span>;
  if (!c || c.state === "missing") {
    if (k && filling.has(k)) return <Enriching />;
    const col = k && domain && retry ? ENRICH_COLUMNS.find((x) => x.key === k) : undefined;
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-400 whitespace-nowrap">
        Not available
        {col && <button type="button" onClick={(e) => { e.stopPropagation(); retry?.(domain!, col.key); }}
          title={`Search for ${col.label.toLowerCase()} again${col.price ? ` · ${col.price} credit${col.price === 1 ? "" : "s"}, charged only if found` : ""}`}
          className="underline underline-offset-2 text-slate-500 hover:text-[#8B2E3A]">Retry</button>}
      </span>
    );
  }
  const href = /^https?:\/\//i.test(c.value) ? c.value : `https://${c.value}`;
  const body = link ? <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 hover:underline"><LinkedInGlyph size={14} />Open</a> : <span className="truncate">{c.value}</span>;
  return (
    <span className={cx("inline-flex items-center gap-1.5 max-w-[200px]",
      c.state === "enriched" ? "border-l-2 border-[#8B2E3A] pl-2 text-slate-800" : c.state === "estimated" ? "border-l-2 border-dashed border-slate-400 pl-2 text-slate-500" : "text-slate-700")}
      title={c.state === "enriched" ? `Filled by Harvin: ${c.value}` : c.state === "estimated" ? `Estimate, not saved: ${c.value}` : c.value}>
      {body}
      {c.state === "estimated" && <span className="text-[10px] font-bold uppercase">est.</span>}
    </span>
  );
}

const DEFAULT_ACCT = ["industry", "employee_count", "annual_revenue", "location", "country"];
const COL_LABEL: Record<string, string> = { employee_count: "Employees", annual_revenue: "Revenue", location: "Headquarters" };
const FIT_OPTIONS: Array<[string, string]> = [["all", "All"], ["strong", "High fit"], ["medium", "Medium fit"], ["low", "Low fit"]];

function PeopleStack({ leads }: { leads: Lead[] }) {
  const shown = leads.slice(0, 3);
  const more = leads.length - shown.length;
  return (
    <span className="flex items-center">
      {shown.map((l, i) => <PersonAvatar key={l.key} photo={l.photo} name={l.name} seed={l.name || l.key} size={30} className={cx("ring-2 ring-white border-0", i > 0 && "-ml-2.5")} />)}
      {more > 0 && <span className="-ml-2.5 h-[30px] min-w-[30px] px-1.5 rounded-full ring-2 ring-white bg-slate-100 text-slate-600 text-[11.5px] font-bold grid place-items-center tabular-nums">+{more}</span>}
    </span>
  );
}

type ListView = { sort?: string; leadF?: LeadFilters; leadAf?: AccountFilters; q?: string; filter?: string; page?: number; per?: number; filters?: AccountFilters };
const viewKey = (id: string) => `db.list.view.${id}`;
function readView(id: string): ListView {
  if (typeof window === "undefined") return {};
  try { const v = JSON.parse(sessionStorage.getItem(viewKey(id)) || "null"); return v && typeof v === "object" ? v as ListView : {}; } catch { return {}; }
}

function ResultsView({ ctx, id, run, onReopened, finding, refresh }: { ctx: Ctx; id: string; run: Run; onReopened: () => void; finding?: Set<string> | null; refresh?: number }) {
  const companyCtx = useCompanyContext(ctx.actor);
  const cw = useColumnWidths("list-companies");
  const [saved] = useState(() => readView(id));
  const [sort, setSort] = useState(saved.sort || "");
  const sortBy = (next: string) => { setSort(next); setPage(1); };
  const [leadF, setLeadF] = useState<LeadFilters>(saved.leadF || {});
  const [leadAf, setLeadAf] = useState<AccountFilters>(saved.leadAf || {});
  const [leadMeta, setLeadMeta] = useState<LeadMeta>({});
  const leadAfParam = serializeFilters(leadAf);
  const leadParams = useMemo(() => ({ ...leadF, ...(leadAfParam ? { f: leadAfParam } : {}) }), [leadF, leadAfParam]);
  const [leadForm, setLeadForm] = useState(false);
  const [q, setQ] = useState(saved.q || "");
  const [debQ, setDebQ] = useState(saved.q || "");
  const [filter, setFilter] = useState(saved.filter || "all");
  const [page, setPage] = useState(saved.page || 1);
  const [per, setPer] = useState(saved.per || 25);
  const [data, setData] = useState<Results | null>(null);
  const [filters, setFilters] = useState<AccountFilters>(saved.filters || {});
  useEffect(() => {
    try { sessionStorage.setItem(viewKey(id), JSON.stringify({ sort, leadF, leadAf, q: debQ, filter, page, per, filters } satisfies ListView)); } catch {}
  }, [id, sort, leadF, leadAf, debQ, filter, page, per, filters]);
  const [sideOpen, setSideOpen] = useState(true);
  const [loadedKey, setLoadedKey] = useState("");
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const [retrying, setRetrying] = useState(false);
  const [assign, setAssign] = useState<AssignRow[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  const [colPrefs, setColPrefs] = useState<{ on: string[]; off: string[] }>({ on: [], off: [] });
  const colPrefKey = `db.list.cols.${ctx.actor}`;
  useEffect(() => {
    const t = window.setTimeout(() => { try { const v = JSON.parse(localStorage.getItem(colPrefKey) || "null"); if (v && Array.isArray(v.on) && Array.isArray(v.off)) setColPrefs(v); } catch {} }, 0);
    return () => window.clearTimeout(t);
  }, [colPrefKey]);
  useEffect(() => {
    const t = window.setTimeout(() => { if (window.matchMedia("(max-width: 1023px)").matches) setSideOpen(false); }, 0);
    return () => window.clearTimeout(t);
  }, []);
  const saveColPrefs = (next: { on: string[]; off: string[] }) => { setColPrefs(next); try { localStorage.setItem(colPrefKey, JSON.stringify(next)); } catch {} };
  useEffect(() => { if (q === debQ) return; const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q, debQ]);
  const fParam = serializeFilters(filters);
  const chips = chipsFor(filters);
  const applyFilters = (next: AccountFilters) => { setFilters(next); setPage(1); };
  const resultsUrl = (view: "results" | "leads", extra: Record<string, string>) => `/api/data-building/builds?${new URLSearchParams({ actor: ctx.actor, view, id, q: debQ, filter: view === "results" ? filter : "", ...(view === "results" && fParam ? { f: fParam } : {}), ...extra }).toString()}`;
  async function selectAllAccounts() {
    setAllBusy(true);
    const j = await fetch(resultsUrl("results", { all: "1" }), { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Array<{ domain: string; leads: number }> } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Couldn't select all accounts. Try again."); return; }
    setPicked(new Map(j.items.map((x) => [x.domain, x.leads])));
  }
  async function exportBuild(kind: "results" | "leads", selectedOnly = false) {
    setExportOpen(false);
    const fileName = `${run.name || "build"}-${kind === "results" ? (selectedOnly ? "accounts-selected" : "accounts") : "leads"}.csv`;
    const extra = kind === "leads" ? leadParams : selectedOnly ? { domains: Array.from(picked.keys()).join(",") } : {};
    await creditExport.run((partial) => fetch(resultsUrl(kind, { ...extra, format: "csv", ...(partial ? { partial: "1" } : {}) }), { cache: "no-store" }), fileName);
  }
  useEffect(() => {
    let off = false;
    const sp = new URLSearchParams({ actor: ctx.actor, view: "results", id, q: debQ, filter, page: String(page), per: String(per), ...(fParam ? { f: fParam } : {}), ...(sort ? { sort } : {}) });
    const k = sp.toString();
    fetch(`/api/data-building/builds?${k}`, { cache: "no-store" }).then((r) => r.json()).then((j: Results) => { if (!off && j.items) setData(j); }).catch(() => null).finally(() => { if (!off) setLoadedKey(k); });
    return () => { off = true; };
  }, [ctx.actor, id, debQ, filter, page, per, fParam, sort, refresh]);

  const items = data?.items || [];
  const selectable = items.filter((i) => !i.inTal && !i.excluded);
  const allOn = selectable.length > 0 && selectable.every((i) => picked.has(i.domain));
  const allCols = useMemo(() => (data?.accountFields || []).filter((f) => f.key !== "company_linkedin_url").map((f) => ({ ...f, label: COL_LABEL[f.key] || f.label })), [data]);
  const filling = useMemo(() => fillingKeys(run, allCols.filter((f) => f.inRun).map((f) => f.key)), [run, allCols]);
  const fields = useMemo(() => {
    const on = allCols.filter((f) => (colPrefs.off.includes(f.key) ? false : colPrefs.on.includes(f.key) || (!!f.inRun && (DEFAULT_ACCT.includes(f.key) || !!f.extra))));
    const base = DEFAULT_ACCT.map((k) => on.find((f) => f.key === k)).filter((f): f is (typeof on)[number] => !!f);
    return [...base, ...on.filter((f) => !DEFAULT_ACCT.includes(f.key))];
  }, [allCols, colPrefs]);
  const filterSections = useMemo(() => {
    const facets = data?.facets || {};
    const has = (k: keyof NonNullable<Results["facets"]>) => (facets[k] || []).some((v) => v.value && v.value !== "unknown" && v.count > 0);
    const want: Array<[string, boolean]> = [
      ["name", true],
      ["industry", has("industry")],
      ["location", has("country") || has("city") || has("state")],
      ["size", has("size")],
      ["revenue", has("revenue")],
      ["mau", has("mau")],
      ["funding", has("funding")],
      ["stores", has("stores")],
      ["category", has("category")],
      ["businessModel", has("businessModel")],
      ["tech", has("tech")],
      ["leads", true],
    ];
    return want.filter(([, on]) => on).map(([k]) => k);
  }, [data?.facets]);
  const loadingKey = new URLSearchParams({ actor: ctx.actor, view: "results", id, q: debQ, filter, page: String(page), per: String(per), ...(fParam ? { f: fParam } : {}), ...(sort ? { sort } : {}) }).toString();
  const c = data?.counts;
  const showFit = run.scoring || (run.counts.scored || 0) > 0;
  const canScore = (run.journey === "generate" || run.journey === "enrich") && !live(run.status);
  const wantTitles = ((run.icp || {}) as { titles?: string[] }).titles || [];
  const missingTitles = (leads: Lead[]) => (leads.some((l) => l.source === "uploaded") ? [] : wantTitles.filter((_, i) => !leads.some((l) => titleSlot(l.fields.job_title?.value || "", wantTitles)?.index === i)));
  const unscored = c?.review || 0;
  const [scoring, setScoring] = useState(false);
  async function scoreAccounts(domains: string[] | null) {
    setScoring(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "score", id, ...(domains ? { domains } : {}) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setScoring(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't start scoring. Try again.");
    if (r?.ok) { setPicked(new Map()); onReopened(); }
  }
  const [excluding, setExcluding] = useState(false);
  async function exclude(kind: string) {
    setExcluding(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "exclude", id, kind, domains: Array.from(picked.keys()) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setExcluding(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't exclude these companies. Try again.");
    if (r?.ok) { setPicked(new Map()); onReopened(); }
  }
  const leadsFound = run.counts.leadsFound || 0;
  const acctFiltered = !!debQ || !!fParam;
  const leadFiltered = Object.values(leadF).some(Boolean) || !!leadAfParam;
  const shownLeads = filter === "leads" && (leadFiltered || !!debQ) && typeof leadMeta.total === "number" ? leadMeta.total
    : acctFiltered && typeof data?.filteredLeads === "number" ? data.filteredLeads : run.journey === "enrich" ? Math.max(leadsFound, run.counts.resultLeads || 0, run.uploads?.leads?.kept || 0) : leadsFound;

  async function retryFailed() {
    setRetrying(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "retryFailed", id }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setRetrying(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't retry. Try again.");
    if (r?.ok) onReopened();
  }

  async function addColumns(keys: string[]): Promise<boolean> {
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "addColumns", id, columns: keys, ...(picked.size > 0 ? { domains: Array.from(picked.keys()) } : {}) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't add those columns. Try again.");
    if (!r?.ok) return false;
    saveColPrefs({ on: Array.from(new Set([...colPrefs.on, ...keys])), off: colPrefs.off.filter((k) => !keys.includes(k)) });
    onReopened();
    return true;
  }

  async function retryCell(domain: string, key: string) {
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "addColumns", id, columns: [key], domains: [domain] }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    ctx.say(!!r?.ok, r?.ok ? "Searching again. The value will appear here if found." : j.error || "Couldn't retry. Try again.");
    if (r?.ok) onReopened();
  }

  function findFor(domain: string) {
    if (run.journey === "generate" && run.saved === false) { ctx.say(false, "Name and save this list first, then find people."); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setPicked(new Map([[domain, 1]]));
    if (run.journey === "generate") { setLeadForm(true); return; }
    void findLeads(undefined, [domain]);
  }

  async function findLeads(lead?: LeadDetails, only?: string[]) {
    if (!only && picked.size === 0) { ctx.say(false, "Select at least one account to find leads for."); return; }
    if (run.journey === "generate" && run.saved === false) { ctx.say(false, "Name and save this list first, then find people."); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (run.journey === "generate" && !lead) { setLeadForm(true); return; }
    setLeadForm(false);
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "findLeads", id, domains: only || Array.from(picked.keys()), ...(lead ? { lead } : {}) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't start the lead search. Try again.");
    if (r?.ok) { setPicked(new Map()); onReopened(); }
  }

  const pick = (f: string) => { setFilter(f); setPage(1); };
  const kpi = (label: string, value: number | string, f: string, tone = "text-slate-900") => (
    <button type="button" onClick={() => pick(f)}
      className={cx("text-left bg-white rounded-2xl border px-5 py-4 min-w-0 transition-colors", filter === f ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200/80 hover:border-slate-300")}>
      <p className="text-[13px] text-slate-500 truncate">{label}</p>
      <p className={cx("text-[26px] font-bold leading-none mt-2 tabular-nums", tone)}>{typeof value === "number" ? value.toLocaleString() : value}</p>
    </button>
  );
  const cov = data?.coverage;
  const filledLabel = filter.startsWith("filled:") ? cov?.accounts.find((x) => `filled:${x.key}` === filter)?.label || filter.slice(7) : "";

  return (
    <Filling.Provider value={filling}>
    <RetryCell.Provider value={live(run.status) ? null : retryCell}>
    <div>
      <div className="grid grid-cols-3 gap-4 mb-4">
        {kpi("Accounts", c?.all ?? "…", "all")}
        {kpi(run.journey === "enrich" && !leadsFound ? "Leads" : "Leads found", shownLeads, "leads")}
        {kpi("Excluded", c?.excluded ?? 0, "excluded")}
      </div>
      {run.message && !run.stoppedByUser && !["draft", "cancelled", "error"].includes(run.status) && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-800 flex flex-wrap items-center gap-2">
          <CircleAlert size={15} className="shrink-0" /><span className="flex-1 min-w-[220px]">{run.message}</span>
          {run.status === "partial" && (run.counts.failedSteps || 0) > 0 && <Btn onClick={() => void retryFailed()} busy={retrying} className="h-8 px-3 text-[12.5px]">Retry</Btn>}
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
      {filter === "leads" && sideOpen && (
        <LeadFilterSidebar value={leadF} onChange={setLeadF} account={leadAf} onAccountChange={setLeadAf} facets={leadMeta.facets} options={leadMeta.options} loading={!leadMeta.options} onClose={() => setSideOpen(false)} titleSource={(t) => `/api/data-building/builds?${new URLSearchParams({ actor: ctx.actor, view: "titles", id, q: t }).toString()}`} />
      )}
      {filter !== "leads" && sideOpen && (
        <FilterSidebar value={filters} onChange={applyFilters} facets={data?.facets} loading={loadedKey !== loadingKey} onClose={() => setSideOpen(false)} defaultOpen={["industry"]}
          sections={filterSections} />
      )}
      <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <FilterToggleButton count={filter === "leads" ? Object.values(leadF).reduce((n, v) => n + String(v).split("|").filter(Boolean).length, 0) + countActive(leadAf) : countActive(filters)} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />
          <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[200px] max-w-[300px] focus-within:border-[#8B2E3A]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={filter === "leads" ? "Search leads, titles or accounts…" : "Search accounts or domains…"} className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
          </label>
          {filter !== "leads" && showFit && (() => {
            const fitVals = filter.split(",").filter((k) => k === "strong" || k === "medium" || k === "low");
            const count: Record<string, number | undefined> = { all: c?.all, strong: c?.fit, medium: c?.medium, low: c?.low };
            return (
              <Dropdown variant="custom" value={fitVals.length ? fitVals.join(",") : "all"} onChange={pick} ariaLabel="Fit" searchable={false}
                multi={{ values: fitVals, allValue: "all", onChange: (v) => pick(v.length ? v.join(",") : "all") }}
                prefix={<span className="pr-1 font-normal text-slate-500 whitespace-nowrap">Fit:</span>}
                className={cx("h-10 w-[230px] pl-3 rounded-xl text-[13px] font-semibold", fitVals.length ? "!border-[#DDB5BB] !bg-[#FDF8F9] text-[#8B2E3A] [html[data-theme=dark]_&]:!border-[#4A222A] [html[data-theme=dark]_&]:!bg-[#1F1A1F]" : "")}
                options={FIT_OPTIONS.map(([k, l]) => ({ value: k, label: l, count: count[k] ?? null }))} />
            );
          })()}
          {filledLabel && (
            <button type="button" onClick={() => pick("all")} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-slate-300 bg-slate-50 text-[13px] font-semibold text-slate-700 hover:bg-slate-100">
              Harvin filled {filledLabel}<X size={13} className="text-slate-400" />
            </button>
          )}
          <div className="ml-auto flex items-center gap-2 text-[12px] text-slate-500">
            {filter !== "leads" && canScore && unscored > 0 && unscored >= (c?.all || 0) && !(run.counts.scored > 0) && (
              <Btn onClick={() => void scoreAccounts(null)} busy={scoring} icon={<Gauge size={15} />} className="h-10 px-4 text-[13px]"
                title="Give every unscored account in this list a 0–100 fit score and the reason it fits.">
                Score
              </Btn>
            )}
            {filter !== "leads" && (
              <EnrichColumnsButton align="right" added={picked.size > 0 ? [] : allCols.filter((f) => f.inRun).map((f) => f.key)} accounts={picked.size > 0 ? picked.size : c?.all || 0} scope={picked.size > 0 ? `the ${picked.size.toLocaleString()} account${picked.size === 1 ? "" : "s"} you selected` : "every account in this list"}
                disabled={live(run.status)} disabledNote="This list is still being built. Add columns when it finishes." onEnrich={addColumns} />
            )}
            <div className="relative">
              <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={15} />} className="h-10">Export</Btn>
              {exportOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setExportOpen(false)} />
                  <div className="absolute right-0 mt-1.5 z-30 w-72 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                    <button type="button" onClick={() => void exportBuild("results")} className="w-full px-3.5 py-2 text-left hover:bg-slate-50">
                      <span className="block text-[13px] font-semibold text-slate-800">Accounts (CSV)</span>
                      <span className="block text-[12px] text-slate-500 mt-0.5">{data?.total ? `${data.total.toLocaleString()} account${data.total === 1 ? "" : "s"} · ` : ""}1 credit per account</span>
                    </button>
                    {picked.size > 0 && (
                      <button type="button" onClick={() => void exportBuild("results", true)} className="w-full px-3.5 py-2 text-left hover:bg-slate-50">
                        <span className="block text-[13px] font-semibold text-slate-800">Selected accounts ({picked.size.toLocaleString()})</span>
                        <span className="block text-[12px] text-slate-500 mt-0.5">Selected accounts only, all columns</span>
                      </button>
                    )}
                    <button type="button" onClick={() => void exportBuild("leads")} className="w-full px-3.5 py-2 text-left hover:bg-slate-50">
                      <span className="block text-[13px] font-semibold text-slate-800">Leads (CSV)</span>
                      <span className="block text-[12px] text-slate-500 mt-0.5">1 credit per lead without an email or phone</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {filter !== "leads" && chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50/50">
            {chips.map((ch) => (
              <span key={ch.id} className="inline-flex items-center gap-1.5 h-8 pl-3 pr-1.5 rounded-full border border-[#EACACF] bg-[#FDF8F9] text-[12.5px] font-medium text-slate-800">
                {ch.label}
                <button type="button" onClick={() => applyFilters(ch.remove())} aria-label={`Remove ${ch.label}`} className="w-5 h-5 grid place-items-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700"><X size={12} /></button>
              </span>
            ))}
            <button type="button" onClick={() => applyFilters({})} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Clear all</button>
          </div>
        )}
        {filter === "leads" ? <LeadsTable ctx={ctx} id={id} q={debQ} run={run} params={leadParams} onMeta={setLeadMeta} /> : (<>
        <SelectAllBar pageCount={selectable.length} total={c ? (filter === "excluded" ? 0 : data?.total || 0) : 0} allPicked={picked.size >= (data?.total || 0)} selectedCount={allOn ? picked.size : 0}
          busy={allBusy} onSelectAll={() => void selectAllAccounts()} onClear={() => setPicked(new Map())} />
        <TableShell loading={loadedKey !== loadingKey} maxH="max-h-[calc(100vh-200px)]">
          <table className="w-full" style={{ minWidth: 760 + fields.length * 140 }}>
            <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50 [&>th]:shadow-[inset_0_-1px_0_var(--color-slate-200)]">
              <th className="px-4 py-3 w-12 min-w-[48px] max-w-[48px] left-0 !z-20"><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && selectable.some((i) => picked.has(i.domain))}
                onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) selectable.forEach((i) => n.delete(i.domain)); else selectable.forEach((i) => n.set(i.domain, i.leads.length)); return n; })} /></th>
              <th className="px-4 py-3 left-12 !z-20 !shadow-[inset_-1px_0_0_var(--color-slate-200),inset_0_-1px_0_var(--color-slate-200)]" style={cw.colStyle("company")}><SortLabel label="Company" sortKey="name" sort={sort} onSort={sortBy} /><ColResizer {...cw.handle("company")} /></th>
              {showFit && <th className="px-4 py-3" style={cw.colStyle("fit")}><SortLabel label="Fit" sortKey="score" sort={sort || "-score"} onSort={sortBy} numeric /><ColResizer {...cw.handle("fit")} /></th>}
              {fields.map((f) => <th key={f.key} className="px-4 py-3 whitespace-nowrap" style={cw.colStyle(f.key)}><SortLabel label={f.label} sortKey={f.key} sort={sort} onSort={sortBy} numeric={NUMERIC_FIELDS.has(f.key)} /><ColResizer {...cw.handle(f.key)} /></th>)}
              <th className="px-4 py-3" style={cw.colStyle("people")}>People<ColResizer {...cw.handle("people")} /></th>
              <th className="px-4 py-3" style={cw.colStyle("signals")}>Signals<ColResizer {...cw.handle("signals")} /></th>
            </tr></thead>
            <tbody>
              {data && items.length === 0 && <tr><td colSpan={fields.length + 5} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No companies match this view.</td></tr>}
              {items.map((a) => {
                const on = picked.has(a.domain);
                const isOpen = open.has(a.domain);
                const can = !a.inTal && !a.excluded;
                return (
                  <FragmentRow key={a.domain}>
                    <tr className={cx("group align-middle", isOpen && a.leads.length > 0 ? "bg-[#FAEFF1]" : on ? "bg-[var(--select-soft)] border-b border-slate-100" : "hover:bg-slate-50 border-b border-slate-100")}>
                      <td className={cx("sticky left-0 z-[5] w-12 min-w-[48px] max-w-[48px] px-4 py-3", isOpen && a.leads.length > 0 ? "bg-[#FAEFF1]" : on ? "bg-[var(--select-soft)]" : "bg-white group-hover:bg-slate-50")}>{can ? <Checkbox label={`Select ${a.name}`} checked={on} onChange={() => setPicked((m) => { const n = new Map(m); if (on) n.delete(a.domain); else n.set(a.domain, a.leads.length); return n; })} /> : <span className="w-[18px] inline-block" />}</td>
                      <td className={cx("sticky left-12 z-[5] px-4 py-3 shadow-[inset_-1px_0_0_var(--color-slate-200)]", isOpen && a.leads.length > 0 ? "bg-[#FAEFF1]" : on ? "bg-[var(--select-soft)]" : "bg-white group-hover:bg-slate-50")} style={cw.colStyle("company")}><span className="flex items-center gap-3 min-w-0"><Logo domain={a.domain} name={a.name} size={32} rounded="rounded-lg" /><span className="min-w-0"><span className="flex items-center gap-1.5"><button type="button" onClick={() => ctx.openAccount({ domain: a.domain, projectId: run.projectId || "" })} title={`Open ${a.name}`} className="text-[14px] font-semibold text-slate-900 truncate max-w-[220px] text-left hover:text-[#8B2E3A] hover:underline underline-offset-2">{a.name}</button><CompanyLinks linkedin={a.fields.company_linkedin_url?.value} domain={a.domain} name={a.name} />{a.inTal && !DATA_BUILDING_ONLY && <span title="In Target List" className="inline-flex items-center h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold shrink-0">TAL</span>}{a.excluded && <span title={a.excluded} className="inline-flex items-center h-5 px-1.5 rounded bg-rose-50 text-rose-600 text-[10.5px] font-bold shrink-0">Excluded</span>}</span>{a.source === "from_leads" && <span className="block text-[11.5px] text-slate-400">From your leads</span>}</span></span></td>
                      {showFit && <td className="px-4 py-3" style={cw.colStyle("fit")}><ScorePill n={a.score} reason={a.reason || ""} /></td>}
                      {fields.map((f) => <td key={f.key} className="px-4 py-3 text-[13px]" style={cw.colStyle(f.key)}><CellView c={a.fields[f.key]} k={f.key} domain={a.domain} link={f.key === "company_linkedin_url"} /></td>)}
                      <td className="px-4 py-3" style={cw.colStyle("people")}>
                        {finding?.has(a.domain) && a.leads.length === 0 ? <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-indigo-50 text-indigo-700 text-[12.5px] font-semibold whitespace-nowrap"><Loader2 size={13} className="animate-spin" />Finding people…</span>
                          : a.leads.length === 0 ? (a.searched && !live(run.status) ? <span className="inline-flex items-center h-7 px-2.5 rounded-full bg-slate-100 text-slate-500 text-[12px] font-semibold whitespace-nowrap" title="No one with these job titles, or a more senior title in the same department, was found at this company.">Not available</span>
                            : <button type="button" onClick={(e) => { e.stopPropagation(); findFor(a.domain); }} disabled={busy} title={`Find people at ${a.name}`}
                                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:border-[#8B2E3A] hover:text-[#8B2E3A] whitespace-nowrap disabled:opacity-50"><Users size={13} />People</button>)
                          : <button type="button" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(a.domain)) n.delete(a.domain); else n.add(a.domain); return n; })}
                              aria-expanded={isOpen} aria-label={`${a.leads.length} ${a.leads.length === 1 ? "person" : "people"} at ${a.name}`} title={a.leads.slice(0, 3).map((l) => l.name).filter(Boolean).join(", ")}
                              className="inline-flex items-center gap-1.5 p-1 pr-2 rounded-full hover:bg-slate-100 text-slate-400">
                              <PeopleStack leads={a.leads} />
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              {finding?.has(a.domain) && <Loader2 size={12} className="animate-spin text-indigo-600" />}
                            </button>}
                      </td>
                      <td className="px-4 py-3" style={cw.colStyle("signals")} onClick={(e) => e.stopPropagation()}><RevealSignalsCell domain={a.domain} name={a.name} /></td>
                    </tr>
                    {isOpen && a.leads.length > 0 && (
                      <tr className="bg-[#FAEFF1] border-b border-slate-200">
                        <td colSpan={fields.length + (showFit ? 5 : 4)} className="p-0">
                          <StickyPane>
                            <div className="px-4 pt-1 pb-4">
                              <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <Logo domain={a.domain} name={a.name} size={36} rounded="rounded-lg" />
                                    <div className="min-w-0">
                                      <p className="flex items-center gap-1.5 min-w-0"><span className="text-[14px] font-semibold text-slate-900 truncate">{a.name}</span><CompanyLinks linkedin={a.fields.company_linkedin_url?.value} domain={a.domain} name={a.name} /></p>
                                      <p className="text-[12px] text-slate-500 truncate">{[a.domain, a.fields.industry?.value, a.fields.employee_count?.value ? `${a.fields.employee_count.value} employees` : "", a.fields.location?.value || a.fields.country?.value].filter(Boolean).join(" · ")}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-3 shrink-0">
                                    <span className="text-[12.5px] font-semibold text-slate-600">{a.leads.length} {a.leads.length === 1 ? "person" : "people"}</span>
                                    <button type="button" onClick={() => ctx.openAccount({ domain: a.domain, projectId: run.projectId || "" })} className="h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">View account</button>
                                    <button type="button" aria-label="Close people" onClick={() => setOpen((s) => { const n = new Set(s); n.delete(a.domain); return n; })} className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={15} /></button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-[minmax(240px,1.5fr)_minmax(200px,1.1fr)_minmax(180px,1fr)_120px] gap-4 px-4 py-2 bg-slate-50 text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">
                                  <span>Person</span><span>Email</span><span>Phone</span><span className="text-right">Source</span>
                                </div>
                                <ul className="divide-y divide-slate-100">
                                  {a.leads.map((l) => {
                                    const contact = { name: l.name, title: l.fields.job_title?.value, linkedin: l.fields.linkedin_url?.value, company: a.name, domain: a.domain, employeeCount: a.fields.employee_count?.value };
                                    return (
                                      <li key={l.key} className="grid grid-cols-[minmax(240px,1.5fr)_minmax(200px,1.1fr)_minmax(180px,1fr)_120px] items-center gap-4 px-4 py-2.5 text-[13px] hover:bg-slate-50/70">
                                        <span className="flex items-center gap-3 min-w-0">
                                          <PersonAvatar photo={l.photo} name={l.name} seed={l.name || l.key} size={32} />
                                          <span className="min-w-0">
                                            <span className="flex items-center gap-1.5 min-w-0"><span className="font-semibold text-slate-900 truncate">{l.name || "Unnamed"}</span><LinkedInLink url={l.fields.linkedin_url?.value} label={`${l.name} on LinkedIn`} /></span>
                                            <span className="block text-[12px] text-slate-500 truncate" title={l.fields.job_title?.value || ""}>{l.fields.job_title?.value || "Title not available"}</span>
                                          </span>
                                        </span>
                                        <span className="min-w-0 truncate">{l.fields.email?.value ? <CellView c={l.fields.email} /> : live(run.status) && (run.fields?.leads || []).includes("email") ? <Enriching /> : <RevealContact kind="email" projectId={run.projectId} contact={contact} />}</span>
                                        <span className="min-w-0 truncate">{l.fields.phone?.value ? <CellView c={l.fields.phone} /> : live(run.status) && (run.fields?.leads || []).includes("phone") ? <Enriching /> : <RevealContact kind="phone" projectId={run.projectId} contact={contact} />}</span>
                                        <span className="justify-self-end"><SourceChip source={l.source} tier={l.tier} /></span>
                                      </li>
                                    );
                                  })}
                                </ul>
                                {!live(run.status) && run.leadMode !== "none" && missingTitles(a.leads).length > 0 && (
                                  <p className="px-4 py-2.5 border-t border-slate-100 bg-slate-50 text-[12.5px] text-slate-500">
                                    <span className="font-semibold text-slate-600">Not found at {a.name}: </span>{missingTitles(a.leads).join(", ")}
                                  </p>
                                )}
                              </div>
                            </div>
                          </StickyPane>
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </TableShell>
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} locked={data.locked} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={data.locked ? `Showing ${data.items.length.toLocaleString()} of ${data.total.toLocaleString()} companies` : `Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} companies`} />}
        </>)}
      </section>
      </div>

      {creditExport.modal}
      {assign && <AssignModal ctx={ctx} rows={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); setPicked(new Map()); onReopened(); }} />}
      {leadForm && <LeadDetailsModal run={run} count={picked.size} free={!!companyCtx.plan.free} profile={companyCtx.profiles.find((p) => p.id === (run.forCompanyId || "own"))?.context} onClose={() => setLeadForm(false)} onSubmit={(lead) => void findLeads(lead)} />}
      {filter !== "leads" && picked.size > 0 && (
        <div className="sticky bottom-4 z-30 mt-5 flex justify-center" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          <div role="toolbar" aria-label="Selected accounts" className="w-full max-w-[1240px] flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-[0_10px_30px_rgba(15,23,42,0.12),0_1px_3px_rgba(15,23,42,0.06)]">
            <div className="flex items-center gap-3 shrink-0">
              <span className="h-9 min-w-9 px-2.5 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] text-[13.5px] font-bold grid place-items-center tabular-nums">{picked.size.toLocaleString()}</span>
              <span className="text-[13.5px] font-semibold text-slate-900 whitespace-nowrap">{picked.size === 1 ? "account" : "accounts"} selected</span>
              <span className="w-px h-5 bg-slate-200" />
              <button type="button" onClick={() => setPicked(new Map())} className="text-[13px] font-semibold text-slate-500 hover:text-[#8B2E3A]">Clear</button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
              <ExcludeMenu onPick={(kind) => void exclude(kind)} busy={excluding} />
              <EnrichCompanies actor={ctx.actor} label="Monitor signals" companies={Array.from(picked.keys()).map((d) => ({ domain: d, name: (data?.items || []).find((x) => x.domain === d)?.name || d }))} className="h-10 px-4 text-[13px]" />
              <WatchlistButton actor={ctx.actor} size="md" className="h-10 px-4 text-[13px] rounded-md" rows={Array.from(picked.keys()).map((d) => ({ projectId: run.projectId || "", domain: d, name: (data?.items || []).find((x) => x.domain === d)?.name || d }))} onDone={(text) => { setPicked(new Map()); ctx.say(true, text); }} />
              {DATA_BUILDING_ONLY && <Btn onClick={() => setAssign(Array.from(picked.keys()).map((d) => ({ projectId: run.projectId || "", domain: d, name: (data?.items || []).find((x) => x.domain === d)?.name || d })))} icon={<UserCog size={15} />} className="h-10 px-4 text-[13px]">Assign</Btn>}
              {canScore && <Btn onClick={() => void scoreAccounts(Array.from(picked.keys()))} busy={scoring} icon={<Gauge size={15} />} className="h-10 px-4 text-[13px]"
                title="Score the selected accounts for free. Accounts already scored are skipped.">Score ({picked.size.toLocaleString()})</Btn>}
              {live(run.status) && <span className="text-[12px] text-slate-500 whitespace-nowrap">Find people unlocks when the list finishes</span>}
              <Btn variant="primary" title={live(run.status) ? "Finding leads unlocks when Harvin finishes building this list" : `Finding people uses ${creditsLabel(CREDIT_RATES.peoplePerCompany)} per company where people are found`} disabled={live(run.status)} onClick={() => void findLeads()} busy={busy} icon={<Users size={15} />} className="h-10 px-4 text-[13px]">Find people ({picked.size.toLocaleString()})</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
    </RetryCell.Provider>
    </Filling.Provider>
  );
}

const EXCLUDE_KINDS: Array<{ kind: string; label: string; hint: string }> = [
  { kind: "customer", label: "Active customer", hint: "Already buys from you" },
  { kind: "existing", label: "Existing domain", hint: "Already in your CRM or data" },
  { kind: "opportunity", label: "Active opportunity", hint: "An open deal is in progress" },
  { kind: "dnc", label: "DNC", hint: "Never contact this company" },
  { kind: "competitor", label: "Competitor", hint: "Sells what you sell" },
  { kind: "rejected", label: "Rejected company", hint: "Not a fit for your lists" },
];

function ExcludeMenu({ onPick, busy }: { onPick: (kind: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const style = useFloating(open, btn, 250, 360);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (btn.current?.contains(t) || menu.current?.contains(t)) return; setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" disabled={busy} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 h-10 px-4 rounded-md border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Ban size={15} />}Add to excluded<ChevronDown size={14} className={cx("text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menu} role="menu" aria-label="Add to excluded" style={style} className="overflow-y-auto rounded-xl border border-slate-300 bg-white p-1 shadow-[0_16px_40px_rgba(15,23,42,0.28)] ring-1 ring-black/5">
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Exclude as</p>
          {EXCLUDE_KINDS.map((k) => (
            <button key={k.kind} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(k.kind); }}
              className="flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 focus:bg-slate-100 focus:outline-none">
              <span className="text-[13px] font-semibold text-slate-800">{k.label}</span>
              <span className="text-[11.5px] text-slate-400">{k.hint}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

function SourceChip({ source, tier }: { source: string; tier: string }) {
  const p = tier.match(/^P(\d+)_/)?.[1];
  return <span className="inline-flex h-6 px-2 items-center rounded-md text-[11.5px] font-semibold bg-slate-100 text-slate-600 whitespace-nowrap">{source === "found" ? `Found by Harvin${p ? ` · priority ${p}` : ""}` : "Your file"}</span>;
}

type LeadRow = { company?: Record<string, string>; key: string; source: string; tier: string; name: string; photo?: string; accountDomain: string; accountName: string; accountEmployees: string; fields: Record<string, Cell> };

type LeadMeta = { total?: number; options?: { seniority?: Array<{ value: string; count: number }>; countries?: Array<{ value: string; count: number }>; statuses?: Array<{ value: string; count: number }>; more?: Record<string, Array<{ value: string; count: number }>> }; facets?: FacetCounts };

function LeadsTable({ ctx, id, q, run, params, onMeta }: { ctx: Ctx; id: string; q: string; run: Run; params: Record<string, string>; onMeta: (m: LeadMeta) => void }) {
  const cw = useColumnWidths("list-people");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [shownQ, setShownQ] = useState(`${q}|${JSON.stringify(params)}`);
  const [data, setData] = useState<{ total: number; page: number; pages: number; per: number; locked?: boolean; items: LeadRow[]; profileFields?: Array<{ key: string; label: string }> } | null>(null);
  const [picked, setPicked] = useState<Map<string, LeadRow>>(new Map());
  const [allBusy, setAllBusy] = useState(false);
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  const pKey = JSON.stringify(params);
  const fcols = companyFilterCols(parseFilters(params.f || ""));
  const mcols = moreFilterCols(params, (data?.profileFields || []).map((f) => f.key));
  if (shownQ !== `${q}|${pKey}`) { setShownQ(`${q}|${pKey}`); setPage(1); }
  const [loadedReq, setLoadedReq] = useState("");
  const reqKey = `${q}|${page}|${per}|${pKey}`;
  async function selectAll() {
    setAllBusy(true);
    const sp = new URLSearchParams({ actor: ctx.actor, view: "leads", id, q, all: "1", ...params });
    const j = await fetch(`/api/data-building/builds?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: LeadRow[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Couldn't select all leads. Try again."); return; }
    setPicked(new Map(j.items.map((l) => [`${l.accountDomain}:${l.key}`, l])));
  }
  useEffect(() => {
    let off = false;
    const sp = new URLSearchParams({ actor: ctx.actor, view: "leads", id, q, page: String(page), per: String(per), ...JSON.parse(pKey) });
    fetch(`/api/data-building/builds?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!off && j.items) { setLoadedReq(`${q}|${page}|${per}|${pKey}`); setData(j); onMeta({ total: j.total, options: j.options, facets: j.facets }); } }).catch(() => null);
    return () => { off = true; };
  }, [ctx.actor, id, q, page, per, pKey, onMeta]);
  const items = data?.items || [];
  const rk = (l: LeadRow) => `${l.accountDomain}:${l.key}`;
  const allOn = items.length > 0 && items.every((l) => picked.has(rk(l)));
  const toEnrich: EnrichLead[] = Array.from(picked.values()).map((l) => ({ id: rk(l), name: l.name, title: l.fields.job_title?.value, linkedin: l.fields.linkedin_url?.value, company: l.accountName, domain: l.accountDomain, employeeCount: l.accountEmployees, projectId: run.projectId, email: l.fields.email?.value, phone: l.fields.phone?.value }));
  return (
    <>
      {picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FDF8F9] border-b border-[#EED5D9]">
          <span className="text-[13px] font-semibold text-slate-800 mr-2">{picked.size.toLocaleString()} selected</span>
          <EnrichButton leads={toEnrich} />
          <Btn icon={<Download size={14} />} className="h-9 px-3 text-[12.5px]"
            onClick={() => void creditExport.run((partial) => fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "exportLeads", id, keys: Array.from(picked.keys()), partial }) }), `${run.name || "build"}-leads-selected.csv`)}>
            Export selected
          </Btn>
          <button type="button" onClick={() => setPicked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
        </div>
      )}
      {creditExport.modal}
      <SelectAllBar noun="people" pageCount={items.length} total={data?.total || 0} allPicked={picked.size >= (data?.total || 0)} selectedCount={allOn ? picked.size : 0}
        busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setPicked(new Map())} />
      <TableShell loading={loadedReq !== reqKey} maxH="max-h-[calc(100vh-200px)]">
        <table className="w-full" style={{ minWidth: 1000 + (data?.profileFields?.length || 0) * 170 }}>
          <thead><tr className="text-left text-[12.5px] font-semibold text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50 [&>th]:shadow-[inset_0_-1px_0_var(--color-slate-200)]">
            <th className="px-4 py-3 w-12 min-w-[48px] max-w-[48px] left-0 !z-20"><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && items.some((l) => picked.has(rk(l)))}
              onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) items.forEach((l) => n.delete(rk(l))); else items.forEach((l) => n.set(rk(l), l)); return n; })} /></th>
            <th className="px-4 py-3 left-12 !z-20 !shadow-[inset_-1px_0_0_var(--color-slate-200),inset_0_-1px_0_var(--color-slate-200)]" style={cw.colStyle("person")}>Full name<ColResizer {...cw.handle("person")} /></th>
            <th className="px-4 py-3 whitespace-nowrap" style={cw.colStyle("first")}>First name<ColResizer {...cw.handle("first")} /></th>
            <th className="px-4 py-3 whitespace-nowrap" style={cw.colStyle("last")}>Last name<ColResizer {...cw.handle("last")} /></th>
            <th className="px-4 py-3" style={cw.colStyle("company")}>Company<ColResizer {...cw.handle("company")} /></th>
            {fcols.map((c) => <th key={`fc:${c.key}`} className="px-4 py-3 whitespace-nowrap">{c.label}</th>)}
            {mcols.map((c) => <th key={`mc:${c.key}`} className="px-4 py-3 whitespace-nowrap">{c.label}</th>)}
            <th className="px-4 py-3" style={cw.colStyle("title")}>Title<ColResizer {...cw.handle("title")} /></th>
            <th className="px-4 py-3" style={cw.colStyle("email")}>Email<ColResizer {...cw.handle("email")} /></th>
            <th className="px-4 py-3" style={cw.colStyle("phone")}>Phone<ColResizer {...cw.handle("phone")} /></th>
            {(data?.profileFields || []).map((f) => <th key={f.key} className="px-4 py-3 whitespace-nowrap" style={cw.colStyle(f.key)}>{f.label}<ColResizer {...cw.handle(f.key)} /></th>)}<th className="px-4 py-3">Source</th>
          </tr></thead>
          <tbody>
            {data && items.length === 0 && <tr><td colSpan={11 + fcols.length + mcols.length} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{q ? "No leads match your search." : "No leads in this list."}</td></tr>}
            {items.map((l) => {
              const np = nameParts(l.name, l.fields.first_name?.value, l.fields.last_name?.value);
              const contact = { name: l.name, title: l.fields.job_title?.value, linkedin: l.fields.linkedin_url?.value, company: l.accountName, domain: l.accountDomain, employeeCount: l.accountEmployees };
              return (
                <tr key={rk(l)} className={cx("group border-b border-slate-100 text-[13px] align-middle", picked.has(rk(l)) ? "bg-[#FDF8F9]" : "hover:bg-slate-50")}>
                  <td className={cx("sticky left-0 z-[5] w-12 min-w-[48px] max-w-[48px] px-4 py-2.5", picked.has(rk(l)) ? "bg-[#FDF8F9]" : "bg-white group-hover:bg-slate-50")}><Checkbox label={`Select ${l.name}`} checked={picked.has(rk(l))} onChange={() => setPicked((m) => { const n = new Map(m); if (n.has(rk(l))) n.delete(rk(l)); else n.set(rk(l), l); return n; })} /></td>
                  <td className={cx("sticky left-12 z-[5] px-4 py-2.5 shadow-[inset_-1px_0_0_var(--color-slate-200)]", picked.has(rk(l)) ? "bg-[#FDF8F9]" : "bg-white group-hover:bg-slate-50")} style={cw.colStyle("person")}><span className="flex items-center gap-2.5 min-w-0"><PersonAvatar photo={l.photo} name={l.name} seed={l.name || l.key} size={30} /><span className="font-semibold text-slate-800 truncate max-w-[200px]">{l.name || "—"}</span><LinkedInLink url={l.fields.linkedin_url?.value} label={`${l.name} on LinkedIn`} /></span></td>
                  <td className="px-4 py-2.5 max-w-[160px]" style={cw.colStyle("first")}><span className="block truncate text-slate-700">{np.first || "—"}</span></td>
                  <td className="px-4 py-2.5 max-w-[160px]" style={cw.colStyle("last")}><span className="block truncate text-slate-700">{np.last || "—"}</span></td>
                  <td className="px-4 py-2.5" style={cw.colStyle("company")}><span className="flex items-center gap-2.5 min-w-0"><Logo domain={l.accountDomain} name={l.accountName} size={24} rounded="rounded-md" /><span className="min-w-0"><span className="block font-medium text-slate-800 truncate max-w-[200px]">{l.accountName}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[200px]">{l.accountDomain}</span></span></span></td>
                  {fcols.map((c) => <td key={`fc:${c.key}`} className="px-4 py-2.5"><span className="block truncate max-w-[200px]" title={l.company?.[c.key] || ""}>{l.company?.[c.key] || <span className="text-slate-300">Not found</span>}</span></td>)}
                  {mcols.map((c) => <td key={`mc:${c.key}`} className="px-4 py-2.5 max-w-[240px]"><CellView c={l.fields[c.key]} k={`lead:${c.key}`} /></td>)}
                  <td className="px-4 py-2.5" style={cw.colStyle("title")}><CellView c={l.fields.job_title} k="lead:job_title" /></td>
                  <td className="px-4 py-2.5" style={cw.colStyle("email")}>{l.fields.email?.value ? <CellView c={l.fields.email} /> : live(run.status) && (run.fields?.leads || []).includes("email") ? <Enriching /> : <RevealContact kind="email" projectId={run.projectId} contact={contact} />}</td>
                  <td className="px-4 py-2.5" style={cw.colStyle("phone")}>{l.fields.phone?.value ? <CellView c={l.fields.phone} /> : live(run.status) && (run.fields?.leads || []).includes("phone") ? <Enriching /> : <RevealContact kind="phone" projectId={run.projectId} contact={contact} />}</td>
                  {(data?.profileFields || []).map((f) => <td key={f.key} className="px-4 py-2.5 max-w-[240px]" style={cw.colStyle(f.key)}><CellView c={l.fields[f.key]} k={`lead:${f.key}`} /></td>)}
                  <td className="px-3 py-2.5"><SourceChip source={l.source} tier={l.tier} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} locked={data.locked} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={data.locked ? `Showing ${data.items.length.toLocaleString()} of ${data.total.toLocaleString()} people` : `Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} people`} />}
    </>
  );
}

function StickyPane({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    let box: HTMLElement | null = el?.parentElement || null;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
    if (!el || !box) return;
    const scroller = box;
    const fit = () => { el.style.width = `${scroller.clientWidth}px`; };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, []);
  return <div ref={ref} className="sticky left-0 max-w-full">{children}</div>;
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export default function BuildView({ ctx, id, onBack, onSaved }: { ctx: Ctx; id: string; onBack: () => void; onSaved?: () => void }) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [showProgress, setShowProgress] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resuming, setResuming] = useState(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/data-building/builds?view=run&id=${encodeURIComponent(id)}&actor=${encodeURIComponent(ctx.actor)}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (off) return; if (!r.ok) setError(j.error || "Couldn't load this list. Try again."); else setRun(j.run); })
      .catch(() => { if (!off) setError("Couldn't load this list. Try again."); });
    return () => { off = true; };
  }, [ctx.actor, id, tick]);
  useEffect(() => {
    if (!run || !live(run.status)) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 5000);
    return () => window.clearTimeout(t);
  }, [run, tick]);

  async function cancel() {
    setCancelling(true);
    await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "cancel", id }) }).catch(() => null);
    setCancelling(false);
    setTick((x) => x + 1);
  }

  async function resume() {
    setResuming(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "resume", id }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setResuming(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't resume this list. Try again.");
    if (r?.ok) { ctx.refresh(); setTick((x) => x + 1); }
  }

  const running = run ? live(run.status) : false;
  const finding = running && (run?.followUp?.length || 0) > 0 ? new Set(run!.followUp) : null;
  const unsaved = !!run && run.journey === "generate" && run.saved === false;
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const [askSave, setAskSave] = useState<"" | "ask" | "dismissed">("");
  if (run && unsaved && !running && askSave === "") setAskSave("ask");
  const companiesFound = run ? (run.counts?.resultAccounts || run.counts?.accounts || 0) : 0;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  async function saveTitle() {
    if (!run) return;
    const name = titleDraft.trim();
    if (!name || (!unsaved && name === run.name)) { setEditingTitle(false); return; }
    if (unsaved) { setEditingTitle(false); await saveList(name); return; }
    setSaving(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "rename", id, name }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setSaving(false);
    if (!r?.ok) { ctx.say(false, j.error || "Couldn't rename this list. Try again."); return; }
    setRun({ ...run, name });
    setEditingTitle(false);
    ctx.refresh(true);
  }

  async function saveList(named?: string) {
    const name = (named ?? saveName).trim();
    if (!name) { ctx.say(false, "Give the list a name to save it."); return; }
    setSaving(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "save", id, name }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setSaving(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't save this list. Try again.");
    if (r?.ok) { setAskSave("dismissed"); ctx.refresh(true); setTick((x) => x + 1); }
  }

  async function toggleFavorite() {
    if (!run) return;
    const on = !run.favorite;
    setRun({ ...run, favorite: on });
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "favorite", id, on }) }).catch(() => null);
    if (!r?.ok) { setRun((x) => (x ? { ...x, favorite: !on } : x)); ctx.say(false, "Couldn't update favourites. Try again."); return; }
    ctx.refresh(true);
  }

  const draft = !!run && !running && (run.status === "draft" || run.status === "cancelled" || run.status === "error");
  return (
    <div className="max-w-[1600px]">
      <div className="flex items-center justify-between gap-4 mb-2">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Back to Build</button>
        <HeadCorner />
      </div>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-700">{error}</p>}
      {!run && !error && <ActivityLoader label="Loading this list" />}
      {run && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{run.journey === "enrich" ? "Enrich existing data" : "New list"}{run.workspace ? ` · ${run.workspace}` : ""}</p>
              <div className="mt-1 flex items-center gap-2 min-w-0">
                {editingTitle ? (
                  <form onSubmit={(e) => { e.preventDefault(); void saveTitle(); }} className="min-w-0 flex-1 max-w-[560px]">
                    <input autoFocus value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} onBlur={() => void saveTitle()} onKeyDown={(e) => { if (e.key === "Escape") setEditingTitle(false); }}
                      maxLength={120} aria-label="List name" placeholder="Name this list, e.g. Indian SaaS, 10–50 employees"
                      className="w-full h-10 px-2.5 -ml-2.5 rounded-lg border border-[var(--focus)] bg-white text-[22px] font-semibold text-slate-900 placeholder:text-[16px] placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]" />
                  </form>
                ) : (
                  <>
                    <h1 className="text-[26px] leading-tight font-semibold text-slate-900 truncate">{unsaved ? "Untitled list" : run.name}</h1>
                    <button type="button" onClick={() => { setTitleDraft(unsaved ? "" : run.name); setEditingTitle(true); }} disabled={saving}
                      title={unsaved ? "Name this list to save it" : "Rename list"} aria-label={unsaved ? "Name this list" : "Rename list"}
                      className="shrink-0 grid place-items-center w-8 h-8 rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-50">{saving ? <Loader2 size={15} className="animate-spin" /> : <Pencil size={15} />}</button>
                  </>
                )}
                {unsaved && !editingTitle && <span className="shrink-0 inline-flex items-center h-6 px-2 rounded-md border border-slate-200 text-[11.5px] text-slate-500">Not saved</span>}
                {draft && <span className="shrink-0 inline-flex items-center h-6 px-2 rounded-md border border-amber-300 text-[11.5px] font-medium text-amber-700">Draft</span>}
              </div>
              {draft && !run.stoppedByUser && run.message && <p className="mt-1 text-[12.5px] text-amber-700 truncate" title={run.message}>{run.message}</p>}
            </div>
            <div className="flex items-center gap-2">
              {!unsaved && (
                <button type="button" onClick={() => void toggleFavorite()} aria-pressed={!!run.favorite} title={run.favorite ? "Remove from favourites" : "Add to favourites"}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
                  <Star size={15} className={run.favorite ? "fill-[#C9A47E] text-[#C9A47E]" : "text-slate-400"} />{run.favorite ? "Favourite" : "Add to favourites"}
                </button>
              )}
              <Btn onClick={onSaved || onBack} icon={<Bookmark size={15} />}>Saved lists</Btn>
              {draft && <Btn variant="primary" onClick={() => void resume()} busy={resuming} icon={<Play size={14} />}>Resume</Btn>}
              {!running && <Btn onClick={() => setShowProgress((s) => !s)} icon={<Clock size={15} />}>{showProgress ? "Hide steps" : "Show steps"}</Btn>}
              {!running && !draft && run.stoppedByUser && (run.profileId || run.journey === "generate") ? (
                <Btn variant="primary" onClick={() => ctx.go("overview", { mode: "generate", from: run.id })} icon={<RotateCw size={15} />}
                  title="Start a new list with the same Target Profile.">
                  Rerun to find more
                </Btn>
              ) : null}
            </div>
          </div>
          {unsaved && running && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-[13.5px] text-slate-700">
              Harvin is finding companies. They appear below as they arrive. When it finishes you can name the list to save it.
            </div>
          )}
          {askSave === "ask" && unsaved && (
            <Modal title="Your list is ready" subtitle={`Harvin found ${companiesFound.toLocaleString()} ${companiesFound === 1 ? "company" : "companies"}.`} onClose={() => setAskSave("dismissed")} width={520}
              footer={<><Btn onClick={() => setAskSave("dismissed")}>View the list first</Btn><Btn variant="primary" busy={saving} disabled={!saveName.trim()} onClick={() => void saveList()} icon={<Bookmark size={14} />}>Save list</Btn></>}>
              <p className="text-[13.5px] text-slate-600">Do you want to look through the companies first? You can name the list any time with the pencil next to its title.</p>
              <label className="block mt-4 text-[12.5px] text-slate-700" htmlFor="save-list-name">List name</label>
              <input id="save-list-name" autoFocus value={saveName} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveList(); }} maxLength={120} placeholder="e.g. Indian SaaS, 10–50 employees"
                className="mt-1.5 w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[var(--focus)] focus:ring-2 focus:ring-[var(--focus-ring)]" />
            </Modal>
          )}
          {running && run.columnJob && <ColumnJobBar job={run.columnJob} onCancel={cancel} cancelling={cancelling} />}
          {running && !run.columnJob && <ProgressStrip run={run} onCancel={cancel} cancelling={cancelling} showSteps={showProgress} onToggleSteps={() => setShowProgress((s) => !s)} />}
          {running && !run.columnJob && showProgress && <div className="mb-6"><Progress run={run} onCancel={cancel} cancelling={cancelling} /></div>}
          {finding?.has("__profiles__") && <p className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-[13px] text-indigo-800 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Reading LinkedIn profiles. Person and company details appear below as they arrive.</p>}
          {!running && showProgress && <div className="mb-6"><StepsList run={run} /></div>}
          <ResultsView ctx={ctx} id={id} run={run} finding={finding} refresh={running ? tick : 0} onReopened={() => setTick((x) => x + 1)} />
        </>
      )}
    </div>
  );
}

function StepsList({ run }: { run: Run }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
      <ol className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-x-6 gap-y-2">
        {stagesOf(run).map((s) => (
          <li key={s.key} className="flex items-start gap-3 text-[13.5px]">
            {s.status === "done" ? <CheckCircle2 size={17} className="text-emerald-500 mt-0.5 shrink-0" /> : s.status === "error" ? <CircleAlert size={17} className="text-rose-500 mt-0.5 shrink-0" /> : <CircleAlert size={17} className="text-slate-300 mt-0.5 shrink-0" />}
            <span><b className="text-slate-800">{s.label}</b>{s.detail ? <span className="text-slate-500"> · {s.detail}</span> : null}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

type LeadDetails = { titles: string[]; leadLocations: string[]; leadsPerAccount: number; profileFields: { leads: string[]; accounts: string[] } };

function LeadDetailsModal({ run, count, free, profile, onClose, onSubmit }: { run: Run; count: number; free: boolean; profile?: { topTitles?: string; leadTargets?: string; leadRegions?: string }; onClose: () => void; onSubmit: (lead: LeadDetails) => void }) {
  const icp = (run.icp || {}) as { titles?: string[]; leadsPerAccount?: number; leadLocations?: string[] };
  const fromProfile = profile ? titlesFromProfile(profile) : [];
  const [titles, setTitles] = useState<string[]>(fromProfile.length ? fromProfile : icp.titles?.length ? icp.titles : DEFAULT_TITLES);
  const [per, setPer] = useState(Math.min(peopleCap(free), Number(icp.leadsPerAccount) || FREE_LEADS_PER_COMPANY));
  const profilePlaces = profile ? countriesFromProfile(profile.leadRegions) : [];
  const [places, setPlaces] = useState<string[]>(profilePlaces.length ? profilePlaces : (icp.leadLocations || []).map((c) => COUNTRIES.find((x) => x.code === c)?.name || c));
  const collect = LEAD_FIELDS.filter((f) => f.profile).map((f) => f.key);
  const [err, setErr] = useState("");
  const submit = () => {
    if (titles.length === 0) { setErr("Add at least one job title."); return; }
    onSubmit({ titles, leadsPerAccount: per, leadLocations: places.map(countryCode).filter(Boolean), profileFields: { leads: collect, accounts: [] } });
  };
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-slate-900/40 backdrop-blur-[2px] grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-[640px] max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-900">Lead details</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">Who to find at the {count.toLocaleString()} account{count === 1 ? "" : "s"} you selected.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </header>
        <div className="px-6 py-5 space-y-5">
          <div>
            <p className="text-[13.5px] font-semibold text-slate-800 mb-1.5">Job titles, in search order</p>
            <TitlesField value={titles} onChange={(v) => { setTitles(v); setErr(""); }} error={err} />
            <p className="text-[12px] text-slate-500 mt-1.5">If a title isn&apos;t found at a company, Harvin finds the closest equivalent role.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-[13.5px] font-semibold text-slate-800">People per company</span>
              <PeoplePerCompany value={per} onChange={setPer} free={free} className="mt-1.5 h-10 w-full px-3 rounded-lg border border-slate-300 text-[14px]" />
              {free && <span className="block text-[12px] text-slate-500 mt-1">Up to {FREE_LEADS_PER_COMPANY} on the Free plan. Upgrade for up to 10.</span>}
            </label>
            <div>
              <span className="text-[13.5px] font-semibold text-slate-800">People location</span>
              <div className="mt-1.5"><TagInput value={places} onChange={setPlaces} options={COUNTRIES.map((c) => c.name)} placeholder="Anywhere" addLabel="Add country" /></div>
            </div>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-100">
          <span className="text-[12.5px] text-slate-500">Up to {(count * per).toLocaleString()} leads · up to {creditsLabel(peopleCredits(count))} ({creditsLabel(CREDIT_RATES.peoplePerCompany)} per company where people are found)</span>
          <div className="flex gap-2">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn variant="primary" onClick={submit} icon={<Users size={15} />}>Find people</Btn>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
