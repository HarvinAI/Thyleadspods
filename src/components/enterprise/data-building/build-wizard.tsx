"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import IcpForm, { EMPTY_ICP, Label, Section, cleanDraft, draftFromProfile, icpErrors, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import SheetCard, { canonicalRows, coverage, uploadProblems, type SheetUpload } from "@/components/enterprise/data-building/column-mapper";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { estimateMinutes, normDomain, resolveColumn } from "@/lib/enterprise/build-fields";
import { fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import BuildPick from "@/components/enterprise/data-building/build-pick";

type CompanyCtx = { overview: string; products: string; won: string; lost: string; clients: string; dnc: string };
const EMPTY_CTX: CompanyCtx = { overview: "", products: "", won: "", lost: "", clients: "", dnc: "" };
type CtxResp = { context: Partial<CompanyCtx>; company: { name: string; domain: string }; projects: Array<{ id: string; clientName: string }>; head: boolean };

const STEPS = {
  enrich: [
    { title: "Upload accounts or leads", sub: "Your sheet, matched to Harvin's fields" },
    { title: "How to score them", sub: "What a good account looks like, and the roles to find" },
    { title: "Lead search", sub: "Find leads for all, or score first and choose" },
    { title: "Review and start", sub: "Confirm and run the enrichment" },
  ],
  generate: [
    { title: "Your company", sub: "What you sell, wins, losses and exclusions" },
    { title: "Target companies and titles", sub: "The customers you want and roles to find" },
    { title: "Review and start", sub: "Confirm and run the generation" },
  ],
};

const range = (a: number | null, b: number | null, money?: boolean, unit = "") => (a == null && b == null ? "" : `${a != null ? fmtCompact(a, money) : "Any"} – ${b != null ? fmtCompact(b, money) : "Any"}${unit}`);
const countList = (s: string) => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).length;

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-4 py-2.5 border-t border-slate-100 first:border-t-0 text-[13.5px]">
      <dt className="text-slate-500">{k}</dt><dd className="text-slate-900 break-words">{v || <span className="text-slate-400">Not set</span>}</dd>
    </div>
  );
}

function Area({ label, hint, value, onChange, placeholder, rows = 3, required, error }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder: string; rows?: number; required?: boolean; error?: string }) {
  return (
    <div>
      <Label required={required} hint={hint}>{label}</Label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder}
        className={cx("w-full px-3.5 py-2.5 rounded-lg border bg-white text-[14px] resize-y focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/5", error ? "border-rose-300" : "border-slate-300")} />
      {error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}
    </div>
  );
}

