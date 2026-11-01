"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Filter, Loader2, Minus, Plus, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import {
  FIT_BUCKETS, FUNDING_STAGES, MAU_BUCKETS, REVENUE_BUCKETS, SIZE_BUCKETS, STORE_BUCKETS,
  countActive, formatCompact, numericOf, serializeFilters,
  type AccountFilters, type Bucket, type FacetCounts, type FacetKey, type FacetValue, type NumKind, type NumRange,
} from "@/lib/enterprise/account-filters";

export { chipsFor, countActive, parseFilters, serializeFilters } from "@/lib/enterprise/account-filters";
export type { AccountFilters, FacetCounts, FilterChip } from "@/lib/enterprise/account-filters";

export const FILTER_SECTIONS = ["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "fit", "leads"] as const;
export type FilterSection = (typeof FILTER_SECTIONS)[number];

const DEBOUNCE_MS = 300;

type ListKey = "industry" | "country" | "size" | "revenue" | "mau" | "funding" | "stores" | "category" | "businessModel" | "tech" | "fit";
type RangeKey = "sizeRange" | "revenueRange" | "mauRange" | "storesRange";

function sectionCount(f: AccountFilters, id: FilterSection): number {
  switch (id) {
    case "name": return f.q ? 1 : 0;
    case "industry": return f.industry?.length || 0;
    case "location": return (f.country?.length || 0) + (f.location ? 1 : 0);
    case "size": return (f.size?.length || 0) + (f.sizeRange ? 1 : 0);
    case "revenue": return (f.revenue?.length || 0) + (f.revenueRange ? 1 : 0);
    case "mau": return (f.mau?.length || 0) + (f.mauRange ? 1 : 0);
    case "funding": return f.funding?.length || 0;
    case "stores": return (f.stores?.length || 0) + (f.storesRange ? 1 : 0);
    case "category": return f.category?.length || 0;
    case "businessModel": return f.businessModel?.length || 0;
    case "tech": return f.tech?.length || 0;
    case "fit": return f.fit?.length || 0;
    case "leads": return f.hasLeads ? 1 : 0;
  }
}

function Box({ on }: { on: boolean }) {
  return (
    <span className={cx("w-4 h-4 shrink-0 rounded-[5px] border grid place-items-center transition-colors", on ? "bg-[#C94C1E] border-[#C94C1E] text-white" : "bg-white border-slate-300 group-hover:border-slate-400")}>
      {on && <Check size={11} strokeWidth={3} />}
    </span>
  );
}

function CountBadge({ n }: { n: number }) {
  return <span className="h-5 min-w-5 px-1.5 rounded-full bg-[#FEF3EE] text-[#C94C1E] text-[11px] font-bold grid place-items-center tabular-nums">{n}</span>;
}

export function OptionRow({ label, count, on, onToggle }: { label: string; count?: number; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onToggle}
      className="group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left hover:bg-slate-50">
      <Box on={on} />
      <span className={cx("flex-1 min-w-0 truncate text-[13px]", on ? "font-semibold text-slate-900" : "text-slate-700")} title={label}>{label}</span>
      {count != null && <span className={cx("text-[11.5px] tabular-nums", on ? "text-[#C94C1E] font-semibold" : "text-slate-400")}>{count.toLocaleString()}</span>}
    </button>
  );
}

function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white focus-within:border-[#C94C1E]">
      <Search size={13} className="text-slate-400 shrink-0" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
      {value && <button type="button" onClick={() => onChange("")} aria-label="Clear" className="text-slate-400 hover:text-slate-600"><X size={13} /></button>}
    </label>
  );
}

