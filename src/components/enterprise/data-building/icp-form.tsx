"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, GripVertical, Plus, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { BUSINESS_MODELS, MAU_STEPS, REVENUE_STEPS, SIZE_STEPS, businessModels, fmtCompact, isAny, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { STANDARD_INDUSTRIES } from "@/lib/enterprise/industries";
import { COUNTRIES } from "@/lib/enterprise/countries";
import { KNOWN_TECHNOLOGIES } from "@/lib/techscan/tech-icons";

const STORE_STEPS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000];

export function anyAware(prev: string[], next: string[]): string[] {
  const added = next.find((x) => !prev.includes(x));
  if (added && isAny(added)) return ["Any"];
  return next.length > 1 ? next.filter((x) => !isAny(x)) : next;
}
import { TITLE_SUGGESTIONS, premiumPrice } from "@/lib/enterprise/build-fields";
import { ALL_KNOWN_TITLES } from "@/lib/enterprise/sdr-watchlist-icp";

export type CriterionKey = "size" | "geography" | "revenue" | "mau" | "technologies" | "stores" | "funding" | "business" | "category";

export type IcpDraft = {
  profileId: string; name: string; customerProfile: string; industries: string[]; locations: string[];
  sizeMin: number | null; sizeMax: number | null; revenueMin: number | null; revenueMax: number | null; mauMin: number | null; mauMax: number | null;
  storesMin: number | null; storesMax: number | null;
  technologies: string[]; businessModel: string; fundingStages: string[]; titles: string[]; criteria: CriterionKey[]; categories: string[];
};

export const PREMIUM_CRITERIA = new Set<CriterionKey>(["mau", "stores", "funding", "business", "category"]);
export const CRITERION_ADDON: Partial<Record<CriterionKey, string>> = { category: "category", business: "business_type", mau: "mau", stores: "store_count", funding: "funding_stage" };
export const FREE_CRITERIA: CriterionKey[] = ["size", "geography", "revenue", "technologies"];
export const withFreeCriteria = (d: IcpDraft): IcpDraft => ({ ...d, criteria: Array.from(new Set([...FREE_CRITERIA, ...d.criteria.filter((k) => PREMIUM_CRITERIA.has(k))])) });
const priceLabel = (k: CriterionKey) => { const n = premiumPrice(CRITERION_ADDON[k] || ""); return `${n} credit${n === 1 ? "" : "s"} / account`; };

function PremiumBadge() {
  return <span className="inline-flex items-center h-[18px] px-1.5 rounded border border-[#F0C9B5] bg-[#FBEEE7] text-[10px] font-bold tracking-wide text-[#C94C1E] whitespace-nowrap">PREMIUM</span>;
}

export const CRITERIA: Array<{ key: CriterionKey; label: string; hint: string }> = [
  { key: "size", label: "Company size", hint: "Number of employees" },
  { key: "geography", label: "Geography", hint: "Countries or regions" },
  { key: "revenue", label: "Annual revenue", hint: "Revenue range" },
  { key: "mau", label: "Monthly active users (MAU)", hint: "Product usage range" },
  { key: "technologies", label: "Technologies", hint: "Tools they use" },
  { key: "stores", label: "Store count", hint: "Number of offline stores" },
  { key: "funding", label: "Funding stage", hint: "Seed, Series A, …" },
  { key: "business", label: "Business model", hint: "B2B, B2C, B2B2C" },
  { key: "category", label: "Category", hint: "e.g. Skincare brand, Quick commerce" },
];

export const EMPTY_ICP: IcpDraft = {
  profileId: "", name: "", customerProfile: "", industries: [], locations: [], sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null,
  mauMin: null, mauMax: null, storesMin: null, storesMax: null, technologies: [], businessModel: "B2B", fundingStages: [], titles: ["CEO", "CTO", "Head of Marketing", "VP of Sales"],
  criteria: ["size", "geography", "business"], categories: [],
};

type ProfileLike = IcpProfileDto & { mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null };

