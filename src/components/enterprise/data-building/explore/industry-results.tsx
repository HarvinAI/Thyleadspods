"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Gauge, Loader2, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TableLoading, TableLoadingOverlay } from "@/components/enterprise/table-loading";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";
import CompanyTable from "@/components/enterprise/data-building/explore/company-table";
import { FindPeople, SelectCompanies, SelectionBar, StartedNote, useSelection, type NoteText } from "@/components/enterprise/data-building/explore/selection";
import { EnrichColumnsButton } from "@/components/enterprise/data-building/shared";
import { ENRICH_MENU, ENRICH_MENU_KEYS } from "@/lib/enterprise/build-fields";
import Pages from "@/components/enterprise/data-building/explore/pages";
import { PANE_HEIGHT } from "@/components/enterprise/data-building/dropdown";
import { WatchAdd } from "@/components/enterprise/data-building/watchlist-button";
import SaveList from "@/components/enterprise/data-building/explore/save-list";
import { removeCompanies, n, rowOfHit, saveColumns, searchCompanies, seedPage, startEnrich, useColumns, type Picked, type Row, type Scope, type SearchPage } from "@/components/enterprise/data-building/explore/api";

const PAGE_ROWS = 25;

type IcpShape = {
  industries: string[]; locations: string[]; excludeLocations: string[]; staffLocations: string[]; excludeStaffLocations: string[];
  staffMinPct: number; sizeMin: number | null; sizeMax: number | null; revenueMin?: number | null; revenueMax?: number | null; criteria?: string[];
};
type Query = { icp: unknown; scope: Scope; listId: string; myLists: boolean; profileId: string; q: string; score?: boolean };

export type Counts = { all: number; new: number; saved: number; records?: number };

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

