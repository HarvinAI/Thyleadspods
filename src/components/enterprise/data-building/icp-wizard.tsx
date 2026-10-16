"use client";

import { useId, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, ChevronDown, Clock, Cpu, Database, FileSpreadsheet, GripVertical, Banknote,
  MapPin, Plus, Sparkles, Trash2, Users, Wand2,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Btn, Checkbox, TagInput, dbPost, useDb, type Base } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import {
  ATTRIBUTE_LABEL, ATTRIBUTE_ORDER, BUSINESS_MODELS, CONDITIONS_FOR, CONDITION_LABEL, MAU_STEPS, MISSING_LABEL, REVENUE_STEPS, SIZE_STEPS,
  fmtCompact, isNumeric, newRule, rulesFromBasics,
  type BusinessModel, type IcpBasics, type IcpProfileDto, type IcpRule, type MissingBehaviour, type RuleAttribute,
} from "@/lib/enterprise/data-building-rules";

type Pattern = {
  count: number;
  traits: Array<{ icon: string; pct: number | null; text: string }>;
  industries: Array<{ label: string; pct: number; count: number }>;
  tech: Array<{ label: string; pct: number; count: number }>;
  countries: Array<{ label: string; pct: number; count: number }>;
};
type Insights = Base & {
  total: number; winning: Pattern; winningBasis: "engaged" | "all"; lost: Pattern;
  excluded: { count: number; items: Array<{ domain: string; name: string; reason: string }> };
  options: { industries: string[]; locations: string[]; tech: string[] };
};

const STEPS = ["Basic Details", "Data Insights", "Qualification Rules", "Review & Generate"];

const COMMON_INDUSTRIES = ["FinTech", "Payments", "SaaS", "Financial Services", "E-commerce", "Healthcare", "EdTech", "Logistics", "Manufacturing", "Retail", "Insurance", "Banking", "IT Services", "Telecom", "Media", "Real Estate", "Travel", "Gaming", "Cybersecurity", "AI / ML"];
const COMMON_LOCATIONS = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East"];
const COMMON_TECH = ["AWS", "Google Cloud", "Azure", "Stripe", "Razorpay", "MongoDB", "PostgreSQL", "Salesforce", "HubSpot", "Shopify", "Snowflake", "Kubernetes", "React", "Segment", "Zendesk"];

const EMPTY: IcpBasics = { name: "", description: "", industries: [], locations: [], sizeMin: null, sizeMax: null, revenueMin: null, revenueMax: null, technologies: [], businessModel: "B2B" };

const merge = (a: string[], b: string[]) => Array.from(new Set([...a, ...b].filter(Boolean)));

function NumSelect({ value, onChange, steps, money, placeholder }: { value: number | null; onChange: (v: number | null) => void; steps: number[]; money?: boolean; placeholder: string }) {
  return (
    <span className="relative block">
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className="appearance-none w-full h-[52px] pl-4 pr-10 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10">
        <option value="">{placeholder}</option>
        {steps.map((n) => <option key={n} value={n}>{fmtCompact(n, money)}</option>)}
      </select>
      <ChevronDown size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </span>
  );
}

function Label({ children, required }: { children: ReactNode; required?: boolean }) {
  return <p className="text-[14px] font-semibold text-slate-700 mb-2">{children}{required && <span className="text-rose-500 ml-1">*</span>}</p>;
}

