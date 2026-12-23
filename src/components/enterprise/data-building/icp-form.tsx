"use client";

import { GlideTabs } from "@/components/ui/motion";
import { InlineMenus, PANE_HEIGHT, Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Building2, Check, ChevronDown, Factory, Gem, Globe2, GripVertical, Layers, MapPin, Pencil, Plus, RotateCcw, SlidersHorizontal, ThumbsDown, Users, X } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { cx } from "@/components/enterprise/head/kit";
import { CompanyLinks, TagInput } from "@/components/enterprise/data-building/shared";
import { MAU_STEPS, REVENUE_STEPS, SIZE_STEPS, STAFF_PCT_FLOOR, STAFF_PCT_MAX, fmtCompact, isAny, splitLocations, staffMinPct, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { INDUSTRY_OPTIONS } from "@/lib/enterprise/industries";
import { COUNTRIES } from "@/lib/enterprise/countries";
import placeOptions from "@/lib/enterprise/place-options.json";
import { KNOWN_TECHNOLOGIES } from "@/lib/techscan/tech-icons";

const STORE_STEPS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000];

export function anyAware(prev: string[], next: string[]): string[] {
  const added = next.find((x) => !prev.includes(x));
  if (added && isAny(added)) return ["Any"];
  return next.length > 1 ? next.filter((x) => !isAny(x)) : next;
}
import { TITLE_SUGGESTIONS, premiumPrice } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";
import { ALL_KNOWN_TITLES } from "@/lib/enterprise/sdr-watchlist-icp";
import { TableLoading } from "@/components/enterprise/table-loading";

export type CriterionKey = "size" | "geography" | "workforce" | "revenue" | "mau" | "technologies" | "stores" | "funding" | "business" | "category";

export type IcpDraft = {
  profileId: string; name: string; customerProfile: string; industries: string[]; locations: string[]; excludeLocations: string[]; staffLocations: string[]; excludeStaffLocations: string[]; staffMinPct: number;
  sizeMin: number | null; sizeMax: number | null; revenueMin: number | null; revenueMax: number | null; mauMin: number | null; mauMax: number | null;
  storesMin: number | null; storesMax: number | null;
  technologies: string[]; businessModel: string; fundingStages: string[]; titles: string[]; criteria: CriterionKey[]; categories: string[];
  lookalike?: LookalikePick | null;
};

export type LookalikeCompany = { name: string; domain: string; industry: string; country: string; employees: number | null; linkedin?: string; match?: number; reason?: string; verdict?: string };
export type LookalikeEdits = { offerings?: string[]; terms?: string[]; avoid?: string[]; buyers?: string[] };
export type LookalikePick = {
  name: string; domain: string; industry: string; country: string; employees: number | null; profile?: string; summary?: string;
  knownFor?: string; businessModel?: string; category?: string; subCategory?: string; terms?: string[]; similar?: LookalikeCompany[]; similarTotal?: number;
  offerings?: string[]; buyers?: string[]; buyerType?: string; avoid?: string[]; source?: string; edits?: LookalikeEdits; removed?: string[];
};
const lookalikeReady = (l: LookalikePick | null | undefined) => !!l && (!!l.industry || !!l.similar?.length);

export const PREMIUM_CRITERIA = new Set<CriterionKey>(["revenue", "mau", "stores", "funding", "business"]);
export const CRITERION_ADDON: Partial<Record<CriterionKey, string>> = { revenue: "annual_revenue", business: "business_type", mau: "mau", stores: "store_count", funding: "funding_stage" };
export const FREE_CRITERIA: CriterionKey[] = ["size", "geography", "workforce"];
export const withFreeCriteria = (d: IcpDraft): IcpDraft => ({ ...d, criteria: Array.from(new Set([...FREE_CRITERIA, ...d.criteria.filter((k) => PREMIUM_CRITERIA.has(k))])) });
const priceLabel = (k: CriterionKey) => { const n = premiumPrice(CRITERION_ADDON[k] || ""); return `${n} credit${n === 1 ? "" : "s"} / account`; };

function PremiumBadge() {
  return <span className="text-[11.5px] font-medium text-[#8B2E3A] whitespace-nowrap">Premium</span>;
}

export const CRITERIA: Array<{ key: CriterionKey; label: string; hint: string }> = [
  { key: "size", label: "Company size", hint: "Number of employees" },
  { key: "geography", label: "Company Location", hint: "Country, state or city where the company is headquartered" },
  { key: "workforce", label: "Workforce location", hint: "Where the company's employees work" },
  { key: "revenue", label: "Annual revenue", hint: "Revenue range" },
  { key: "mau", label: "Monthly active users (MAU)", hint: "Product usage range" },
  { key: "stores", label: "Store count", hint: "Number of offline stores" },
  { key: "funding", label: "Funding stage", hint: "Seed, Series A, …" },
  { key: "category", label: "Category", hint: "e.g. Skincare brand, Quick commerce" },
];

export const EMPTY_ICP: IcpDraft = {
  profileId: "", name: "", customerProfile: "", industries: [], locations: [], excludeLocations: [], staffLocations: [], excludeStaffLocations: [], staffMinPct: STAFF_PCT_FLOOR, sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null,
  mauMin: null, mauMax: null, storesMin: null, storesMax: null, technologies: [], businessModel: "", fundingStages: [], titles: ["CEO", "CTO", "Head of Marketing", "VP of Sales"],
  criteria: ["size", "geography"], categories: [],
};

type ProfileLike = IcpProfileDto & { mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null };

export function draftFromProfile(p: ProfileLike): IcpDraft {
  const d: IcpDraft = {
    profileId: p.id, name: p.name, customerProfile: p.customerProfile || p.description || "", industries: p.industries, ...splitLocations(p), staffLocations: p.staffLocations || [], excludeStaffLocations: (p.excludeStaffLocations || []).filter((x) => !isAny(x)), staffMinPct: staffMinPct(p.staffMinPct),
    sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, mauMin: p.mauMin ?? null, mauMax: p.mauMax ?? null, storesMin: p.storesMin ?? null, storesMax: p.storesMax ?? null,
    technologies: p.technologies, businessModel: p.businessModel || "", fundingStages: p.fundingStages || [], titles: p.titles?.length ? p.titles : EMPTY_ICP.titles, criteria: [], categories: p.categories || [],
  };
  const on: CriterionKey[] = [];
  if (d.sizeMin != null || d.sizeMax != null) on.push("size");
  if (d.locations.length || d.excludeLocations.length) on.push("geography");
  if (d.staffLocations.length || d.excludeStaffLocations.length) on.push("workforce");
  if (d.revenueMin != null || d.revenueMax != null) on.push("revenue");
  if (d.mauMin != null || d.mauMax != null) on.push("mau");
  if (d.storesMin != null || d.storesMax != null) on.push("stores");
  if (d.fundingStages.length) on.push("funding");
  if (d.categories.length) on.push("category");
  d.criteria = on;
  return d;
}

export function cleanDraft(d: IcpDraft): IcpDraft {
  const on = new Set(d.criteria);
  return {
    ...d,
    sizeMin: on.has("size") ? d.sizeMin : null, sizeMax: on.has("size") ? d.sizeMax : null,
    locations: on.has("geography") ? d.locations : [],
    excludeLocations: on.has("geography") ? d.excludeLocations : [],
    staffLocations: on.has("workforce") ? d.staffLocations : [],
    excludeStaffLocations: on.has("workforce") ? d.excludeStaffLocations || [] : [],
    staffMinPct: on.has("workforce") && (d.staffLocations.length || (d.excludeStaffLocations || []).length) ? staffMinPct(d.staffMinPct) : STAFF_PCT_FLOOR,
    revenueMin: on.has("revenue") ? d.revenueMin : null, revenueMax: on.has("revenue") ? d.revenueMax : null,
    mauMin: on.has("mau") ? d.mauMin : null, mauMax: on.has("mau") ? d.mauMax : null,
    technologies: on.has("technologies") ? d.technologies : [],
    storesMin: on.has("stores") ? d.storesMin : null, storesMax: on.has("stores") ? d.storesMax : null,
    fundingStages: on.has("funding") ? d.fundingStages : [],
    businessModel: "",
    categories: on.has("category") ? d.categories : [],
  };
}

