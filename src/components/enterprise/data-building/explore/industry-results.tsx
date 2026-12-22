"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TableLoading, TableLoadingOverlay } from "@/components/enterprise/table-loading";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";
import CompanyTable from "@/components/enterprise/data-building/explore/company-table";
import SaveList from "@/components/enterprise/data-building/explore/save-list";
import { n, rowOfHit, searchCompanies, seedPage, type Row, type Scope, type SearchPage } from "@/components/enterprise/data-building/explore/api";

const PREVIEW_ROWS = 12;
const PAGE_ROWS = 50;

type IcpShape = {
  industries: string[]; locations: string[]; excludeLocations: string[]; staffLocations: string[]; excludeStaffLocations: string[];
  staffMinPct: number; sizeMin: number | null; sizeMax: number | null; revenueMin?: number | null; revenueMax?: number | null; criteria?: string[];
};
type Query = { icp: unknown; scope: Scope; listId: string; profileId: string; q: string };

export type Counts = { all: number; new: number; saved: number };

function Note({ text, onReset, onRetry }: { text: string; onReset?: () => void; onRetry?: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 py-16 text-center border-t border-slate-200">
      <span className="grid place-items-center w-11 h-11 rounded-full bg-slate-100 text-slate-500"><Search size={18} /></span>
      <p className="max-w-[360px] text-[13.5px] text-slate-500">{text}</p>
      {onRetry && <button type="button" onClick={onRetry} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 hover:border-slate-300">Try again</button>}
      {onReset && <button type="button" onClick={onReset} className="text-[12.5px] font-medium text-slate-600 underline hover:text-slate-900">Clear filters</button>}
    </div>
  );
}

const SCOPE_TITLE: Record<Scope, string> = { all: "Companies", new: "Net new companies", saved: "Saved companies" };

export default function IndustryResults({ actor, icp, scope, listId, profileId, compact, onCounts, onOpen, selected, onReset, onFind, finding, filtersHidden, onToggleFilters }: {
  actor: string; icp: IcpShape; scope: Scope; listId: string; profileId: string; compact: boolean; onCounts: (c: Counts | null, loading: boolean) => void;
  onOpen: (r: Row) => void; selected?: string; onReset: () => void; onFind: (count: number) => void; finding: boolean;
  filtersHidden: boolean; onToggleFilters: () => void;
}) {
  const [text, setText] = useState("");
  const q = text.trim().length >= 2 ? text.trim() : "";
  const key = useMemo(() => JSON.stringify({
    icp: {
      industries: icp.industries, locations: icp.locations, excludeLocations: icp.excludeLocations, staffLocations: icp.staffLocations,
      excludeStaffLocations: icp.excludeStaffLocations, staffMinPct: icp.staffMinPct, sizeMin: icp.sizeMin, sizeMax: icp.sizeMax,
    },
    scope, listId, profileId, q,
  }), [icp.industries, icp.locations, icp.excludeLocations, icp.staffLocations, icp.excludeStaffLocations, icp.staffMinPct, icp.sizeMin, icp.sizeMax, scope, listId, profileId, q]);
  const [res, setRes] = useState<{ key: string; rows: Row[]; page: SearchPage; next: number; done: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const full = showAll || scope === "saved";
  const firstPage = useRef(PREVIEW_ROWS);
  useEffect(() => { firstPage.current = full ? PAGE_ROWS : PREVIEW_ROWS; }, [full]);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      const query = JSON.parse(key) as Query;
      void searchCompanies(actor, { ...query, offset: 0, per: firstPage.current }).then((p) => {
        if (!live) return;
        seedPage(p);
        setMoreError("");
        setRes({ key, rows: p.hits.map(rowOfHit), page: p, next: p.next ?? p.hits.length, done: p.hits.length === 0 });
        scroller.current?.scrollTo({ top: 0 });
      });
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [actor, key, attempt]);

  const fresh = !!res && res.key === key;
  const loading = !fresh;
  const page = res?.page;
  const counts = page?.counts || null;
  useEffect(() => { onCounts(page?.error ? null : counts, !fresh); }, [onCounts, fresh, counts, page?.error]);

  const rows = res?.rows || [];
  const total = page?.total || 0;
  const limited = !!page?.limit;
  const ranked = Math.min(total, page?.ranked ?? total);
  const capped = rows.length >= ranked && ranked < total;
  const hasMore = fresh && !page?.error && !res.done && !capped && rows.length > 0 && rows.length < ranked;

  const loadMore = useCallback(async () => {
    if (!res || inFlight.current) return;
    inFlight.current = true;
    setMore(true); setMoreError("");
    const p = await searchCompanies(actor, { ...(JSON.parse(res.key) as Query), offset: res.next, per: PAGE_ROWS });
    inFlight.current = false;
    setMore(false);
    if (p.error) { setMoreError("Couldn't load more companies."); return; }
    seedPage(p);
    setRes((cur) => {
      if (!cur || cur.key !== res.key) return cur;
      const have = new Set(cur.rows.map((x) => x.domain || x.name));
      return { ...cur, rows: [...cur.rows, ...p.hits.map(rowOfHit).filter((x) => !have.has(x.domain || x.name))], next: p.next ?? cur.next + p.hits.length, done: p.hits.length === 0 };
    });
  }, [actor, res]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !full || !hasMore || more || moreError) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void loadMore(); }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [full, hasMore, more, moreError, loadMore]);

  const findAll = () => {
    if (limited) { requestUpgrade(`Your plan previews ${page?.limit} companies per search. Upgrade to see every match.`); return; }
    setShowAll(true);
    void loadMore();
  };

  const label = [icp.industries.slice(0, 2).join(" & ") + (icp.industries.length > 2 ? ` +${icp.industries.length - 2} more` : ""), q ? `“${q}”` : ""].filter(Boolean).join(" · ");
  const Toggle = filtersHidden ? PanelLeftOpen : PanelLeftClose;
  const toggleText = filtersHidden ? "Show filters" : "Hide filters";

  return (
    <section className="flex flex-col rounded-xl border border-slate-200 bg-white min-h-[420px] @min-[1000px]:h-[calc(100dvh-104px)]" aria-busy={loading}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
        <button type="button" onClick={onToggleFilters} className="grid place-items-center w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900" aria-label={toggleText} title={toggleText}><Toggle size={16} /></button>
        <div className="min-w-0">
          <h2 className="text-[16px] leading-tight text-slate-900 whitespace-nowrap">{SCOPE_TITLE[scope]}</h2>
          <p className="mt-0.5 max-w-[260px] text-[12.5px] text-slate-500 truncate" title={label || undefined}>{label || (scope === "all" ? "Everything in the Harvin database" : scope === "new" ? "Not in any of your lists yet" : "Saved in your lists")}</p>
        </div>
        <label className="flex items-center gap-2 h-9 min-w-[200px] flex-1 max-w-[420px] ml-auto px-3 rounded-lg border border-slate-200 bg-white focus-within:border-slate-400">
          <Search size={14} className="shrink-0 text-slate-400" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search companies by name or website" aria-label="Search companies by name or website"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none" />
          {text && <button type="button" onClick={() => setText("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-800"><X size={14} /></button>}
        </label>
        {full && scope !== "saved" && icp.industries.length > 0 && !q && fresh && rows.length > 0 && <SaveList total={total} busy={finding} onSave={onFind} />}
        <div className="text-right shrink-0">
          <p className={cx("text-[20px] leading-none text-slate-900 tabular-nums transition-opacity", loading && "animate-pulse opacity-40")}>{page && !page.error ? `${page.approx ? "≈" : ""}${n(total)}` : "–"}</p>
          <p className="mt-1 text-[12px] text-slate-500 whitespace-nowrap">companies match</p>
        </div>
      </div>

      {page?.error && fresh ? <Note text={page.error} onRetry={() => { setRes(null); setAttempt((a) => a + 1); }} />
        : !res ? <div className="flex-1 min-h-0 overflow-hidden border-t border-slate-200"><TableLoading rows={7} label="Finding and scoring companies for your profile" /></div>
        : fresh && rows.length === 0 ? <Note text={q ? `No companies match “${q}” with these filters.` : scope === "saved" ? "None of your saved companies match these filters." : scope === "new" ? "Every matching company is already in your lists." : "No companies match. Try removing a filter."} onReset={() => { setText(""); onReset(); }} />
        : (
          <div className="relative flex-1 min-h-0 border-t border-slate-200">
            <div ref={scroller} className="h-full overflow-auto overscroll-contain">
              <CompanyTable actor={actor} rows={rows} onOpen={onOpen} selected={selected} compact={compact} />
              <div ref={sentinel} aria-hidden className="h-px" />
            </div>
            <TableLoadingOverlay show={loading} />
          </div>
        )}

      {fresh && !page?.error && rows.length > 0 && (
        <div className="flex items-center justify-between gap-3 min-h-[56px] px-4 py-2 border-t border-slate-200">
          <span className="text-[13px] text-slate-500 tabular-nums" aria-live="polite">Showing <strong className="font-semibold text-slate-900">{n(rows.length)}</strong> of {page?.approx ? "≈" : ""}{n(total)}{moreError && <span role="alert" className="ml-2 text-rose-600">{moreError}</span>}</span>
          {capped && !limited ? <span className="text-[13px] text-slate-500">{`These are your ${n(ranked)} best fits. Add filters to see others.`}</span>
            : full && more ? <span className="inline-flex items-center gap-2 text-[13px] text-slate-500"><Loader2 size={14} className="animate-spin" />Loading more</span>
            : full && moreError ? <button type="button" onClick={() => void loadMore()} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 hover:border-slate-300">Try again</button>
            : !full && hasMore ? <button type="button" onClick={findAll} className="h-9 px-5 rounded-lg bg-[var(--primary)] text-white text-[13px] font-semibold hover:opacity-90">Find all</button>
            : null}
        </div>
      )}
    </section>
  );
}
