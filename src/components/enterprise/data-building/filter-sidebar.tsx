"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import {
  FIT_BUCKETS, FUNDING_STAGES, REVENUE_BUCKETS, SIZE_BUCKETS, bucketChoices,
  countActive, formatCompact, numericOf, serializeFilters,
  type AccountFilters, type Bucket, type FacetCounts, type FacetKey, type FacetValue, type NumKind, type NumRange,
} from "@/lib/enterprise/account-filters";
import { LEAD_MORE_FIELDS, moreParam } from "@/lib/enterprise/lead-more-filters";

export { chipsFor, countActive, parseFilters, serializeFilters } from "@/lib/enterprise/account-filters";
export type { AccountFilters, FacetCounts, FilterChip } from "@/lib/enterprise/account-filters";

export const FILTER_SECTIONS = ["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "fit", "leads"] as const;
export type FilterSection = (typeof FILTER_SECTIONS)[number];

const DEBOUNCE_MS = 300;

type ListKey = "industry" | "country" | "city" | "state" | "size" | "revenue" | "mau" | "funding" | "stores" | "category" | "businessModel" | "tech" | "fit";
type RangeKey = "sizeRange" | "revenueRange" | "mauRange" | "storesRange";

function sectionCount(f: AccountFilters, id: FilterSection): number {
  switch (id) {
    case "name": return f.q ? 1 : 0;
    case "industry": return f.industry?.length || 0;
    case "location": return (f.country?.length || 0) + (f.city?.length || 0) + (f.state?.length || 0) + (f.location ? 1 : 0);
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
    <span className={cx("w-4 h-4 shrink-0 rounded-[5px] border grid place-items-center transition-colors", on ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "bg-white border-slate-300 group-hover:border-slate-400")}>
      {on && <Check size={11} strokeWidth={3} />}
    </span>
  );
}

function CountBadge({ n }: { n: number }) {
  return <span className="h-[18px] min-w-[18px] px-1 rounded bg-[var(--select-fill)] text-[var(--select-ink)] text-[11px] font-semibold grid place-items-center tabular-nums">{n}</span>;
}

export function OptionRow({ label, count, on, onToggle }: { label: string; count?: number; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onToggle}
      className="group w-full flex items-center gap-2.5 px-1.5 py-1.5 rounded text-left hover:bg-slate-50">
      <Box on={on} />
      <span className={cx("flex-1 min-w-0 truncate text-[13px]", on ? "font-semibold text-slate-900" : "text-slate-700")} title={label}>{label}</span>
      {count != null && <span className={cx("text-[11.5px] tabular-nums", on ? "text-[var(--select)] font-semibold" : "text-slate-400")}>{count.toLocaleString()}</span>}
    </button>
  );
}