export function FacetList({ options, selected, onChange, searchable, placeholder, empty, loading }: {
  options: FacetValue[]; selected: string[]; onChange: (next: string[]) => void; searchable?: boolean; placeholder?: string; empty?: string; loading?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [more, setMore] = useState(false);
  const rows = useMemo(() => {
    const seen = new Set(options.map((o) => o.value.toLowerCase()));
    const extra = selected.filter((s) => !seen.has(s.toLowerCase())).map((value) => ({ value, count: 0 }));
    const all = [...extra, ...options];
    const t = term.trim().toLowerCase();
    const hit = t ? all.filter((o) => o.value.toLowerCase().includes(t)) : all;
    const sel = new Set(selected.map((s) => s.toLowerCase()));
    return [...hit.filter((o) => sel.has(o.value.toLowerCase())), ...hit.filter((o) => !sel.has(o.value.toLowerCase()))];
  }, [options, selected, term]);
  const limit = more || term ? rows.length : 8;
  const sel = new Set(selected.map((s) => s.toLowerCase()));
  const toggle = (v: string) => onChange(sel.has(v.toLowerCase()) ? selected.filter((s) => s.toLowerCase() !== v.toLowerCase()) : [...selected, v]);
  return (
    <div className="space-y-2">
      {searchable && <SearchInput value={term} onChange={setTerm} placeholder={placeholder || "Search"} />}
      {rows.length === 0 && loading && !term ? (
        <div className="space-y-2 px-1 py-1" aria-busy="true">{[70, 55, 80, 45].map((w) => <div key={w} className="h-5 rounded-md bg-slate-100 animate-pulse" style={{ width: `${w}%` }} />)}</div>
      ) : rows.length === 0 ? (
        <p className="px-2 py-1.5 text-[12.5px] text-slate-400">{term ? "No matches" : empty || "No values yet"}</p>
      ) : (
        <div className="max-h-64 overflow-y-auto -mx-1 px-1">
          {rows.slice(0, limit).map((o) => <OptionRow key={o.value} label={o.value} count={o.count} on={sel.has(o.value.toLowerCase())} onToggle={() => toggle(o.value)} />)}
        </div>
      )}
      {!term && rows.length > 8 && (
        <button type="button" onClick={() => setMore((m) => !m)} className="px-2 text-[12.5px] font-semibold text-[#C94C1E] hover:underline">
          {more ? "Show less" : `Show all ${rows.length.toLocaleString()}`}
        </button>
      )}
    </div>
  );
}

function BucketList({ items, counts, selected, onChange }: {
  items: { id: string; label: string }[]; counts?: FacetValue[]; selected: string[]; onChange: (next: string[]) => void;
}) {
  const map = new Map((counts || []).map((c) => [c.value, c.count]));
  return (
    <div className="-mx-1 px-1">
      {items.map((b) => (
        <OptionRow key={b.id} label={b.label} count={counts ? map.get(b.id) || 0 : undefined} on={selected.includes(b.id)}
          onToggle={() => onChange(selected.includes(b.id) ? selected.filter((x) => x !== b.id) : [...selected, b.id])} />
      ))}
    </div>
  );
}

function rangeText(n: number | undefined, kind: NumKind): string {
  return n == null ? "" : formatCompact(n, kind);
}

function parseBound(text: string, kind: NumKind): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const n = numericOf(t, kind);
  return n == null ? undefined : n;
}