function Stepper({ step, onStep, maxStep }: { step: number; onStep: (n: number) => void; maxStep: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-4 border-b border-slate-200 mb-6">
      {STEPS.map((label, i) => {
        const on = i === step;
        const done = i < step;
        const can = i <= maxStep;
        return (
          <div key={label} className="flex items-center gap-3">
            <button type="button" disabled={!can} onClick={() => onStep(i)} className="flex items-center gap-2.5 disabled:cursor-not-allowed group">
              <span className={cx("w-9 h-9 rounded-full grid place-items-center text-[14px] font-bold border-2 transition-colors",
                on ? "bg-[#C94C1E] border-[#C94C1E] text-white" : done ? "bg-white border-[#C94C1E] text-[#C94C1E]" : "bg-white border-slate-300 text-slate-500")}>
                {done ? <Check size={16} strokeWidth={3} /> : i + 1}
              </span>
              <span className={cx("relative text-[14px] font-semibold whitespace-nowrap", on ? "text-slate-900" : "text-slate-500 group-enabled:group-hover:text-slate-700")}>
                {label}
                {on && <span className="absolute left-0 right-0 -bottom-2 h-[3px] rounded bg-[#C94C1E]" />}
              </span>
            </button>
            {i < STEPS.length - 1 && <ArrowRight size={15} className="text-slate-300 hidden @min-[760px]:block" />}
          </div>
        );
      })}
    </div>
  );
}

const TRAIT_ICON: Record<string, React.ComponentType<{ size?: number }>> = { industry: Building2, size: Users, revenue: Banknote, location: MapPin, tech: Cpu, mau: Sparkles };

function Bars({ title, rows, tone }: { title: string; rows: Array<{ label: string; pct: number }>; tone: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
      <h4 className="text-[15px] font-bold text-slate-900 mb-3">{title}</h4>
      {rows.length === 0 ? <p className="text-[13px] text-slate-400">Not enough data yet.</p> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(80px,40%)_44px] items-center gap-3">
              <span className="text-[13.5px] text-slate-700 truncate">{r.label}</span>
              <span className="h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.max(3, r.pct)}%`, background: tone }} /></span>
              <span className="text-[13px] font-semibold text-slate-600 text-right tabular-nums">{r.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PatternView({ p, empty }: { p: Pattern; empty: string }) {
  if (p.count === 0) return <p className="rounded-2xl border border-dashed border-slate-300 px-5 py-10 text-center text-[13.5px] text-slate-500">{empty}</p>;
  return (
    <div className="grid grid-cols-1 @min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-5">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <h4 className="text-[15px] font-bold text-slate-900 mb-3">Common traits across {p.count.toLocaleString()} account{p.count === 1 ? "" : "s"}</h4>
        <ul className="space-y-2.5">
          {p.traits.map((t) => {
            const Icon = TRAIT_ICON[t.icon] || Sparkles;
            return (
              <li key={t.text} className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 grid place-items-center shrink-0"><Icon size={18} /></span>
                <span className="text-[14px] text-slate-600">{t.pct != null && <b className="text-slate-900 mr-1">{t.pct}%</b>}{t.text}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="space-y-5 min-w-0">
        <Bars title="Top Industries" rows={p.industries} tone="#4F46E5" />
        <Bars title="Top Technologies" rows={p.tech} tone="#4F46E5" />
      </div>
    </div>
  );
}

function RuleValue({ rule, onChange, options }: { rule: IcpRule; onChange: (r: IcpRule) => void; options: string[] }) {
  if (isNumeric(rule.attribute)) {
    const steps = rule.attribute === "revenue" ? REVENUE_STEPS : rule.attribute === "mau" ? MAU_STEPS : SIZE_STEPS;
    const money = rule.attribute === "revenue";
    const sel = (v: number | null, set: (n: number | null) => void, ph: string) => (
      <select value={v ?? ""} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))}
        className="h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-[13px] focus:outline-none focus:border-[#C94C1E] min-w-0 flex-1">
        <option value="">{ph}</option>
        {steps.map((n) => <option key={n} value={n}>{fmtCompact(n, money)}</option>)}
      </select>
    );
    if (rule.condition === "between") return <div className="flex items-center gap-1.5">{sel(rule.min, (n) => onChange({ ...rule, min: n }), "Min")}<span className="text-slate-400">–</span>{sel(rule.max, (n) => onChange({ ...rule, max: n }), "Max")}</div>;
    if (rule.condition === "gt") return sel(rule.min, (n) => onChange({ ...rule, min: n, max: null }), "Value");
    return sel(rule.max, (n) => onChange({ ...rule, max: n, min: null }), "Value");
  }
  if (rule.attribute === "business_model") {
    return (
      <div className="flex flex-wrap gap-1.5">
        {BUSINESS_MODELS.filter((b) => b !== "Both").map((b) => {
          const on = rule.values.includes(b);
          return <button key={b} type="button" onClick={() => onChange({ ...rule, values: on ? rule.values.filter((v) => v !== b) : [...rule.values, b] })}
            className={cx("h-8 px-2.5 rounded-lg text-[12.5px] font-semibold border", on ? "bg-indigo-50 text-indigo-700 border-indigo-200" : "bg-white text-slate-500 border-slate-200 hover:border-slate-300")}>{b}</button>;
        })}
      </div>
    );
  }
  return <MiniTags value={rule.values} onChange={(values) => onChange({ ...rule, values })} options={options} />;
}

function MiniTags({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: string[] }) {
  const [q, setQ] = useState("");
  const listId = useId();
  const add = () => { const t = q.trim(); if (t && !value.includes(t)) onChange([...value, t]); setQ(""); };
  return (
    <div className="flex flex-wrap items-center gap-1.5 min-h-10 px-2 py-1 rounded-lg border border-slate-200 bg-white focus-within:border-[#C94C1E]">
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 h-7 pl-2 pr-1 rounded-md bg-indigo-50 text-indigo-700 text-[12.5px] font-semibold">
          {v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="px-0.5 hover:text-indigo-900">×</button>
        </span>
      ))}
      <input list={listId} value={q} onChange={(e) => setQ(e.target.value)} onBlur={add}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1)); }}
        placeholder={value.length ? "" : "Type and press Enter"} className="flex-1 min-w-[80px] h-7 text-[12.5px] bg-transparent focus:outline-none" />
      <datalist id={listId}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </div>
  );
}

