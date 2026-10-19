"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Ban, Building2, Check, CheckCircle2, ChevronDown, Clock, FileSpreadsheet, Handshake, Sparkles, Target, ThumbsDown, Trophy, Users, Wand2,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Btn, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import IcpForm, { EMPTY_ICP, Label, draftFromProfile, icpErrors, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import SheetCard, { canonicalRows, coverage, uploadProblems, type SheetUpload } from "@/components/enterprise/data-building/column-mapper";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { estimateMinutes, normDomain, resolveColumn } from "@/lib/enterprise/build-fields";
import { fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";

type CompanyCtx = { overview: string; products: string; won: string; lost: string; clients: string; dnc: string };
const EMPTY_CTX: CompanyCtx = { overview: "", products: "", won: "", lost: "", clients: "", dnc: "" };
type CtxResp = { context: Partial<CompanyCtx>; company: { name: string; domain: string }; projects: Array<{ id: string; clientName: string }>; head: boolean };

const STEPS = {
  enrich: ["Define ICP and lead titles", "Upload sheets and map columns", "Review and generate"],
  generate: ["Understand your company", "Target companies and lead titles", "Review and generate"],
};

function Stepper({ steps, step, maxStep, onStep, tone }: { steps: string[]; step: number; maxStep: number; onStep: (n: number) => void; tone: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-4 border-b border-slate-200 mb-6">
      {steps.map((label, i) => {
        const on = i === step, done = i < step, can = i <= maxStep;
        return (
          <div key={label} className="flex items-center gap-3">
            <button type="button" disabled={!can} onClick={() => onStep(i)} className="flex items-center gap-2.5 disabled:cursor-not-allowed">
              <span className={cx("w-9 h-9 rounded-full grid place-items-center text-[14px] font-bold border-2", on ? `${tone} text-white` : done ? "bg-white border-emerald-500 text-emerald-600" : "bg-white border-slate-300 text-slate-500")}>
                {done ? <Check size={16} strokeWidth={3} /> : i + 1}
              </span>
              <span className={cx("text-[14px] font-semibold whitespace-nowrap", on ? "text-slate-900" : "text-slate-500")}>{label}</span>
            </button>
            {i < steps.length - 1 && <ArrowRight size={15} className="text-slate-300 hidden @min-[760px]:block" />}
          </div>
        );
      })}
    </div>
  );
}

function Box({ icon, title, sub, children, tone = "slate" }: { icon: ReactNode; title: string; sub?: string; children: ReactNode; tone?: "slate" | "indigo" | "orange" }) {
  const t = tone === "indigo" ? "bg-indigo-50 text-indigo-600" : tone === "orange" ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-slate-100 text-slate-600";
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0">
      <div className="flex items-start gap-3 mb-3">
        <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", t)}>{icon}</span>
        <div className="min-w-0"><h3 className="text-[15.5px] font-bold text-slate-900">{title}</h3>{sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}</div>
      </div>
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 py-2 border-t border-slate-100 first:border-t-0 text-[13.5px]"><dt className="text-slate-500">{k}</dt><dd className="text-slate-800 break-words">{v || <span className="text-slate-400">—</span>}</dd></div>;
}

function Area({ label, hint, value, onChange, placeholder, rows = 3, required, error, icon }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder: string; rows?: number; required?: boolean; error?: string; icon?: ReactNode }) {
  return (
    <div>
      <Label required={required} hint={hint}><span className="inline-flex items-center gap-2">{icon}{label}</span></Label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder}
        className={cx("w-full px-4 py-3 rounded-xl border bg-white text-[14px] resize-y focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10", error ? "border-rose-300" : "border-slate-200")} />
      {error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}
    </div>
  );
}

const range = (a: number | null, b: number | null, money?: boolean, unit = "") => (a == null && b == null ? "Any" : `${a != null ? fmtCompact(a, money) : "Any"} – ${b != null ? fmtCompact(b, money) : "Any"}${unit}`);
const countList = (s: string) => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).length;