function RangeInputs({ value, kind, onChange, hint }: { value?: NumRange; kind: NumKind; onChange: (next?: NumRange) => void; hint: string }) {
  const sig = `${value?.min ?? ""}|${value?.max ?? ""}`;
  const [state, setState] = useState({ sig, min: rangeText(value?.min, kind), max: rangeText(value?.max, kind) });
  if (state.sig !== sig) {
    const parsedMin = parseBound(state.min, kind);
    const parsedMax = parseBound(state.max, kind);
    const same = parsedMin === value?.min && parsedMax === value?.max;
    setState(same ? { ...state, sig } : { sig, min: rangeText(value?.min, kind), max: rangeText(value?.max, kind) });
  }
  const emit = (min: string, max: string) => {
    const a = parseBound(min, kind);
    const b = parseBound(max, kind);
    onChange(a == null && b == null ? undefined : { ...(a != null ? { min: a } : {}), ...(b != null ? { max: b } : {}) });
  };
  const set = (k: "min" | "max", v: string) => {
    const next = { ...state, [k]: v };
    setState(next);
    emit(next.min, next.max);
  };
  const cls = "h-9 w-full min-w-0 px-2.5 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E]";
  return (
    <div className="pt-2 mt-1 border-t border-slate-100">
      <p className="px-0.5 mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">Custom range</p>
      <div className="flex items-center gap-2">
        <input value={state.min} onChange={(e) => set("min", e.target.value)} placeholder="Min" aria-label="Minimum" inputMode="decimal" className={cls} />
        <span className="text-slate-300 text-[12px]">to</span>
        <input value={state.max} onChange={(e) => set("max", e.target.value)} placeholder="Max" aria-label="Maximum" inputMode="decimal" className={cls} />
      </div>
      <p className="mt-1.5 px-0.5 text-[11.5px] text-slate-400">{hint}</p>
    </div>
  );
}