function PrimaryButton({ children, onClick, busy, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800 disabled:opacity-60">
      {busy && <Loader2 size={15} className="animate-spin" />}{children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">{children}</button>;
}

export default function BuildWizard({ ctx, journey, onExit, onStarted }: { ctx: Ctx; journey: "enrich" | "generate"; onExit: () => void; onStarted: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [icp, setIcp] = useState<IcpDraft>(EMPTY_ICP);
  const [company, setCompany] = useState<CompanyCtx>(EMPTY_CTX);
  const [accounts, setAccounts] = useState<SheetUpload | null>(null);
  const [leads, setLeads] = useState<SheetUpload | null>(null);
  const [projectId, setProjectId] = useState("");
  const [scoring, setScoring] = useState(true);
  const [leadMode, setLeadMode] = useState<"all" | "selected">("all");
  const [runId, setRunId] = useState("");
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
  const steps = journey === "enrich" && leadMode === "selected"
    ? [...STEPS.enrich.slice(0, 3), { title: "Pick accounts", sub: "Accounts are scored, then you choose who gets leads" }]
    : STEPS[journey];
  const projects = cdata?.projects || [];
  const final = cleanDraft(icp);

  function validate(n: number): boolean {
    const e: Record<string, string> = {};
    const icpStep = 1;
    if (n === icpStep) Object.assign(e, icpErrors(icp));
    if (journey === "generate" && n === 0 && !company.overview.trim()) e.overview = "Tell us what your company does.";
    if (journey === "enrich" && n === 0) {
      if (!accounts && !leads) e.upload = "Upload an accounts sheet, a leads sheet, or both.";
      const probs = [...(accounts ? uploadProblems("accounts", accounts) : []), ...(leads ? uploadProblems("leads", leads) : [])];
      if (probs.length) e.upload = probs[0];
    }
    if ((journey === "enrich" ? n === 0 : n === steps.length - 2) && projects.length > 1 && !projectId) e.project = "Choose which SDR workspace this data is for.";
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
  const scoreOn = journey === "enrich" && leadMode === "selected" ? true : scoring;
  const creditCap = (scoreOn ? allAccounts : 0) + (leadMode === "all" ? allAccounts : 0);
  const estimate = estimateMinutes({ journey, accounts: allAccounts, leadSearchAccounts: Math.min(400, journey === "generate" ? 50 : leadMode === "selected" ? 0 : allAccounts), linkedinGaps: liGaps, scoring: scoreOn });
  const gaps = [...acctCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Account" })), ...leadCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Lead" }))];

  async function submit(pick = false) {
    if (runId) { setStep(3); return; }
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
        actor: ctx.actor, action: "create", journey, projectId, scoring: scoreOn, leadMode: journey === "enrich" ? leadMode : undefined, profileId: final.profileId,
        icp: { ...final, description: final.customerProfile }, context: journey === "generate" ? company : undefined,
        accounts: acctRows, leads: leadRows, uploads: { accounts: mapOut(accounts, "accounts"), leads: mapOut(leads, "leads") },
      }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { ctx.say(false, j.error || "Could not start."); return; }
    ctx.refresh();
    if (pick) { setRunId(String(j.id)); setStep(3); setMaxStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    onStarted(String(j.id));
  }

  const workspacePicker = projects.length > 1 && (
    <Section title="Workspace" sub="Where the accounts and leads are saved. The workspace's SDR owns them by default.">
      <span className="relative inline-block">
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="SDR workspace"
          className={cx("appearance-none h-11 min-w-[280px] pl-3.5 pr-9 rounded-lg border bg-white text-[14px] focus:outline-none focus:border-slate-900", errors.project ? "border-rose-300" : "border-slate-300")}>
          <option value="">Choose a workspace…</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.clientName}</option>)}
        </select>
        <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      </span>
      {errors.project && <p className="text-[12.5px] text-rose-600 mt-1.5">{errors.project}</p>}
    </Section>
  );

  const icpForm = (
    <IcpForm value={icp} onChange={setIcp} errors={errors} profiles={profiles.map((p) => ({ id: p.id, name: p.name }))}
      onPickProfile={(id) => { const p = profiles.find((x) => x.id === id); setIcp(p ? draftFromProfile(p) : { ...EMPTY_ICP }); }} />
  );

  const isLast = step === steps.length - 1;
  const pickMode = journey === "enrich" && leadMode === "selected";
  const startsScoring = pickMode && step === 2;
  const nextLabel = isLast ? (journey === "enrich" ? "Enrich Accounts & Leads + Fill Gaps" : "Generate Accounts & Leads") : startsScoring ? (runId ? "Back to account picker" : "Score accounts") : `Continue to ${steps[step + 1].title.toLowerCase()}`;

  return (
    <div className="max-w-[1320px]">
      <div className="flex items-center justify-between gap-4 mb-3">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Data Building</button>
        <HeadCorner />
      </div>
      <div className="mb-6">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{journey === "enrich" ? "Enrich existing data" : "Generate from scratch"}</p>
        <h1 className="text-[26px] leading-tight font-semibold text-slate-900 mt-1">{journey === "enrich" ? "Enrich accounts and leads" : "Generate accounts and leads"}</h1>
      </div>

      <div className="grid grid-cols-1 @min-[1000px]:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
        <nav aria-label="Steps" className="@min-[1000px]:sticky @min-[1000px]:top-4 bg-white rounded-xl border border-slate-200 p-2">
          {steps.map((s, i) => {
            const on = i === step, done = i < step || i < maxStep && i !== step, can = runId ? i === 3 : i <= maxStep;
            return (
              <button key={s.title} type="button" disabled={!can} onClick={() => goTo(i)}
                className={cx("w-full flex items-start gap-3 rounded-lg px-3 py-3 text-left disabled:cursor-not-allowed", on ? "bg-slate-100" : can ? "hover:bg-slate-50" : "")}>
                <span className={cx("w-6 h-6 rounded-full grid place-items-center text-[12px] font-semibold shrink-0 mt-0.5 border",
                  on ? "bg-slate-900 border-slate-900 text-white" : done ? "bg-white border-slate-900 text-slate-900" : "bg-white border-slate-300 text-slate-400")}>
                  {done && !on ? <Check size={13} strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={cx("block text-[13.5px] font-semibold", on || done ? "text-slate-900" : "text-slate-500")}>{s.title}</span>
                  <span className="block text-[12px] text-slate-500 mt-0.5">{s.sub}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-5">
          {journey === "enrich" && step === 0 && (
            <>
              {workspacePicker}
              <Section title="Upload accounts or leads" sub="Use your own file, no template needed. Match its columns to the fields below. Upload accounts, leads, or both.">
                <div className="space-y-4">
                  {(profilesResp.data?.summary?.accounts || 0) > 0 && <p className="text-[12.5px] text-slate-500">Your workspace already has {(profilesResp.data?.summary.accounts || 0).toLocaleString()} accounts. Matching accounts are updated, not duplicated.</p>}
                  <SheetCard kind="accounts" value={accounts} onChange={setAccounts} onError={(m) => ctx.say(false, m)} />
                  <SheetCard kind="leads" value={leads} onChange={setLeads} onError={(m) => ctx.say(false, m)} />
                  {errors.upload && <p className="text-[13px] text-rose-600">{errors.upload}</p>}
                </div>
              </Section>
            </>
          )}

          {journey === "enrich" && step === 1 && (
            <>
              <div className="bg-white rounded-xl border border-slate-200 px-5 py-4">
                <h2 className="text-[15px] font-semibold text-slate-900">How should Harvin score your accounts?</h2>
                <p className="text-[13px] text-slate-500 mt-1">Describe the accounts you want to win. Harvin scores each of the {allAccounts ? `${allAccounts.toLocaleString()} ` : ""}uploaded accounts 0–100 against this, so you can filter down to the best fits. The lead titles decide who is searched for at each account.</p>
              </div>
              {icpForm}
            </>
          )}

          {journey === "enrich" && step === 2 && (
            <Section title="How do you want to find leads?" sub="You can always find more leads later from the results page.">
              <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-4">
                {([
                  ["all", "Find leads for all uploaded accounts", `Harvin searches every account${allAccounts ? ` (${allAccounts.toLocaleString()})` : ""} for up to 5 people matching your lead titles, in title order. 1 credit per account Harvin finds leads for.`, "Fastest way to a full list"],
                  ["selected", "Score accounts first, then choose", "Harvin scores and enriches the accounts. You review the scores, select the accounts worth working, and find leads only for those. You only pay lead credits for the accounts you pick.", "Best when the sheet is large or mixed"],
                ] as const).map(([k, title, body, tag], i) => (
                  <button key={k} type="button" onClick={() => setLeadMode(k)}
                    className={cx("text-left rounded-xl border-2 p-4 transition-colors", leadMode === k ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-300 bg-white")}>
                    <span className="flex items-start gap-3">
                      <span className={cx("w-6 h-6 rounded-full grid place-items-center text-[12px] font-bold shrink-0 border", leadMode === k ? "bg-slate-900 border-slate-900 text-white" : "border-slate-300 text-slate-500")}>{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block text-[14.5px] font-semibold text-slate-900">{title}</span>
                        <span className="block text-[13px] text-slate-600 mt-1 leading-relaxed">{body}</span>
                        <span className="inline-block mt-2 text-[11.5px] font-semibold text-slate-500 bg-white border border-slate-200 rounded-md px-2 py-0.5">{tag}</span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              {leadMode === "all" && (
                <label className="mt-4 flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={scoring} onChange={(e) => setScoring(e.target.checked)} className="mt-1 w-4 h-4 accent-slate-900" />
                  <span><span className="block text-[14px] font-medium text-slate-900">Also score the accounts against your ICP</span>
                    <span className="block text-[13px] text-slate-500">Recommended. Scoring also fills category, business model, size and location.</span></span>
                </label>
              )}
            </Section>
          )}

          {journey === "generate" && step === 0 && (
            <>
              <Section title="About your company" sub={`This is about your own business${cdata?.company.name ? ` (${cdata.company.name})` : ""}, not the companies you want to sell to.`}>
                <div className="space-y-5">
                  <Area required label="What does your company do?" hint="Your products or services in a sentence or two." value={company.overview} onChange={(v) => setCompany({ ...company, overview: v })} error={errors.overview}
                    placeholder="We run an outbound sales platform that books meetings for B2B teams." />
                  <Area label="What do you sell, and to whom?" value={company.products} onChange={(v) => setCompany({ ...company, products: v })} rows={2}
                    placeholder="Managed SDR service and a TAL builder for mid-market SaaS and fintech companies." />
                </div>
              </Section>
              <Section title="Deal history" sub="Helps Harvin recognise good and bad fits.">
                <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
                  <Area label="Deals won" hint="Customers you converted and what they have in common." value={company.won} onChange={(v) => setCompany({ ...company, won: v })}
                    placeholder="Razorpay, Chargebee: Series B+ SaaS with 200–2,000 staff." />
                  <Area label="Deals lost" hint="Companies that didn't convert, and why." value={company.lost} onChange={(v) => setCompany({ ...company, lost: v })}
                    placeholder="Startups under 20 people; too small for outbound." />
                </div>
              </Section>
              <Section title="Exclusions" sub="These companies are never recommended. One per line or comma separated; names or domains.">
                <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
                  <Area label="Current clients" value={company.clients} onChange={(v) => setCompany({ ...company, clients: v })} rows={4} placeholder={"acme.com\nGlobex"} />
                  <Area label="Do Not Contact" value={company.dnc} onChange={(v) => setCompany({ ...company, dnc: v })} rows={4} placeholder={"competitor.com\nOldPartner Inc"} />
                </div>
              </Section>
            </>
          )}

          {journey === "generate" && step === 1 && <>{icpForm}{workspacePicker}</>}

          {pickMode && step === 3 && runId && <BuildPick ctx={ctx} runId={runId} onDone={() => onStarted(runId)} />}

          {isLast && !pickMode && (
            <>
              {journey === "generate" && (
                <Section title="Your company">
                  <dl>
                    <Row k="What you do" v={company.overview} />
                    <Row k="What you sell" v={company.products} />
                    <Row k="Deals won" v={company.won} />
                    <Row k="Deals lost" v={company.lost} />
                    <Row k="Exclusions" v={`${countList(company.clients)} current clients, ${countList(company.dnc)} Do Not Contact`} />
                  </dl>
                </Section>
              )}
              <Section title="Target companies" sub={final.name}>
                <dl>
                  <Row k="Description" v={final.customerProfile} />
                  <Row k="Industries" v={final.industries.join(", ")} />
                  {final.locations.length > 0 && <Row k="Geography" v={final.locations.join(", ")} />}
                  {range(final.sizeMin, final.sizeMax) && <Row k="Company size" v={range(final.sizeMin, final.sizeMax, false, " employees")} />}
                  {range(final.revenueMin, final.revenueMax) && <Row k="Annual revenue" v={range(final.revenueMin, final.revenueMax, true)} />}
                  {range(final.mauMin, final.mauMax) && <Row k="MAU" v={range(final.mauMin, final.mauMax)} />}
                  {final.technologies.length > 0 && <Row k="Technologies" v={final.technologies.join(", ")} />}
                  {final.fundingStages.length > 0 && <Row k="Funding stage" v={final.fundingStages.join(", ")} />}
                  {final.businessModel && <Row k="Business model" v={final.businessModel} />}
                </dl>
              </Section>
              <Section title="Lead titles, in search order">
                <ol className="space-y-1.5">
                  {final.titles.map((t, i) => <li key={t} className="flex items-center gap-3 text-[14px] text-slate-800"><span className="w-6 h-6 rounded-md bg-slate-100 grid place-items-center text-[12px] font-semibold text-slate-600">{i + 1}</span>{t}</li>)}
                </ol>
              </Section>
              {journey === "enrich" && (
                <Section title="Uploaded data">
                  <dl>
                    {accounts && <Row k="Accounts sheet" v={<>{accounts.fileName} · {acctRows.length.toLocaleString()} accounts<br /><span className="text-slate-500 text-[12.5px]">{acctCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                    {leads && <Row k="Leads sheet" v={<>{leads.fileName} · {leadRows.length.toLocaleString()} leads{fromLeads ? ` (${fromLeads} new companies from leads)` : ""}<br /><span className="text-slate-500 text-[12.5px]">{leadCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                    <Row k="Fields to fill" v={gaps.length ? gaps.map((c) => `${c.kind} ${c.label.toLowerCase()} (${c.column ? `${100 - c.pct}% empty` : "missing"})`).join(", ") : "None"} />
                    <Row k="Scoring" v={scoreOn ? "On, against this ICP" : "Off"} />
                    <Row k="Lead search" v={leadMode === "all" ? "Find leads for all uploaded accounts" : "Score first; you choose which accounts get leads"} />
                  </dl>
                  <p className="text-[12.5px] text-slate-500 mt-3">Only values that can be verified are saved. Anything that can&apos;t be confirmed stays empty.</p>
                </Section>
              )}
              <Section title="Expected output">
                <dl>
                  {journey === "enrich" ? (
                    <>
                      <Row k="Accounts" v={`${allAccounts.toLocaleString()}${scoreOn ? ", each scored against this ICP" : ""}`} />
                      <Row k="Leads" v={leadMode === "all" ? "Up to 5 per account, following your title order" : "None yet. Pick accounts on the results page and click Find leads"} />
                      {leads && <Row k="Your leads" v={`${leadRows.length.toLocaleString()} linked to their accounts${liGaps ? `; LinkedIn searched for ${liGaps.toLocaleString()}` : ""}`} />}
                    </>
                  ) : (
                    <>
                      <Row k="Accounts" v="Up to 50 matching companies, scored 0–100" />
                      <Row k="Leads" v="Up to 5 per strong-fit account, following your title order" />
                      <Row k="Excluded" v="Current clients, Do Not Contact and your own company" />
                    </>
                  )}
                  <Row k="Credits" v={<>{journey === "enrich" ? `Up to ${creditCap.toLocaleString()} credits` : "Up to 65 credits"}<br /><span className="text-slate-500 text-[12.5px]">1 credit per account found or enriched, plus 1 credit per account Harvin finds leads for, however many leads it finds. Nothing is charged for accounts with no result.</span></>} />
                  <Row k="Estimated time" v={`About ${estimate < 60 ? `${estimate} minutes` : `${Math.round(estimate / 6) / 10} hours`}. Runs in the background.${health.busy ? " The enrichment service is busy, so it may start a little later." : ""}${health.down ? " The enrichment service isn't responding; the job starts when it's back." : ""}`} />
                </dl>
              </Section>
            </>
          )}

          {!(pickMode && step === 3) && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3.5">
              {step === 0 ? <SecondaryButton onClick={onExit}>Cancel</SecondaryButton> : <SecondaryButton onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</SecondaryButton>}
              {startsScoring && !runId && <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Starts scoring now. No leads are searched until you pick accounts.</span>}
              <PrimaryButton onClick={isLast ? () => void submit() : startsScoring ? () => void submit(true) : () => goTo(step + 1)} busy={busy}>{nextLabel}</PrimaryButton>
            </div>
          )}
        </div>
      </div>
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
