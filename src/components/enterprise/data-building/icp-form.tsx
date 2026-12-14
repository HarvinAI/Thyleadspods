"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus, ThumbsDown, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { MAU_STEPS, REVENUE_STEPS, SIZE_STEPS, STAFF_PCT_FLOOR, STAFF_PCT_MAX, fmtCompact, isAny, locationMode, staffMinPct, type IcpProfileDto, type LocationMode } from "@/lib/enterprise/data-building-rules";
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
import { CREDIT_RATES } from "@/lib/enterprise/pricing";
import { ALL_KNOWN_TITLES } from "@/lib/enterprise/sdr-watchlist-icp";

export type CriterionKey = "size" | "geography" | "workforce" | "revenue" | "mau" | "technologies" | "stores" | "funding" | "business" | "category";

export type IcpDraft = {
  profileId: string; name: string; customerProfile: string; industries: string[]; locations: string[]; locationMode: LocationMode; staffLocations: string[]; staffMinPct: number;
  sizeMin: number | null; sizeMax: number | null; revenueMin: number | null; revenueMax: number | null; mauMin: number | null; mauMax: number | null;
  storesMin: number | null; storesMax: number | null;
  technologies: string[]; businessModel: string; fundingStages: string[]; titles: string[]; criteria: CriterionKey[]; categories: string[];
  lookalike?: LookalikePick | null;
};

export type LookalikeCompany = { name: string; domain: string; industry: string; country: string; employees: number | null; match?: number; reason?: string; verdict?: string };
export type LookalikeEdits = { offerings?: string[]; terms?: string[]; avoid?: string[]; buyers?: string[] };
export type LookalikePick = {
  name: string; domain: string; industry: string; country: string; employees: number | null; profile?: string; summary?: string;
  knownFor?: string; businessModel?: string; category?: string; subCategory?: string; terms?: string[]; similar?: LookalikeCompany[]; similarTotal?: number;
  offerings?: string[]; buyers?: string[]; buyerType?: string; avoid?: string[]; source?: string; edits?: LookalikeEdits; removed?: string[];
};
const lookalikeReady = (l: LookalikePick | null | undefined) => !!l && (!!l.industry || !!l.similar?.length);

export const PREMIUM_CRITERIA = new Set<CriterionKey>(["mau", "stores", "funding", "business", "category"]);
export const CRITERION_ADDON: Partial<Record<CriterionKey, string>> = { category: "category", business: "business_type", mau: "mau", stores: "store_count", funding: "funding_stage" };
export const FREE_CRITERIA: CriterionKey[] = ["size", "geography", "workforce", "revenue"];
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
  profileId: "", name: "", customerProfile: "", industries: [], locations: [], locationMode: "include", staffLocations: [], staffMinPct: STAFF_PCT_FLOOR, sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null,
  mauMin: null, mauMax: null, storesMin: null, storesMax: null, technologies: [], businessModel: "", fundingStages: [], titles: ["CEO", "CTO", "Head of Marketing", "VP of Sales"],
  criteria: ["size", "geography"], categories: [],
};

type ProfileLike = IcpProfileDto & { mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null };