export function icpErrors(d: IcpDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = "Give this profile a name.";
  if (!d.customerProfile.trim()) e.customerProfile = "Describe the companies you want to target.";
  if (d.industries.length === 0 && !lookalikeReady(d.lookalike)) e.industries = "Add at least one industry.";
  const bad = (a: number | null, b: number | null) => a != null && b != null && a > b;
  if (d.criteria.includes("size") && bad(d.sizeMin, d.sizeMax)) e.size = "Minimum must be less than maximum.";
  if (d.criteria.includes("revenue") && bad(d.revenueMin, d.revenueMax)) e.revenue = "Minimum must be less than maximum.";
  if (d.criteria.includes("mau") && bad(d.mauMin, d.mauMax)) e.mau = "Minimum must be less than maximum.";
  if (d.criteria.includes("stores") && bad(d.storesMin, d.storesMax)) e.stores = "Minimum must be less than maximum.";
  return e;
}

const PLACES = placeOptions.options as string[];
const PLACE_ALIASES = placeOptions.aliases as Record<string, string>;
const placeNorm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function resolveLocation(text: string): string {
  const t = text.trim();
  if (!t || t.includes(",")) return t;
  const k = placeNorm(t);
  if (COUNTRIES.some((c) => placeNorm(c.name) === k) || LOCATIONS.some((l) => placeNorm(l) === k)) return t;
  const target = placeNorm(PLACE_ALIASES[k] || t);
  return PLACES.find((o) => placeNorm(o.split(",")[0]) === target) || t;
}

const LOCATIONS = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East"];
const TECH = ["AWS", "Google Cloud", "Azure", "Stripe", "Razorpay", "MongoDB", "PostgreSQL", "Salesforce", "HubSpot", "Shopify", "Snowflake", "Kubernetes", "Segment", "Zendesk"];
const CATEGORY_SUGGESTIONS = ["Skincare brand", "Beauty brand", "Fashion brand", "Food & beverage brand", "Quick commerce", "Marketplace", "Fintech app", "B2B SaaS", "Consumer electronics", "Home & furniture", "Health & wellness", "EdTech platform"];
const FUNDING = ["Bootstrapped", "Seed", "Series A", "Series B", "Series C", "Series D+", "Public"];

