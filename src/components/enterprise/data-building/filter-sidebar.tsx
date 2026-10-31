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

function OptionRow({ label, count, on, onToggle }: { label: string; count?: number; on: boolean; onToggle: () => void }) {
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

function FacetList({ options, selected, onChange, searchable, placeholder, empty }: {
  options: FacetValue[]; selected: string[]; onChange: (next: string[]) => void; searchable?: boolean; placeholder?: string; empty?: string;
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
      {rows.length === 0 ? (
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

function TextContains({ value, onChange, placeholder }: { value?: string; onChange: (v?: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white focus-within:border-[#C94C1E]">
      <Search size={13} className="text-slate-400 shrink-0" />
      <input value={value || ""} onChange={(e) => onChange(e.target.value || undefined)} placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
      {value && <button type="button" onClick={() => onChange(undefined)} aria-label="Clear" className="text-slate-400 hover:text-slate-600"><X size={13} /></button>}
    </label>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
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

function Section({ title, count, open, onToggle, onClear, children }: {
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

export function FilterSidebar({ value, onChange, facets, loading, sections, className, onClose, defaultOpen }: {
  value: AccountFilters; onChange: (next: AccountFilters) => void; facets?: FacetCounts; loading?: boolean;
  sections?: string[]; className?: string; onClose?: () => void; defaultOpen?: string[];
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

  const [open, setOpen] = useState<Set<string>>(() => new Set(defaultOpen || []));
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

  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const total = countActive(draft);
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
        return <FacetList options={facet("industry")} selected={list("industry")} onChange={setList("industry")} searchable placeholder="Search industries" />;
      case "location":
        return (
          <>
            <FacetList options={facet("country")} selected={list("country")} onChange={setList("country")} searchable placeholder="Search countries" />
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
        return <FacetList options={facet("category")} selected={list("category")} onChange={setList("category")} searchable={facet("category").length > 8} placeholder="Search categories" />;
      case "businessModel":
        return <FacetList options={facet("businessModel")} selected={list("businessModel")} onChange={setList("businessModel")} searchable={facet("businessModel").length > 8} placeholder="Search models" />;
      case "tech":
        return <FacetList options={facet("tech")} selected={list("tech")} onChange={setList("tech")} searchable placeholder="Search technologies" />;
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
    <aside className={cx("w-full lg:w-[280px] shrink-0 flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden max-h-[70vh] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]", className)} aria-label="Filters">
      <div className="flex items-center gap-2 h-14 px-3.5 border-b border-slate-100 shrink-0">
        <span className="w-8 h-8 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0"><Filter size={15} /></span>
        <span className="text-[14px] font-bold text-slate-900">Filters</span>
        <span className={cx("h-6 px-2 rounded-full text-[11.5px] font-bold inline-flex items-center tabular-nums", total ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-500")}>
          {total} {total === 1 ? "filter" : "filters"}
        </span>
        {loading && <Loader2 size={14} className="animate-spin text-[#C94C1E] shrink-0" />}
        <span className="flex-1" />
        <button type="button" onClick={() => commit({}, true)} disabled={!total}
          className={cx("inline-flex items-center gap-1 h-8 px-2 rounded-lg text-[12.5px] font-semibold", total ? "text-[#C94C1E] hover:bg-[#FEF3EE]" : "text-slate-300 cursor-default")}>
          <RotateCcw size={13} />Reset
        </button>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close filters" className="lg:hidden w-8 h-8 rounded-lg grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={15} /></button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {shown.map((id) => (
          <Section key={id} title={SECTION_TITLE[id]} count={sectionCount(draft, id)} open={open.has(id)} onToggle={() => toggle(id)} onClear={() => clearSection(id)}>
            {body(id)}
          </Section>
        ))}
      </div>
    </aside>
  );
}

export function FilterToggleButton({ value, count, open, onClick, className }: {
  value?: AccountFilters; count?: number; open?: boolean; onClick: () => void; className?: string;
}) {
  const n = count ?? (value ? countActive(value) : 0);
  return (
    <button type="button" onClick={onClick} aria-pressed={!!open}
      className={cx("h-11 px-3.5 rounded-xl border text-[13px] font-semibold inline-flex items-center gap-1.5",
        n ? "border-[#E9B8A3] bg-[#FFFAF7] text-[#C94C1E]" : open ? "border-slate-300 bg-slate-50 text-slate-900" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50", className)}>
      <SlidersHorizontal size={14} />Filters
      {n > 0 && <span className="ml-0.5 h-5 min-w-5 px-1.5 rounded-full bg-[#C94C1E] text-white text-[11px] font-bold grid place-items-center tabular-nums">{n}</span>}
    </button>
  );
}