export function draftFromProfile(p: ProfileLike): IcpDraft {
  const d: IcpDraft = {
    profileId: p.id, name: p.name, customerProfile: p.customerProfile || p.description || "", industries: p.industries, locations: p.locations, locationMode: locationMode(p.locationMode), staffLocations: p.staffLocations || [], staffMinPct: staffMinPct(p.staffMinPct),
    sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, mauMin: p.mauMin ?? null, mauMax: p.mauMax ?? null, storesMin: p.storesMin ?? null, storesMax: p.storesMax ?? null,
    technologies: p.technologies, businessModel: p.businessModel || "", fundingStages: p.fundingStages || [], titles: p.titles?.length ? p.titles : EMPTY_ICP.titles, criteria: [], categories: p.categories || [],
  };
  const on: CriterionKey[] = [];
  if (d.sizeMin != null || d.sizeMax != null) on.push("size");
  if (d.locations.length) on.push("geography");
  if (d.staffLocations.length) on.push("workforce");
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
    locationMode: on.has("geography") && d.locations.length ? locationMode(d.locationMode) : "include",
    staffLocations: on.has("workforce") ? d.staffLocations : [],
    staffMinPct: on.has("workforce") && d.staffLocations.length ? staffMinPct(d.staffMinPct) : STAFF_PCT_FLOOR,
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

function NumSelect({ value, onChange, steps, money, placeholder }: { value: number | null; onChange: (v: number | null) => void; steps: number[]; money?: boolean; placeholder: string }) {
  return (
    <Dropdown variant="custom" className="w-full h-9 pl-3 rounded-md text-[13.5px]" value={value == null ? "" : String(value)} onChange={(v) => onChange(v === "" ? null : Number(v))} ariaLabel={placeholder} placeholder={placeholder} searchable={false}
      options={[{ value: "", label: placeholder }, ...steps.map((n) => ({ value: String(n), label: fmtCompact(n, money) }))]} />
  );
}

// Minimum share of the company's staff that must be in the chosen workforce countries.
function StaffShare({ value, onChange, places, orHq, excluded }: { value: number; onChange: (v: number) => void; places: string[]; orHq: boolean; excluded: string[] }) {
  const v = staffMinPct(value);
  const where = places.length === 1 ? places[0] : places.length === 2 ? `${places[0]} or ${places[1]}` : "one of these countries";
  return (
    <div className="mt-3 max-w-[420px]">
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <label htmlFor="staff-min-pct" className="text-[12.5px] text-slate-600">Minimum share of staff</label>
        <span className="text-[13px] font-semibold text-slate-900 tabular-nums">{v}%</span>
      </div>
      <input id="staff-min-pct" type="range" min={STAFF_PCT_FLOOR} max={STAFF_PCT_MAX} step={5} value={v}
        onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#8B2E3A] cursor-pointer" />
      <div className="flex justify-between text-[11px] text-slate-400 mt-0.5"><span>{STAFF_PCT_FLOOR}%</span><span>50%</span><span>{STAFF_PCT_MAX}%</span></div>
      <p className="text-[11.5px] text-slate-500 mt-1.5">
        {orHq && !excluded.length
          ? <>Companies headquartered in {where}, plus companies with at least {v}% of their employees there. Set a Company Location to keep only companies headquartered there.</>
          : orHq ? <>Companies with at least {v}% of their employees in {where}, or headquartered there.</>
          : <>At least {v}% of the company&apos;s employees work in {where}. Companies without workforce data are matched on their HQ country.</>}
        {excluded.length > 0 && <> Companies headquartered in {excluded.join(", ")} are left out.</>}
      </p>
    </div>
  );
}

// Include / Exclude for Company Location.
function LocationModePick({ value, onChange }: { value: LocationMode; onChange: (v: LocationMode) => void }) {
  const opts: Array<{ v: LocationMode; label: string }> = [{ v: "include", label: "Include" }, { v: "exclude", label: "Exclude" }];
  return (
    <div role="radiogroup" aria-label="Include or exclude these locations" className="flex items-center gap-5 mb-2">
      {opts.map((o) => (
        <label key={o.v} className="inline-flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer select-none">
          <input type="radio" name="company-location-mode" value={o.v} checked={value === o.v} onChange={() => onChange(o.v)}
            className="w-4 h-4 accent-[#8B2E3A] cursor-pointer" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function RangeRow({ min, max, onMin, onMax, steps, money }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; steps: number[]; money?: boolean }) {
  return (
    <div className="flex items-center gap-2 max-w-[420px]">
      <div className="flex-1"><NumSelect value={min} onChange={onMin} steps={steps} money={money} placeholder="No minimum" /></div>
      <span className="text-slate-400 text-[13px]">to</span>
      <div className="flex-1"><NumSelect value={max} onChange={onMax} steps={steps} money={money} placeholder="No maximum" /></div>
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
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, READING_STEPS.length - 1)), 3500); return () => clearInterval(t); }, []);
  return (
    <div className="py-1.5" role="status" aria-live="polite">
      {label && <p className="text-[12.5px] font-medium text-slate-700 mb-1.5">{label}</p>}
      <ol className="space-y-1">
        {READING_STEPS.map((step, n) => (
          <li key={step} className={cx("flex items-center gap-2 text-[12.5px]", n < i ? "text-slate-400" : n === i ? "text-slate-800 font-medium" : "text-slate-300")}>
            <span className={cx("w-1.5 h-1.5 rounded-full", n < i ? "bg-emerald-500" : n === i ? "bg-[#8B2E3A] animate-pulse" : "bg-slate-200")} />
            {step}
          </li>
        ))}
      </ol>
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { website: "Read from its website", extension: "Read by the Harvin extension", database: "From the Harvin database" };

function MatchPill({ n }: { n: number }) {
  const tone = n >= 75 ? "bg-emerald-50 text-emerald-700 border-emerald-200" : n >= 55 ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-slate-50 text-slate-600 border-slate-200";
  return <span className={cx("shrink-0 text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded border", tone)}>{n}%</span>;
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

function LookalikeCard({ actor, value, onPick }: { actor: string; value: LookalikePick; onPick: (h: LookalikePick | null) => void }) {
  const who = value.name || value.domain;
  const [offerings, setOfferings] = useState<string[]>(value.offerings || []);
  const [buyers, setBuyers] = useState<string[]>(value.buyers || []);
  const [terms, setTerms] = useState<string[]>(value.terms || []);
  const [avoid, setAvoid] = useState<string[]>(value.avoid || []);
  const [removed, setRemoved] = useState<string[]>(value.removed || []);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const similar = (value.similar || []).filter((c) => !removed.includes(c.domain));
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
  return (
    <div className="rounded-md border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-slate-900 truncate">{who}{value.domain && <span className="font-normal text-slate-500"> · {value.domain}</span>}</p>
          {value.knownFor && <p className="text-[12.5px] text-slate-700 mt-0.5">{value.knownFor}</p>}
          {facts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {facts.map((f) => <span key={f} className="text-[11.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{f}</span>)}
            </div>
          )}
          {value.source && SOURCE_LABEL[value.source] && <p className="text-[11.5px] text-slate-400 mt-1.5">{SOURCE_LABEL[value.source]}</p>}
          <p className="text-[11.5px] text-slate-500 mt-1.5">Preview is free. The list uses {CREDIT_RATES.lookalikeBlock} credits per {CREDIT_RATES.companiesPerLookalikeBlock.toLocaleString("en-US")} look-alike companies it finds.</p>
          {!lookalikeReady(value) && <p className="text-[12.5px] text-rose-600 mt-1">Harvin couldn&apos;t find companies like {who}. Edit what it sells below, pick another company, or choose industries instead.</p>}
        </div>
        <button type="button" onClick={() => onPick(null)} aria-label="Change company" title="Change company" className="shrink-0 grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800"><X size={14} /></button>
      </div>
      <div className="border-t border-slate-100 px-3 py-2.5">
        <button type="button" onClick={() => setEditing((e) => !e)} className="text-[12.5px] font-medium text-[#8B2E3A] hover:underline" aria-expanded={editing}>
          {editing ? "Hide what Harvin matches on" : "Edit what Harvin matches on"}
        </button>
        {!editing && offerings.length > 0 && <p className="text-[12px] text-slate-500 mt-1 truncate">Matching on: {offerings.slice(0, 5).join(", ")}{buyers.length ? ` · for ${buyers.slice(0, 2).join(", ")}` : ""}</p>}
        {editing && (
          <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-3 mt-2">
            <ChipGroup label="What it sells" hint="products and services" value={offerings} onChange={setOfferings} placeholder="Add a product or service" />
            <ChipGroup label="Sells to" hint="kinds of customers" value={buyers} onChange={setBuyers} placeholder="Add a customer type" />
            <ChipGroup label="Search terms" hint="words its competitors use" value={terms} onChange={setTerms} placeholder="Add a search term" />
            <ChipGroup label="Not a match" hint="look similar but aren't" value={avoid} onChange={setAvoid} placeholder="e.g. staffing agency" />
          </div>
        )}
        {(dirty || busy) && (
          <div className="flex items-center gap-2 mt-2.5">
            <button type="button" onClick={refresh} disabled={busy} className="h-8 px-3 rounded-md bg-[#8B2E3A] text-white text-[12.5px] font-medium disabled:opacity-60">{busy ? "Updating matches…" : "Update matches"}</button>
            {!busy && <button type="button" onClick={() => { setOfferings(value.offerings || []); setBuyers(value.buyers || []); setTerms(value.terms || []); setAvoid(value.avoid || []); setRemoved(value.removed || []); }} className="h-8 px-2 text-[12.5px] text-slate-500 hover:text-slate-800">Undo changes</button>}
          </div>
        )}
        {err && <p className="text-[12.5px] text-rose-600 mt-1.5">{err}</p>}
      </div>
      {busy ? <div className="border-t border-slate-100 px-3 py-2.5"><ReadingSteps /></div> : similar.length > 0 && (
        <div className="border-t border-slate-100 px-3 py-2.5">
          <p className="text-[12px] font-medium text-slate-600">Companies like {who}{value.similarTotal && value.similarTotal > similar.length ? <span className="font-normal text-slate-400"> · about {value.similarTotal.toLocaleString("en-US")} found</span> : null}</p>
          <ul className="mt-1.5 divide-y divide-slate-100">
            {similar.slice(0, 12).map((c) => (
              <li key={c.domain} className="group flex items-start gap-2.5 py-1.5 min-w-0">
                {typeof c.match === "number" && <MatchPill n={c.match} />}
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] truncate" title={[c.name, c.domain, c.industry, c.country, fmtEmployees(c.employees)].filter(Boolean).join(" · ")}>
                    <span className="text-slate-900 font-medium">{c.name || c.domain}</span>
                    <span className="text-slate-400"> · {[c.domain, c.country, fmtEmployees(c.employees)].filter(Boolean).join(" · ")}</span>
                  </p>
                  {c.reason && <p className="text-[12px] text-slate-500 truncate" title={c.reason}>{c.reason}</p>}
                </div>
                <button type="button" onClick={() => reject(c.domain)} title="Not like this" aria-label={`${c.name || c.domain} is not like ${who}`}
                  className="shrink-0 grid place-items-center w-7 h-7 rounded-md text-slate-300 hover:bg-rose-50 hover:text-rose-600 opacity-60 group-hover:opacity-100"><ThumbsDown size={13} /></button>
              </li>
            ))}
          </ul>
          {removed.length > 0 && <p className="text-[12px] text-slate-500 mt-1.5">{removed.length} marked as not alike. Click Update matches so Harvin skips companies like {removed.length === 1 ? "it" : "them"}.</p>}
          <p className="text-[12px] text-slate-500 mt-2">Harvin builds the list from companies like these, checks each one against {who} and ranks them by match.</p>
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
    seeded.current = seedDomain;
    const t = setTimeout(() => { void pick({ name: "", domain: seedDomain, industry: "", country: "", employees: null }); }, 0);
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

export default function IcpForm({ value, onChange, errors, profiles, onPickProfile, options, variant = "full", noCredits = false, actor = "", lookalikeSeed = "" }: {
  value: IcpDraft; onChange: (v: IcpDraft) => void; errors: Record<string, string>;
  profiles?: Array<{ id: string; name: string }>; onPickProfile?: (id: string) => void;
  options?: { industries?: string[]; locations?: string[]; tech?: string[] }; variant?: "full" | "targeting";
  // Harvest Search (superadmin test page): same form, without credit prices or "charged per account" text.
  noCredits?: boolean;
  actor?: string;
  lookalikeSeed?: string;
}) {
  const set = <K extends keyof IcpDraft>(k: K, v: IcpDraft[K]) => onChange({ ...value, [k]: v });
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
        {key === "size" && <RangeRow min={value.sizeMin} max={value.sizeMax} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={SIZE_STEPS} />}
        {key === "revenue" && <RangeRow min={value.revenueMin} max={value.revenueMax} onMin={(v) => set("revenueMin", v)} onMax={(v) => set("revenueMax", v)} steps={REVENUE_STEPS} money />}
        {key === "mau" && <RangeRow min={value.mauMin} max={value.mauMax} onMin={(v) => set("mauMin", v)} onMax={(v) => set("mauMax", v)} steps={MAU_STEPS} />}
        {key === "geography" && <div className="max-w-[420px]"><LocationModePick value={value.locationMode} onChange={(v) => set("locationMode", v)} /><TagInput value={value.locations} onChange={(v) => set("locations", anyAware(value.locations, v))} options={merge(options?.locations, ["Any", ...LOCATIONS, ...COUNTRIES.map((x) => x.name), ...PLACES])} resolve={resolveLocation} placeholder={value.locationMode === "exclude" ? "Add countries, states or cities to leave out" : "Add countries, states or cities"} addLabel="Add location" />
          {value.locationMode === "exclude" && value.locations.filter((x) => !isAny(x)).length > 0 && (
            <p className="text-[11.5px] text-slate-500 mt-1.5">Only companies headquartered outside {value.locations.filter((x) => !isAny(x)).join(", ")}.</p>
          )}</div>}
        {key === "workforce" && <div className="max-w-[420px]"><TagInput value={value.staffLocations} onChange={(v) => set("staffLocations", anyAware(value.staffLocations, v))} options={merge(options?.locations, ["Any", ...LOCATIONS, ...COUNTRIES.map((x) => x.name)])} placeholder="Add countries where their team works" addLabel="Add workforce location" /></div>}
        {key === "workforce" && value.staffLocations.filter((x) => !isAny(x)).length > 0 && (
          <StaffShare value={value.staffMinPct} onChange={(v) => set("staffMinPct", v)} places={value.staffLocations.filter((x) => !isAny(x))}
            orHq={!on("geography") || value.locationMode === "exclude" || value.locations.filter((x) => !isAny(x)).length === 0}
            excluded={on("geography") && value.locationMode === "exclude" ? value.locations.filter((x) => !isAny(x)) : []} />
        )}
        {key === "technologies" && <TagInput value={value.technologies} onChange={(v) => set("technologies", v)} options={merge(options?.tech, [...TECH, ...KNOWN_TECHNOLOGIES])} placeholder="Add technologies" addLabel="Add technology" />}
        {key === "stores" && <RangeRow min={value.storesMin} max={value.storesMax} onMin={(v) => set("storesMin", v)} onMax={(v) => set("storesMax", v)} steps={STORE_STEPS} />}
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

      <Section title="Targeting criteria" sub={targeting ? "The companies Harvin should find. Leave a filter empty to skip it." : "Add the filters that matter and remove any you don't need."}
        heading={targeting ? (
          <label className="block max-w-[560px]">
            <span className="block text-[12px] font-medium text-[#8B2E3A] mb-1">List name</span>
            <input autoFocus value={value.name} onChange={(e) => set("name", e.target.value)} aria-label="Target Profile name" placeholder="Name this Target Profile, e.g. D2C brands in India" maxLength={120}
              className="w-full h-10 px-3 rounded-md bg-white text-[16px] font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal border-2 border-[#8B2E3A]/60 ring-4 ring-[#8B2E3A]/10 focus:border-[#8B2E3A] focus:ring-[#8B2E3A]/20 focus:outline-none" />
          </label>
        ) : undefined}
        action={<div className="flex flex-wrap items-center gap-2"><AddCriterion available={criteria.filter((c) => !on(c.key))} onAdd={(k) => onChange({ ...value, criteria: [...value.criteria, k] })} {...(targeting ? { label: noCredits ? "Add criterion" : "Add premium criterion" } : {})} /></div>}>
        {targeting && (
          <div className={cx("pb-3", !actor && "grid grid-cols-1 @min-[760px]:grid-cols-[180px_minmax(0,1fr)_auto] gap-x-5 gap-y-1.5")}>
            {!actor && <p className="text-[13px] font-medium text-slate-800 pt-2">Industries<span className="text-rose-500 ml-0.5">*</span></p>}
            <div className="min-w-0">
              {actor ? (() => {
                const usingLookalike = !!value.lookalike;
                const fromLookalike = !!value.lookalike?.profile && value.customerProfile === value.lookalike.profile;
                const pane = (on: boolean) => cx("min-w-0 rounded-lg border p-3.5 transition-colors", on ? "border-[#8B2E3A]/50 bg-[#8B2E3A]/[0.04]" : "border-slate-200 bg-white");
                const heading = (title: string, sub: string, on: boolean) => (
                  <div className="mb-2.5">
                    <p className={cx("text-[12.5px] font-semibold", on ? "text-[#8B2E3A]" : "text-slate-800")}>{title}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5">{sub}</p>
                  </div>
                );
                return (
                  <div className="grid grid-cols-1 @min-[900px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-stretch">
                    <div className={pane(!usingLookalike && value.industries.length > 0)}>
                      {heading("Choose industries", "Pick one or more industries to search.", !usingLookalike && value.industries.length > 0)}
                      <TagInput value={usingLookalike ? [] : value.industries}
                        onChange={(v) => onChange({ ...value, industries: anyAware(usingLookalike ? [] : value.industries, v), lookalike: null, ...(fromLookalike ? { customerProfile: "" } : {}) })}
                        options={merge(options?.industries, ["Any", ...INDUSTRY_OPTIONS])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
                    </div>
                    <div className="flex @min-[900px]:flex-col items-center justify-center gap-2 text-slate-400" aria-hidden>
                      <span className="flex-1 h-px @min-[900px]:h-auto @min-[900px]:w-px bg-slate-200" />
                      <span className="grid place-items-center w-8 h-8 rounded-full border border-slate-200 bg-white text-[11px] font-semibold tracking-wide text-slate-500">OR</span>
                      <span className="flex-1 h-px @min-[900px]:h-auto @min-[900px]:w-px bg-slate-200" />
                    </div>
                    <div className={pane(usingLookalike)}>
                      {heading("Lookalike company", `Find companies like one you already know. ${CREDIT_RATES.lookalikeBlock} credits per ${CREDIT_RATES.companiesPerLookalikeBlock.toLocaleString("en-US")} companies found; preview is free.`, usingLookalike)}
                      <LookalikeInput actor={actor} value={value.lookalike || null} invalid={!!errors.industries} seedDomain={lookalikeSeed}
                        onPick={(h) => onChange(h ? { ...value, lookalike: h, industries: h.industry ? [h.industry] : [], customerProfile: h.profile || value.customerProfile } : { ...value, lookalike: null, industries: [], ...(fromLookalike ? { customerProfile: "" } : {}) })} />
                    </div>
                  </div>
                );
              })() : <TagInput value={value.industries} onChange={(v) => set("industries", anyAware(value.industries, v))} options={merge(options?.industries, ["Any", ...INDUSTRY_OPTIONS])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />}
              {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{actor ? (value.lookalike ? "Pick a company Harvin can find lookalikes for." : "Choose an industry or a lookalike company.") : errors.industries}</p>}
            </div>
            {!actor && <span />}
          </div>
        )}
        {fixed.length > 0 && (
          <div className="border-t border-slate-100 pt-3 pb-1">
            {fixed.map((c) => <CriterionRow key={c.key} label={c.label} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>)}
          </div>
        )}
        {targeting && <div className="pt-4 border-t border-slate-200"><p className="text-[13px] font-semibold text-slate-900">{noCredits ? "More criteria" : "Premium criteria"}</p>{!noCredits && <p className="text-[12px] text-slate-500 mt-0.5">Charged per account where Harvin finds a value.</p>}</div>}
        {ordered.length === 0 ? (
          <p className={cx("text-[12.5px] text-slate-400", targeting && "pt-2")}>{targeting ? (noCredits ? "None added. Use Add criterion for category, MAU, store count or funding stage." : "None added. Use Add premium criterion for MAU, store count, funding stage or category.") : "No extra criteria. Accounts are matched on industry and your description only."}</p>
        ) : (
          <div className={cx(targeting && "pt-3")}>
            {ordered.map((c) => (
              <CriterionRow key={c.key} label={c.label} premium={!noCredits && PREMIUM_CRITERIA.has(c.key)} price={priceLabel(c.key)} onRemove={() => remove(c.key)} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>
            ))}
          </div>
        )}
      </Section>

    </div>
  );
}