export default function IndustryResults({ actor, icp, scope, listId, myLists, title, profileId, profileName, compact, onCounts, onOpen, selected, onReset, filtersHidden, onToggleFilters, version, onOpenList, onListChanged }: {
  actor: string; icp: IcpShape; scope: Scope; listId: string; myLists: boolean; title: string; profileId: string; profileName: string; compact: boolean; onCounts: (c: Counts | null, loading: boolean) => void;
  onOpen: (r: Row, scored: boolean) => void; selected?: string; onReset: () => void; version: string; onOpenList: (id: string) => void; onListChanged: () => void;
  filtersHidden: boolean; onToggleFilters: () => void;
}) {
  const [text, setText] = useState("");
  const q = text.trim().length >= 2 ? text.trim() : "";
  const base = useMemo(() => JSON.stringify({
    icp: {
      industries: icp.industries, locations: icp.locations, excludeLocations: icp.excludeLocations, staffLocations: icp.staffLocations,
      excludeStaffLocations: icp.excludeStaffLocations, staffMinPct: icp.staffMinPct, sizeMin: icp.sizeMin, sizeMax: icp.sizeMax,
    },
    scope, listId, myLists, profileId, q: "",
  }), [icp.industries, icp.locations, icp.excludeLocations, icp.staffLocations, icp.excludeStaffLocations, icp.staffMinPct, icp.sizeMin, icp.sizeMax, scope, listId, myLists, profileId]);
  const [scoredFor, setScoredFor] = useState("");
  const scored = scoredFor === base;
  const key = useMemo(() => JSON.stringify({ ...(JSON.parse(base) as Query), q, score: scored }), [base, q, scored]);
  const selection = useSelection(base);
  const [finder, setFinder] = useState<Picked[] | null>(null);
  const [started, setStarted] = useState<NoteText | null>(null);
  useEffect(() => {
    if (!started) return;
    const t = window.setTimeout(() => setStarted(null), started.kind === "saved" || started.kind === "watch" ? 10000 : 6000);
    return () => window.clearTimeout(t);
  }, [started]);
  const [enrichError, setEnrichError] = useState("");
  const saved = useColumns(actor);
  const columns = useMemo(() => saved.split(",").filter((k) => ENRICH_MENU_KEYS.includes(k)), [saved]);
  const [res, setRes] = useState<{ key: string; no: number; rows: Row[]; page: SearchPage; fits: SearchPage["fits"] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [want, setWant] = useState({ key: "", no: 1 });
  const [pageError, setPageError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const shownNo = useRef(1);
  const no = want.key === key ? want.no : 1;

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      const query = JSON.parse(key) as Query;
      void searchCompanies(actor, { ...query, offset: (no - 1) * PAGE_ROWS, per: PAGE_ROWS }).then((p) => {
        if (!live) return;
        if (no > 1 && p.error) { setPageError(`Couldn't load page ${no}.`); setWant({ key, no: shownNo.current }); return; }
        seedPage(p);
        shownNo.current = no;
        setRes((cur) => ({ key, no, rows: p.hits.map(rowOfHit), page: p, fits: p.fits || (cur?.key === key ? cur.fits : undefined) }));
        scroller.current?.scrollTo({ top: 0 });
      });
    }, no > 1 ? 0 : 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [actor, key, no, attempt, version]);

  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    setRemoving(true); setEnrichError("");
    const r = await removeCompanies(actor, listId, Array.from(selection.map.keys()));
    setRemoving(false);
    if ("error" in r) { setEnrichError(r.error); return; }
    selection.clear();
    setStarted({ id: "", kind: "removed", text: r.message });
    onListChanged();
  };
  const enrich = async (keys: string[]) => {
    const list = Array.from(selection.map.values());
    setEnrichError("");
    const r = await startEnrich(actor, list, keys);
    if (!r) return false;
    if ("error" in r) { setEnrichError(r.error); return false; }
    saveColumns(actor, Array.from(new Set([...columns, ...keys])));
    const names = ENRICH_MENU.filter((c) => keys.includes(c.key)).map((c) => c.key === "mau" ? "monthly visits" : c.label.toLowerCase());
    const what = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    setStarted({ id: r.id, kind: "details", text: `Adding ${what} for ${n(list.length)} ${list.length === 1 ? "company" : "companies"}. Values show in the table as they're found.` });
    selection.clear();
    return true;
  };
  const goTo = (p: number) => { setPageError(""); setWant({ key, no: p }); };
  const fresh = !!res && res.key === key;
  const loading = !fresh || res.no !== no;
  const page = res?.page;
  const counts = page?.counts || null;
  useEffect(() => { onCounts(page?.error ? null : counts, !fresh); }, [onCounts, fresh, counts, page?.error]);

  const rows = res?.rows || [];
  const withScores = !!res && (JSON.parse(res.key) as Query).score === true;
  useEffect(() => { scroller.current?.scrollTo({ left: 0 }); }, [withScores]);
  const total = page?.total || 0;
  const limited = !!page?.limit;
  const ranked = Math.min(total, page?.ranked ?? total);
  const reach = Math.min(ranked, page?.limit ?? ranked);
  const last = Math.max(1, Math.ceil(reach / PAGE_ROWS));

  const label = [icp.industries.slice(0, 2).join(" & ") + (icp.industries.length > 2 ? ` +${icp.industries.length - 2} more` : ""), q ? `“${q}”` : ""].filter(Boolean).join(" · ");
  const subtitle = label || (scope === "saved" && fresh && !page?.error ? `${n(total)} ${total === 1 ? "company" : "companies"}` : "");
  const hasFilters = !!listId || icp.sizeMin != null || icp.sizeMax != null || !!icp.criteria?.length || [icp.industries, icp.locations, icp.excludeLocations, icp.staffLocations, icp.excludeStaffLocations].some((l) => l.length > 0);
  const Toggle = filtersHidden ? PanelLeftOpen : PanelLeftClose;
  const toggleText = filtersHidden ? "Show filters" : "Hide filters";

  return (
    <section className={cx("flex flex-col bg-white min-h-[420px]", PANE_HEIGHT)} aria-busy={loading}>
      <div className="@container relative z-30 shrink-0">
      <div className="flex items-center gap-3 px-4 py-3 @max-[760px]:[&_[data-label]]:hidden">
        <button type="button" onClick={onToggleFilters} className="grid place-items-center w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900" aria-label={toggleText} title={toggleText}><Toggle size={16} /></button>
        <div className="min-w-0">
          <h2 className="text-[16px] leading-tight text-slate-900 truncate" title={title || SCOPE_TITLE[scope]}>{title || SCOPE_TITLE[scope]}</h2>
          {subtitle && <p className="mt-0.5 max-w-[220px] text-[12.5px] text-slate-500 truncate" title={subtitle}>{subtitle}</p>}
        </div>
        <div className="flex-[1_1_120px] min-w-[96px] max-w-[420px] ml-auto">
        <label className="flex items-center gap-2 h-9 w-full px-3 rounded-lg border border-slate-200 bg-white focus-within:border-slate-400">
          <Search size={14} className="shrink-0 text-slate-400" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search companies by name or website" aria-label="Search companies by name or website"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none" />
          {text && <button type="button" onClick={() => setText("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-800"><X size={14} /></button>}
        </label>
        </div>
        <EnrichColumnsButton detail align="right" added={[]} accounts={selection.map.size} scope="the companies you select" onEnrich={enrich}
          disabled={selection.map.size === 0} disabledNote="Select companies in the table first." />
        {!myLists && <SaveList actor={actor} profileId={profileId} picked={selection.map} onSaved={(r) => { selection.clear(); setStarted({ id: r.id, kind: "saved", text: r.message }); onListChanged(); }} />}
        <WatchAdd actor={actor} companies={Array.from(selection.map.values())} onDone={(text, id) => { selection.clear(); setStarted({ id, kind: "watch", text: `${text}.`.replace("..", ".") }); }} />
      </div>
      </div>

      {page?.error && fresh ? <Note text={page.error} onRetry={() => { setRes(null); setAttempt((a) => a + 1); }} />
        : !res ? <div className="flex-1 min-h-0 overflow-hidden border-t border-slate-200"><TableLoading rows={7} label="Finding companies" /></div>
        : fresh && rows.length === 0 ? <Note text={q ? `No companies match “${q}” with these filters.` : scope === "saved" ? "None of your saved companies match these filters." : scope === "new" ? "Every matching company is already in your lists." : "No companies match. Try removing a filter."} onReset={() => { setText(""); onReset(); }} />
        : (
          <div className="relative flex-1 min-h-0 border-t border-slate-200">
            <div ref={scroller} className="h-full overflow-auto overscroll-contain">
              <CompanyTable scored={withScores} actor={actor} rows={rows} onOpen={(r) => onOpen(r, withScores)} selected={selected} compact={compact} select={{
                columns, onHide: (k) => saveColumns(actor, columns.filter((x) => x !== k)),
                picked: selection.map, onFindPeople: (c) => setFinder([c]),
                onToggle: (r) => selection.change([r], !selection.map.has(r.domain)),
                menu: <SelectCompanies scored={withScores} disabled={!fresh || !!page?.error || rows.length === 0} fits={res?.fits} total={total} rows={rows} picked={selection.map} onChange={selection.change} onClear={selection.clear} />,
              }} />
            </div>
            <TableLoadingOverlay show={loading} />
          </div>
        )}

      {enrichError && <p role="alert" className="flex items-center gap-3 px-4 py-2.5 border-t border-slate-200 text-[13px] text-rose-600">{enrichError}<button type="button" onClick={() => setEnrichError("")} aria-label="Dismiss" className="ml-auto text-slate-400 hover:text-slate-800"><X size={15} /></button></p>}
      {started && <StartedNote note={started} onOpenList={(id) => { setStarted(null); setText(""); onOpenList(id); }} onClose={() => setStarted(null)} />}
      {selection.map.size > 0 && <SelectionBar actor={actor} picked={selection.map} onClear={selection.clear} onRemove={listId && !listId.includes(",") ? () => void remove() : undefined} removing={removing} onFindPeople={() => setFinder(Array.from(selection.map.values()))} />}
      {finder && <FindPeople actor={actor} companies={finder} onClose={() => setFinder(null)} onStarted={(id, count) => { if (finder.length > 1) selection.clear(); setFinder(null); setStarted({ id, kind: "people", text: `Started finding people at ${n(count)} ${count === 1 ? "company" : "companies"}. The People column updates as they're found.` }); }} />}

      {!!res && !page?.error && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-h-[56px] pl-3 pr-16 py-2 border-t border-slate-200">
          <Pages page={no} last={last} busy={loading} onPage={goTo} />
          {pageError && <span role="alert" className="text-[13px] text-rose-600">{pageError}</span>}
          <div className="ml-auto flex items-center gap-3">
            {scored && !loading
              ? <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500"><Gauge size={14} />Scored for {profileName}, best first</span>
              : (hasFilters || scored) && <button type="button" onClick={() => { setPageError(""); setScoredFor(base); }} disabled={scored || loading} title={`Score these companies against ${profileName}'s Company Profile and show the best first`}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--primary)] text-white text-[13px] font-semibold whitespace-nowrap hover:opacity-90 disabled:opacity-60">
                  {scored ? <Loader2 size={14} className="animate-spin" /> : <Gauge size={15} />}{scored ? "Scoring companies" : "Score companies"}
                </button>}
          </div>
          {limited && reach < total ? <button type="button" onClick={() => requestUpgrade(`Your plan previews ${page?.limit} companies per search. Upgrade to see every match.`)} className="h-9 px-4 rounded-lg border border-slate-200 text-slate-800 text-[13px] font-semibold hover:opacity-90">See all matches</button> : null}
        </div>
      )}
    </section>
  );
}