export function draftFromProfile(p: ProfileLike): IcpDraft {
  const d: IcpDraft = {
    profileId: p.id, name: p.name, customerProfile: p.customerProfile || p.description || "", industries: p.industries, locations: p.locations,
    sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, mauMin: p.mauMin ?? null, mauMax: p.mauMax ?? null, storesMin: p.storesMin ?? null, storesMax: p.storesMax ?? null,
    technologies: p.technologies, businessModel: p.businessModel || "", fundingStages: p.fundingStages || [], titles: p.titles?.length ? p.titles : EMPTY_ICP.titles, criteria: [], categories: p.categories || [],
  };
  const on: CriterionKey[] = [];
  if (d.sizeMin != null || d.sizeMax != null) on.push("size");
  if (d.locations.length) on.push("geography");
  if (d.revenueMin != null || d.revenueMax != null) on.push("revenue");
  if (d.mauMin != null || d.mauMax != null) on.push("mau");
  if (d.technologies.length) on.push("technologies");
  if (d.storesMin != null || d.storesMax != null) on.push("stores");
  if (d.fundingStages.length) on.push("funding");
  if (d.businessModel) on.push("business");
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
    revenueMin: on.has("revenue") ? d.revenueMin : null, revenueMax: on.has("revenue") ? d.revenueMax : null,
    mauMin: on.has("mau") ? d.mauMin : null, mauMax: on.has("mau") ? d.mauMax : null,
    technologies: on.has("technologies") ? d.technologies : [],
    storesMin: on.has("stores") ? d.storesMin : null, storesMax: on.has("stores") ? d.storesMax : null,
    fundingStages: on.has("funding") ? d.fundingStages : [],
    businessModel: on.has("business") ? d.businessModel : "",
    categories: on.has("category") ? d.categories : [],
  };
}

export function icpErrors(d: IcpDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = "Give this profile a name.";
  if (!d.customerProfile.trim()) e.customerProfile = "Describe the companies you want to win.";
  if (d.industries.length === 0) e.industries = "Add at least one industry.";
  const bad = (a: number | null, b: number | null) => a != null && b != null && a > b;
  if (d.criteria.includes("size") && bad(d.sizeMin, d.sizeMax)) e.size = "Minimum is larger than maximum.";
  if (d.criteria.includes("revenue") && bad(d.revenueMin, d.revenueMax)) e.revenue = "Minimum is larger than maximum.";
  if (d.criteria.includes("mau") && bad(d.mauMin, d.mauMax)) e.mau = "Minimum is larger than maximum.";
  if (d.criteria.includes("stores") && bad(d.storesMin, d.storesMax)) e.stores = "Minimum is larger than maximum.";
  return e;
}

const INDUSTRIES = ["FinTech", "Payments", "SaaS", "Financial Services", "E-commerce", "D2C", "Healthcare", "EdTech", "Logistics", "Manufacturing", "Retail", "Insurance", "Banking", "IT Services", "Telecom", "Media", "Martech", "Real Estate", "Travel", "Gaming", "Cybersecurity", "AI / ML", "Beauty", "Consumer Goods", "Automotive", "Energy"];
const LOCATIONS = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East"];
const TECH = ["AWS", "Google Cloud", "Azure", "Stripe", "Razorpay", "MongoDB", "PostgreSQL", "Salesforce", "HubSpot", "Shopify", "Snowflake", "Kubernetes", "Segment", "Zendesk"];
const CATEGORY_SUGGESTIONS = ["Skincare brand", "Beauty brand", "Fashion brand", "Food & beverage brand", "Quick commerce", "Marketplace", "Fintech app", "B2B SaaS", "Consumer electronics", "Home & furniture", "Health & wellness", "EdTech platform"];
const FUNDING = ["Bootstrapped", "Seed", "Series A", "Series B", "Series C", "Series D+", "Public"];

