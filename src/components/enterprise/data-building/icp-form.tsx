"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, Plus, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { BUSINESS_MODELS, MAU_STEPS, REVENUE_STEPS, SIZE_STEPS, fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { TITLE_SUGGESTIONS } from "@/lib/enterprise/build-fields";

export type CriterionKey = "size" | "geography" | "revenue" | "mau" | "technologies" | "funding" | "business";

export type IcpDraft = {
  profileId: string; name: string; customerProfile: string; industries: string[]; locations: string[];
  sizeMin: number | null; sizeMax: number | null; revenueMin: number | null; revenueMax: number | null; mauMin: number | null; mauMax: number | null;
  technologies: string[]; businessModel: string; fundingStages: string[]; titles: string[]; criteria: CriterionKey[];
};

export const CRITERIA: Array<{ key: CriterionKey; label: string; hint: string }> = [
  { key: "size", label: "Company size", hint: "Number of employees" },
  { key: "geography", label: "Geography", hint: "Countries or regions" },
  { key: "revenue", label: "Annual revenue", hint: "Revenue range" },
  { key: "mau", label: "Monthly active users (MAU)", hint: "Product usage range" },
  { key: "technologies", label: "Technologies", hint: "Tools they use" },
  { key: "funding", label: "Funding stage", hint: "Seed, Series A, …" },
  { key: "business", label: "Business model", hint: "B2B, B2C, B2B2C" },
];

export const EMPTY_ICP: IcpDraft = {
  profileId: "", name: "", customerProfile: "", industries: [], locations: [], sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null,
  mauMin: null, mauMax: null, technologies: [], businessModel: "B2B", fundingStages: [], titles: ["CEO", "CTO", "Head of Marketing", "VP of Sales"],
  criteria: ["size", "geography", "business"],
};

type ProfileLike = IcpProfileDto & { mauMin?: number | null; mauMax?: number | null };

export function draftFromProfile(p: ProfileLike): IcpDraft {
  const d: IcpDraft = {
    profileId: p.id, name: p.name, customerProfile: p.customerProfile || p.description || "", industries: p.industries, locations: p.locations,
    sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, mauMin: p.mauMin ?? null, mauMax: p.mauMax ?? null,
    technologies: p.technologies, businessModel: p.businessModel || "", fundingStages: p.fundingStages || [], titles: p.titles?.length ? p.titles : EMPTY_ICP.titles, criteria: [],
  };
  const on: CriterionKey[] = [];
  if (d.sizeMin != null || d.sizeMax != null) on.push("size");
  if (d.locations.length) on.push("geography");
  if (d.revenueMin != null || d.revenueMax != null) on.push("revenue");
  if (d.mauMin != null || d.mauMax != null) on.push("mau");
  if (d.technologies.length) on.push("technologies");
  if (d.fundingStages.length) on.push("funding");
  if (d.businessModel) on.push("business");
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
    fundingStages: on.has("funding") ? d.fundingStages : [],
    businessModel: on.has("business") ? d.businessModel : "",
  };
}

export function icpErrors(d: IcpDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = "Give this profile a name.";
  if (!d.customerProfile.trim()) e.customerProfile = "Describe the companies you want to win.";
  if (d.industries.length === 0) e.industries = "Add at least one industry.";
  if (d.titles.length === 0) e.titles = "Add at least one lead title.";
  const bad = (a: number | null, b: number | null) => a != null && b != null && a > b;
  if (d.criteria.includes("size") && bad(d.sizeMin, d.sizeMax)) e.size = "Minimum is larger than maximum.";
  if (d.criteria.includes("revenue") && bad(d.revenueMin, d.revenueMax)) e.revenue = "Minimum is larger than maximum.";
  if (d.criteria.includes("mau") && bad(d.mauMin, d.mauMax)) e.mau = "Minimum is larger than maximum.";
  return e;
}

const INDUSTRIES = ["FinTech", "Payments", "SaaS", "Financial Services", "E-commerce", "D2C", "Healthcare", "EdTech", "Logistics", "Manufacturing", "Retail", "Insurance", "Banking", "IT Services", "Telecom", "Media", "Martech", "Real Estate", "Travel", "Gaming", "Cybersecurity", "AI / ML", "Beauty", "Consumer Goods", "Automotive", "Energy"];
const LOCATIONS = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East"];
const TECH = ["AWS", "Google Cloud", "Azure", "Stripe", "Razorpay", "MongoDB", "PostgreSQL", "Salesforce", "HubSpot", "Shopify", "Snowflake", "Kubernetes", "Segment", "Zendesk"];
const FUNDING = ["Bootstrapped", "Seed", "Series A", "Series B", "Series C", "Series D+", "Public"];