export default function BuildWizard({ ctx, journey, onExit, onStarted }: { ctx: Ctx; journey: "enrich" | "generate"; onExit: () => void; onStarted: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [icp, setIcp] = useState<IcpDraft>(EMPTY_ICP);
  const [company, setCompany] = useState<CompanyCtx>(EMPTY_CTX);
  const [accounts, setAccounts] = useState<SheetUpload | null>(null);
  const [leads, setLeads] = useState<SheetUpload | null>(null);
  const [projectId, setProjectId] = useState("");
  const [scoring, setScoring] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadedCtx, setLoadedCtx] = useState(false);
  const profilesResp = useDb<Base & { profiles: Array<IcpProfileDto>; summary: Summary }>(ctx.actor, { view: "profiles" }, 0);
  const [cdata, setCdata] = useState<CtxResp | null>(null);
  const health = useHealth(ctx.actor);

  useEffect(() => {
    if (!ctx.actor) return;
    let off = false;
    fetch(`/api/data-building/builds?view=context&actor=${encodeURIComponent(ctx.actor)}`, { cache: "no-store" }).then((r) => r.json()).then((j: CtxResp) => { if (!off) setCdata(j); }).catch(() => null);
    return () => { off = true; };
  }, [ctx.actor]);
  if (cdata && !loadedCtx) {
    setLoadedCtx(true);
    setCompany({ ...EMPTY_CTX, ...(Object.fromEntries(Object.entries(cdata.context || {}).filter(([k]) => k in EMPTY_CTX)) as Partial<CompanyCtx>) });
    if (cdata.projects.length === 1) setProjectId(cdata.projects[0].id);
  }

  const profiles = profilesResp.data?.profiles || [];
  const steps = STEPS[journey];
  const tone = journey === "enrich" ? "bg-[#C94C1E] border-[#C94C1E]" : "bg-indigo-600 border-indigo-600";
  const projects = cdata?.projects || [];

  function validate(n: number): boolean {
    const e: Record<string, string> = {};
    const icpStep = journey === "enrich" ? 0 : 1;
    if (n === icpStep) Object.assign(e, icpErrors(icp));
    if (journey === "generate" && n === 0 && !company.overview.trim()) e.overview = "Tell us what your company does.";
    if (journey === "enrich" && n === 1) {
      if (!accounts && !leads) e.upload = "Upload an accounts sheet, a leads sheet, or both.";
      const probs = [...(accounts ? uploadProblems("accounts", accounts) : []), ...(leads ? uploadProblems("leads", leads) : [])];
      if (probs.length) e.upload = probs[0];
    }
    if (n === steps.length - 2 && projects.length > 1 && !projectId) e.project = "Choose which SDR workspace this data is for.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function goTo(n: number) {
    for (let i = 0; i < n; i++) if (!validate(i)) { setStep(i); return; }
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const acctRows = useMemo(() => (accounts ? canonicalRows("accounts", accounts) : []), [accounts]);
  const leadRows = useMemo(() => (leads ? canonicalRows("leads", leads) : []), [leads]);
  const acctDomains = new Set(acctRows.map((r) => normDomain(r.domain || "")).filter(Boolean));
  const leadDomains = new Set(leadRows.map((r) => normDomain(r.company_domain || r.email || "")).filter(Boolean));
  const allAccounts = new Set([...acctDomains, ...leadDomains]).size;
  const fromLeads = Array.from(leadDomains).filter((d) => !acctDomains.has(d)).length;
  const liGaps = leads ? leadRows.filter((r) => !r.linkedin_url).length : 0;
  const acctCov = accounts ? coverage("accounts", accounts) : [];
  const leadCov = leads ? coverage("leads", leads) : [];
  const estimate = estimateMinutes({ journey, accounts: allAccounts, leadSearchAccounts: Math.min(400, journey === "generate" ? 50 : Math.round(allAccounts * (scoring ? 0.4 : 1))), linkedinGaps: liGaps, scoring });
  const scenario = accounts && leads ? "C" : accounts ? "A" : leads ? "B" : "";

  async function submit() {
    for (let i = 0; i < steps.length - 1; i++) if (!validate(i)) { setStep(i); return; }
    setBusy(true);
    const mapOut = (u: SheetUpload | null, kind: "accounts" | "leads") => u ? {
      fileName: u.fileName,
      mapping: Object.fromEntries(Object.entries(u.mapping).filter(([, v]) => v?.column).map(([k, v]) => [k, resolveColumn(u.headers, v) || v?.column || ""])),
      missing: (kind === "accounts" ? acctCov : leadCov).filter((c) => c.pct < 100).map((c) => c.label),
    } : null;
    const r = await fetch("/api/data-building/builds", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actor: ctx.actor, action: "create", journey, projectId, scoring, profileId: icp.profileId,
        icp: { ...icp, description: icp.customerProfile }, context: journey === "generate" ? company : undefined,
        accounts: acctRows, leads: leadRows, uploads: { accounts: mapOut(accounts, "accounts"), leads: mapOut(leads, "leads") },
      }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { ctx.say(false, j.error || "Could not start the build."); return; }
    ctx.refresh();
    onStarted(String(j.id));
  }

  const footer = (back: ReactNode, next: ReactNode) => <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">{back}{next}</div>;
  const backBtn = (to: number) => <Btn onClick={() => setStep(to)} icon={<ArrowLeft size={16} />} className="h-12 px-6">Back</Btn>;
  const nextBtn = (label: string) => <Btn variant="primary" onClick={() => goTo(step + 1)} className={cx("h-12 px-8 text-[14.5px]", journey === "generate" && "bg-indigo-600 border-indigo-600 hover:bg-indigo-700")}>{label}<ArrowRight size={17} /></Btn>;

  const workspacePicker = projects.length > 1 && (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 flex flex-wrap items-center gap-3">
      <p className="text-[13.5px] text-slate-700 flex-1 min-w-[220px]"><b>SDR workspace.</b> The accounts and leads are saved here, and this SDR owns them by default.</p>
      <span className="relative">
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="SDR workspace"
          className={cx("appearance-none h-10 pl-3 pr-9 rounded-lg border bg-white text-[13.5px] font-semibold focus:outline-none focus:border-[#C94C1E]", errors.project ? "border-rose-300" : "border-slate-200")}>
          <option value="">Choose a workspace…</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.clientName}</option>)}
        </select>
        <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      </span>
      {errors.project && <p className="w-full text-[12.5px] text-rose-600">{errors.project}</p>}
    </div>
  );

  const icpStep = (
    <div className="space-y-6">
      {journey === "generate" && (
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-3 text-[13.5px] text-indigo-900">
          <b>Now describe the companies you want to sell to.</b> This is about your future customers, not your own company.
        </div>
      )}
      <IcpForm value={icp} onChange={setIcp} errors={errors} profiles={profiles.map((p) => ({ id: p.id, name: p.name }))}
        onPickProfile={(id) => { const p = profiles.find((x) => x.id === id); setIcp(p ? draftFromProfile(p) : { ...EMPTY_ICP }); }} />
    </div>
  );

  return (
    <div className="max-w-[1280px]">
      <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800 mb-2"><ArrowLeft size={15} />Data Builder</button>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <span className={cx("w-11 h-11 rounded-xl grid place-items-center", journey === "enrich" ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-indigo-50 text-indigo-600")}>{journey === "enrich" ? <FileSpreadsheet size={21} /> : <Wand2 size={21} />}</span>
        <div>
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400">{journey === "enrich" ? "Flow A · I already have data" : "Flow B · Start from scratch"}</p>
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">{journey === "enrich" ? "Enrich your accounts and leads" : "Generate accounts and leads"}</h1>
        </div>
      </div>
      <Stepper steps={steps} step={step} maxStep={maxStep} onStep={(n) => (n <= maxStep ? goTo(n) : undefined)} tone={tone} />

      {journey === "enrich" && step === 0 && <>{icpStep}{footer(<Btn onClick={onExit} className="h-12 px-6">Cancel</Btn>, nextBtn("Next: Upload sheets"))}</>}

      {journey === "enrich" && step === 1 && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 px-5 py-4">
            <p className="text-[15px] font-bold text-slate-900">Upload what you have</p>
            <p className="text-[13.5px] text-slate-600 mt-1">You don&apos;t need our template. Upload your own sheet and match its columns to Harvin&apos;s fields. Upload accounts, leads, or both.</p>
            {(profilesResp.data?.summary?.accounts || 0) > 0 && <p className="text-[12.5px] text-slate-500 mt-2">Your workspace already has {(profilesResp.data?.summary.accounts || 0).toLocaleString()} accounts. Matching accounts are updated, not duplicated.</p>}
          </div>
          {workspacePicker}
          <SheetCard kind="accounts" value={accounts} onChange={setAccounts} onError={(m) => ctx.say(false, m)} />
          <SheetCard kind="leads" value={leads} onChange={setLeads} onError={(m) => ctx.say(false, m)} />
          {errors.upload && <p className="text-[13px] text-rose-600">{errors.upload}</p>}
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 cursor-pointer">
            <input type="checkbox" checked={scoring} onChange={(e) => setScoring(e.target.checked)} className="mt-1 w-4 h-4 accent-[#C94C1E]" />
            <span><span className="block text-[14px] font-semibold text-slate-800">Score accounts against this ICP</span>
              <span className="block text-[12.5px] text-slate-500">Recommended. Scoring also fills category, business model, size and location, and finds leads at the strongest fits first. Turn it off to only find leads.</span></span>
          </label>
          {footer(backBtn(0), nextBtn("Next: Review"))}
        </div>
      )}

      {journey === "generate" && step === 0 && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-[13.5px] text-slate-700">
            <b>First, tell us about your own company.</b> Harvin uses this to understand what you sell, who buys it, and who to leave out.
            {cdata?.company.name && <span className="text-slate-500"> Answering for <b className="text-slate-800">{cdata.company.name}</b>.</span>}
          </div>
          <Area icon={<Building2 size={16} className="text-slate-500" />} required label="What does your company do?" hint="Your products or services, in a sentence or two." value={company.overview} onChange={(v) => setCompany({ ...company, overview: v })} error={errors.overview}
            placeholder="We run an AI-powered outbound platform that books meetings for B2B sales teams." />
          <Area label="What do you sell, and to whom?" value={company.products} onChange={(v) => setCompany({ ...company, products: v })} rows={2}
            placeholder="Done-for-you SDR service and a self-serve TAL builder for mid-market SaaS and fintech companies." />
          <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-6">
            <Area icon={<Trophy size={16} className="text-emerald-600" />} label="Deals you've won" hint="Customers you converted and what they have in common." value={company.won} onChange={(v) => setCompany({ ...company, won: v })}
              placeholder="Razorpay, Chargebee, Freshworks: Series B+ SaaS with 200–2,000 staff and an in-house sales team." />
            <Area icon={<ThumbsDown size={16} className="text-rose-500" />} label="Deals you've lost" hint="Companies that didn't convert, and why." value={company.lost} onChange={(v) => setCompany({ ...company, lost: v })}
              placeholder="Early-stage startups under 20 people; too small to need outbound." />
            <Area icon={<Handshake size={16} className="text-indigo-600" />} label="Current clients to exclude" hint="One per line or comma separated. Names or domains." value={company.clients} onChange={(v) => setCompany({ ...company, clients: v })} rows={4}
              placeholder={"acme.com\nGlobex\ninitech.io"} />
            <Area icon={<Ban size={16} className="text-rose-600" />} label="Do Not Contact" hint="Companies that must never be targeted. Names or domains." value={company.dnc} onChange={(v) => setCompany({ ...company, dnc: v })} rows={4}
              placeholder={"competitor.com\nOldPartner Inc"} />
          </div>
          {footer(<Btn onClick={onExit} className="h-12 px-6">Cancel</Btn>, nextBtn("Next: Target companies"))}
        </div>
      )}

      {journey === "generate" && step === 1 && <>{icpStep}<div className="mt-6">{workspacePicker}</div>{footer(backBtn(0), nextBtn("Next: Review"))}</>}

      {step === 2 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 @min-[1000px]:grid-cols-2 gap-5 items-start">
            {journey === "generate" && (
              <Box icon={<Building2 size={18} />} title="Your company" sub="What Harvin knows about you" tone="indigo">
                <dl>
                  <Row k="What you do" v={company.overview} />
                  <Row k="What you sell" v={company.products} />
                  <Row k="Deals won" v={company.won} />
                  <Row k="Deals lost" v={company.lost} />
                  <Row k="Excluded" v={`${countList(company.clients)} current clients · ${countList(company.dnc)} DNC`} />
                </dl>
              </Box>
            )}
            <Box icon={<Target size={18} />} title="Target companies (ICP)" sub={icp.name} tone="orange">
              <dl>
                <Row k="Who you want" v={icp.customerProfile} />
                <Row k="Industries" v={icp.industries.join(", ")} />
                <Row k="Geography" v={icp.locations.join(", ") || "Worldwide"} />
                <Row k="Company size" v={range(icp.sizeMin, icp.sizeMax, false, " employees")} />
                <Row k="Revenue" v={range(icp.revenueMin, icp.revenueMax, true)} />
                <Row k="Business model" v={icp.businessModel} />
                <Row k="Technologies" v={icp.technologies.join(", ")} />
                <Row k="Funding" v={icp.fundingStages.join(", ")} />
              </dl>
            </Box>
            <Box icon={<Users size={18} />} title="Lead titles to find" sub="Up to 3 decision-makers per account">
              <div className="flex flex-wrap gap-1.5">{icp.titles.map((t) => <span key={t} className="inline-flex h-8 px-3 items-center rounded-lg bg-indigo-50 text-indigo-700 text-[13px] font-semibold">{t}</span>)}</div>
            </Box>
            {journey === "enrich" && (
              <Box icon={<FileSpreadsheet size={18} />} title="Uploaded sheets" sub={scenario === "C" ? "Accounts and leads" : scenario === "A" ? "Accounts only" : "Leads only"}>
                <div className="space-y-4">
                  {accounts && (
                    <div>
                      <p className="text-[13.5px] font-semibold text-slate-800">{accounts.fileName} · {acctRows.length.toLocaleString()} accounts</p>
                      <p className="text-[12.5px] text-slate-500 mt-1">Mapped: {acctCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(", ")}</p>
                    </div>
                  )}
                  {leads && (
                    <div>
                      <p className="text-[13.5px] font-semibold text-slate-800">{leads.fileName} · {leadRows.length.toLocaleString()} leads</p>
                      <p className="text-[12.5px] text-slate-500 mt-1">Mapped: {leadCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(", ")}</p>
                      {fromLeads > 0 && <p className="text-[12.5px] text-slate-500 mt-1">{fromLeads.toLocaleString()} companies come only from your leads and will be added as accounts.</p>}
                    </div>
                  )}
                </div>
              </Box>
            )}
            {journey === "enrich" && (
              <Box icon={<Sparkles size={18} />} title="Missing fields to enrich" sub="Only verified values are filled. Anything we can't confirm stays empty." tone="indigo">
                <div className="space-y-2.5">
                  {[...acctCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Accounts" })), ...leadCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Leads" }))].map((c) => (
                    <div key={`${c.kind}${c.key}`} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="text-slate-700">{c.kind}: {c.label}</span>
                      <span className="text-slate-500 tabular-nums">{c.column ? `${100 - c.pct}% empty` : "not in sheet"}</span>
                    </div>
                  ))}
                  {acctCov.concat(leadCov).every((c) => !c.enrichable || c.pct === 100) && <p className="text-[13px] text-slate-500">Your sheets have every enrichable field filled.</p>}
                </div>
              </Box>
            )}
            <Box icon={<CheckCircle2 size={18} />} title="What you'll get" tone="orange">
              <ul className="space-y-2 text-[13.5px] text-slate-700">
                {journey === "enrich" ? (
                  <>
                    <li>• <b>{allAccounts.toLocaleString()} accounts</b>{scoring ? " scored against your ICP, with category, business model, size, location and LinkedIn filled where verified" : " with their LinkedIn pages looked up"}</li>
                    <li>• <b>Up to 3 leads</b> per {scoring ? "strong-fit " : ""}account matching your titles, with LinkedIn profiles</li>
                    {leads && <li>• <b>{leadRows.length.toLocaleString()} uploaded leads</b> linked to their accounts{liGaps ? `, with LinkedIn searched for the ${liGaps.toLocaleString()} that are missing it` : ""}</li>}
                    <li>• A results page where you pick which accounts go to your Active TAL</li>
                  </>
                ) : (
                  <>
                    <li>• <b>Up to 50 accounts</b> that match your ICP, scored 0–100 with a reason</li>
                    <li>• <b>Up to 3 decision-makers</b> per strong-fit account, with LinkedIn profiles</li>
                    <li>• Current clients, DNC companies and your own company removed</li>
                    <li>• A results page where you pick which accounts go to your Active TAL</li>
                  </>
                )}
              </ul>
            </Box>
          </div>

          <div className={cx("flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4", journey === "enrich" ? "border-[#F6D3C4] bg-[#FFF7F3]" : "border-indigo-100 bg-indigo-50/50")}>
            <Clock size={24} className={journey === "enrich" ? "text-[#C94C1E]" : "text-indigo-600"} />
            <div className="flex-1 min-w-[240px]">
              <p className="text-[14.5px] font-bold text-slate-900">Estimated time: about {estimate < 60 ? `${estimate} minutes` : `${Math.round(estimate / 6) / 10} hours`}</p>
              <p className="text-[13px] text-slate-600">Based on {journey === "enrich" ? `${allAccounts.toLocaleString()} accounts` : "one discovery run"}. It runs in the background, so you can leave this page and come back. {health.busy ? "The enrichment service is finishing another job first, so yours may wait a little." : ""}{health.down ? "The enrichment service isn't responding right now; your build will start as soon as it's back." : ""}</p>
            </div>
          </div>

          {footer(backBtn(1),
            <Btn variant="primary" busy={busy} onClick={submit} icon={journey === "enrich" ? <Sparkles size={17} /> : <Wand2 size={17} />}
              className={cx("h-12 px-8 text-[15px]", journey === "generate" && "bg-indigo-600 border-indigo-600 hover:bg-indigo-700")}>
              {journey === "enrich" ? "Enrich Accounts & Leads + Fill Gaps" : "Generate Accounts & Leads"}
            </Btn>)}
        </div>
      )}
    </div>
  );
}

function useHealth(actor: string) {
  const [h, setH] = useState({ busy: false, down: false });
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/data-building/builds?view=health&actor=${encodeURIComponent(actor)}`, { cache: "no-store" }).then((r) => r.json()).then((j: { ok?: boolean; busy?: boolean }) => { if (!off) setH({ busy: !!j.busy, down: !j.ok }); }).catch(() => null);
    return () => { off = true; };
  }, [actor]);
  return h;
}
