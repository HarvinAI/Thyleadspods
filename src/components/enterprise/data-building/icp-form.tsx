"use client";

import { type ReactNode } from "react";
import { ChevronDown, Users } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { BUSINESS_MODELS, REVENUE_STEPS, SIZE_STEPS, fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { TITLE_SUGGESTIONS } from "@/lib/enterprise/build-fields";

export type IcpDraft = {
  profileId: string; name: string; customerProfile: string; industries: string[]; locations: string[];
  sizeMin: number | null; sizeMax: number | null; revenueMin: number | null; revenueMax: number | null;
  technologies: string[]; businessModel: string; fundingStages: string[]; titles: string[];
};

export const EMPTY_ICP: IcpDraft = {
  profileId: "", name: "", customerProfile: "", industries: [], locations: [], sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null,
  technologies: [], businessModel: "B2B", fundingStages: [], titles: ["CEO", "CTO", "Head of Marketing", "VP of Sales"],
};

export function draftFromProfile(p: IcpProfileDto & { titles?: string[]; customerProfile?: string; fundingStages?: string[] }): IcpDraft {
  return {
    profileId: p.id, name: p.name, customerProfile: p.customerProfile || p.description || "", industries: p.industries, locations: p.locations,
    sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, technologies: p.technologies,
    businessModel: p.businessModel || "", fundingStages: p.fundingStages || [], titles: p.titles?.length ? p.titles : EMPTY_ICP.titles,
  };
}

export function icpErrors(d: IcpDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.name.trim()) e.name = "Give this ICP a name.";
  if (!d.customerProfile.trim()) e.customerProfile = "Describe the companies you want to win.";
  if (d.industries.length === 0) e.industries = "Pick at least one industry.";
  if (d.titles.length === 0) e.titles = "Add at least one lead title.";
  if (d.sizeMin != null && d.sizeMax != null && d.sizeMin > d.sizeMax) e.size = "Minimum is larger than maximum.";
  if (d.revenueMin != null && d.revenueMax != null && d.revenueMin > d.revenueMax) e.revenue = "Minimum is larger than maximum.";
  return e;
}

const INDUSTRIES = ["FinTech", "Payments", "SaaS", "Financial Services", "E-commerce", "D2C", "Healthcare", "EdTech", "Logistics", "Manufacturing", "Retail", "Insurance", "Banking", "IT Services", "Telecom", "Media", "Real Estate", "Travel", "Gaming", "Cybersecurity", "AI / ML", "Beauty", "Consumer Goods", "Automotive", "Energy"];
const LOCATIONS = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East", "Worldwide"];
const TECH = ["AWS", "Google Cloud", "Azure", "Stripe", "Razorpay", "MongoDB", "PostgreSQL", "Salesforce", "HubSpot", "Shopify", "Snowflake", "Kubernetes", "Segment", "Zendesk"];
const FUNDING = ["Bootstrapped", "Seed", "Series A", "Series B", "Series C", "Series D+", "Public"];