export function Label({ children, required, hint }: { children: ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-1.5">
      <p className="text-[13.5px] font-semibold text-slate-800">{children}{required && <span className="text-rose-500 ml-0.5">*</span>}</p>
      {hint && <p className="text-[12.5px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

export function Section({ title, sub, children, action, heading }: { title: string; sub?: string; children: ReactNode; action?: ReactNode; heading?: ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
      <header className="flex flex-wrap items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
        <div className="min-w-0 flex-1">{heading || <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>}{sub && <p className="text-[13px] text-slate-500 mt-0.5">{sub}</p>}</div>
        {action}
      </header>
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

const inputCls = "w-full h-11 px-3.5 rounded-lg border bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15";

function NumSelect({ value, onChange, steps, money, placeholder }: { value: number | null; onChange: (v: number | null) => void; steps: number[]; money?: boolean; placeholder: string }) {
  return (
    <span className="relative block">
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} aria-label={placeholder}
        className={cx(inputCls, "appearance-none pr-9 border-slate-300")}>
        <option value="">{placeholder}</option>
        {steps.map((n) => <option key={n} value={n}>{fmtCompact(n, money)}</option>)}
      </select>
      <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </span>
  );
}

function RangeRow({ min, max, onMin, onMax, steps, money }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; steps: number[]; money?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 max-w-[460px]">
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
        className={cx(inputCls, invalid ? "border-rose-300" : "border-slate-300")} />
      {open && options.length > 0 && (
        <ul id="title-options" role="listbox" className="absolute left-0 right-0 mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-lg py-1 max-h-72 overflow-auto">
          {options.map((t, i) => {
            const custom = t === typed && !list.includes(t);
            return (
              <li key={`${t}-${i}`} role="option" aria-selected={i === hi}>
                <button type="button" onMouseEnter={() => setHi(i)} onClick={() => pick(t)}
                  className={cx("w-full text-left px-3.5 py-2 text-[13.5px]", i === hi ? "bg-amber-50 text-slate-900" : "text-slate-700")}>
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
        <ol className="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden mb-3">
          {value.map((t, i) => (
            <li key={t} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag != null) move(drag, i); setDrag(null); }}
              className={cx("flex items-center gap-3 px-3 py-2.5 bg-white", drag === i && "opacity-50")}>
              <GripVertical size={16} className="text-slate-300 cursor-grab shrink-0" />
              <span className={cx("w-7 h-7 rounded-md grid place-items-center text-[12.5px] font-semibold shrink-0", i === 0 ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-600")}>{i + 1}</span>
              <span className="flex-1 min-w-0 text-[14px] text-slate-800 truncate">{t}</span>
              {i === 0 && <span className="hidden @min-[600px]:inline text-[11.5px] font-medium text-slate-500">Searched first</span>}
              <div className="flex items-center gap-0.5">
                <button type="button" aria-label={`Move ${t} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={15} /></button>
                <button type="button" aria-label={`Move ${t} down`} disabled={i === value.length - 1} onClick={() => move(i, i + 1)} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={15} /></button>
                <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="p-1.5 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"><X size={15} /></button>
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
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
        <Plus size={15} />{label}
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 z-30 w-72 bg-white border border-slate-200 rounded-lg shadow-lg py-1">
          {available.map((c) => (
            <button key={c.key} type="button" onClick={() => { onAdd(c.key); setOpen(false); }} className="w-full text-left px-3.5 py-2 hover:bg-slate-50">
              <span className="flex items-center gap-2"><span className="text-[13.5px] font-medium text-slate-800">{c.label}</span>{PREMIUM_CRITERIA.has(c.key) && <PremiumBadge />}</span>
              <span className="flex items-center justify-between gap-2 text-[12px] text-slate-500"><span>{c.hint}</span>{PREMIUM_CRITERIA.has(c.key) && <span className="font-semibold text-[#C94C1E] whitespace-nowrap">{priceLabel(c.key)}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CriterionRow({ label, onRemove, children, error, premium, price }: { label: string; onRemove?: () => void; children: ReactNode; error?: string; premium?: boolean; price?: string }) {
  return (
    <div className="grid grid-cols-1 @min-[760px]:grid-cols-[200px_minmax(0,1fr)_auto] gap-x-5 gap-y-2 py-4 border-t border-slate-100 first:border-t-0 first:pt-0">
      <p className="text-[13.5px] font-semibold text-slate-800 pt-2.5">{label}{premium && <span className="block mt-1"><PremiumBadge /> <span className="text-[11px] font-medium text-[#C94C1E]">{price || "1 credit / account"}</span></span>}</p>
      <div className="min-w-0">{children}{error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}</div>
      {onRemove ? (
        <button type="button" onClick={onRemove} className="self-start mt-1.5 inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Remove ${label}`}>
          <X size={14} />Remove
        </button>
      ) : <span />}
    </div>
  );
}

export function targetingErrors(d: IcpDraft): Record<string, string> {
  const e = icpErrors(d);
  delete e.name; delete e.customerProfile;
  return e;
}

export default function IcpForm({ value, onChange, errors, profiles, onPickProfile, options, variant = "full" }: {
  value: IcpDraft; onChange: (v: IcpDraft) => void; errors: Record<string, string>;
  profiles?: Array<{ id: string; name: string }>; onPickProfile?: (id: string) => void;
  options?: { industries?: string[]; locations?: string[]; tech?: string[] }; variant?: "full" | "targeting";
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
        {key === "geography" && <TagInput value={value.locations} onChange={(v) => set("locations", anyAware(value.locations, v))} options={merge(options?.locations, ["Any", ...LOCATIONS, ...COUNTRIES.map((x) => x.name)])} placeholder="Add countries or regions" addLabel="Add location" />}
        {key === "technologies" && <TagInput value={value.technologies} onChange={(v) => set("technologies", v)} options={merge(options?.tech, [...TECH, ...KNOWN_TECHNOLOGIES])} placeholder="Add technologies" addLabel="Add technology" />}
        {key === "stores" && <RangeRow min={value.storesMin} max={value.storesMax} onMin={(v) => set("storesMin", v)} onMax={(v) => set("storesMax", v)} steps={STORE_STEPS} />}
        {key === "category" && <TagInput value={value.categories} onChange={(v) => set("categories", v)} options={CATEGORY_SUGGESTIONS} placeholder="Add categories" addLabel="Add category" />}
        {key === "funding" && <TagInput value={value.fundingStages} onChange={(v) => set("fundingStages", v)} options={FUNDING} placeholder="Add funding stages" addLabel="Add stage" />}
        {key === "business" && (
          <div className="flex flex-wrap gap-2 pt-1">
            {BUSINESS_MODELS.map((m) => {
              const sel = businessModels(value.businessModel);
              const onM = sel.includes(m);
              return (
                <button key={m} type="button" aria-pressed={onM} onClick={() => set("businessModel", (onM ? sel.filter((x) => x !== m) : [...sel, m]).join(","))}
                  className={cx("h-9 px-4 rounded-lg border text-[13.5px] font-medium inline-flex items-center gap-1.5", onM ? "border-[#C94C1E] bg-[#C94C1E] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}>{onM && <Check size={14} />}{m}</button>
              );
            })}
            <span className="self-center text-[12px] text-slate-500">Pick one or more.</span>
          </div>
        )}
      </>
    );
  };
  return (
    <div className="space-y-5">
      {!targeting && <Section title="Profile" sub="Name this Target Profile and describe who you want as customers."
        action={profiles && profiles.length > 0 && onPickProfile ? (
          <span className="relative">
            <select value={value.profileId} onChange={(e) => onPickProfile(e.target.value)} aria-label="Saved Target Profile"
              className="appearance-none h-9 pl-3 pr-9 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 focus:outline-none focus:border-[#C94C1E]">
              <option value="">Start from a saved profile…</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </span>
        ) : undefined}>
        <div className="grid grid-cols-1 gap-5">
          <div className="max-w-[560px]">
            <Label required>Profile name</Label>
            <input value={value.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. India FinTech – Mid Market" className={cx(inputCls, errors.name ? "border-rose-300" : "border-slate-300")} />
            {errors.name && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.name}</p>}
          </div>
          <div>
            <Label required hint="The companies you want as customers. This text guides how every company is scored.">Target customer description</Label>
            <textarea value={value.customerProfile} onChange={(e) => set("customerProfile", e.target.value)} rows={3}
              placeholder="Mid-market fintech companies in India with 200–2,000 employees that sell to SMBs"
              className={cx("w-full px-3.5 py-2.5 rounded-lg border bg-white text-[14px] resize-y focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15", errors.customerProfile ? "border-rose-300" : "border-slate-300")} />
            {errors.customerProfile && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.customerProfile}</p>}
          </div>
          <div>
            <Label required>Industries</Label>
            <TagInput value={value.industries} onChange={(v) => set("industries", anyAware(value.industries, v))} options={merge(options?.industries, ["Any", ...INDUSTRIES, ...STANDARD_INDUSTRIES])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
            {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
          </div>
        </div>
      </Section>}

      <Section title="Targeting criteria" sub={targeting ? "The companies Harvin should find. Leave a filter empty to skip it. Premium criteria cost credits per account where a value is found." : "Add only the filters that matter to you. Remove any you don't need."}
        heading={targeting ? (
          <input value={value.name} onChange={(e) => set("name", e.target.value)} aria-label="Target Profile name" placeholder="Name this Target Profile, e.g. D2C brands in India" maxLength={120}
            className="w-full max-w-[560px] h-10 -ml-1 px-1 rounded-md bg-transparent text-[18px] font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-medium border border-transparent hover:border-slate-200 focus:border-slate-300 focus:bg-white focus:outline-none" />
        ) : undefined}
        action={<div className="flex flex-wrap items-center gap-2"><AddCriterion available={criteria.filter((c) => !on(c.key))} onAdd={(k) => onChange({ ...value, criteria: [...value.criteria, k] })} {...(targeting ? { label: "Add premium criterion" } : {})} /></div>}>
        {targeting && (
          <div className="grid grid-cols-1 @min-[760px]:grid-cols-[200px_minmax(0,1fr)_auto] gap-x-5 gap-y-2 pb-4">
            <p className="text-[13.5px] font-semibold text-slate-800 pt-2.5">Industries<span className="text-rose-500 ml-0.5">*</span></p>
            <div className="min-w-0">
              <TagInput value={value.industries} onChange={(v) => set("industries", anyAware(value.industries, v))} options={merge(options?.industries, ["Any", ...INDUSTRIES, ...STANDARD_INDUSTRIES])} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
              {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
            </div>
            <span />
          </div>
        )}
        {fixed.length > 0 && (
          <div className="border-t border-slate-100 pt-4 pb-2">
            {fixed.map((c) => <CriterionRow key={c.key} label={c.label} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>)}
          </div>
        )}
        {targeting && <p className="pt-4 border-t border-slate-100 text-[12px] font-bold uppercase tracking-wider text-slate-500">Premium criteria</p>}
        {ordered.length === 0 ? (
          <p className={cx("text-[13.5px] text-slate-500", targeting && "pt-2")}>{targeting ? "No premium criteria. Add MAU, store count, funding stage, business model or category with Add premium criterion." : "No extra criteria. Accounts are matched on industry and your description only."}</p>
        ) : (
          <div className={cx(targeting && "pt-3")}>
            {ordered.map((c) => (
              <CriterionRow key={c.key} label={c.label} premium={PREMIUM_CRITERIA.has(c.key)} price={priceLabel(c.key)} onRemove={() => remove(c.key)} error={errorFor(c.key)}>{control(c.key)}</CriterionRow>
            ))}
          </div>
        )}
      </Section>

    </div>
  );
}