export function TextContains({ value, onChange, placeholder }: { value?: string; onChange: (v?: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white focus-within:border-[#C94C1E]">
      <Search size={13} className="text-slate-400 shrink-0" />
      <input value={value || ""} onChange={(e) => onChange(e.target.value || undefined)} placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
      {value && <button type="button" onClick={() => onChange(undefined)} aria-label="Clear" className="text-slate-400 hover:text-slate-600"><X size={13} /></button>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-cols-3 p-0.5 rounded-lg bg-slate-100">
      {options.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={cx("h-8 rounded-md text-[12.5px] font-semibold transition-colors", value === k ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500 hover:text-slate-800")}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, count, open, onToggle, onClear, children }: {
  title: string; count: number; open: boolean; onToggle: () => void; onClear: () => void; children: ReactNode;
}) {
  return (
    <div className={cx("rounded-xl border bg-white transition-colors", open ? "border-[#C94C1E] ring-2 ring-[#C94C1E]/10" : count ? "border-[#E9B8A3]" : "border-slate-200 hover:border-slate-300")}>
      <div className="flex items-center gap-2 pr-2">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 h-11 pl-3 text-left">
          <span className={cx("flex-1 min-w-0 truncate text-[13px] font-semibold", count || open ? "text-slate-900" : "text-slate-700")}>{title}</span>
          {count > 0 && <CountBadge n={count} />}
        </button>
        {count > 0 && (
          <button type="button" onClick={onClear} aria-label={`Clear ${title}`} className="w-6 h-6 rounded-md grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={13} /></button>
        )}
        <button type="button" onClick={onToggle} aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          className={cx("w-6 h-6 rounded-md grid place-items-center", open ? "text-[#C94C1E]" : "text-slate-400 hover:text-slate-700")}>
          {open ? <Minus size={15} /> : <Plus size={15} />}
        </button>
      </div>
      {open && <div className="px-2.5 pb-3 pt-0.5 space-y-2">{children}</div>}
    </div>
  );
}

const SECTION_TITLE: Record<FilterSection, string> = {
  name: "Company name / domain", industry: "Industry", location: "Location", size: "Company size", revenue: "Annual revenue",
  mau: "MAU / monthly visits", funding: "Funding stage", stores: "Store count", category: "Category", businessModel: "Business model",
  tech: "Technologies", fit: "Fit", leads: "Has leads",
};

const CLEAR_KEYS: Record<FilterSection, (keyof AccountFilters)[]> = {
  name: ["q"], industry: ["industry"], location: ["country", "location"], size: ["size", "sizeRange"], revenue: ["revenue", "revenueRange"],
  mau: ["mau", "mauRange"], funding: ["funding"], stores: ["stores", "storesRange"], category: ["category"], businessModel: ["businessModel"],
  tech: ["tech"], fit: ["fit"], leads: ["hasLeads"],
};

export type ExtraSection = { id: string; title: string; count: number; body: ReactNode; onClear: () => void };

function SidebarShell({ total, loading, onReset, onClose, className, children }: {
  total: number; loading?: boolean; onReset: () => void; onClose?: () => void; className?: string; children: ReactNode;
}) {
  return (
    <aside className={cx("w-full lg:w-[280px] shrink-0 flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden max-h-[70vh] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]", className)} aria-label="Filters">
      <div className="flex items-center gap-2 h-14 px-3.5 border-b border-slate-100 shrink-0">
        <span className="w-8 h-8 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0"><Filter size={15} /></span>
        <span className="text-[14px] font-bold text-slate-900">Filters</span>
        <span className={cx("h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center tabular-nums whitespace-nowrap", total ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-500")}>
          {total} {total === 1 ? "filter" : "filters"}
        </span>
        {loading && <Loader2 size={14} className="animate-spin text-[#C94C1E] shrink-0" />}
        <span className="flex-1" />
        <button type="button" onClick={onReset} disabled={!total}
          className={cx("inline-flex items-center gap-1 h-8 px-2 rounded-lg text-[12.5px] font-semibold", total ? "text-[#C94C1E] hover:bg-[#FEF3EE]" : "text-slate-300 cursor-default")}>
          <RotateCcw size={13} />Reset
        </button>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close filters" className="lg:hidden w-8 h-8 rounded-lg grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={15} /></button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">{children}</div>
    </aside>
  );
}

function useOpenSet(initial?: string[]) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(initial || []));
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  return [open, toggle] as const;
}

export function FilterSidebar({ value, onChange, facets, loading, sections, className, onClose, defaultOpen, extra }: {
  value: AccountFilters; onChange: (next: AccountFilters) => void; facets?: FacetCounts; loading?: boolean;
  sections?: string[]; className?: string; onClose?: () => void; defaultOpen?: string[]; extra?: ExtraSection[];
}) {
  const key = serializeFilters(value);
  const [state, setState] = useState({ key, draft: value, sent: key, epoch: 0 });
  if (state.key !== key) {
    if (key === state.sent) setState({ ...state, key });
    else setState({ key, draft: value, sent: key, epoch: state.epoch + 1 });
  }
  const draft = state.draft;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeRef = useRef(onChange);
  useEffect(() => { changeRef.current = onChange; }, [onChange]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  }, [state.epoch]);

  const [open, toggle] = useOpenSet(defaultOpen);
  const shown = useMemo(() => {
    const allow = sections?.length ? new Set(sections) : null;
    return FILTER_SECTIONS.filter((s) => !allow || allow.has(s));
  }, [sections]);

  const commit = (next: AccountFilters, now?: boolean) => {
    setState((s) => ({ ...s, draft: next }));
    if (timer.current) clearTimeout(timer.current);
    const send = () => {
      timer.current = null;
      setState((s) => ({ ...s, sent: serializeFilters(next) }));
      changeRef.current(next);
    };
    if (now) { send(); return; }
    timer.current = setTimeout(send, DEBOUNCE_MS);
  };

  const patch = (p: Partial<AccountFilters>, now?: boolean) => {
    const next = { ...draft, ...p } as Record<string, unknown>;
    for (const [k, v] of Object.entries(p)) {
      if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) delete next[k];
    }
    commit(next as AccountFilters, now);
  };

  const clearSection = (id: FilterSection) => {
    const next = { ...draft } as Record<string, unknown>;
    for (const k of CLEAR_KEYS[id]) delete next[k];
    commit(next as AccountFilters, true);
  };

  const total = countActive(draft) + (extra || []).reduce((n, e) => n + e.count, 0);
  const facetsLoading = !!loading && !facets;
  const list = (k: ListKey) => (draft[k] as string[] | undefined) || [];
  const setList = (k: ListKey) => (next: string[]) => patch({ [k]: next } as Partial<AccountFilters>);
  const setRange = (k: RangeKey) => (next?: NumRange) => patch({ [k]: next } as Partial<AccountFilters>);
  const facet = (k: FacetKey) => facets?.[k] || [];

  const buckets = (items: Bucket[] | { id: string; label: string }[], k: ListKey, fk?: FacetKey) => (
    <BucketList items={items} counts={fk ? facets?.[fk] : undefined} selected={list(k)} onChange={setList(k)} />
  );

  const body = (id: FilterSection): ReactNode => {
    switch (id) {
      case "name":
        return <TextContains value={draft.q} onChange={(v) => patch({ q: v })} placeholder="Name or domain contains" />;
      case "industry":
        return <FacetList options={facet("industry")} loading={facetsLoading} selected={list("industry")} onChange={setList("industry")} searchable placeholder="Search industries" />;
      case "location":
        return (
          <>
            <FacetList options={facet("country")} loading={facetsLoading} selected={list("country")} onChange={setList("country")} searchable placeholder="Search countries" />
            <div className="pt-2 mt-1 border-t border-slate-100">
              <p className="px-0.5 mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">City / state</p>
              <TextContains value={draft.location} onChange={(v) => patch({ location: v })} placeholder="e.g. Bengaluru, California" />
            </div>
          </>
        );
      case "size":
        return <>{buckets(SIZE_BUCKETS, "size", "size")}<RangeInputs kind="employees" value={draft.sizeRange} onChange={setRange("sizeRange")} hint="Employees, e.g. 50 to 2K" /></>;
      case "revenue":
        return <>{buckets(REVENUE_BUCKETS, "revenue", "revenue")}<RangeInputs kind="revenue" value={draft.revenueRange} onChange={setRange("revenueRange")} hint="USD, e.g. 5M to 250M" /></>;
      case "mau":
        return <>{buckets(MAU_BUCKETS, "mau", "mau")}<RangeInputs kind="mau" value={draft.mauRange} onChange={setRange("mauRange")} hint="Monthly users or visits, e.g. 50K to 5M" /></>;
      case "funding":
        return buckets(FUNDING_STAGES, "funding", "funding");
      case "stores":
        return <>{buckets(STORE_BUCKETS, "stores", "stores")}<RangeInputs kind="stores" value={draft.storesRange} onChange={setRange("storesRange")} hint="Physical stores or outlets" /></>;
      case "category":
        return <FacetList options={facet("category")} loading={facetsLoading} selected={list("category")} onChange={setList("category")} searchable={facet("category").length > 8} placeholder="Search categories" />;
      case "businessModel":
        return <FacetList options={facet("businessModel")} loading={facetsLoading} selected={list("businessModel")} onChange={setList("businessModel")} searchable={facet("businessModel").length > 8} placeholder="Search models" />;
      case "tech":
        return <FacetList options={facet("tech")} loading={facetsLoading} selected={list("tech")} onChange={setList("tech")} searchable placeholder="Search technologies" />;
      case "fit":
        return (
          <>
            {buckets(FIT_BUCKETS, "fit")}
            <p className="px-2 text-[11.5px] text-slate-400">Medium includes unscored. Low includes not relevant.</p>
          </>
        );
      case "leads":
        return (
          <Segmented value={draft.hasLeads || "any"} options={[["any", "Any"], ["yes", "Yes"], ["no", "No"]]}
            onChange={(v) => patch({ hasLeads: v === "any" ? undefined : v }, true)} />
        );
    }
  };

  return (
    <SidebarShell total={total} loading={loading} onClose={onClose} className={className}
      onReset={() => { commit({}, true); for (const e of extra || []) if (e.count) e.onClear(); }}>
      {(extra || []).map((e) => (
        <Section key={e.id} title={e.title} count={e.count} open={open.has(e.id)} onToggle={() => toggle(e.id)} onClear={e.onClear}>{e.body}</Section>
      ))}
      {shown.map((id) => (
        <Section key={id} title={SECTION_TITLE[id]} count={sectionCount(draft, id)} open={open.has(id)} onToggle={() => toggle(id)} onClear={() => clearSection(id)}>
          {body(id)}
        </Section>
      ))}
    </SidebarShell>
  );
}

export function FilterToggleButton({ value, count, open, onClick, className }: {
  value?: AccountFilters; count?: number; open?: boolean; onClick: () => void; className?: string;
}) {
  const n = count ?? (value ? countActive(value) : 0);
  return (
    <button type="button" onClick={onClick} aria-pressed={!!open} aria-label={open ? "Hide filters" : "Show filters"}
      className={cx("h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0 hover:bg-slate-50 transition-colors", className)}>
      <SlidersHorizontal size={15} className="text-slate-600" />{open ? "Hide Filters" : "Show Filters"}
      {n > 0 && <span className="h-5 min-w-5 px-1.5 rounded-full bg-[#FEF3EE] text-[#C94C1E] text-[11px] font-bold grid place-items-center tabular-nums">{n}</span>}
    </button>
  );
}

export type LeadFilters = Record<string, string>;
export const LEAD_FILTER_KEYS = ["title", "company", "seniority", "country", "leadStatus", "has", "acctIndustry", "sizeMin", "sizeMax", "fitMin", "owner"];

const splitPipe = (v?: string) => String(v || "").split("|").filter(Boolean);

function DebouncedText({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [state, setState] = useState({ outer: value, text: value });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeRef = useRef(onChange);
  useEffect(() => { changeRef.current = onChange; }, [onChange]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (state.outer !== value && state.text === state.outer) setState({ outer: value, text: value });
  const set = (v?: string) => {
    const t = v || "";
    setState((s) => ({ ...s, text: t }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setState({ outer: t, text: t }); changeRef.current(t); }, DEBOUNCE_MS);
  };
  return <TextContains value={state.text} onChange={set} placeholder={placeholder} />;
}

const CONTACT_OPTS: Array<{ id: string; label: string; not?: string }> = [
  { id: "email", label: "Has an email", not: "noemail" }, { id: "noemail", label: "Missing an email", not: "email" },
  { id: "phone", label: "Has a phone number", not: "nophone" }, { id: "nophone", label: "Missing a phone number", not: "phone" },
  { id: "linkedin", label: "Has a LinkedIn profile" },
];

export function LeadFilterSidebar({ value, onChange, options, owners, loading, className, onClose, defaultOpen }: {
  value: LeadFilters; onChange: (next: LeadFilters) => void;
  options?: { seniority?: FacetValue[]; countries?: FacetValue[]; industries?: FacetValue[]; statuses?: FacetValue[] };
  owners?: Array<{ value: string; label: string }>; loading?: boolean; className?: string; onClose?: () => void; defaultOpen?: string[];
}) {
  const [open, toggle] = useOpenSet(defaultOpen || ["title"]);
  const set = (patch: LeadFilters) => {
    const next = { ...value, ...patch };
    for (const [k, v] of Object.entries(next)) if (!v) delete next[k];
    onChange(next);
  };
  const clear = (...keys: string[]) => { const next = { ...value }; for (const k of keys) delete next[k]; onChange(next); };
  const listOf = (k: string) => splitPipe(value[k]);
  const setList = (k: string) => (next: string[]) => set({ [k]: next.join("|") });
  const has = listOf("has");
  const toggleHas = (o: (typeof CONTACT_OPTS)[number]) => set({ has: (has.includes(o.id) ? has.filter((x) => x !== o.id) : [...has.filter((x) => x !== o.not), o.id]).join("|") });
  const facetsLoading = !!loading && !options;
  const sizeOpts: Array<[string, string, string]> = [["", "", "Any"], ["1", "50", "1 – 50"], ["51", "200", "51 – 200"], ["201", "1000", "201 – 1,000"], ["1001", "5000", "1,001 – 5,000"], ["5001", "", "5,000+"]];
  const sizeKey = `${value.sizeMin || ""}-${value.sizeMax || ""}`;

  const sections: Array<{ id: string; title: string; count: number; keys: string[]; body: ReactNode }> = [
    { id: "title", title: "Job title", count: value.title ? 1 : 0, keys: ["title"], body: <DebouncedText value={value.title || ""} onChange={(v) => set({ title: v })} placeholder="e.g. Marketing, Founder" /> },
    { id: "seniority", title: "Seniority", count: listOf("seniority").length, keys: ["seniority"], body: <FacetList options={options?.seniority || []} selected={listOf("seniority")} onChange={setList("seniority")} loading={facetsLoading} /> },
    { id: "company", title: "Company name / domain", count: value.company ? 1 : 0, keys: ["company"], body: <DebouncedText value={value.company || ""} onChange={(v) => set({ company: v })} placeholder="Company contains" /> },
    { id: "location", title: "Location", count: listOf("country").length, keys: ["country"], body: <FacetList options={options?.countries || []} selected={listOf("country")} onChange={setList("country")} searchable placeholder="Search locations" loading={facetsLoading} /> },
    { id: "contact", title: "Contact details", count: has.length, keys: ["has"], body: <div className="-mx-1 px-1">{CONTACT_OPTS.map((o) => <OptionRow key={o.id} label={o.label} on={has.includes(o.id)} onToggle={() => toggleHas(o)} />)}</div> },
    { id: "status", title: "Lead status", count: listOf("leadStatus").length, keys: ["leadStatus"], body: <FacetList options={options?.statuses || []} selected={listOf("leadStatus")} onChange={setList("leadStatus")} loading={facetsLoading} /> },
    { id: "industry", title: "Company industry", count: listOf("acctIndustry").length, keys: ["acctIndustry"], body: <FacetList options={options?.industries || []} selected={listOf("acctIndustry")} onChange={setList("acctIndustry")} searchable placeholder="Search industries" loading={facetsLoading} /> },
    {
      id: "size", title: "Company size", count: value.sizeMin || value.sizeMax ? 1 : 0, keys: ["sizeMin", "sizeMax"],
      body: <div className="-mx-1 px-1">{sizeOpts.slice(1).map(([a, b, label]) => <OptionRow key={label} label={label} on={sizeKey === `${a}-${b}`} onToggle={() => set(sizeKey === `${a}-${b}` ? { sizeMin: "", sizeMax: "" } : { sizeMin: a, sizeMax: b })} />)}</div>,
    },
    {
      id: "fit", title: "Company fit", count: value.fitMin ? 1 : 0, keys: ["fitMin"],
      body: <div className="-mx-1 px-1">{["80", "60", "40"].map((n) => <OptionRow key={n} label={`${n}+ fit score`} on={value.fitMin === n} onToggle={() => set({ fitMin: value.fitMin === n ? "" : n })} />)}</div>,
    },
    ...(owners?.length ? [{ id: "owner", title: "SDR", count: value.owner ? 1 : 0, keys: ["owner"], body: <div className="-mx-1 px-1">{owners.map((o) => <OptionRow key={o.value} label={o.label} on={value.owner === o.value} onToggle={() => set({ owner: value.owner === o.value ? "" : o.value })} />)}</div> }] : []),
  ];

  return (
    <SidebarShell total={sections.reduce((n, s) => n + s.count, 0)} loading={loading} onClose={onClose} className={className} onReset={() => onChange({})}>
      {sections.map((s) => (
        <Section key={s.id} title={s.title} count={s.count} open={open.has(s.id)} onToggle={() => toggle(s.id)} onClear={() => clear(...s.keys)}>{s.body}</Section>
      ))}
    </SidebarShell>
  );
}