export default function IcpWizard({ ctx, editId, onExit }: { ctx: Ctx; editId: string; onExit: () => void }) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(editId ? 3 : 0);
  const [b, setB] = useState<IcpBasics>(EMPTY);
  const [rules, setRules] = useState<IcpRule[]>([]);
  const [rulesTouched, setRulesTouched] = useState(false);
  const [insightTab, setInsightTab] = useState<"winning" | "lost" | "excluded">("winning");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "save" | "generate">("");
  const [loadedId, setLoadedId] = useState("");
  const insights = useDb<Insights>(ctx.actor, { view: "insights" }, ctx.version);
  const existing = useDb<Base & { profile: IcpProfileDto }>(editId ? ctx.actor : "", { view: "profile", id: editId }, 0);

  const loadedProfile = existing.data?.profile;
  if (editId && loadedProfile && loadedId !== loadedProfile.id) {
    const p = loadedProfile;
    setLoadedId(p.id);
    setB({ name: p.name, description: p.description, industries: p.industries, locations: p.locations, sizeMin: p.sizeMin, sizeMax: p.sizeMax, revenueMin: p.revenueMin, revenueMax: p.revenueMax, technologies: p.technologies, businessModel: p.businessModel || "" });
    setRules(p.rules);
    setRulesTouched(true);
  }

  const opts = insights.data?.options;
  const industryOpts = merge(opts?.industries || [], COMMON_INDUSTRIES);
  const locationOpts = merge(opts?.locations || [], COMMON_LOCATIONS);
  const techOpts = merge(opts?.tech || [], COMMON_TECH);
  const set = <K extends keyof IcpBasics>(k: K, v: IcpBasics[K]) => setB((p) => ({ ...p, [k]: v }));

  function validateBasics(): boolean {
    const e: Record<string, string> = {};
    if (!b.name.trim()) e.name = "Give this profile a name.";
    if (b.industries.length === 0) e.industries = "Pick at least one industry.";
    if (b.locations.length === 0) e.locations = "Pick at least one location.";
    if (b.sizeMin != null && b.sizeMax != null && b.sizeMin > b.sizeMax) e.size = "Minimum is larger than maximum.";
    if (b.revenueMin != null && b.revenueMax != null && b.revenueMin > b.revenueMax) e.revenue = "Minimum is larger than maximum.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function goTo(n: number) {
    if (n > 0 && !validateBasics()) { setStep(0); return; }
    if (n >= 2 && !rulesTouched) setRules(rulesFromBasics(b));
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
  }

  function applyInsights() {
    const w = insights.data?.winning;
    if (!w) return;
    setB((p) => ({
      ...p,
      industries: merge(p.industries, w.industries.filter((x) => x.label !== "Others").slice(0, 2).map((x) => x.label)),
      locations: merge(p.locations, w.countries.filter((x) => x.label !== "Others").slice(0, 1).map((x) => x.label)),
      technologies: merge(p.technologies, w.tech.filter((x) => x.label !== "Others").slice(0, 3).map((x) => x.label)),
    }));
    ctx.say(true, "Added the top industries, location and technologies from your data to this profile.");
  }

  const updateRule = (r: IcpRule) => { setRulesTouched(true); setRules((list) => list.map((x) => (x.id === r.id ? r : x))); };
  const removeRules = (ids: string[]) => { setRulesTouched(true); setRules((list) => list.filter((x) => !ids.includes(x.id))); setChecked(new Set()); };
  const addRule = () => {
    const used = new Set(rules.map((r) => r.attribute));
    const next = ATTRIBUTE_ORDER.find((a) => !used.has(a)) || "industry";
    setRulesTouched(true);
    setRules((list) => [...list, newRule(next)]);
  };
  const [dragId, setDragId] = useState("");
  const onDrop = (overId: string) => {
    if (!dragId || dragId === overId) return;
    setRulesTouched(true);
    setRules((list) => {
      const from = list.findIndex((x) => x.id === dragId);
      const to = list.findIndex((x) => x.id === overId);
      if (from < 0 || to < 0) return list;
      const next = [...list];
      const [m] = next.splice(from, 1);
      next.splice(to, 0, m);
      return next;
    });
    setDragId("");
  };

  async function save(generate: boolean) {
    if (!validateBasics()) { setStep(0); return; }
    const usable = rules.filter((r) => (isNumeric(r.attribute) ? r.min != null || r.max != null : r.values.length > 0));
    if (usable.length === 0) { ctx.say(false, "Add at least one qualification rule with a value."); setStep(2); return; }
    setBusy(generate ? "generate" : "save");
    const r = await dbPost(ctx.actor, { action: "saveProfile", generate, profile: { ...b, id: editId || undefined, rules } });
    setBusy("");
    if (!r.ok) { ctx.say(false, String(r.json.error || "Could not save the profile.")); return; }
    const c = r.json.counts as { analysed: number; relevant: number; review: number } | null;
    ctx.say(true, c ? `${b.name}: ${c.analysed.toLocaleString()} accounts analysed, ${c.relevant.toLocaleString()} relevant, ${c.review.toLocaleString()} need review.` : `${b.name} saved.`);
    ctx.refresh();
    const id = String((r.json.profile as { id?: string })?.id || "");
    if (generate) ctx.go("candidates", { profile: id });
    else onExit();
  }

  const ins = insights.data;
  const totalAccounts = ins?.total ?? 0;
  const usableRules = rules.filter((r) => (isNumeric(r.attribute) ? r.min != null || r.max != null : r.values.length > 0)).length;
  const estimate = totalAccounts > 20000 ? "about a minute" : totalAccounts > 3000 ? "under 30 seconds" : "a few seconds";
  const sizeLabel = b.sizeMin != null || b.sizeMax != null ? `${b.sizeMin != null ? fmtCompact(b.sizeMin) : "Any"} – ${b.sizeMax != null ? fmtCompact(b.sizeMax) : "Any"} employees` : "Any";
  const revLabel = b.revenueMin != null || b.revenueMax != null ? `${b.revenueMin != null ? fmtCompact(b.revenueMin, true) : "Any"} – ${b.revenueMax != null ? fmtCompact(b.revenueMax, true) : "Any"}` : "Any";

  const footer = (back: ReactNode, next: ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">{back}{next}</div>
  );

  return (
    <div className="max-w-[1280px]">
      <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800 mb-2"><ArrowLeft size={15} />Data Building</button>
      <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight mb-5">{editId ? "Edit ICP Profile" : "Create ICP Profile"}</h1>
      <Stepper step={step} onStep={(n) => (n <= maxStep ? goTo(n) : undefined)} maxStep={maxStep} />

      {editId && existing.loading && !existing.data && <p className="text-[13.5px] text-slate-500">Loading profile…</p>}

      {step === 0 && (
        <div className="space-y-6">
          <div>
            <Label required>Profile Name</Label>
            <input value={b.name} onChange={(e) => set("name", e.target.value)} placeholder="India FinTech (Mid Market)"
              className={cx("w-full h-[52px] px-4 rounded-xl border bg-white text-[14.5px] focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10", errors.name ? "border-rose-300" : "border-slate-200")} />
            {errors.name && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.name}</p>}
          </div>
          <div>
            <Label>Description</Label>
            <textarea value={b.description} onChange={(e) => set("description", e.target.value)} rows={3} placeholder="Mid-market fintech companies in India with 200–2,000 employees and $10M+ revenue"
              className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-[14.5px] resize-y focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10" />
          </div>
          <div>
            <Label required>Industry</Label>
            <TagInput value={b.industries} onChange={(v) => set("industries", v)} options={industryOpts} placeholder="Choose or type industries" invalid={!!errors.industries} addLabel="Add industry" />
            {errors.industries && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.industries}</p>}
          </div>
          <div>
            <Label required>Location</Label>
            <TagInput value={b.locations} onChange={(v) => set("locations", v)} options={locationOpts} placeholder="Choose or type countries, regions or cities" invalid={!!errors.locations} addLabel="Add location" />
            {errors.locations && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.locations}</p>}
          </div>
          <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-6">
            <div>
              <Label>Company Size (Employees)</Label>
              <div className="flex items-center gap-3">
                <div className="flex-1"><NumSelect value={b.sizeMin} onChange={(v) => set("sizeMin", v)} steps={SIZE_STEPS} placeholder="Any" /></div>
                <span className="text-slate-400">–</span>
                <div className="flex-1"><NumSelect value={b.sizeMax} onChange={(v) => set("sizeMax", v)} steps={SIZE_STEPS} placeholder="Any" /></div>
              </div>
              {errors.size && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.size}</p>}
            </div>
            <div>
              <Label>Annual Revenue</Label>
              <div className="flex items-center gap-3">
                <div className="flex-1"><NumSelect value={b.revenueMin} onChange={(v) => set("revenueMin", v)} steps={REVENUE_STEPS} money placeholder="Any" /></div>
                <span className="text-slate-400">–</span>
                <div className="flex-1"><NumSelect value={b.revenueMax} onChange={(v) => set("revenueMax", v)} steps={REVENUE_STEPS} money placeholder="Any" /></div>
              </div>
              {errors.revenue && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.revenue}</p>}
            </div>
          </div>
          <div>
            <Label>Technologies (Optional)</Label>
            <TagInput value={b.technologies} onChange={(v) => set("technologies", v)} options={techOpts} placeholder="+ Add technologies" addLabel="Add technology" />
          </div>
          <div>
            <Label>Business Model</Label>
            <div className="flex flex-wrap gap-x-10 gap-y-3">
              {BUSINESS_MODELS.map((m) => (
                <label key={m} className="inline-flex items-center gap-3 cursor-pointer text-[14.5px] text-slate-700">
                  <input type="radio" name="bm" checked={b.businessModel === m} onChange={() => set("businessModel", m as BusinessModel)} className="w-5 h-5 accent-[#C94C1E]" />{m}
                </label>
              ))}
            </div>
          </div>
          {footer(<Btn onClick={onExit} className="h-12 px-6">Cancel</Btn>,
            <Btn variant="primary" onClick={() => goTo(1)} className="h-12 px-8 text-[14.5px]">Next: Data Insights<ArrowRight size={17} /></Btn>)}
        </div>
      )}

      {step === 1 && (
        <div>
          <div className={cx("flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4 mb-6", totalAccounts ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/70")}>
            <span className={cx("w-11 h-11 rounded-full grid place-items-center text-white shrink-0", totalAccounts ? "bg-emerald-500" : "bg-amber-500")}>{totalAccounts ? <Check size={22} strokeWidth={3} /> : <Database size={20} />}</span>
            <div className="flex-1 min-w-[240px]">
              <p className={cx("text-[16px] font-bold", totalAccounts ? "text-emerald-700" : "text-amber-800")}>
                {insights.loading && !ins ? "Analysing your database…" : totalAccounts ? `${totalAccounts.toLocaleString()} accounts analysed` : "No accounts in your database yet"}
              </p>
              <p className="text-[13.5px] text-slate-600">
                {totalAccounts
                  ? ins?.winningBasis === "engaged" ? "We looked at the accounts that engaged or booked meetings to find what your winners have in common." : "Not enough engaged accounts yet, so these patterns come from your whole database."
                  : "Upload a sheet of accounts so Harvin can find patterns and score them against this profile."}
              </p>
            </div>
            <div className="flex gap-2">
              {totalAccounts > 0 && <Btn variant="soft" onClick={applyInsights} icon={<Wand2 size={16} />}>Use these insights</Btn>}
              <Btn onClick={ctx.openUpload} icon={<FileSpreadsheet size={16} />}>Upload Sheet</Btn>
            </div>
          </div>

          <h3 className="text-[19px] font-bold text-slate-900 mb-3">Key Insights from Your Data</h3>
          <div className="grid grid-cols-3 border border-slate-200 rounded-xl overflow-hidden mb-5 bg-white">
            {([["winning", "Winning Customer Patterns"], ["lost", "No-Response Patterns"], ["excluded", "Excluded Accounts"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setInsightTab(k)}
                className={cx("relative h-12 px-3 text-[13.5px] font-semibold border-r last:border-r-0 border-slate-200 truncate", insightTab === k ? "text-[#C94C1E] bg-[#FFFAF7]" : "text-slate-500 hover:text-slate-800")}>
                {l}{insightTab === k && <span className="absolute left-4 right-4 bottom-0 h-[3px] rounded-t bg-[#C94C1E]" />}
              </button>
            ))}
          </div>
          {ins && insightTab === "winning" && <PatternView p={ins.winning} empty="Upload accounts to see what your best-fit customers have in common." />}
          {ins && insightTab === "lost" && <PatternView p={ins.lost} empty="No accounts have been contacted without a response yet." />}
          {ins && insightTab === "excluded" && (
            ins.excluded.count === 0
              ? <p className="rounded-2xl border border-dashed border-slate-300 px-5 py-10 text-center text-[13.5px] text-slate-500">No accounts are on Do Not Contact or marked as junk. Excluded accounts are never scored.</p>
              : (
                <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
                  <p className="px-5 py-3 text-[13.5px] text-slate-600 border-b border-slate-100"><b className="text-slate-900">{ins.excluded.count.toLocaleString()}</b> accounts are excluded from scoring (Do Not Contact or junk).</p>
                  <ul className="divide-y divide-slate-100 max-h-[360px] overflow-auto">
                    {ins.excluded.items.map((e) => (
                      <li key={e.domain} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                        <span className="min-w-0 truncate"><b className="text-slate-800 font-semibold">{e.name}</b> <span className="text-slate-400">{e.domain}</span></span>
                        <span className="text-[12px] font-semibold text-rose-600 bg-rose-50 rounded-md px-2 py-0.5 shrink-0">{e.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
          )}
          {footer(<Btn onClick={() => setStep(0)} icon={<ArrowLeft size={16} />} className="h-12 px-6">Back</Btn>,
            <Btn variant="primary" onClick={() => goTo(2)} className="h-12 px-8 text-[14.5px]">Next: Qualification Rules<ArrowRight size={17} /></Btn>)}
        </div>
      )}

      {step === 2 && (
        <div>
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-[20px] font-bold text-slate-900">Qualification Rules</h3>
              <p className="text-[14px] text-slate-500 mt-1">Define the criteria that make an account a good fit. Harvin uses these rules to score and qualify every account.</p>
            </div>
            <div className="flex gap-2">
              {checked.size > 0 && <Btn variant="danger" onClick={() => removeRules(Array.from(checked))} icon={<Trash2 size={15} />}>Delete {checked.size}</Btn>}
              <Btn variant="primary" onClick={addRule} icon={<Plus size={17} />} className="h-11 px-5">Add Rule</Btn>
            </div>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[1020px]">
              <thead>
                <tr className="bg-slate-50/80 text-left text-[13px] font-semibold text-slate-600">
                  <th className="w-12 px-3 py-3"><Checkbox label="Select all rules" checked={rules.length > 0 && checked.size === rules.length} indeterminate={checked.size > 0 && checked.size < rules.length}
                    onChange={() => setChecked(checked.size === rules.length ? new Set() : new Set(rules.map((r) => r.id)))} /></th>
                  <th className="px-3 py-3 w-[170px]">Attribute</th>
                  <th className="px-3 py-3 w-[170px]">Condition</th>
                  <th className="px-3 py-3">Value</th>
                  <th className="px-3 py-3 w-[140px]">Priority</th>
                  <th className="px-3 py-3 w-[220px]">Missing Data Behaviour</th>
                  <th className="px-3 py-3 w-[80px] text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.length === 0 && (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-[13.5px] text-slate-500">No rules yet. Add a rule, or go back and fill in the basic details to start from them.</td></tr>
                )}
                {rules.map((r) => (
                  <tr key={r.id} draggable onDragStart={() => setDragId(r.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => onDrop(r.id)}
                    className={cx("border-t border-slate-100", dragId === r.id && "opacity-50")}>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Checkbox label={`Select ${ATTRIBUTE_LABEL[r.attribute]} rule`} checked={checked.has(r.id)} onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
                        <GripVertical size={16} className="text-slate-300 cursor-grab" />
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <select value={r.attribute} onChange={(e) => { const a = e.target.value as RuleAttribute; updateRule({ ...newRule(a), id: r.id }); }}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] focus:outline-none focus:border-[#C94C1E]">
                        {ATTRIBUTE_ORDER.map((a) => <option key={a} value={a}>{ATTRIBUTE_LABEL[a]}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <select value={r.condition} onChange={(e) => updateRule({ ...r, condition: e.target.value as IcpRule["condition"] })}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] focus:outline-none focus:border-[#C94C1E]">
                        {CONDITIONS_FOR[r.attribute].map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 min-w-[220px]">
                      <RuleValue rule={r} onChange={updateRule} options={r.attribute === "industry" ? industryOpts : r.attribute === "location" ? locationOpts : techOpts} />
                    </td>
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => updateRule({ ...r, priority: r.priority === "required" ? "preferred" : "required" })} title="Click to switch"
                        className={cx("h-8 px-3 rounded-lg text-[13px] font-semibold", r.priority === "required" ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-amber-50 text-amber-700 hover:bg-amber-100")}>
                        {r.priority === "required" ? "Required" : "Preferred"}
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <select value={r.missing} onChange={(e) => updateRule({ ...r, missing: e.target.value as MissingBehaviour })}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] focus:outline-none focus:border-[#C94C1E]">
                        {(Object.keys(MISSING_LABEL) as MissingBehaviour[]).map((m) => <option key={m} value={m}>{MISSING_LABEL[m]}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button type="button" aria-label="Delete rule" onClick={() => removeRules([r.id])} className="p-2 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 size={17} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 grid grid-cols-1 @min-[900px]:grid-cols-2 gap-3 text-[12.5px] text-slate-500">
            <p><b className="text-slate-700">Required</b> rules weigh three times as much as <b className="text-slate-700">Preferred</b> ones. An account that fails a required rule is marked Not Relevant.</p>
            <p><b className="text-slate-700">Missing data:</b> Research and decide counts half and flags for review, Exclude disqualifies, Needs Review flags without scoring, Do not disqualify ignores the rule.</p>
          </div>
          {footer(<Btn onClick={() => setStep(1)} icon={<ArrowLeft size={16} />} className="h-12 px-6">Back</Btn>,
            <Btn variant="primary" onClick={() => goTo(3)} className="h-12 px-8 text-[14.5px]">Next: Review &amp; Generate<ArrowRight size={17} /></Btn>)}
        </div>
      )}

      {step === 3 && (
        <div className="grid grid-cols-1 @min-[1000px]:grid-cols-2 gap-6 items-start">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-6">
            <h3 className="text-[18px] font-bold text-slate-900 mb-3">Profile Summary</h3>
            <dl className="divide-y divide-slate-100">
              {([
                ["Profile Name", b.name],
                ["Description", b.description || "—"],
                ["Industries", b.industries.join(", ")],
                ["Location", b.locations.join(", ")],
                ["Company Size", sizeLabel],
                ["Annual Revenue", revLabel],
                ["Technologies", b.technologies.join(", ") || "—"],
                ["Business Model", b.businessModel || "—"],
                ["Qualification Rules", `${usableRules} rule${usableRules === 1 ? "" : "s"} (${rules.filter((r) => r.priority === "required").length} required)`],
              ] as Array<[string, string]>).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[150px_minmax(0,1fr)] gap-4 py-3">
                  <dt className="text-[13.5px] text-slate-500">{k}</dt>
                  <dd className="text-[14px] text-slate-800 break-words">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex justify-end mt-4"><Btn onClick={() => setStep(0)} className="border-[#F3C3AE] text-[#C94C1E] hover:bg-[#FEF3EE]">Edit Details</Btn></div>
          </section>
          <section className="bg-white rounded-2xl border border-slate-200/80 p-6">
            <h3 className="text-[18px] font-bold text-slate-900 mb-4">What happens next?</h3>
            <ol className="space-y-5">
              {[
                ["Match accounts in your database", `Harvin checks all ${totalAccounts.toLocaleString()} accounts you've uploaded against this profile.`],
                ["Score and categorise", "Each account gets an ICP score and is marked Relevant, Needs Review or Not Relevant, with the missing info listed."],
                ["Fill the gaps", "Accounts with missing data are flagged so you can enrich them or upload a fuller sheet."],
                ["Review and add to Active TAL", "You review the results in Candidates and choose which accounts to activate (up to 5,000)."],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-4">
                  <span className="w-9 h-9 rounded-full border-2 border-slate-200 grid place-items-center text-[14px] font-bold text-slate-600 shrink-0">{i + 1}</span>
                  <div><p className="text-[14.5px] font-semibold text-slate-900">{t}</p><p className="text-[13.5px] text-slate-500 mt-0.5">{d}</p></div>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex items-center gap-4 rounded-xl border border-[#F6D3C4] bg-[#FFF7F3] px-4 py-3.5">
              <Clock size={24} className="text-[#C94C1E] shrink-0" />
              <div><p className="text-[14px] font-bold text-slate-900">Estimated Time</p><p className="text-[13px] text-slate-600">This will take {estimate}{totalAccounts ? ` for ${totalAccounts.toLocaleString()} accounts` : ""}.</p></div>
            </div>
            {totalAccounts === 0 && <p className="mt-3 text-[12.5px] text-amber-700 flex items-center gap-1.5"><CheckCircle2 size={14} />You can save now and upload a sheet later. New uploads are scored automatically.</p>}
            <div className="flex flex-wrap justify-between gap-3 mt-6">
              <Btn onClick={() => setStep(2)} className="h-12 px-6">Back</Btn>
              <div className="flex gap-2">
                <Btn onClick={() => save(false)} busy={busy === "save"} disabled={!!busy} className="h-12 px-5">Save only</Btn>
                <Btn variant="primary" onClick={() => save(true)} busy={busy === "generate"} disabled={!!busy} icon={<Sparkles size={17} />} className="h-12 px-7 text-[14.5px]">
                  {editId ? "Save & Regenerate" : "Generate Accounts"}
                </Btn>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