export function Label({ children, required, hint }: { children: ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-1.5">
      <p className="text-[13px] font-medium text-slate-800">{children}{required && <span className="text-rose-500 ml-0.5">*</span>}</p>
      {hint && <p className="text-[12px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

export function Section({ title, sub, children, action, heading }: { title: string; sub?: string; children: ReactNode; action?: ReactNode; heading?: ReactNode }) {
  return (
    <section className="bg-white rounded-lg border border-slate-200">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 border-b border-slate-200">
        <div className="min-w-0 flex-1">{heading || <h3 className="text-[14px] font-semibold text-slate-900">{title}</h3>}{sub && <p className="text-[12.5px] text-slate-500 mt-0.5 max-w-[720px]">{sub}</p>}</div>
        {action}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

const inputCls = "w-full h-9 px-3 rounded-md border bg-white text-[13.5px] text-slate-800 focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200";

const sizeBand = (n: number) => (n <= 10 ? "Micro" : n <= 50 ? "Small" : n <= 200 ? "Mid-size" : n <= 1000 ? "Mid-market" : n <= 5000 ? "Large" : "Enterprise");

function NumSelect({ value, onChange, steps, money, placeholder, unit, band, floor, ceil }: { value: number | null; onChange: (v: number | null) => void; steps: number[]; money?: boolean; placeholder: string; unit?: string; band?: (n: number) => string; floor?: number | null; ceil?: number | null }) {
  return (
    <Dropdown variant="custom" className="w-full h-9 pl-3 rounded-md text-[13.5px]" value={value == null ? "" : String(value)} onChange={(v) => onChange(v === "" ? null : Number(v))} ariaLabel={placeholder} placeholder={placeholder} searchable={false}
      menuWidth={240}
      options={[{ value: "", label: placeholder }, ...steps.map((n) => ({ value: String(n), label: money ? fmtCompact(n, money) : n.toLocaleString("en-US"), suffix: unit, tag: band?.(n), disabled: (floor != null && n < floor) || (ceil != null && n > ceil) }))]} />
  );
}

// Minimum share of the company's staff that must be in the chosen workforce countries.
function StaffShare({ value, onChange, places, hqIn, excluded }: { value: number; onChange: (v: number) => void; places: string[]; hqIn: string[]; excluded: string[] }) {
  const v = staffMinPct(value);
  const list = (xs: string[]) => (xs.length === 1 ? xs[0] : xs.length === 2 ? `${xs[0]} or ${xs[1]}` : "one of these countries");
  return (
    <div className="mt-3 max-w-[420px]">
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <label htmlFor="staff-min-pct" className="text-[12.5px] text-slate-600">Minimum share of staff</label>
        <span className="text-[13px] font-semibold text-slate-900 tabular-nums">{v}%</span>
      </div>
      <input id="staff-min-pct" type="range" min={STAFF_PCT_FLOOR} max={STAFF_PCT_MAX} step={5} value={v}
        onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--select)] cursor-pointer" />
      <div className="flex justify-between text-[11px] text-slate-400 mt-0.5"><span>{STAFF_PCT_FLOOR}%</span><span>50%</span><span>{STAFF_PCT_MAX}%</span></div>
      {places.length > 0 && <p className="text-[11.5px] text-slate-500 mt-1.5">Companies{hqIn.length ? ` headquartered in ${list(hqIn)} and` : ""} with at least {v}% of their team in {list(places)}.</p>}
      {excluded.length > 0 && <p className="text-[11.5px] text-slate-500 mt-1.5">Companies with {v}% or more of their team in {list(excluded)} are left out.</p>}
    </div>
  );
}

function RangeRow({ min, max, onMin, onMax, steps, money, unit, band }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; steps: number[]; money?: boolean; unit?: string; band?: (n: number) => string }) {
  return (
    <div className="relative flex items-center gap-2 max-w-[420px]">
      <div className="flex-1"><NumSelect value={min} onChange={onMin} steps={steps} money={money} unit={unit} band={band} ceil={max} placeholder="No minimum" /></div>
      <span className="text-slate-400 text-[13px]">to</span>
      <div className="flex-1"><NumSelect value={max} onChange={onMax} steps={steps} money={money} unit={unit} band={band} floor={min} placeholder="No maximum" /></div>
    </div>
  );
}

const ALL_TITLES = Array.from(new Set([...TITLE_SUGGESTIONS, ...ALL_KNOWN_TITLES]));

function matchTitles(q: string, taken: string[]): string[] {
  const n = q.trim().toLowerCase();
  if (!n) return [];
  const have = new Set(taken.map((t) => t.toLowerCase()));
  const words = n.split(/\s+/);
  const scored = ALL_TITLES.filter((t) => !have.has(t.toLowerCase())).map((t) => {
    const l = t.toLowerCase();
    const rank = l === n ? 0 : l.startsWith(n) ? 1 : l.split(/\s+/).some((w) => w.startsWith(n)) ? 2 : words.every((w) => l.includes(w)) ? 3 : 9;
    return { t, rank };
  }).filter((x) => x.rank < 9).sort((a, b) => a.rank - b.rank || a.t.length - b.t.length);
  return scored.slice(0, 8).map((x) => x.t);
}

export function TitleInput({ taken, onAdd, invalid, placeholder = "Type a job title, e.g. Director of Technology" }: { taken: string[]; onAdd: (t: string) => void; invalid?: boolean; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = matchTitles(draft, taken);
  const typed = draft.trim();
  const options = typed && !list.some((t) => t.toLowerCase() === typed.toLowerCase()) && !taken.some((t) => t.toLowerCase() === typed.toLowerCase()) ? [...list, typed] : list;
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const pick = (t: string) => { onAdd(t); setDraft(""); setHi(0); setOpen(false); };
  return (
    <div ref={ref} className="relative max-w-[560px]">
      <input value={draft} placeholder={placeholder} role="combobox" aria-controls="title-options" aria-expanded={open && options.length > 0} aria-autocomplete="list"
        onChange={(e) => { setDraft(e.target.value); setHi(0); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, options.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); const t = options[hi] || typed; if (t) pick(t); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={cx(inputCls, invalid ? "border-rose-300" : "border-slate-200")} />
      {open && options.length > 0 && (
        <ul id="title-options" role="listbox" className="absolute left-0 right-0 mt-1 z-30 bg-white border border-slate-200 rounded-md shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1 max-h-72 overflow-auto">
          {options.map((t, i) => {
            const custom = t === typed && !list.includes(t);
            return (
              <li key={`${t}-${i}`} role="option" aria-selected={i === hi}>
                <button type="button" onMouseEnter={() => setHi(i)} onClick={() => pick(t)}
                  className={cx("w-full text-left px-3 py-1.5 text-[13px]", i === hi ? "bg-slate-100 text-slate-900" : "text-slate-700")}>
                  {custom ? <>Add &ldquo;<b className="font-semibold">{t}</b>&rdquo;</> : t}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function TitlesField({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const [drag, setDrag] = useState<number | null>(null);
  const add = (t: string) => {
    const s = t.replace(/[:;,]/g, " ").replace(/\s+/g, " ").trim();
    if (!s || value.some((v) => v.toLowerCase() === s.toLowerCase())) return;
    onChange([...value, s]);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    onChange(next);
  };
  return (
    <div>
      {value.length > 0 && (
        <ol className="rounded-md border border-slate-200 divide-y divide-slate-100 overflow-hidden mb-3 max-w-[560px]">
          {value.map((t, i) => (
            <li key={t} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag != null) move(drag, i); setDrag(null); }}
              className={cx("group flex items-center gap-2.5 h-10 px-2.5 bg-white", drag === i && "opacity-50")}>
              <GripVertical size={15} className="text-slate-300 cursor-grab shrink-0" />
              <span className="w-5 text-right text-[12.5px] text-slate-400 tabular-nums shrink-0">{i + 1}</span>
              <span className="flex-1 min-w-0 text-[13.5px] text-slate-800 truncate">{t}</span>
              {i === 0 && <span className="hidden @min-[600px]:inline text-[11.5px] text-slate-400">Searched first</span>}
              <div className="flex items-center opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                <button type="button" aria-label={`Move ${t} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" aria-label={`Move ${t} down`} disabled={i === value.length - 1} onClick={() => move(i, i + 1)} className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={14} /></button>
                <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="p-1 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-800"><X size={14} /></button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <TitleInput taken={value} onAdd={add} invalid={!!error} />
      {error && <p className="text-[12.5px] text-rose-600 mt-2">{error}</p>}
    </div>
  );
}

function AddCriterion({ available, onAdd, label = "Add criterion" }: { available: typeof CRITERIA; onAdd: (k: CriterionKey) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  if (available.length === 0) return null;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">
        <Plus size={14} />{label}
      </button>
      {open && (
        <div className="absolute right-0 mt-1 z-30 w-72 bg-white border border-slate-200 rounded-md shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1">
          {available.map((c) => (
            <button key={c.key} type="button" onClick={() => { onAdd(c.key); setOpen(false); }} className="w-full text-left px-3 py-2 hover:bg-slate-50">
              <span className="flex items-center justify-between gap-2"><span className="text-[13px] font-medium text-slate-800">{c.label}</span>{PREMIUM_CRITERIA.has(c.key) && <span className="text-[11.5px] text-slate-500 whitespace-nowrap">{priceLabel(c.key)}</span>}</span>
              <span className="block text-[12px] text-slate-500">{c.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CriterionRow({ label, onRemove, children, error, premium, price }: { label: string; onRemove?: () => void; children: ReactNode; error?: string; premium?: boolean; price?: string }) {
  return (
    <div className="grid grid-cols-1 @min-[760px]:grid-cols-[180px_minmax(0,1fr)_auto] gap-x-5 gap-y-1.5 py-3 border-t border-slate-100 first:border-t-0 first:pt-0">
      <p className="text-[13px] font-medium text-slate-800 pt-2">{label}{premium && <span className="block mt-0.5 text-[11.5px] font-normal text-slate-500"><PremiumBadge /> · {price || "1 credit / account"}</span>}</p>
      <div className="min-w-0">{children}{error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}</div>
      {onRemove ? (
        <button type="button" onClick={onRemove} className="self-start mt-1 grid place-items-center w-8 h-8 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800" aria-label={`Remove ${label}`} title={`Remove ${label}`}>
          <X size={15} />
        </button>
      ) : <span />}
    </div>
  );
}

const fmtEmployees = (n: number | null) => (n == null ? "" : `${n.toLocaleString("en-US")} employees`);

const READING_STEPS = ["Reading the company's website", "Working out what it sells and who it sells to", "Searching the Harvin database", "Checking each match"];

function ReadingSteps({ label }: { label?: string }) {
  const [i, setI] = useState(0);
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, READING_STEPS.length - 1)), 3500); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(() => setSecs((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const pct = Math.min(95, ((i + Math.min(1, (secs - i * 3.5) / 3.5)) / READING_STEPS.length) * 100);
  return (
    <div className="py-1.5" role="status" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 mb-2.5">
        {label ? <p className="text-[13px] font-medium text-slate-800">{label}</p> : <span />}
        <span className="text-[11.5px] text-slate-400 tabular-nums">{secs}s</span>
      </div>
      <div className="h-1 rounded-full bg-slate-100 overflow-hidden mb-3">
        <div className="h-full rounded-full bg-[var(--select)] transition-[width] duration-1000 ease-linear" style={{ width: `${pct}%` }} />
      </div>
      <ol className="space-y-2">
        {READING_STEPS.map((step, n) => {
          const done = n < i, now = n === i;
          return (
            <li key={step} className={cx("flex items-center gap-2.5 text-[12.5px] transition-all duration-500", done ? "text-slate-500" : now ? "text-slate-900" : "text-slate-400 opacity-60")}>
              <span className="relative grid place-items-center w-4 h-4 shrink-0">
                {done ? (
                  <span className="grid place-items-center w-4 h-4 rounded-full bg-[var(--select)] text-[var(--color-white)] animate-[pop_300ms_ease-out]"><Check size={10} strokeWidth={3} /></span>
                ) : now ? (
                  <span className="w-4 h-4 rounded-full border-2 border-slate-200 border-t-[var(--select)] animate-spin" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                )}
              </span>
              <span className={cx(now && "font-medium")}>{step}{now && <span className="inline-flex w-4 ml-0.5"><span className="inline-block align-bottom animate-[dots_1.2s_steps(4)_infinite] overflow-hidden whitespace-nowrap">...</span></span>}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { website: "Read from its website", extension: "Read by the Harvin extension", database: "From the Harvin database" };

const LOOKALIKE_ROW = 61;

function MatchPill({ n }: { n: number }) {
  const v = Math.max(0, Math.min(100, Math.round(n)));
  const arc = v >= 75 ? "text-emerald-500" : v >= 55 ? "text-amber-500" : "text-slate-400";
  const r = 8, c = 2 * Math.PI * r;
  return (
    <span className="inline-flex items-center gap-2 shrink-0" title={`${v}% match`}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="-rotate-90">
        <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" className="stroke-slate-200" />
        <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" stroke="currentColor" className={arc} strokeDasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <span className="text-[12.5px] font-medium tabular-nums text-slate-800">{v}%</span>
    </span>
  );
}

function ChipGroup({ label, hint, value, onChange, placeholder }: { label: string; hint: string; value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] font-medium text-slate-700">{label}<span className="font-normal text-slate-400"> · {hint}</span></p>
      <div className="mt-1"><TagInput value={value} onChange={onChange} options={[]} placeholder={placeholder} addLabel="Add" /></div>
    </div>
  );
}

const sameList = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

const countryCode = (x: string) => { const t = x.trim().toLowerCase(); return COUNTRIES.find((c) => c.name.toLowerCase() === t || c.code.toLowerCase() === t)?.code || ""; };

function fitsFilters(c: { country: string; employees: number | null }, f: IcpDraft): boolean {
  if (f.sizeMin != null && (c.employees == null || c.employees < f.sizeMin)) return false;
  if (f.sizeMax != null && (c.employees == null || c.employees > f.sizeMax)) return false;
  const inc = f.locations.filter((x) => !isAny(x)).map(countryCode);
  if (inc.length && inc.every(Boolean) && !inc.includes((c.country || "").toUpperCase())) return false;
  const exc = (f.excludeLocations || []).map(countryCode).filter(Boolean);
  if (exc.includes((c.country || "").toUpperCase())) return false;
  return true;
}

type PreviewCompany = { name: string; domain: string; industry: string; country: string; city: string; employees: number | null; linkedin?: string };

const ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function Magnifier() {
  return (
    <svg width="104" height="104" viewBox="0 0 104 104" fill="none" aria-hidden className="text-slate-900">
      <g transform="rotate(-45 44 42)">
        <circle cx="44" cy="44.5" r="27" fill="currentColor" />
        <circle cx="44" cy="42" r="27" className="fill-white" stroke="currentColor" strokeWidth="2" />
        <rect x="41" y="69" width="6" height="11" className="fill-white" stroke="currentColor" strokeWidth="1.75" />
        <rect x="37.5" y="80" width="13" height="24" rx="2.5" fill="currentColor" />
      </g>
    </svg>
  );
}

function PreviewNote({ text, tone, onReset }: { text: string; tone?: "error"; onReset?: () => void }) {
  return (
    <div className="flex-1 min-h-[520px] flex flex-col items-center justify-center gap-5 px-6 py-10 text-center animate-[ddIn_160ms_ease-out]">
      <Magnifier />
      <p className={cx("max-w-[420px] text-[14px]", tone === "error" ? "text-rose-600" : "text-slate-700")}>{text}</p>
      {onReset && (
        <button type="button" onClick={onReset}
          className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-800 hover:bg-slate-50 hover:border-slate-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2E3A]/40">Reset filters</button>
      )}
    </div>
  );
}

function FilterPreview({ actor, value, onReset }: { actor: string; value: IcpDraft; onReset?: () => void }) {
  const key = JSON.stringify({
    industries: value.industries, locations: value.locations, excludeLocations: value.excludeLocations, staffLocations: value.staffLocations,
    excludeStaffLocations: value.excludeStaffLocations, staffMinPct: value.staffMinPct, sizeMin: value.sizeMin, sizeMax: value.sizeMax,
  });
  const [res, setRes] = useState<{ key: string; total: number; approx: boolean; companies: PreviewCompany[]; error: string } | null>(null);
  const none = value.industries.length === 0;
  const dirty = value.locations.length + value.excludeLocations.length + value.staffLocations.length + value.excludeStaffLocations.length > 0 || value.sizeMin != null || value.sizeMax != null;
  useEffect(() => {
    if (none) return;
    let live = true;
    const t = setTimeout(() => {
      fetch("/api/data-building/builds", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "preview", icp: JSON.parse(key) }) })
        .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) as { total?: number; approx?: boolean; companies?: PreviewCompany[]; error?: string } }))
        .then(({ ok, j }) => { if (live) setRes({ key, total: Number(j.total) || 0, approx: !!j.approx, companies: ok ? j.companies || [] : [], error: ok ? "" : j.error || "Couldn't load a preview. Try again." }); })
        .catch(() => { if (live) setRes({ key, total: 0, approx: false, companies: [], error: "Couldn't load a preview. Try again." }); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [actor, key, none]);
  const loading = !none && (!res || res.key !== key);
  const shown = res?.companies || [];
  const label = value.industries.filter((x) => !isAny(x)).slice(0, 2).join(" & ") || (value.industries.length ? "Every industry" : "No industry yet");
  return (
    <section className="flex-1 flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden" aria-busy={loading}>
      <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4">
        <div className="min-w-0">
          <h2 className="text-[16px] text-slate-900">Preview</h2>
          <p className="mt-0.5 text-[13px] text-slate-500 truncate">{label}{value.industries.length > 2 ? ` +${value.industries.length - 2} more` : ""} · top {ROWS.length} from the Harvin database</p>
        </div>
        <div className="text-right shrink-0">
          <p className={cx("text-[26px] leading-none text-slate-900 tabular-nums transition-opacity", loading && "opacity-40")}>{!none && res ? `${res.approx ? "≈" : ""}${res.total.toLocaleString("en-US")}` : "–"}</p>
          <p className="mt-1 text-[12px] text-slate-500">companies match</p>
        </div>
      </div>
      <div className="hidden @min-[700px]:grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_90px_90px] gap-x-4 px-6 h-9 items-center border-y border-slate-200 text-[11.5px] uppercase tracking-wide text-slate-500">
        <span>Company</span><span>Industry</span><span>HQ</span><span className="text-right">Employees</span>
      </div>
      {none ? <PreviewNote text="Add an industry on the left to see matching companies." onReset={dirty ? onReset : undefined} />
        : res?.error && !loading ? <PreviewNote text={res.error} tone="error" onReset={onReset} />
        : loading && !res ? (
          <TableLoading rows={10} label="Loading companies" className="flex-1" />
        ) : shown.length === 0 ? (
          <PreviewNote text="Try adjusting your filters to find what you're looking for." onReset={onReset} />
        ) : (
          <ul className={cx("flex-1 flex flex-col divide-y divide-slate-100 transition-opacity", loading && "opacity-50")}>
            {shown.map((c) => (
              <li key={c.domain || c.name} className="flex-1 min-h-[52px] grid content-center grid-cols-[minmax(0,1fr)_auto] @min-[700px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_90px_90px] gap-x-4 items-center px-6 py-1.5">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="theme-static shrink-0 grid place-items-center w-[30px] h-[30px] rounded-md bg-white border border-slate-200"><CompanyAvatar domain={c.domain} company={c.name || c.domain} size={24} /></span>
                  <p className="min-w-0 truncate text-[13.5px] font-medium text-slate-900" title={c.domain ? `${c.name || c.domain} · ${c.domain}` : c.name}>{c.name || c.domain}</p>
                  <CompanyLinks linkedin={c.linkedin} domain={c.domain} name={c.name || c.domain} />
                </div>
                <span className="hidden @min-[700px]:block text-[12.5px] text-slate-600 truncate">{c.industry || "–"}</span>
                <span className="hidden @min-[700px]:block text-[12.5px] text-slate-600 truncate">{[c.city, c.country].filter(Boolean).join(", ") || "–"}</span>
                <span className="text-right text-[12.5px] text-slate-600 tabular-nums">{c.employees != null ? c.employees.toLocaleString("en-US") : "–"}</span>
              </li>
            ))}
          </ul>
        )}
      <p className="px-6 py-3 border-t border-slate-200 text-[12px] text-slate-500">The preview updates as you change filters. The list uses every matching company, not just these {ROWS.length}.</p>
    </section>
  );
}

function LookalikeCard({ actor, value, onPick, filter }: { actor: string; value: LookalikePick; onPick: (h: LookalikePick | null) => void; filter?: IcpDraft }) {
  const who = value.name || value.domain;
  const [offerings, setOfferings] = useState<string[]>(value.offerings || []);
  const [buyers, setBuyers] = useState<string[]>(value.buyers || []);
  const [terms, setTerms] = useState<string[]>(value.terms || []);
  const [avoid, setAvoid] = useState<string[]>(value.avoid || []);
  const [removed, setRemoved] = useState<string[]>(value.removed || []);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const similar = (value.similar || []).filter((c) => !removed.includes(c.domain) && (!filter || fitsFilters(c, filter)));
  const filtered = !!filter && (value.similar || []).some((c) => !fitsFilters(c, filter));
  const dirty = !sameList(offerings, value.offerings) || !sameList(buyers, value.buyers) || !sameList(terms, value.terms) || !sameList(avoid, value.avoid) || !sameList(removed, value.removed || []);
  const refresh = async () => {
    setBusy(true); setErr("");
    const edits: LookalikeEdits = { offerings, buyers, terms, avoid };
    const r = await fetch("/api/data-building/lookalike", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, domain: value.domain, edits, removed }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) as { hit?: LookalikePick; error?: string } : {};
    setBusy(false);
    if (!r?.ok || !j.hit) { setErr(j.error || "Couldn't update the matches. Try again."); return; }
    onPick({ ...value, ...j.hit, edits, removed });
  };
  const reject = (domain: string) => setRemoved((r) => (r.includes(domain) ? r : [...r, domain]));
  const facts = [value.subCategory, value.businessModel, value.buyerType && value.buyerType !== "Unknown" ? value.buyerType : "", value.industry].filter(Boolean) as string[];
  const shownTerms = offerings.slice(0, 6);
  const cols = "@min-[760px]:grid-cols-[64px_minmax(0,1.15fr)_52px_88px_minmax(0,2fr)_32px]";
  const listRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(5);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      const card = el.closest<HTMLElement>("[data-lookalike-card]");
      const pinned = !!card && getComputedStyle(card).position === "absolute";
      setFit(pinned ? Math.max(3, Math.floor(el.clientHeight / LOOKALIKE_ROW)) : 5);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [similar.length, busy]);
  return (
    <div data-lookalike-card className="@min-[1000px]:absolute @min-[1000px]:inset-0 flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-start gap-3.5 px-4 py-4">
        <span className="theme-static shrink-0 grid place-items-center w-11 h-11 rounded-lg bg-white border border-slate-200"><CompanyAvatar domain={value.domain} company={who} size={36} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 min-w-0">
            <p className="text-[15px] font-semibold text-slate-900 truncate">{who}</p>
            {value.domain && <p className="text-[12.5px] text-slate-500 truncate">{value.domain}</p>}
          </div>
          {value.knownFor && <p className="text-[13px] leading-relaxed text-slate-700 mt-1">{value.knownFor}</p>}
          {facts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {facts.map((f) => <span key={f} className="text-[11.5px] font-medium px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-700">{f}</span>)}
            </div>
          )}
          <p className="text-[11.5px] text-slate-400 mt-2.5">
            {[value.source && SOURCE_LABEL[value.source], `Preview is free · ${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per company in the list`].filter(Boolean).join(" · ")}
          </p>
          {!lookalikeReady(value) && <p className="text-[12.5px] text-rose-600 mt-1.5">Harvin couldn&apos;t find companies like {who}. Edit what it sells below, pick another company, or choose industries instead.</p>}
        </div>
        <button type="button" onClick={() => onPick(null)} className="shrink-0 h-8 px-3 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900">Change</button>
      </div>

      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
        <div className="flex items-start gap-3">
          <p className="shrink-0 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Matching on</p>
          <div className="min-w-0 flex-1">
            {!editing && (
              shownTerms.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {shownTerms.map((t) => <span key={t} className="text-[12px] px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">{t}</span>)}
                  {offerings.length > shownTerms.length && <span className="text-[12px] px-1.5 py-0.5 text-slate-500">+{offerings.length - shownTerms.length} more</span>}
                  {buyers.length > 0 && <span className="text-[12px] px-1.5 py-0.5 text-slate-500">for {buyers.slice(0, 2).join(", ")}</span>}
                </div>
              ) : <p className="pt-0.5 text-[12.5px] text-slate-500">Nothing yet. Add what {who} sells.</p>
            )}
            {editing && (
              <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-3">
                <ChipGroup label="What it sells" hint="products and services" value={offerings} onChange={setOfferings} placeholder="Add a product or service" />
                <ChipGroup label="Sells to" hint="kinds of customers" value={buyers} onChange={setBuyers} placeholder="Add a customer type" />
                <ChipGroup label="Search terms" hint="words its competitors use" value={terms} onChange={setTerms} placeholder="Add a search term" />
                <ChipGroup label="Not a match" hint="look similar but aren't" value={avoid} onChange={setAvoid} placeholder="e.g. staffing agency" />
              </div>
            )}
          </div>
          <button type="button" onClick={() => setEditing((e) => !e)} aria-expanded={editing}
            className="shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[12.5px] font-medium text-[#8B2E3A] hover:bg-white">
            {editing ? <><ChevronDown size={13} className="rotate-180" />Done</> : <><Pencil size={12} />Edit</>}
          </button>
        </div>
        {(dirty || busy) && (
          <div className="flex items-center gap-2 mt-3">
            <button type="button" onClick={refresh} disabled={busy} className="h-8 px-3 rounded-md bg-[#8B2E3A] text-white text-[12.5px] font-medium disabled:opacity-60">{busy ? "Updating matches…" : "Update matches"}</button>
            {!busy && <button type="button" onClick={() => { setOfferings(value.offerings || []); setBuyers(value.buyers || []); setTerms(value.terms || []); setAvoid(value.avoid || []); setRemoved(value.removed || []); }} className="h-8 px-2 text-[12.5px] text-slate-500 hover:text-slate-800">Undo changes</button>}
            {removed.length > 0 && !busy && <p className="text-[12px] text-slate-500">{removed.length} marked as not alike.</p>}
          </div>
        )}
        {err && <p className="text-[12.5px] text-rose-600 mt-1.5">{err}</p>}
      </div>

      {busy ? <div className="flex-1 min-h-0 flex flex-col border-t border-slate-100"><div className="px-4 py-3"><ReadingSteps /></div><TableLoading rows={5} label="Finding similar companies" className="flex-1" /></div> : similar.length > 0 && (
        <div className="flex-1 min-h-0 flex flex-col border-t border-slate-200">
          <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5">
            <p className="text-[13px] font-semibold text-slate-900">Companies like {who}</p>
            {filtered ? <span className="text-[11.5px] text-slate-500">Filtered by your size and location</span> : value.similarTotal && value.similarTotal > similar.length ? <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums">about {value.similarTotal.toLocaleString("en-US")} found</span> : null}
          </div>
          <div className={cx("hidden @min-[760px]:grid gap-x-4 px-4 py-2 border-y border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500", cols)}>
            <span>Match</span><span>Company</span><span>HQ</span><span className="text-right">Employees</span><span>Why it matches</span><span />
          </div>
          <div ref={listRef} className="flex-1 min-h-0 overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {similar.slice(0, fit).map((c) => (
              <li key={c.domain} className={cx("group grid grid-cols-[64px_minmax(0,1fr)_32px] gap-x-4 gap-y-1 items-center px-4 py-2.5 @min-[760px]:py-0 @min-[760px]:h-[60px] hover:bg-slate-50", cols)}>
                <span>{typeof c.match === "number" && <MatchPill n={c.match} />}</span>
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="theme-static shrink-0 grid place-items-center w-[30px] h-[30px] rounded-md bg-white border border-slate-200"><CompanyAvatar domain={c.domain} company={c.name || c.domain} size={24} /></span>
                  <div className="min-w-0">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-medium text-slate-900 truncate" title={c.domain ? `${c.name || c.domain} · ${c.domain}` : c.name}>{c.name || c.domain}</span>
                      <CompanyLinks linkedin={c.linkedin} domain={c.domain} name={c.name || c.domain} />
                    </span>
                    {(c.country || c.employees != null) && <p className="@min-[760px]:hidden text-[11.5px] text-slate-500 truncate">{[c.country, c.employees != null ? `${c.employees.toLocaleString("en-US")} emp.` : ""].filter(Boolean).join(" · ")}</p>}
                  </div>
                </div>
                <span className="hidden @min-[760px]:block text-[12.5px] text-slate-600">{c.country || "–"}</span>
                <span className="hidden @min-[760px]:block text-right text-[12.5px] tabular-nums text-slate-600">{c.employees != null ? c.employees.toLocaleString("en-US") : "–"}</span>
                <p className="col-span-3 @min-[760px]:col-span-1 order-last @min-[760px]:order-none text-[12.5px] leading-snug text-slate-600 line-clamp-2" title={c.reason}>{c.reason}</p>
                <button type="button" onClick={() => reject(c.domain)} title="Not like this" aria-label={`${c.name || c.domain} is not like ${who}`}
                  className="justify-self-end grid place-items-center w-7 h-7 rounded-md text-slate-300 hover:bg-rose-50 hover:text-rose-600 opacity-60 group-hover:opacity-100"><ThumbsDown size={13} /></button>
              </li>
            ))}
          </ul>
          </div>
          <p className="shrink-0 px-4 py-3 border-t border-slate-100 text-[12px] text-slate-500">Harvin builds the list from companies like these, checks each one against {who} and ranks them by match. Use <ThumbsDown size={11} className="inline -mt-0.5" /> to skip companies that aren&apos;t alike.</p>
        </div>
      )}
    </div>
  );
}

function LookalikeInput({ actor, value, onPick, invalid, seedDomain }: { actor: string; value: LookalikePick | null; onPick: (h: LookalikePick | null) => void; invalid?: boolean; seedDomain?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<LookalikePick[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      fetch(`/api/data-building/lookalike?${new URLSearchParams({ actor, q: term })}`, { cache: "no-store" })
        .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) as { hits?: LookalikePick[]; error?: string } }))
        .then(({ ok, j }) => { if (!live) return; setBusy(false); setErr(ok ? "" : j.error || "Couldn't look up that company."); setHits(ok ? j.hits || [] : []); setHi(0); })
        .catch(() => { if (live) { setBusy(false); setErr("Couldn't look up that company."); } });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, actor]);
  const [reading, setReading] = useState("");
  const pick = async (h: LookalikePick) => {
    setOpen(false); setReading(h.name || h.domain);
    const r = await fetch(`/api/data-building/lookalike?${new URLSearchParams({ actor, profileDomain: h.domain, profileName: h.domain ? "" : h.name })}`, { cache: "no-store" }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => ({})) as { hit?: LookalikePick } : {};
    setReading("");
    onPick(j.hit ? { ...h, ...j.hit, name: j.hit.name || h.name, industry: j.hit.industry || h.industry } : h);
    setQ(""); setHits([]);
  };
  const seeded = useRef("");
  useEffect(() => {
    if (!seedDomain || value || seeded.current === seedDomain) return;
    const t = setTimeout(() => { seeded.current = seedDomain; void pick({ name: "", domain: seedDomain, industry: "", country: "", employees: null }); }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedDomain, value]);
  if (reading) return <ReadingSteps label={`Finding companies like ${reading}`} />;
  if (value) return <LookalikeCard key={`${value.domain}:${(value.similar || []).map((c) => c.domain).join(",")}`} actor={actor} value={value} onPick={onPick} />;
  const term = q.trim();
  return (
    <div ref={ref} className="relative">
      <input value={q} placeholder="Type a company name or website, e.g. amoeba.com" role="combobox" aria-controls="lookalike-options" aria-expanded={open && hits.length > 0} aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); if (hits[hi]) pick(hits[hi]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={cx(inputCls, invalid ? "border-rose-300" : "border-slate-200")} />
            {open && term.length >= 2 && (
        <div className="absolute left-0 right-0 top-10 z-30 bg-white border border-slate-200 rounded-md shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1 max-h-80 overflow-auto">
          {busy && hits.length === 0 ? <p className="px-3 py-2 text-[12.5px] text-slate-500">Looking up companies…</p>
            : err ? <p className="px-3 py-2 text-[12.5px] text-rose-600">{err}</p>
            : hits.length === 0 ? <p className="px-3 py-2 text-[12.5px] text-slate-500">No company found. Try its website, e.g. amoeba.com.</p>
            : (
              <ul id="lookalike-options" role="listbox">
                {hits.map((h, i) => (
                  <li key={`${h.domain}-${h.name}-${i}`} role="option" aria-selected={i === hi}>
                    <button type="button" onMouseEnter={() => setHi(i)} onClick={() => pick(h)} className={cx("w-full text-left px-3 py-2", i === hi ? "bg-slate-100" : "")}>
                      <span className="block text-[13px] font-medium text-slate-900 truncate">{h.name || h.domain}{h.domain && <span className="font-normal text-slate-500"> · {h.domain}</span>}</span>
                      <span className="block text-[12px] text-slate-500 truncate">{[h.industry || "Industry unknown", h.country, fmtEmployees(h.employees)].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  );
}

export function targetingErrors(d: IcpDraft): Record<string, string> {
  const e = icpErrors(d);
  delete e.name; delete e.customerProfile;
  return e;
}

export default function IcpForm({ value, onChange, errors, profiles, onPickProfile, options, variant = "full", noCredits = false, actor = "", lookalikeSeed = "", startLookalike = false, hideModeSwitch = false, sideTop, sideHead, stickySide = false, main, results, hideSide = false, hideIndustries = false }: {
  value: IcpDraft; onChange: (v: IcpDraft) => void; errors: Record<string, string>;
  profiles?: Array<{ id: string; name: string }>; onPickProfile?: (id: string) => void;
  options?: { industries?: string[]; locations?: string[]; tech?: string[] }; variant?: "full" | "targeting";
  // Harvest Search (superadmin test page): same form, without credit prices or "charged per account" text.
  noCredits?: boolean;
  actor?: string;
  lookalikeSeed?: string;
  startLookalike?: boolean;
  hideModeSwitch?: boolean;
  sideTop?: ReactNode;
  sideHead?: ReactNode;
  stickySide?: boolean;
  main?: ReactNode;
  results?: (onReset: () => void) => ReactNode;
  hideSide?: boolean;
  hideIndustries?: boolean;
}) {
  const set = <K extends keyof IcpDraft>(k: K, v: IcpDraft[K]) => onChange({ ...value, [k]: v });
  const [lookalikeMode, setLookalikeMode] = useState(!!lookalikeSeed || startLookalike);
  const chosen = value.industries.length > 0 || !!value.lookalike;
  const stash = useRef<{ lookalike: LookalikePick | null; industries: string[] }>({ lookalike: null, industries: [] });
  const merge = (a: string[] = [], b: string[]) => Array.from(new Set([...a, ...b]));
  const on = (k: CriterionKey) => value.criteria.includes(k);
  const remove = (k: CriterionKey) => onChange({ ...value, criteria: value.criteria.filter((x) => x !== k) });
  const targeting = variant === "targeting";
  const criteria = targeting ? CRITERIA.filter((c) => PREMIUM_CRITERIA.has(c.key)) : CRITERIA;
  const ordered = criteria.filter((c) => on(c.key));
  const fixed = targeting ? CRITERIA.filter((c) => FREE_CRITERIA.includes(c.key)) : [];
  const errorFor = (k: CriterionKey) => (k === "size" ? errors.size : k === "revenue" ? errors.revenue : k === "mau" ? errors.mau : k === "stores" ? errors.stores : undefined);
  const control = (key: CriterionKey) => {
    return (
      <>
        {key === "size" && <RangeRow min={value.sizeMin} max={value.sizeMax} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={SIZE_STEPS} band={sizeBand} />}
        {key === "revenue" && <RangeRow min={value.revenueMin} max={value.revenueMax} onMin={(v) => set("revenueMin", v)} onMax={(v) => set("revenueMax", v)} steps={REVENUE_STEPS} money />}
        {key === "mau" && <RangeRow min={value.mauMin} max={value.mauMax} onMin={(v) => set("mauMin", v)} onMax={(v) => set("mauMax", v)} steps={MAU_STEPS} />}
        {key === "geography" && <div className="max-w-[420px]"><TagInput value={value.locations} onChange={(v) => set("locations", anyAware(value.locations, v))}
            excluded={value.excludeLocations || []} canExclude={(x) => !isAny(x)}
            onModes={(inc, exc) => onChange({ ...value, locations: anyAware(value.locations, inc), excludeLocations: exc })}
            options={merge(options?.locations, ["Any", ...LOCATIONS, ...COUNTRIES.map((x) => x.name), ...PLACES])} resolve={resolveLocation} placeholder="Add countries, states or cities" addLabel="Add location" />
          {(value.excludeLocations || []).length > 0 && (
            <p className="text-[11.5px] text-slate-500 mt-1.5">Companies headquartered in {value.excludeLocations.join(", ")} are left out.</p>
          )}</div>}
        {key === "workforce" && <div className="max-w-[420px]"><TagInput value={value.staffLocations} onChange={(v) => set("staffLocations", anyAware(value.staffLocations, v))}
            excluded={value.excludeStaffLocations || []} canExclude={(x) => !isAny(x)}
            onModes={(inc, exc) => onChange({ ...value, staffLocations: anyAware(value.staffLocations, inc), excludeStaffLocations: exc })}
            options={merge(options?.locations, ["Any", ...LOCATIONS, ...COUNTRIES.map((x) => x.name)])} placeholder="Add countries where their team works" addLabel="Add workforce location" />
          </div>}
        {key === "workforce" && (value.staffLocations.filter((x) => !isAny(x)).length > 0 || (value.excludeStaffLocations || []).length > 0) && (
          <StaffShare value={value.staffMinPct} onChange={(v) => set("staffMinPct", v)} places={value.staffLocations.filter((x) => !isAny(x))}
            hqIn={targeting || on("geography") ? value.locations.filter((x) => !isAny(x)) : []} excluded={value.excludeStaffLocations || []} />
        )}
        {key === "technologies" && <TagInput value={value.technologies} onChange={(v) => set("technologies", v)} options={merge(options?.tech, [...TECH, ...KNOWN_TECHNOLOGIES])} placeholder="Add technologies" addLabel="Add technology" />}
        {key === "stores" && <RangeRow min={value.storesMin} max={value.storesMax} onMin={(v) => set("storesMin", v)} onMax={(v) => set("storesMax", v)} steps={STORE_STEPS} unit="stores" />}
        {key === "category" && <TagInput value={value.categories} onChange={(v) => set("categories", v)} options={CATEGORY_SUGGESTIONS} placeholder="Add categories" addLabel="Add category" />}
        {key === "funding" && <TagInput value={value.fundingStages} onChange={(v) => set("fundingStages", v)} options={FUNDING} placeholder="Add funding stages" addLabel="Add stage" />}
      </>
    );
  };
  return (
    <div className="space-y-5">
      {!targeting && <Section title="Profile" sub="Name this Target Profile and describe your ideal customers."
        action={profiles && profiles.length > 0 && onPickProfile ? (
          <Dropdown variant="compact" value={value.profileId} onChange={onPickProfile} ariaLabel="Saved Target Profile" placeholder="Start from a saved profile…" className="min-w-[220px] font-medium" menuWidth={260}
            options={profiles.map((p) => ({ value: p.id, label: p.name }))} />
        ) : undefined}>
        <div className="grid grid-cols-1 gap-4">
          <div className="max-w-[560px]">
            <Label required>Profile name</Label>
            <input value={value.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. India FinTech – Mid Market" className={cx(inputCls, errors.name ? "border-rose-300" : "border-slate-200")} />
            {errors.name && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.name}</p>}
          </div>
          <div>
            <Label required hint="Describe your ideal customers. Harvin uses this to score every company.">Target customer description</Label>
            <textarea value={value.customerProfile} onChange={(e) => set("customerProfile", e.target.value)} rows={3}
              placeholder="Mid-market fintech companies in India with 200–2,000 employees that sell to SMBs"
              className={cx("w-full px-3 py-2 rounded-md border bg-white text-[13.5px] resize-y focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200", errors.customerProfile ? "border-rose-300" : "border-slate-200")} />
            {errors.customerProfile && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.customerProfile}</p>}
          </div>
          <div>
            <Label required>Industries</Label>
            <TagInput value={value.industries} onChange={(v) => set("industries", anyAware(value.industries, v))} options={merge(options?.industries, ["Any", ...INDUSTRY_OPTIONS])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
            {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
          </div>
        </div>
      </Section>}

      {targeting ? (() => {
        const usingLookalike = !!value.lookalike;
        const fromLookalike = !!value.lookalike?.profile && value.customerProfile === value.lookalike.profile;
        const mode = usingLookalike || lookalikeMode ? "lookalike" : "industries";
        const choose = (m: "industries" | "lookalike") => {
          if (m === mode) return;
          setLookalikeMode(m === "lookalike");
          if (m === "industries" && (value.lookalike || value.industries.length === 0)) {
            if (value.lookalike) stash.current.lookalike = value.lookalike;
            onChange({ ...value, lookalike: null, industries: stash.current.industries, ...(fromLookalike ? { customerProfile: "" } : {}) });
          } else if (m === "lookalike") {
            stash.current.industries = value.industries;
            const h = stash.current.lookalike;
            onChange(h ? { ...value, lookalike: h, industries: h.industry ? [h.industry] : [], customerProfile: h.profile || value.customerProfile } : { ...value, industries: [] });
          }
        };
        const pickLookalike = (h: LookalikePick | null) => { stash.current.lookalike = h; onChange(h ? { ...value, lookalike: h, industries: h.industry ? [h.industry] : [], customerProfile: h.profile || value.customerProfile } : { ...value, lookalike: null, industries: [], ...(fromLookalike ? { customerProfile: "" } : {}) }); };
        const modes = [
          { key: "industries" as const, icon: Layers, title: "By industry", sub: "Search one or more industries", price: "Free to find", hint: "Finding companies by industry uses no credits" },
          { key: "lookalike" as const, icon: Building2, title: "Like a company", sub: "Find look-alikes of a company you know", price: `${creditsLabel(CREDIT_RATES.lookalikePerCompany)} / company`, hint: `${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per company found. The preview is free.` },
        ];
        const industryInput = (
          <TagInput value={value.industries} onChange={(v) => onChange({ ...value, industries: anyAware(value.industries, v) })}
            options={merge(options?.industries, ["Any", ...INDUSTRY_OPTIONS])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
        );
        const industryError = errors.industries && !chosen && <p className="text-[12.5px] text-rose-600 mt-1.5">{value.lookalike ? "Pick a company Harvin can find lookalikes for." : "Choose an industry or a lookalike company."}</p>;
        const side = "px-5 py-4 border-t border-slate-100";
        const sideLabel = "flex items-center gap-2 text-[13px] font-medium text-slate-800 mb-2.5";
        const sideIcon = "grid place-items-center w-6 h-6 rounded-md bg-slate-100 text-slate-600 shrink-0";
        const nActive = (value.industries.length ? 1 : 0) + (value.sizeMin != null || value.sizeMax != null ? 1 : 0) + (value.locations.length + value.excludeLocations.length ? 1 : 0) + (value.staffLocations.length + value.excludeStaffLocations.length ? 1 : 0) + ordered.length;
        const resetAll = () => onChange({ ...value, industries: [], locations: [], excludeLocations: [], staffLocations: [], excludeStaffLocations: [], sizeMin: null, sizeMax: null, lookalike: mode === "lookalike" ? null : value.lookalike, criteria: value.criteria.filter((k) => !ordered.some((c) => c.key === k)) });
        const available = criteria.filter((c) => !on(c.key));
        return (
          <div className={cx("grid grid-cols-1", stickySide ? "items-start" : "items-stretch gap-5", !hideSide && "@min-[1000px]:grid-cols-[340px_minmax(0,1fr)]")}>
            <InlineMenus.Provider value={stickySide}>
            <aside className={cx("@container flex flex-col bg-white border-slate-200", stickySide ? cx("border-b @min-[1000px]:border-b-0 @min-[1000px]:border-r overflow-y-auto overscroll-contain", PANE_HEIGHT) : "rounded-xl border overflow-hidden", hideSide && "hidden")} aria-label="Filters">
              {sideHead ? (
                <div className={cx("px-4 pt-3 pb-3 border-b border-slate-200 bg-white", stickySide && "sticky top-0 z-30")}>
                  {sideHead}
                  <button type="button" onClick={resetAll} disabled={nActive === 0} className="mt-2 inline-flex items-center gap-1.5 h-7 px-2 -ml-2 rounded-md text-[12px] font-medium text-slate-500 enabled:hover:bg-slate-100 enabled:hover:text-slate-900 disabled:opacity-40 transition-colors">
                    <RotateCcw size={12} />{nActive === 0 ? "Reset" : `Reset ${nActive} filter${nActive === 1 ? "" : "s"}`}
                  </button>
                </div>
              ) : (
              <div className="flex items-center gap-2 px-5 h-[52px] border-b border-slate-200">
                <SlidersHorizontal size={15} className="text-slate-500" />
                <span className="text-[14px] font-semibold text-slate-900">Filters</span>
                {nActive > 0 && <span className="grid place-items-center min-w-5 h-5 px-1.5 rounded-full bg-slate-900 text-[11px] font-semibold text-white tabular-nums">{nActive}</span>}
                {nActive > 0 && (
                  <button type="button" onClick={resetAll} className="ml-auto inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[12px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors">
                    <RotateCcw size={12} />Reset
                  </button>
                )}
              </div>
              )}
              {sideTop && <div className={side}>{sideTop}</div>}
              {sideTop && !hideIndustries && (
                <div className="flex items-center gap-3 px-5" role="separator" aria-label="or">
                  <span className="h-px flex-1 bg-slate-200" /><span className="text-[11.5px] font-semibold text-slate-500">OR</span><span className="h-px flex-1 bg-slate-200" />
                </div>
              )}
              <div className={cx(side, !!sideTop && "border-t-0", hideIndustries && "hidden")}>
                <span className={sideLabel}><span className={sideIcon}>{mode === "lookalike" ? <Building2 size={13} /> : <Factory size={13} />}</span>{hideModeSwitch ? (mode === "lookalike" ? "Company to match" : "Industries") : "Find companies"}</span>
                {!hideModeSwitch && (
                  <GlideTabs label="How Harvin finds companies" size="sm" fill className="mb-3" value={mode} onChange={choose}
                    options={modes.map((m) => ({ key: m.key, label: m.title, title: m.price }))} />
                )}
                {mode === "industries" ? industryInput : value.lookalike ? (
                  <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2">
                    <span className="theme-static shrink-0 grid place-items-center w-7 h-7 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={value.lookalike.domain} company={value.lookalike.name || value.lookalike.domain} size={22} /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[13px] text-slate-900 truncate">{value.lookalike.name || value.lookalike.domain}</span><span className="block text-[11.5px] text-slate-500 truncate">{value.lookalike.domain}</span></span>
                    <button type="button" onClick={() => pickLookalike(null)} className="text-[12.5px] text-slate-500 hover:text-slate-900">Change</button>
                  </div>
                ) : <LookalikeInput actor={actor} value={null} invalid={!!errors.industries} seedDomain={lookalikeSeed} onPick={pickLookalike} />}
                {industryError}
              </div>
              <div className={side}>
                <span className={sideLabel}><span className={sideIcon}><Users size={13} /></span>Company size <span className="font-normal text-slate-400">employees</span></span>
                {control("size")}
                {errors.size && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.size}</p>}
              </div>
              <div className={side}>
                <span className={sideLabel}><span className={sideIcon}><MapPin size={13} /></span>Company HQ</span>
                {control("geography")}
              </div>
              <div className={side}>
                <span className={sideLabel}><span className={sideIcon}><Globe2 size={13} /></span>Workforce location</span>
                {control("workforce")}
              </div>
              <div className={cx(side, "flex-1 flex flex-col bg-slate-50/60")}>
                <span className={cx(sideLabel, "mb-1")}><span className={sideIcon}><Gem size={13} /></span>{noCredits ? "More filters" : "Premium filters"}</span>
                <p className="mb-3 text-[12px] text-slate-500">{noCredits ? "Narrow the list further." : "Charged per company where Harvin finds a value."}</p>
                {ordered.length > 0 && (
                  <div className="space-y-3 mb-3">
                    {ordered.map((c) => (
                      <div key={c.key} className="rounded-lg border border-slate-200 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="min-w-0 truncate text-[12.5px] font-medium text-slate-800">{c.label}{!noCredits && <span className="ml-1.5 font-normal text-[11.5px] text-slate-500">{priceLabel(c.key).replace(" / account", "")}</span>}</span>
                          <button type="button" onClick={() => remove(c.key)} aria-label={`Remove ${c.label}`} className="grid place-items-center w-6 h-6 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-800"><X size={13} /></button>
                        </div>
                        {control(c.key)}
                        {errorFor(c.key) && <p className="text-[12px] text-rose-600 mt-1">{errorFor(c.key)}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {available.length > 0 && (
                  <ul className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                    {available.map((c) => (
                      <li key={c.key}>
                        <button type="button" onClick={() => onChange({ ...value, criteria: [...value.criteria, c.key] })}
                          className="group flex w-full items-center gap-2.5 px-3 h-9 text-left text-[13px] text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">
                          <Plus size={13} className="shrink-0 text-slate-400 group-hover:text-slate-700" />
                          <span className="min-w-0 flex-1 truncate">{c.label}</span>
                          {!noCredits && <span className="shrink-0 text-[11.5px] text-slate-400 tabular-nums">{priceLabel(c.key).replace(" / account", "")}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
            </InlineMenus.Provider>
            <div className={cx("relative min-w-0 flex flex-col", stickySide && !main && mode === "lookalike" && cx("min-h-[560px]", PANE_HEIGHT))}>
              {main ? main : mode === "lookalike" && value.lookalike
                ? <LookalikeCard key={`${value.lookalike.domain}:${(value.lookalike.similar || []).map((c) => c.domain).join(",")}`} actor={actor} value={value.lookalike} onPick={pickLookalike} filter={value} />
                : mode === "lookalike" ? <section className="flex-1 flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-6 pt-5 pb-4"><h2 className="text-[16px] text-slate-900">Preview</h2><p className="mt-0.5 text-[13px] text-slate-500">Companies like the one you pick · top matches from the Harvin database</p></div>
                  <div className="hidden @min-[700px]:grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_90px_90px] gap-x-4 px-6 h-9 items-center border-y border-slate-200 text-[11.5px] uppercase tracking-wide text-slate-500">
                    <span>Company</span><span>Industry</span><span>HQ</span><span className="text-right">Employees</span>
                  </div>
                  <PreviewNote text="Pick a company on the left to see companies like it." />
                  <p className="px-6 py-4 border-t border-slate-100 text-[12.5px] text-slate-500">Previewing look-alikes is free. Credits are used only for companies in the list you start.</p>
                </section>
                : results ? results(() => onChange({ ...value, industries: [], locations: [], excludeLocations: [], staffLocations: [], excludeStaffLocations: [], sizeMin: null, sizeMax: null }))
                : <FilterPreview actor={actor} value={value}
                  onReset={() => onChange({ ...value, industries: [], locations: [], excludeLocations: [], staffLocations: [], excludeStaffLocations: [], sizeMin: null, sizeMax: null })} />}
            </div>
          </div>
        );
      })() : <Section title="Targeting criteria" sub={targeting ? "The companies Harvin should find. Leave a filter empty to skip it." : "Add the filters that matter and remove any you don't need."}
        heading={targeting ? (
          <label className="block max-w-[560px]">
            <span className="block text-[12px] font-medium text-[#8B2E3A] mb-1">List name</span>
            <input autoFocus value={value.name} onChange={(e) => set("name", e.target.value)} aria-label="Target Profile name" placeholder="Name this Target Profile, e.g. D2C brands in India" maxLength={120}
              className="w-full h-10 px-3 rounded-md bg-white text-[16px] font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal border-2 border-[#8B2E3A]/60 ring-4 ring-[#8B2E3A]/10 focus:border-[#8B2E3A] focus:ring-[#8B2E3A]/20 focus:outline-none" />
          </label>
        ) : undefined}
        action={<div className="flex flex-wrap items-center gap-2"><AddCriterion available={criteria.filter((c) => !on(c.key))} onAdd={(k) => onChange({ ...value, criteria: [...value.criteria, k] })} {...(targeting ? { label: noCredits ? "Add criterion" : "Add premium criterion" } : {})} /></div>}>
        {fixed.length > 0 && (
          <div className="border-t border-slate-100 pt-3 pb-1">
            {fixed.map((c) => <CriterionRow key={c.key} label={c.label} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>)}
          </div>
        )}
        {targeting && <div className="pt-4 border-t border-slate-200"><p className="text-[13px] font-semibold text-slate-900">{noCredits ? "More criteria" : "Premium criteria"}</p>{!noCredits && <p className="text-[12px] text-slate-500 mt-0.5">Charged per account where Harvin finds a value.</p>}</div>}
        {ordered.length === 0 ? (
          <p className={cx("text-[12.5px] text-slate-400", targeting && "pt-2")}>{targeting ? (noCredits ? "None added. Use Add criterion for annual revenue, MAU, store count or funding stage." : "None added. Use Add premium criterion for annual revenue, MAU, store count or funding stage.") : "No extra criteria. Accounts are matched on industry and your description only."}</p>
        ) : (
          <div className={cx(targeting && "pt-3")}>
            {ordered.map((c) => (
              <CriterionRow key={c.key} label={c.label} premium={!noCredits && PREMIUM_CRITERIA.has(c.key)} price={priceLabel(c.key)} onRemove={() => remove(c.key)} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>
            ))}
          </div>
        )}
      </Section>}

    </div>
  );
}