export function Label({ children, required, hint }: { children: ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-1.5">
      <p className="text-[13.5px] font-semibold text-slate-800">{children}{required && <span className="text-rose-500 ml-0.5">*</span>}</p>
      {hint && <p className="text-[12.5px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

export function Section({ title, sub, children, action }: { title: string; sub?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-slate-200">
      <header className="flex flex-wrap items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
        <div className="min-w-0"><h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>{sub && <p className="text-[13px] text-slate-500 mt-0.5">{sub}</p>}</div>
        {action}
      </header>
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

const inputCls = "w-full h-11 px-3.5 rounded-lg border bg-white text-[14px] text-slate-800 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/5";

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

export function TitlesField({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const [draft, setDraft] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const add = (t: string) => {
    const s = t.replace(/[:;,]/g, " ").replace(/\s+/g, " ").trim();
    if (!s || value.some((v) => v.toLowerCase() === s.toLowerCase())) { setDraft(""); return; }
    onChange([...value, s]);
    setDraft("");
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    onChange(next);
  };
  const suggestions = TITLE_SUGGESTIONS.filter((t) => !value.some((v) => v.toLowerCase() === t.toLowerCase())).slice(0, 12);
  return (
    <div>
      {value.length > 0 && (
        <ol className="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {value.map((t, i) => (
            <li key={t} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag != null) move(drag, i); setDrag(null); }}
              className={cx("flex items-center gap-3 px-3 py-2.5 bg-white", drag === i && "opacity-50")}>
              <GripVertical size={16} className="text-slate-300 cursor-grab shrink-0" />
              <span className={cx("w-7 h-7 rounded-md grid place-items-center text-[12.5px] font-semibold shrink-0", i === 0 ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600")}>{i + 1}</span>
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
      <form onSubmit={(e) => { e.preventDefault(); add(draft); }} className="flex gap-2 mt-3 max-w-[560px]">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a job title, e.g. Director of Technology" list="title-suggestions"
          className={cx(inputCls, error ? "border-rose-300" : "border-slate-300")} />
        <datalist id="title-suggestions">{TITLE_SUGGESTIONS.map((t) => <option key={t} value={t} />)}</datalist>
        <button type="submit" className="h-11 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0">Add</button>
      </form>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {suggestions.map((t) => <button key={t} type="button" onClick={() => add(t)} className="h-7 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-[12.5px] text-slate-600 hover:bg-slate-100">+ {t}</button>)}
        </div>
      )}
      {error && <p className="text-[12.5px] text-rose-600 mt-2">{error}</p>}
    </div>
  );
}

function AddCriterion({ available, onAdd }: { available: typeof CRITERIA; onAdd: (k: CriterionKey) => void }) {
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
        <Plus size={15} />Add criterion
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 z-30 w-64 bg-white border border-slate-200 rounded-lg shadow-lg py-1">
          {available.map((c) => (
            <button key={c.key} type="button" onClick={() => { onAdd(c.key); setOpen(false); }} className="w-full text-left px-3.5 py-2 hover:bg-slate-50">
              <span className="block text-[13.5px] font-medium text-slate-800">{c.label}</span>
              <span className="block text-[12px] text-slate-500">{c.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CriterionRow({ label, onRemove, children, error }: { label: string; onRemove: () => void; children: ReactNode; error?: string }) {
  return (
    <div className="grid grid-cols-1 @min-[760px]:grid-cols-[200px_minmax(0,1fr)_auto] gap-x-5 gap-y-2 py-4 border-t border-slate-100 first:border-t-0 first:pt-0">
      <p className="text-[13.5px] font-semibold text-slate-800 pt-2.5">{label}</p>
      <div className="min-w-0">{children}{error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}</div>
      <button type="button" onClick={onRemove} className="self-start mt-1.5 inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Remove ${label}`}>
        <X size={14} />Remove
      </button>
    </div>
  );
}

export default function IcpForm({ value, onChange, errors, profiles, onPickProfile, options }: {
  value: IcpDraft; onChange: (v: IcpDraft) => void; errors: Record<string, string>;
  profiles?: Array<{ id: string; name: string }>; onPickProfile?: (id: string) => void;
  options?: { industries?: string[]; locations?: string[]; tech?: string[] };
}) {
  const set = <K extends keyof IcpDraft>(k: K, v: IcpDraft[K]) => onChange({ ...value, [k]: v });
  const merge = (a: string[] = [], b: string[]) => Array.from(new Set([...a, ...b]));
  const on = (k: CriterionKey) => value.criteria.includes(k);
  const remove = (k: CriterionKey) => onChange({ ...value, criteria: value.criteria.filter((x) => x !== k) });
  const ordered = CRITERIA.filter((c) => on(c.key));
  return (
    <div className="space-y-5">
      <Section title="Profile" sub="Name this ICP and describe who you want as customers."
        action={profiles && profiles.length > 0 && onPickProfile ? (
          <span className="relative">
            <select value={value.profileId} onChange={(e) => onPickProfile(e.target.value)} aria-label="Saved ICP profile"
              className="appearance-none h-9 pl-3 pr-9 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 focus:outline-none focus:border-slate-900">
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
            <Label required hint="The companies you want as customers. This text guides how every account is scored.">Target customer description</Label>
            <textarea value={value.customerProfile} onChange={(e) => set("customerProfile", e.target.value)} rows={3}
              placeholder="Mid-market fintech companies in India with 200–2,000 employees that sell to SMBs"
              className={cx("w-full px-3.5 py-2.5 rounded-lg border bg-white text-[14px] resize-y focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/5", errors.customerProfile ? "border-rose-300" : "border-slate-300")} />
            {errors.customerProfile && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.customerProfile}</p>}
          </div>
          <div>
            <Label required>Industries</Label>
            <TagInput value={value.industries} onChange={(v) => set("industries", v)} options={merge(options?.industries, INDUSTRIES)} placeholder="Add industries" invalid={!!errors.industries} addLabel="Add industry" />
            {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
          </div>
        </div>
      </Section>

      <Section title="Targeting criteria" sub="Add only the filters that matter to you. Remove any you don't need."
        action={<AddCriterion available={CRITERIA.filter((c) => !on(c.key))} onAdd={(k) => onChange({ ...value, criteria: [...value.criteria, k] })} />}>
        {ordered.length === 0 ? (
          <p className="text-[13.5px] text-slate-500">No extra criteria. Accounts are matched on industry and your description only.</p>
        ) : (
          <div>
            {ordered.map((c) => (
              <CriterionRow key={c.key} label={c.label} onRemove={() => remove(c.key)} error={c.key === "size" ? errors.size : c.key === "revenue" ? errors.revenue : c.key === "mau" ? errors.mau : undefined}>
                {c.key === "size" && <RangeRow min={value.sizeMin} max={value.sizeMax} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={SIZE_STEPS} />}
                {c.key === "revenue" && <RangeRow min={value.revenueMin} max={value.revenueMax} onMin={(v) => set("revenueMin", v)} onMax={(v) => set("revenueMax", v)} steps={REVENUE_STEPS} money />}
                {c.key === "mau" && <RangeRow min={value.mauMin} max={value.mauMax} onMin={(v) => set("mauMin", v)} onMax={(v) => set("mauMax", v)} steps={MAU_STEPS} />}
                {c.key === "geography" && <TagInput value={value.locations} onChange={(v) => set("locations", v)} options={merge(options?.locations, LOCATIONS)} placeholder="Add countries or regions" addLabel="Add location" />}
                {c.key === "technologies" && <TagInput value={value.technologies} onChange={(v) => set("technologies", v)} options={merge(options?.tech, TECH)} placeholder="Add technologies" addLabel="Add technology" />}
                {c.key === "funding" && <TagInput value={value.fundingStages} onChange={(v) => set("fundingStages", v)} options={FUNDING} placeholder="Add funding stages" addLabel="Add stage" />}
                {c.key === "business" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {BUSINESS_MODELS.map((m) => (
                      <button key={m} type="button" onClick={() => set("businessModel", m)}
                        className={cx("h-9 px-4 rounded-lg border text-[13.5px] font-medium", value.businessModel === m ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}>{m}</button>
                    ))}
                  </div>
                )}
              </CriterionRow>
            ))}
          </div>
        )}
      </Section>

      <Section title="Lead titles" sub="Rank the roles to find at each account. Harvin searches in this order and stops once it has 3 people, so put the most important role first.">
        <TitlesField value={value.titles} onChange={(v) => set("titles", v)} error={errors.titles} />
      </Section>
    </div>
  );
}