export function Label({ children, required, hint }: { children: ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-2">
      <p className="text-[14px] font-semibold text-slate-700">{children}{required && <span className="text-rose-500 ml-1">*</span>}</p>
      {hint && <p className="text-[12.5px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

function NumSelect({ value, onChange, steps, money, placeholder }: { value: number | null; onChange: (v: number | null) => void; steps: number[]; money?: boolean; placeholder: string }) {
  return (
    <span className="relative block">
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} aria-label={placeholder}
        className="appearance-none w-full h-[52px] pl-4 pr-10 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10">
        <option value="">{placeholder}</option>
        {steps.map((n) => <option key={n} value={n}>{fmtCompact(n, money)}</option>)}
      </select>
      <ChevronDown size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </span>
  );
}

export function TitlesField({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const quick = TITLE_SUGGESTIONS.filter((t) => !value.includes(t)).slice(0, 10);
  return (
    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5">
      <div className="flex items-start gap-3 mb-3">
        <span className="w-10 h-10 rounded-xl bg-white border border-indigo-100 text-indigo-600 grid place-items-center shrink-0"><Users size={18} /></span>
        <div>
          <p className="text-[15px] font-bold text-slate-900">Lead titles to find<span className="text-rose-500 ml-1">*</span></p>
          <p className="text-[13px] text-slate-500">The decision-makers Harvin looks for at each target account. Up to 3 people per account are found.</p>
        </div>
      </div>
      <TagInput value={value} onChange={onChange} options={TITLE_SUGGESTIONS} placeholder="Type a job title and press Enter" invalid={!!error} addLabel="Add title" />
      {quick.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {quick.map((t) => <button key={t} type="button" onClick={() => onChange([...value, t])} className="h-8 px-3 rounded-full border border-indigo-200 bg-white text-[12.5px] font-semibold text-indigo-700 hover:bg-indigo-50">+ {t}</button>)}
        </div>
      )}
      {error && <p className="text-[12.5px] text-rose-600 mt-2">{error}</p>}
    </div>
  );
}

export default function IcpForm({ value, onChange, errors, profiles, onPickProfile, audience = "target", options }: {
  value: IcpDraft; onChange: (v: IcpDraft) => void; errors: Record<string, string>;
  profiles?: Array<{ id: string; name: string }>; onPickProfile?: (id: string) => void; audience?: "target" | "icp";
  options?: { industries?: string[]; locations?: string[]; tech?: string[] };
}) {
  const set = <K extends keyof IcpDraft>(k: K, v: IcpDraft[K]) => onChange({ ...value, [k]: v });
  const merge = (a: string[] = [], b: string[]) => Array.from(new Set([...a, ...b]));
  return (
    <div className="space-y-6">
      {profiles && profiles.length > 0 && onPickProfile && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
          <p className="text-[13.5px] text-slate-600 flex-1 min-w-[200px]">Reuse a saved ICP profile so you don&apos;t have to fill this in again.</p>
          <span className="relative">
            <select value={value.profileId} onChange={(e) => onPickProfile(e.target.value)} aria-label="Saved ICP profile"
              className="appearance-none h-10 pl-3 pr-9 rounded-lg border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 focus:outline-none focus:border-[#C94C1E]">
              <option value="">Start a new profile</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </span>
        </div>
      )}
      <div>
        <Label required>Profile name</Label>
        <input value={value.name} onChange={(e) => set("name", e.target.value)} placeholder="India FinTech (Mid Market)"
          className={cx("w-full h-[52px] px-4 rounded-xl border bg-white text-[14.5px] focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10", errors.name ? "border-rose-300" : "border-slate-200")} />
        {errors.name && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.name}</p>}
      </div>
      <div>
        <Label required hint={audience === "target" ? "These are the companies you want as customers, not your own company. Harvin uses this to score every account." : "Who you want as customers. Harvin uses this to score every account."}>
          Describe the companies you want to win
        </Label>
        <textarea value={value.customerProfile} onChange={(e) => set("customerProfile", e.target.value)} rows={3}
          placeholder="Mid-market fintech companies in India with 200–2,000 employees, selling to SMBs and running on AWS"
          className={cx("w-full px-4 py-3 rounded-xl border bg-white text-[14.5px] resize-y focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10", errors.customerProfile ? "border-rose-300" : "border-slate-200")} />
        {errors.customerProfile && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.customerProfile}</p>}
      </div>
      <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-6">
        <div>
          <Label required>Target industries</Label>
          <TagInput value={value.industries} onChange={(v) => set("industries", v)} options={merge(options?.industries, INDUSTRIES)} placeholder="Choose or type industries" invalid={!!errors.industries} addLabel="Add industry" />
          {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
        </div>
        <div>
          <Label hint="Leave empty to search worldwide.">Target geography</Label>
          <TagInput value={value.locations} onChange={(v) => set("locations", v)} options={merge(options?.locations, LOCATIONS)} placeholder="Countries or regions" addLabel="Add location" />
        </div>
        <div>
          <Label>Company size (employees)</Label>
          <div className="flex items-center gap-3">
            <div className="flex-1"><NumSelect value={value.sizeMin} onChange={(v) => set("sizeMin", v)} steps={SIZE_STEPS} placeholder="Any" /></div>
            <span className="text-slate-400">–</span>
            <div className="flex-1"><NumSelect value={value.sizeMax} onChange={(v) => set("sizeMax", v)} steps={SIZE_STEPS} placeholder="Any" /></div>
          </div>
          {errors.size && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.size}</p>}
        </div>
        <div>
          <Label>Annual revenue</Label>
          <div className="flex items-center gap-3">
            <div className="flex-1"><NumSelect value={value.revenueMin} onChange={(v) => set("revenueMin", v)} steps={REVENUE_STEPS} money placeholder="Any" /></div>
            <span className="text-slate-400">–</span>
            <div className="flex-1"><NumSelect value={value.revenueMax} onChange={(v) => set("revenueMax", v)} steps={REVENUE_STEPS} money placeholder="Any" /></div>
          </div>
          {errors.revenue && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.revenue}</p>}
        </div>
        <div>
          <Label>Technologies they use (optional)</Label>
          <TagInput value={value.technologies} onChange={(v) => set("technologies", v)} options={merge(options?.tech, TECH)} placeholder="+ Add technologies" addLabel="Add technology" />
        </div>
        <div>
          <Label>Funding stage (optional)</Label>
          <TagInput value={value.fundingStages} onChange={(v) => set("fundingStages", v)} options={FUNDING} placeholder="Any stage" addLabel="Add stage" />
        </div>
      </div>
      <div>
        <Label>Business model</Label>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          {BUSINESS_MODELS.map((m) => (
            <label key={m} className="inline-flex items-center gap-3 cursor-pointer text-[14.5px] text-slate-700">
              <input type="radio" name="bm" checked={value.businessModel === m} onChange={() => set("businessModel", m)} className="w-5 h-5 accent-[#C94C1E]" />{m}
            </label>
          ))}
        </div>
      </div>
      <TitlesField value={value.titles} onChange={(v) => set("titles", v)} error={errors.titles} />
    </div>
  );
}