function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white focus-within:border-[#8B2E3A]">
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
    return t ? all.filter((o) => o.value.toLowerCase().includes(t)) : all;
  }, [options, selected, term]);
  const sel = new Set(selected.map((s) => s.toLowerCase()));
  const shown = more || term ? rows : rows.filter((o, i) => i < 8 || sel.has(o.value.toLowerCase()));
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
          {shown.map((o) => <OptionRow key={o.value} label={o.value} count={o.count} on={sel.has(o.value.toLowerCase())} onToggle={() => toggle(o.value)} />)}
        </div>
      )}
      {!term && rows.length > 8 && (
        <button type="button" onClick={() => setMore((m) => !m)} className="px-2 text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">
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
  const cls = "h-9 w-full min-w-0 px-2.5 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A]";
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
    <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white focus-within:border-[#8B2E3A]">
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
          className={cx("h-8 rounded-md text-[12.5px] font-semibold transition-colors", value === k ? "bg-white text-[var(--select)] shadow-sm" : "text-slate-500 hover:text-slate-800")}>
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
    <div className="border-b border-slate-100 last:border-b-0">
      <div className="flex items-center gap-1.5 pr-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 h-10 pl-4 text-left hover:text-slate-900">
          <ChevronRight size={14} className={cx("shrink-0 text-slate-400 transition-transform", open && "rotate-90")} />
          <span className={cx("flex-1 min-w-0 truncate text-[13px]", count ? "font-semibold text-slate-900" : "font-medium text-slate-700")}>{title}</span>
          {count > 0 && <CountBadge n={count} />}
        </button>
        {count > 0 && (
          <button type="button" onClick={onClear} aria-label={`Clear ${title}`} className="w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={13} /></button>
        )}
      </div>
      {open && <div className="px-3 pb-3 space-y-2">{children}</div>}
    </div>
  );
}

const SECTION_TITLE: Record<FilterSection, string> = {
  name: "Company name / domain", industry: "Industry", location: "Location", size: "Employee size", revenue: "Annual revenue",
  mau: "Website traffic", funding: "Funding stage", stores: "Store count", category: "Category", businessModel: "Business model",
  tech: "Technologies", fit: "Fit", leads: "Has leads",
};

const CLEAR_KEYS: Record<FilterSection, (keyof AccountFilters)[]> = {
  name: ["q"], industry: ["industry"], location: ["country", "city", "state", "location"], size: ["size", "sizeRange"], revenue: ["revenue", "revenueRange"],
  mau: ["mau", "mauRange"], funding: ["funding"], stores: ["stores", "storesRange"], category: ["category"], businessModel: ["businessModel"],
  tech: ["tech"], fit: ["fit"], leads: ["hasLeads"],
};

export type ExtraSection = { id: string; title: string; count: number; body: ReactNode; onClear: () => void };

function SidebarShell({ total, loading, onReset, onClose, className, children }: {
  total: number; loading?: boolean; onReset: () => void; onClose?: () => void; className?: string; children: ReactNode;
}) {
  return (
    <aside className={cx("w-full lg:w-[264px] shrink-0 flex flex-col bg-white border border-slate-200 rounded-lg overflow-clip max-h-[70vh] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]", className)} aria-label="Filters">
      <div className="flex items-center gap-2 h-11 px-4 border-b border-slate-200 shrink-0">
        <span className="text-[13.5px] font-semibold text-slate-900">Filters</span>
        {total > 0 && <span className="h-5 min-w-5 px-1.5 rounded bg-slate-900 text-white text-[11px] font-semibold grid place-items-center tabular-nums">{total}</span>}
        <span className="flex-1" />
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close filters" className="lg:hidden w-7 h-7 rounded grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={15} /></button>
        )}
      </div>
      <div aria-busy={loading || undefined} className={cx("flex-1 min-h-0 overflow-y-auto transition-opacity duration-200", loading && "opacity-70")}>{children}</div>
      <div className="sticky bottom-0 z-20 shrink-0 flex justify-end px-4 py-2.5 border-t border-slate-200 bg-white">
        <button type="button" onClick={onReset} disabled={total === 0} className="h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 enabled:hover:border-slate-300 enabled:hover:text-slate-900 disabled:opacity-45 transition-colors">Clear filters{total > 0 ? ` (${total})` : ""}</button>
      </div>
    </aside>
  );
}

function GroupLabel({ text }: { text: string }) {
  return <p className="px-4 pt-3.5 pb-1.5 text-[12px] font-semibold text-slate-400 border-b border-slate-100">{text}</p>;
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

export function FilterSidebar({ value, onChange, facets, loading, sections, className, onClose, defaultOpen, extra, extraFooter, titles, groups, onResetAll }: {
  value: AccountFilters; onChange: (next: AccountFilters) => void; facets?: FacetCounts; loading?: boolean;
  sections?: string[]; className?: string; onClose?: () => void; defaultOpen?: string[]; extra?: ExtraSection[]; extraFooter?: ReactNode;
  titles?: Partial<Record<FilterSection, string>>; groups?: [string, string]; onResetAll?: () => void;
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
              <p className="px-0.5 mb-1.5 text-[12px] font-semibold text-slate-500">State</p>
              <FacetList options={facet("state")} loading={facetsLoading} selected={list("state")} onChange={setList("state")} searchable placeholder="Search states" />
            </div>
            <div className="pt-2 mt-1 border-t border-slate-100">
              <p className="px-0.5 mb-1.5 text-[12px] font-semibold text-slate-500">City</p>
              <FacetList options={facet("city")} loading={facetsLoading} selected={list("city")} onChange={setList("city")} searchable placeholder="Search cities" />
            </div>
          </>
        );
      case "size":
        return <>{buckets(SIZE_BUCKETS, "size", "size")}<RangeInputs kind="employees" value={draft.sizeRange} onChange={setRange("sizeRange")} hint="Employees, e.g. 50 to 2K" /></>;
      case "revenue":
        return <>{buckets(REVENUE_BUCKETS, "revenue", "revenue")}<RangeInputs kind="revenue" value={draft.revenueRange} onChange={setRange("revenueRange")} hint="USD, e.g. 5M to 250M" /></>;
      case "mau":
        return <>{buckets(bucketChoices("mau"), "mau", "mau")}<RangeInputs kind="mau" value={draft.mauRange} onChange={setRange("mauRange")} hint="Monthly website visits, e.g. 50K to 5M" /></>;
      case "funding":
        return buckets(FUNDING_STAGES, "funding", "funding");
      case "stores":
        return <>{buckets(bucketChoices("stores"), "stores", "stores")}<RangeInputs kind="stores" value={draft.storesRange} onChange={setRange("storesRange")} hint="Physical stores or outlets" /></>;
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
            <p className="px-2 text-[11.5px] text-slate-400">Medium includes unscored companies. Low includes those marked not relevant.</p>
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
      onReset={() => { commit({}, true); if (onResetAll) onResetAll(); else for (const e of extra || []) if (e.count) e.onClear(); }}>
      {groups && <GroupLabel text={groups[0]} />}
      {(extra || []).map((e) => (
        <Section key={e.id} title={e.title} count={e.count} open={open.has(e.id)} onToggle={() => toggle(e.id)} onClear={e.onClear}>{e.body}</Section>
      ))}
      {extraFooter}
      {groups && <GroupLabel text={groups[1]} />}
      {shown.map((id) => (
        <Section key={id} title={titles?.[id] || SECTION_TITLE[id]} count={sectionCount(draft, id)} open={open.has(id)} onToggle={() => toggle(id)} onClear={() => clearSection(id)}>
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
      className={cx("h-8 px-2.5 rounded-md border text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors", open ? "border-slate-300 bg-slate-50 text-slate-900" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50", className)}>
      <SlidersHorizontal size={14} className="text-slate-500" />{open ? "Hide filters" : "Filters"}
      {n > 0 && <span className="h-[18px] min-w-[18px] px-1 rounded bg-slate-900 text-white text-[11px] font-semibold grid place-items-center tabular-nums">{n}</span>}
    </button>
  );
}

export type LeadFilters = Record<string, string>;

const splitPipe = (v?: string) => String(v || "").split("|").filter(Boolean);

const TITLE_CACHE = new Map<string, Array<{ value: string; count: number }>>();

export function TitlePicker({ value, onChange, source, options, placeholder = "Search for a job title", anyLabel = "Any title containing", emptyText = "Type a job title, such as founder or marketing." }: {
  value: string; onChange: (v: string) => void; source?: (q: string) => string; options?: FacetValue[]; placeholder?: string; anyLabel?: string; emptyText?: string;
}) {
  const selected = splitPipe(value);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; items: Array<{ value: string; count: number }> } | null>(null);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const typed = text.trim().toLowerCase();
  const url = open && source ? source(typed) : "";
  useEffect(() => {
    if (!url) return;
    const hit = TITLE_CACHE.get(url);
    if (hit) { const t = window.setTimeout(() => setLoaded({ key: url, items: hit }), 0); return () => window.clearTimeout(t); }
    let off = false;
    const t = window.setTimeout(() => {
      fetch(url, { cache: "no-store" }).then((r) => r.json()).then((j: { items?: Array<{ value: string; count: number }> }) => {
        const items = j.items || [];
        TITLE_CACHE.set(url, items);
        if (TITLE_CACHE.size > 200) { const first = TITLE_CACHE.keys().next().value; if (first) TITLE_CACHE.delete(first); }
        if (!off) setLoaded({ key: url, items });
      }).catch(() => { if (!off) setLoaded({ key: url, items: [] }); });
    }, 150);
    return () => { off = true; window.clearTimeout(t); };
  }, [url]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const local = options ? options.filter((o) => o.value.toLowerCase().includes(typed)).slice(0, 100) : null;
  const loading = !local && !!url && loaded?.key !== url;
  const suggestions = local || (loaded?.key === url ? loaded.items : (loaded?.items || []).filter((o) => o.value.includes(typed)));
  const rows: Array<{ value: string; count?: number; typedRow?: boolean }> = [
    ...(typed && !suggestions.some((o) => o.value.toLowerCase() === typed) ? [{ value: typed, typedRow: true }] : []),
    ...suggestions,
  ];
  const toggle = (v: string) => {
    const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
    onChange(next.join("|"));
    setText("");
    setActive(0);
    input.current?.focus();
  };
  return (
    <div ref={box} className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 max-w-full h-7 pl-2.5 pr-1.5 rounded-md bg-[#FAEFF1] text-[12.5px] font-semibold text-[#70232E]">
              <span className="truncate">{t}</span>
              <button type="button" onClick={() => toggle(t)} aria-label={`Remove ${t}`} className="grid place-items-center w-4 h-4 rounded text-[#8B2E3A] hover:bg-[#8B2E3A]/10"><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <div className={cx("flex items-center gap-2 h-9 px-2.5 rounded-lg border bg-white", open ? "border-[var(--focus)] ring-2 ring-[var(--focus-ring)]" : "border-slate-200")}>
        <Search size={13} className="text-slate-400 shrink-0" />
        <input ref={input} value={text} placeholder={placeholder} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(rows.length - 1, a + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); const row = rows[active]; if (row) toggle(row.value); }
            else if (e.key === "Escape") setOpen(false);
            else if (e.key === "Backspace" && !text && selected.length) onChange(selected.slice(0, -1).join("|"));
          }}
          className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
        <button type="button" aria-label={open ? "Close suggestions" : "Open suggestions"} aria-expanded={open} onMouseDown={(e) => e.preventDefault()}
          onClick={() => { if (open) { setOpen(false); input.current?.blur(); } else { setOpen(true); input.current?.focus(); } }}
          className={cx("-mr-1.5 grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors", open ? "bg-slate-100 text-slate-700" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700")}>
          <ChevronDown size={14} className={cx("transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div id={listId} role="listbox" className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-sm">
          {rows.map((o, i) => {
            const on = selected.includes(o.value);
            return (
              <button key={`${o.typedRow ? "t:" : ""}${o.value}`} type="button" role="option" aria-selected={on}
                onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => toggle(o.value)}
                className={cx("w-full flex items-center gap-2 px-3 py-2 text-left text-[13px]", i === active ? "bg-slate-50" : "", on ? "text-[var(--select)] font-semibold" : "text-slate-700")}>
                <span className="flex-1 min-w-0 truncate">{o.typedRow ? <>{anyLabel} <b className="text-slate-900">&ldquo;{o.value}&rdquo;</b></> : o.value}</span>
                {on ? <Check size={13} className="shrink-0" /> : typeof o.count === "number" ? <span className="shrink-0 text-[11.5px] tabular-nums text-slate-400">{o.count.toLocaleString()}</span> : null}
              </button>
            );
          })}
          {loading && rows.length === 0 && <div className="space-y-2 px-3 py-2" aria-busy="true">{[70, 55, 80].map((w) => <div key={w} className="h-5 rounded-md bg-slate-100 animate-pulse" style={{ width: `${w}%` }} />)}</div>}
          {!loading && rows.length === 0 && <p className="px-3 py-2 text-[12.5px] text-slate-400">{emptyText}</p>}
        </div>
      )}
    </div>
  );
}

const CONTACT_OPTS: Array<{ id: string; label: string; not?: string }> = [
  { id: "email", label: "Has an email", not: "noemail" }, { id: "noemail", label: "Missing an email", not: "email" },
  { id: "phone", label: "Has a phone number", not: "nophone" }, { id: "nophone", label: "Missing a phone number", not: "phone" },
  { id: "linkedin", label: "Has a LinkedIn profile" },
];

export function LeadFilterSidebar({ value, onChange, account, onAccountChange, facets, options, owners, loading, className, onClose, titleSource }: {
  value: LeadFilters; onChange: (next: LeadFilters) => void; account: AccountFilters; onAccountChange: (next: AccountFilters) => void; facets?: FacetCounts;
  options?: { seniority?: FacetValue[]; countries?: FacetValue[]; cities?: FacetValue[]; states?: FacetValue[]; statuses?: FacetValue[]; more?: Record<string, FacetValue[]> };
  owners?: Array<{ value: string; label: string }>; loading?: boolean; className?: string; onClose?: () => void; titleSource?: (q: string) => string;
}) {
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
  const extra: ExtraSection[] = [
    { id: "title", title: "Job title", count: listOf("title").length, onClear: () => clear("title"), body: <TitlePicker value={value.title || ""} onChange={(v) => set({ title: v })} source={titleSource} /> },
    { id: "seniority", title: "Seniority", count: listOf("seniority").length, onClear: () => clear("seniority"), body: <FacetList options={options?.seniority || []} selected={listOf("seniority")} onChange={setList("seniority")} loading={facetsLoading} /> },
    { id: "personLocation", title: "Person location", count: listOf("country").length + listOf("state").length + listOf("city").length, onClear: () => clear("country", "state", "city"), body: (
      <>
        <FacetList options={options?.countries || []} selected={listOf("country")} onChange={setList("country")} searchable placeholder="Search locations" loading={facetsLoading} />
        <div className="pt-2 mt-1 border-t border-slate-100">
          <p className="px-0.5 mb-1.5 text-[12px] font-semibold text-slate-500">State</p>
          <FacetList options={options?.states || []} selected={listOf("state")} onChange={setList("state")} searchable placeholder="Search states" loading={facetsLoading} />
        </div>
        <div className="pt-2 mt-1 border-t border-slate-100">
          <p className="px-0.5 mb-1.5 text-[12px] font-semibold text-slate-500">City</p>
          <FacetList options={options?.cities || []} selected={listOf("city")} onChange={setList("city")} searchable placeholder="Search cities" loading={facetsLoading} />
        </div>
      </>
    ) },
    { id: "contact", title: "Contact details", count: has.length, onClear: () => clear("has"), body: <div className="-mx-1 px-1">{CONTACT_OPTS.map((o) => <OptionRow key={o.id} label={o.label} on={has.includes(o.id)} onToggle={() => toggleHas(o)} />)}</div> },
    ...(options?.statuses?.length ? [{ id: "status", title: "Lead status", count: listOf("leadStatus").length, onClear: () => clear("leadStatus"), body: <FacetList options={options.statuses} selected={listOf("leadStatus")} onChange={setList("leadStatus")} loading={facetsLoading} /> }] : []),
    ...(owners?.length ? [{ id: "owner", title: "Owner", count: value.owner ? 1 : 0, onClear: () => clear("owner"), body: <div className="-mx-1 px-1">{owners.map((o) => <OptionRow key={o.value} label={o.label} on={value.owner === o.value} onToggle={() => set({ owner: value.owner === o.value ? "" : o.value })} />)}</div> }] : []),
  ];
  return (
    <FilterSidebar value={account} onChange={onAccountChange} facets={facets} loading={loading} className={className} onClose={onClose} defaultOpen={["title"]}
      sections={["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "fit"]}
      titles={{ name: "Company name / domain", industry: "Company industry", location: "Company HQ", size: "Employee size" }}
      groups={["Person", "Company"]} extra={extra} onResetAll={() => onChange({})}
      extraFooter={<MoreLeadFilters value={value} set={set} clear={clear} options={options?.more} loading={facetsLoading} />} />
  );
}

function MoreLeadFilters({ value, set, clear, options, loading }: {
  value: LeadFilters; set: (patch: LeadFilters) => void; clear: (...keys: string[]) => void; options?: Record<string, FacetValue[]>; loading?: boolean;
}) {
  const active = LEAD_MORE_FIELDS.filter((f) => splitPipe(value[moreParam(f.key)]).length);
  const [shown, setShown] = useState(active.length > 0);
  const [open, setOpen] = useState<Set<string>>(() => new Set(active.map((f) => f.key)));
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const n = active.reduce((sum, f) => sum + splitPipe(value[moreParam(f.key)]).length, 0);
  return (
    <div className="pt-0.5">
      <button type="button" onClick={() => setShown((s) => !s)} aria-expanded={shown}
        className="w-full flex items-center gap-1.5 px-1.5 py-1.5 rounded-lg text-[13px] font-semibold text-[#8B2E3A] hover:bg-[#FAEFF1]">
        <ChevronDown size={14} className={cx("transition-transform", !shown && "-rotate-90")} />
        {shown ? "Fewer filters" : "More filters"}
        {n > 0 && <span className="ml-auto"><CountBadge n={n} /></span>}
      </button>
      {shown && (
        <div className="mt-1.5 space-y-2">
          {LEAD_MORE_FIELDS.map((f) => {
            const param = moreParam(f.key);
            return (
              <Section key={f.key} title={f.label} count={splitPipe(value[param]).length} open={open.has(f.key)} onToggle={() => toggle(f.key)} onClear={() => clear(param)}>
                {f.buckets ? (
                  <div className="-mx-1 px-1">
                    {f.buckets.map((b) => {
                      const picked = splitPipe(value[param]);
                      const on = picked.includes(b);
                      const count = options?.[f.key]?.find((o) => o.value === b)?.count;
                      return <OptionRow key={b} label={b} count={count} on={on} onToggle={() => set({ [param]: (on ? picked.filter((x) => x !== b) : [...picked, b]).join("|") })} />;
                    })}
                  </div>
                ) : (
                  <TitlePicker value={value[param] || ""} onChange={(v) => set({ [param]: v })} options={options?.[f.key] || []}
                    placeholder={`Search ${f.label.toLowerCase()}`} anyLabel="Any value containing"
                    emptyText={loading ? "Loading…" : `No ${f.label.toLowerCase()} values yet. Type one to filter.`} />
                )}
              </Section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function moreFilterCols(lf: LeadFilters, skip: string[] = []): Array<{ key: string; label: string }> {
  const cols = LEAD_MORE_FIELDS.filter((f) => splitPipe(lf[moreParam(f.key)]).length).map((f) => (f.from ? { key: "current_role_since", label: "In current role since" } : { key: f.key, label: f.label }));
  return cols.filter((c, i) => !skip.includes(c.key) && cols.findIndex((x) => x.key === c.key) === i);
}

const COMPANY_FILTER_COLS: Array<{ key: string; label: string; on: (f: AccountFilters) => boolean }> = [
  { key: "store_count", label: "Store count", on: (f) => !!(f.stores?.length || f.storesRange) },
  { key: "mau", label: "Website traffic", on: (f) => !!(f.mau?.length || f.mauRange) },
  { key: "annual_revenue", label: "Annual revenue", on: (f) => !!(f.revenue?.length || f.revenueRange) },
  { key: "employee_count", label: "Employee size", on: (f) => !!(f.size?.length || f.sizeRange) },
  { key: "funding_stage", label: "Funding stage", on: (f) => !!f.funding?.length },
  { key: "business_type", label: "Business model", on: (f) => !!f.businessModel?.length },
  { key: "category", label: "Category", on: (f) => !!f.category?.length },
  { key: "industry", label: "Company industry", on: (f) => !!f.industry?.length },
  { key: "location", label: "Company HQ", on: (f) => !!(f.country?.length || f.city?.length || f.state?.length || f.location) },
  { key: "technologies", label: "Technologies", on: (f) => !!f.tech?.length },
];

export function companyFilterCols(f: AccountFilters, skip: string[] = []): Array<{ key: string; label: string }> {
  return COMPANY_FILTER_COLS.filter((c) => c.on(f) && !skip.includes(c.key)).map(({ key, label }) => ({ key, label }));
}
