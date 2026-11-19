"use client";

import { withBase } from "@/lib/base-path";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Loader2, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { cx } from "@/components/enterprise/head/kit";
import { dbPost, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import IcpForm, { CRITERION_ADDON, EMPTY_ICP, Section, TitlesField, cleanDraft, draftFromProfile, icpErrors, targetingErrors, withFreeCriteria, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import SheetCard, { ACCT_PREFIX, canonicalRows, coverage, fieldsFor, uploadProblems, type SheetUpload } from "@/components/enterprise/data-building/column-mapper";
import CompanyProfile, { SellsToPicker, useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { sellsToOf } from "@/lib/enterprise/data-building-rules";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { ACCOUNT_FIELDS, DEFAULT_TITLES, LEAD_FIELDS, PREMIUM_CHECK_ACCOUNTS, estimateMinutes, normDomain, premiumPrice, resolveColumn } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, FREE_LEADS_PER_COMPANY, MAX_LEADS_PER_COMPANY, PREVIEW_COMPANIES } from "@/lib/enterprise/pricing";

const DISCOVER_BATCH_SIZE = 1000;

const LEAD_PROFILE = LEAD_FIELDS.filter((f) => f.profile);
const ACCOUNT_PROFILE = ACCOUNT_FIELDS.filter((f) => f.profile);
import { fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";
import { UPGRADE_CODE, requestUpgrade } from "@/lib/enterprise/upgrade-event";
import BuildPick from "@/components/enterprise/data-building/build-pick";
import { PeoplePerCompany } from "@/components/enterprise/data-building/people-per-company";

type Step = { key: "upload" | "titles" | "review" | "pick" | "target" | "leads"; title: string; sub: string };

const range = (a: number | null, b: number | null, money?: boolean, unit = "") => (a == null && b == null ? "" : `${a != null ? fmtCompact(a, money) : "Any"} – ${b != null ? fmtCompact(b, money) : "Any"}${unit}`);

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[160px_minmax(0,1fr)] gap-4 py-2 border-t border-slate-100 first:border-t-0 text-[13px]">
      <dt className="text-slate-500">{k}</dt><dd className="text-slate-900 break-words">{v || <span className="text-slate-400">Not set</span>}</dd>
    </div>
  );
}

function PrimaryButton({ children, onClick, busy, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-[#C94C1E] text-white text-[13px] font-medium hover:bg-[#A93D18] disabled:opacity-60">
      {busy && <Loader2 size={14} className="animate-spin" />}{children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-md border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">{children}</button>;
}

function Stepper({ steps, step, maxStep, locked, onGo, openFrom = Infinity }: { steps: Step[]; step: number; maxStep: number; locked: boolean; onGo: (i: number) => void; openFrom?: number }) {
  return (
    <nav aria-label="Steps" className="mb-6 overflow-x-auto">
      <ol className="flex items-center gap-2 min-w-max">
        {steps.map((s, i) => {
          const on = i === step, done = i < step || (i <= maxStep && i !== step), can = locked ? i === step || (i >= openFrom && i <= maxStep) : i <= maxStep;
          return (
            <li key={s.key} className="flex items-center gap-2">
              <button type="button" disabled={!can} onClick={() => onGo(i)} aria-current={on ? "step" : undefined} title={s.sub}
                className={cx("inline-flex items-center gap-2 h-8 pl-1 pr-2 rounded-md text-[13px] disabled:cursor-default", can && !on && "hover:bg-slate-100")}>
                <span className={cx("w-5 h-5 rounded-full grid place-items-center text-[11px] font-semibold shrink-0",
                  on ? "bg-slate-900 text-white" : done ? "bg-emerald-600 text-white" : "border border-slate-300 text-slate-400")}>
                  {done && !on ? <Check size={11} strokeWidth={3} /> : i + 1}
                </span>
                <span className={cx("whitespace-nowrap", on ? "font-semibold text-slate-900" : done ? "text-slate-700" : "text-slate-400")}>{s.title}</span>
              </button>
              {i < steps.length - 1 && <span className="w-8 h-px bg-slate-200 shrink-0" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ProfileModal({ ctx, profile, onClose, onSaved }: { ctx: Ctx; profile: IcpProfileDto | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [draft, setDraft] = useState<IcpDraft>(profile ? draftFromProfile(profile) : { ...EMPTY_ICP, criteria: ["size", "geography", "business"] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function save() {
    const e = icpErrors(draft);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "saveProfile", profile: { ...(profile || {}), ...draft, id: profile?.id || "", description: draft.customerProfile, rules: [] } });
    setBusy(false);
    if (!r.ok) { ctx.say(false, String(r.json.error || "Could not save the Target Profile.")); return; }
    ctx.say(true, profile ? "Target Profile updated." : "Target Profile created.");
    onSaved(String((r.json.profile as { id?: string } | undefined)?.id || profile?.id || ""));
  }
  return (
    <Modal title={profile ? `Edit Target Profile: ${profile.name}` : "New Target Profile"} subtitle="What a good company looks like. Harvin scores every company 0–100 against this." onClose={onClose} width={980}
      footer={<><SecondaryButton onClick={onClose}>Cancel</SecondaryButton><PrimaryButton onClick={() => void save()} busy={busy}>{profile ? "Save Target Profile" : "Create Target Profile"}</PrimaryButton></>}>
      <IcpForm value={draft} onChange={setDraft} errors={errors} />
    </Modal>
  );
}

export default function BuildWizard({ ctx, journey, fromRun = "", onExit, onStarted }: { ctx: Ctx; journey: "enrich" | "generate"; fromRun?: string; onExit: () => void; onStarted: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [icp, setIcp] = useState<IcpDraft>(journey === "generate" ? { ...EMPTY_ICP, criteria: [] } : EMPTY_ICP);
  const [accounts, setAccounts] = useState<SheetUpload | null>(null);
  const [leads, setLeads] = useState<SheetUpload | null>(null);
  const scoring = true;
  const [skipLeads, setSkipLeads] = useState(false);
  const [pickedProfile, setProfileId] = useState("");
  const [ownTitles, setTitles] = useState<string[]>(DEFAULT_TITLES);
  const [titlesTouched, setTitlesTouched] = useState(false);
  const [leadMode] = useState<"all" | "selected">("all");
  const [leadPlaces, setLeadPlaces] = useState<string[]>([]);
  const [perAccount, setPerAccount] = useState(FREE_LEADS_PER_COMPANY);
  const [uploadKind, setUploadKind] = useState<"accounts" | "leads">("accounts");
  const [collectLeads, setCollectLeads] = useState<string[]>(LEAD_PROFILE.map((f) => f.key));
  const [collectAccts, setCollectAccts] = useState<string[]>(ACCOUNT_PROFILE.map((f) => f.key));
  const [runId, setRunId] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [ctxVersion, setCtxVersion] = useState(0);
  const [profilesVersion, setProfilesVersion] = useState(0);
  const [modal, setModal] = useState<"" | "new" | "edit">("");
  const [noCredits, setNoCredits] = useState<{ need: number; balance: number } | null>(null);
  const company = useCompanyContext(ctx.actor, ctxVersion);
  const [forCompany, setForCompany] = useState("own");
  const forProfile = company.profiles.find((p) => p.id === forCompany) || company.profiles[0];
  const [askedSellsTo, setAskedSellsTo] = useState<Record<string, string>>({});
  const needSellsTo = !!forProfile && !sellsToOf(forProfile.context.sellsTo);
  const pickedSellsTo = forProfile ? sellsToOf(askedSellsTo[forProfile.id]) : "";
  const profilesResp = useDb<Base & { profiles: Array<IcpProfileDto>; summary: Summary }>(ctx.actor, { view: "profiles" }, profilesVersion);
  const health = useHealth(ctx.actor);
  const profiles = useMemo(() => profilesResp.data?.profiles || [], [profilesResp.data]);
  const profileId = pickedProfile === "-" ? "" : pickedProfile || profiles[0]?.id || "";
  const profile = profiles.find((p) => p.id === profileId) || null;
  const titles = titlesTouched ? ownTitles : scoring && profile?.titles?.length ? profile.titles : ownTitles;
  const [seeded, setSeeded] = useState("");
  useEffect(() => {
    if (journey !== "generate" || !fromRun || seeded === fromRun || !profilesResp.data) return;
    let off = false;
    fetch(`/api/data-building/builds?${new URLSearchParams({ actor: ctx.actor, view: "run", id: fromRun })}`, { cache: "no-store" }).then((r) => r.json()).then((j: { run?: { name?: string; profileId?: string; icp?: Record<string, unknown> } }) => {
      if (off || !j.run) return;
      const saved = profiles.find((p) => p.id === j.run?.profileId);
      const icpIn = (j.run.icp || {}) as Partial<IcpProfileDto>;
      const src = saved || ({ ...icpIn, id: "", name: String(j.run.name || ""), industries: icpIn.industries || [], locations: icpIn.locations || [], technologies: [], sizeMin: icpIn.sizeMin ?? null, sizeMax: icpIn.sizeMax ?? null, revenueMin: icpIn.revenueMin ?? null, revenueMax: icpIn.revenueMax ?? null } as IcpProfileDto);
      if (src.industries?.length) setIcp(draftFromProfile(src));
      setSeeded(fromRun);
    }).catch(() => setSeeded(fromRun));
    return () => { off = true; };
  }, [journey, fromRun, seeded, profilesResp.data, profiles, ctx.actor]);

  const leadsOnly = journey === "enrich" && !!leads && !accounts;
  const noPeople = leadsOnly || (journey === "enrich" && skipLeads);
  const pickMode = journey === "enrich" && !leadsOnly && !skipLeads && scoring && leadMode === "selected";
  const steps: Step[] = journey === "generate"
    ? [
      { key: "target", title: "Target companies", sub: "Who to find" },
      { key: "review", title: "Review", sub: "Harvin finds and scores the companies" },
      { key: "pick", title: "Pick companies", sub: "Choose which companies get people" },
      { key: "leads", title: "People", sub: "Job titles, location and details" },
    ]
    : noPeople
      ? [
        { key: "upload", title: "Upload", sub: leadsOnly ? "Your people sheet and the columns to fill" : "Your sheet and the columns to fill" },
        { key: "review", title: "Review", sub: "Confirm and fill the gaps" },
      ]
      : [
        { key: "upload", title: "Upload", sub: "Your sheet and the columns to fill" },
        { key: "titles", title: "Job titles", sub: "The roles to find, in priority order" },
        { key: "review", title: "Review", sub: "Confirm and run the enrichment" },
        ...(pickMode && runId ? [{ key: "pick" as const, title: "Pick companies", sub: "Choose which companies get people" }] : []),
      ];
  const cur = steps[Math.min(step, steps.length - 1)]?.key || "upload";
  const final = cleanDraft(journey === "generate" ? withFreeCriteria(icp) : icp);
  const addons = journey === "generate" ? Array.from(new Set(final.criteria.map((k) => CRITERION_ADDON[k]).filter((k): k is string => !!k))) : [];
  const addonLabels = ACCOUNT_FIELDS.filter((f) => addons.includes(f.key)).map((f) => f.label);

  const acctRows = useMemo(() => (accounts ? canonicalRows("accounts", accounts) : []), [accounts]);
  const leadRows = useMemo(() => (leads ? canonicalRows("leads", leads) : []), [leads]);
  const acctDomains = new Set(acctRows.map((r) => normDomain(r.domain || "")).filter(Boolean));
  const leadDomains = new Set(leadRows.map((r) => normDomain(r.company_domain || r.email || "")).filter(Boolean));
  const allAccounts = new Set([...acctDomains, ...leadDomains]).size;
  const fromLeads = Array.from(leadDomains).filter((d) => !acctDomains.has(d)).length;
  const acctCov = accounts ? coverage("accounts", accounts) : [];
  const leadCov = leads ? coverage("leads", leads) : [];
  const leadKeys = leads ? fieldsFor("leads", leads).map((f) => f.key).filter((k) => !k.startsWith(ACCT_PREFIX)) : [];
  const leadAcctKeys = leads ? fieldsFor("leads", leads).map((f) => f.key).filter((k) => k.startsWith(ACCT_PREFIX)).map((k) => k.slice(ACCT_PREFIX.length)) : [];
  const accountsFromLeads = (() => {
    if (!leads || leadAcctKeys.length === 0) return [];
    const by = new Map<string, Record<string, string>>();
    for (const r of leadRows) {
      const d = normDomain(r.company_domain || r.email || "");
      if (!d) continue;
      const row = by.get(d) || { domain: d, ...(r.company_name ? { company_name: r.company_name } : {}) };
      for (const k of leadAcctKeys) { const v = r[`${ACCT_PREFIX}${k}`]; if (v && !row[k]) row[k] = v; }
      by.set(d, row);
    }
    return Array.from(by.values()).filter((row) => Object.keys(row).some((k) => k !== "domain" && k !== "company_name"));
  })();
  const emailGaps = leads && leadKeys.includes("email") ? leadRows.filter((r) => !r.email).length : 0;
  const phoneGaps = leads && leadKeys.includes("phone") ? leadRows.filter((r) => !r.phone).length : 0;
  const liGaps = leads && leadKeys.includes("linkedin_url") ? leadRows.filter((r) => !r.linkedin_url).length : 0;
  const findsLeads = journey === "enrich" && !noPeople && !pickMode;
  const premiumPerAccount = accounts ? fieldsFor("accounts", accounts).filter((f) => f.premium).reduce((n, f) => n + premiumPrice(f.key), 0) : 0;
  const creditCap = premiumPerAccount * allAccounts;
  const researchCap = scoring ? Math.max(0, allAccounts - PREVIEW_COMPANIES) * CREDIT_RATES.companyResearch : 0;
  const estimate = estimateMinutes({ journey, accounts: allAccounts, leadSearchAccounts: Math.min(400, journey === "generate" ? 400 : findsLeads ? allAccounts : 0), linkedinGaps: liGaps + emailGaps + phoneGaps, scoring: true });
  const gaps = [...acctCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Account" })), ...leadCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Lead" }))];

  function validate(key: Step["key"]): boolean {
    const e: Record<string, string> = {};
    if (key === "upload") {
      if (!accounts && !leads) e.upload = "Upload an accounts sheet, a leads sheet, or both.";
      const probs = [...(accounts ? uploadProblems("accounts", accounts) : []), ...(leads ? uploadProblems("leads", leads) : [])];
      if (probs.length) e.upload = probs[0];
      if (scoring && !profileId) e.profile = "Choose the Target Profile to score these companies against.";
    }
    if (key === "titles" && titles.length === 0) e.titles = "Add at least one lead title.";
    if (key === "target") Object.assign(e, targetingErrors(withFreeCriteria(icp)));
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function goTo(n: number) {
    for (let i = 0; i < n; i++) if (!validate(steps[i].key)) { setStep(i); return; }
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function findLeads() {
    if (titles.length === 0) { setErrors({ titles: "Add at least one job title." }); return; }
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      actor: ctx.actor, action: "findLeads", id: runId, domains: chosen,
      lead: { titles, leadLocations: leadPlaces.map(countryCode).filter(Boolean), leadsPerAccount: perAccount, profileFields: { leads: collectLeads, accounts: collectAccts } },
    }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    ctx.say(!!r?.ok, j.message || j.error || "Could not start the lead search.");
    if (r?.ok) { ctx.refresh(); onStarted(runId); }
  }

  async function submit() {
    if (runId) { setStep(steps.length - 1); return; }
    for (let i = 0; i < steps.length - 1; i++) if (!validate(steps[i].key)) { setStep(i); return; }
    if (needSellsTo && !pickedSellsTo) { ctx.say(false, `Pick who ${forProfile?.own ? "your" : `${forProfile?.name || "this company"}'s`} customers are, at the top of this page.`); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true);
    const mapOut = (u: SheetUpload | null, kind: "accounts" | "leads") => u ? {
      fileName: u.fileName,
      mapping: Object.fromEntries(Object.entries(u.mapping).filter(([, v]) => v?.column).map(([k, v]) => [k, resolveColumn(u.headers, v) || v?.column || ""])),
      missing: (kind === "accounts" ? acctCov : leadCov).filter((c) => c.pct < 100).map((c) => c.label),
    } : null;
    const body = journey === "generate"
      ? { journey, scoring: true, leadMode: "selected", profileId: final.profileId, icp: { ...final, titles: [], description: final.customerProfile, leadLocations: [], leadsPerAccount: perAccount }, ...(addons.length ? { fields: { accounts: [...ACCOUNT_FIELDS.filter((f) => !f.optional).map((f) => f.key), ...addons], leads: [] } } : {}), profileFields: { leads: [], accounts: [] } }
      : {
        journey, scoring, profileId: scoring ? profileId : "", leadMode: noPeople ? "none" : scoring ? leadMode : "all",
        icp: { titles: noPeople ? [] : titles, leadLocations: leadCodes, leadsPerAccount: perAccount },
        accounts: accounts ? acctRows : accountsFromLeads, leads: leadRows, uploads: { accounts: mapOut(accounts, "accounts"), leads: mapOut(leads, "leads") },
        fields: {
          accounts: accounts ? fieldsFor("accounts", accounts).map((f) => f.key) : leadAcctKeys.length ? Array.from(new Set([...ACCOUNT_FIELDS.filter((f) => !f.optional).map((f) => f.key), ...leadAcctKeys])) : [],
          leads: leadKeys,
        },
        customFields: accounts?.custom || [],
        profileFields: { leads: collectLeads, accounts: collectAccts },
        leadCustomFields: leads?.custom || [],
      };
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "create", companyProfileId: forProfile?.id || "own", ...(needSellsTo && pickedSellsTo ? { sellsTo: pickedSellsTo } : {}), ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) {
      if (j.code === UPGRADE_CODE) { requestUpgrade(j.error); return; }
      if (j.code === "insufficient_credits") { setNoCredits({ need: Number(j.need) || 0, balance: Number(j.balance) || 0 }); return; }
      ctx.say(false, j.error || "Could not start.");
      return;
    }
    ctx.refresh();
    if (needSellsTo) setCtxVersion((v) => v + 1);
    if (pickMode) { setRunId(String(j.id)); setStep(3); setMaxStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (journey === "generate") { setRunId(String(j.id)); setStep(2); setMaxStep(2); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    onStarted(String(j.id));
  }

  if (company.ready && !company.filled) {
    return <CompanyProfile ctx={ctx} first onDone={() => setCtxVersion((v) => v + 1)} onBack={onExit} />;
  }

  const leadCodes = leadPlaces.map(countryCode).filter(Boolean);
  const perAccountBlock = (
    <Section title="People per company" sub={company.plan.free ? `How many people Harvin finds at each company, following your job title order. The Free plan finds up to ${FREE_LEADS_PER_COMPANY}; upgrade for up to ${MAX_LEADS_PER_COMPANY}.` : `How many people Harvin finds at each company, following your job title order. Up to ${MAX_LEADS_PER_COMPANY} per company.`}>
      <PeoplePerCompany value={perAccount} onChange={setPerAccount} free={!!company.plan.free} className="h-9 w-[220px] px-2.5 rounded-md border border-slate-200 text-[13.5px]" />
    </Section>
  );
  const leadLocationBlock = (
    <Section title="People location" sub="Only find people whose LinkedIn profile is in these countries. Leave empty to search everywhere.">
      <div className="max-w-[640px]">
        <TagInput value={leadPlaces} onChange={setLeadPlaces} options={COUNTRIES.map((c) => c.name)} placeholder="Anywhere" addLabel="Add country" />
      </div>
    </Section>
  );
  const chipGroup = (title: string, all: typeof LEAD_PROFILE, on: string[], set: (v: string[]) => void) => (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <p className="text-[13px] font-medium text-slate-800">{title}</p>
        <span className="text-[12px] text-slate-400 tabular-nums">{on.length} of {all.length}</span>
        <button type="button" onClick={() => set(on.length === all.length ? [] : all.map((f) => f.key))} className="ml-auto text-[12.5px] font-medium text-slate-500 hover:text-slate-900">{on.length === all.length ? "Clear all" : "Select all"}</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {all.map((f) => {
          const sel = on.includes(f.key);
          return (
            <button key={f.key} type="button" aria-pressed={sel} onClick={() => set(sel ? on.filter((k) => k !== f.key) : [...on, f.key])}
              className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[12.5px] font-medium", sel ? "border-slate-400 bg-slate-100 text-slate-900" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50")}>
              {sel && <Check size={12} />}{f.label}
            </button>
          );
        })}
      </div>
    </div>
  );
  const collectBlock = (
    <Section title="Details to collect" sub="Read from each person's and company's LinkedIn profile. Included in your credits.">
      <div className="space-y-5">
        {chipGroup("Lead details", LEAD_PROFILE, collectLeads, setCollectLeads)}
        {chipGroup("Company details", ACCOUNT_PROFILE, collectAccts, setCollectAccts)}
      </div>
    </Section>
  );
  const isLast = cur === "review";
  const nextLabel = isLast
    ? journey === "generate" ? (runId ? "Back to companies" : "Find companies") : noPeople ? (skipLeads ? "Score companies" : "Start enrichment") : pickMode ? (runId ? "Back to company picker" : "Score companies") : "Start enrichment"
    : "Continue";

  const scoreBlock = (
    <section className="rounded-lg border border-slate-200 px-4 py-3">
      <p className="text-[13.5px] font-medium text-slate-900">Target Profile</p>
      <p className="text-[12.5px] text-slate-500">Every company is scored 0–100 against this profile, and its details are filled.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {profiles.length > 0 ? (
          <span className="relative">
            <select value={profileId} onChange={(e) => { setProfileId(e.target.value || "-"); setTitlesTouched(false); }} aria-label="Target Profile to score against"
              className={cx("appearance-none h-8 min-w-[240px] pl-2.5 pr-8 rounded-md border bg-white text-[13px] text-slate-800 focus:outline-none focus:border-slate-400", errors.profile ? "border-rose-300" : "border-slate-200")}>
              <option value="">Choose a Target Profile…</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </span>
        ) : <span className="text-[13px] text-slate-600">You don&apos;t have a Target Profile yet.</span>}
        {profile && <button type="button" onClick={() => setModal("edit")} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"><Pencil size={13} />Edit</button>}
        <button type="button" onClick={() => setModal("new")} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"><Plus size={14} />New profile</button>
        {profile && <span className="w-full text-[12px] text-slate-500">{[profile.industries.slice(0, 3).join(", "), profile.locations.slice(0, 2).join(", "), range(profile.sizeMin, profile.sizeMax, false, " employees")].filter(Boolean).join(" · ")}</span>}
        {errors.profile && <p className="w-full text-[12.5px] text-rose-600">{errors.profile}</p>}
      </div>
    </section>
  );

  const peopleBlock = (
    <section className={cx("rounded-lg border px-4 py-3 flex flex-wrap items-center gap-3", skipLeads ? "border-[#C94C1E]/40 bg-[#C94C1E]/5" : "border-slate-200")}>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-slate-900">{skipLeads ? "Skipping people finding" : "Find people at each company"}</span>
        <span className="block text-[12.5px] text-slate-500">{skipLeads ? "Harvin only fills company details and scores each company. You can find people later from the list." : "Harvin finds the people you choose next, following your job title order."}</span>
      </span>
      {skipLeads
        ? <SecondaryButton onClick={() => { setSkipLeads(false); setErrors({}); }}><Plus size={14} />Find people too</SecondaryButton>
        : <SecondaryButton onClick={() => { setSkipLeads(true); setErrors({}); }}>Skip finding people</SecondaryButton>}
    </section>
  );

  return (
    <div className="w-full min-w-0">
      <div className="flex items-center justify-between gap-4 mb-4">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900"><ArrowLeft size={14} />Data Building</button>
        <HeadCorner />
      </div>
      <div className="mb-4">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">{journey === "enrich" ? "Enrich existing data" : "Create a new list"}</h1>
        <p className="text-[13.5px] text-slate-500 mt-1">{journey === "enrich" ? "Upload your companies or people. Harvin fills the gaps, scores each company and finds the right people." : "Describe the companies you want. Harvin finds and scores them, then finds the people you choose."}</p>
      </div>
      {company.profiles.length > 0 && !runId && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <span className="text-[13px] font-medium text-slate-700">Building this list for</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Company this list is for">
            {company.profiles.map((p) => {
              const on = forProfile?.id === p.id;
              return (
                <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => setForCompany(p.id)} disabled={!p.context.overview}
                  title={p.context.overview ? undefined : "Fill in this Company Profile first"}
                  className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                    on ? "border-[#C94C1E] bg-[#C94C1E]/10 text-[#C94C1E]" : "border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900")}>
                  {on && <Check size={13} strokeWidth={2.5} />}{p.own ? `${p.name} (you)` : p.name}
                </button>
              );
            })}
            {company.data?.head && (
              <Link href="/data-building?tab=company" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-dashed border-slate-300 text-[13px] font-medium text-slate-600 hover:border-[#C94C1E] hover:text-[#C94C1E]">
                <Plus size={13} />Add a company profile
              </Link>
            )}
          </div>
        </div>
      )}

      {needSellsTo && !runId && forProfile && (
        <div className="mb-4 rounded-lg border border-[#C94C1E]/40 bg-[#C94C1E]/[0.04] px-4 py-3.5">
          <p className="text-[13.5px] font-semibold text-slate-900">Who are {forProfile.own ? "your" : `${forProfile.name}'s`} customers?<span className="text-rose-500 ml-0.5">*</span></p>
          <p className="text-[12.5px] text-slate-500 mt-0.5 mb-3">Asked once and saved to the Company Profile. Harvin never recommends the other kind, so a B2B seller won&apos;t get consumer apps like PhonePe or Paytm.</p>
          <SellsToPicker value={pickedSellsTo} onChange={(v) => setAskedSellsTo((a) => ({ ...a, [forProfile.id]: v }))} />
        </div>
      )}

      <Stepper steps={steps} step={step} maxStep={maxStep} locked={!!runId} openFrom={journey === "generate" ? 2 : Infinity} onGo={(i) => (runId ? (setStep(i), window.scrollTo({ top: 0, behavior: "smooth" })) : goTo(i))} />

      <div className="min-w-0 space-y-4">
        {cur === "upload" && (
          <>
            <Section title={accounts ? "Match your columns" : leads ? "Match your columns" : "Upload a file"}
              sub={accounts || leads ? "Check each field points at the right column. Remove what you don't need, or add columns for Harvin to fill." : "Use your own file. No template needed."}
              action={!accounts && !leads ? (
                <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100" role="tablist" aria-label="What are you uploading">
                  {([["accounts", "Companies"], ["leads", "People"]] as const).map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={uploadKind === k} onClick={() => setUploadKind(k)}
                      className={cx("h-7 px-3.5 rounded text-[12.5px] font-medium transition-colors", uploadKind === k ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-slate-500 hover:text-slate-900")}>{label}</button>
                  ))}
                </div>
              ) : undefined}>
              <div className="space-y-4">
                {(accounts || (!leads && uploadKind === "accounts")) && <SheetCard kind="accounts" value={accounts} onChange={setAccounts} onError={(m) => ctx.say(false, m)} />}
                {(leads || (!accounts && uploadKind === "leads")) && <SheetCard kind="leads" value={leads} onChange={setLeads} onError={(m) => ctx.say(false, m)} />}
                {accounts && scoreBlock}
                {accounts && peopleBlock}
                {!accounts && !leads && (profilesResp.data?.summary?.accounts || 0) > 0 && <p className="text-[12px] text-slate-500">Your workspace has {(profilesResp.data?.summary.accounts || 0).toLocaleString()} companies. Matching companies are updated, not duplicated.</p>}
                {leadsOnly && scoreBlock}
                {leadsOnly && <p className="text-[12.5px] text-slate-500">Harvin fills each lead&apos;s account details from its company domain{fromLeads ? ` (${fromLeads.toLocaleString()} companies)` : ""}.</p>}
                {errors.upload && <p className="text-[13px] text-rose-600">{errors.upload}</p>}
              </div>
            </Section>
          </>
        )}

        {cur === "titles" && (
          <>
            <Section title="Job titles" sub="Rank the roles to find at each company. Harvin searches in this order and stops once it has the number of people you choose below, so put the most important role first.">
              <TitlesField value={titles} onChange={(v) => { setTitles(v); setTitlesTouched(true); }} error={errors.titles} />
            </Section>
            {perAccountBlock}
            {leadLocationBlock}
            {collectBlock}
          </>
        )}

        {cur === "target" && (
          <IcpForm variant="targeting" value={icp} onChange={setIcp} errors={errors} />
        )}

        {cur === "pick" && runId && (journey === "generate"
          ? <BuildPick ctx={ctx} runId={runId} onDone={() => onStarted(runId)} onPicked={(d) => { setChosen(d); setStep(3); setMaxStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          : <BuildPick ctx={ctx} runId={runId} onDone={() => onStarted(runId)} />)}

        {cur === "leads" && runId && (
          <>
            <Section title="Job titles" sub={`Rank the roles to find at each of the ${chosen.length.toLocaleString()} accounts you picked. Harvin searches in this order; if a title isn't at a company, it finds the closest person who handles it.`}>
              <TitlesField value={titles} onChange={(v) => { setTitles(v); setTitlesTouched(true); }} error={errors.titles} />
            </Section>
            {perAccountBlock}
            {leadLocationBlock}
            {collectBlock}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <SecondaryButton onClick={() => setStep(2)}><ArrowLeft size={14} />Back to accounts</SecondaryButton>
              <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Up to {(chosen.length * perAccount).toLocaleString()} leads · finding leads is free.</span>
              <PrimaryButton onClick={() => void findLeads()} busy={busy}>Find leads for {chosen.length.toLocaleString()} account{chosen.length === 1 ? "" : "s"}</PrimaryButton>
            </div>
          </>
        )}

        {cur === "review" && (
          <>
            {journey === "generate" ? (
              <>
                <Section title="Target companies">
                  <dl>
                    <Row k="Industries" v={final.industries.join(", ")} />
                    {final.locations.length > 0 && <Row k="Geography" v={final.locations.join(", ")} />}
                    {range(final.sizeMin, final.sizeMax) && <Row k="Company size" v={range(final.sizeMin, final.sizeMax, false, " employees")} />}
                    {range(final.revenueMin, final.revenueMax) && <Row k="Annual revenue" v={range(final.revenueMin, final.revenueMax, true)} />}
                    {range(final.mauMin, final.mauMax) && <Row k="MAU" v={range(final.mauMin, final.mauMax)} />}
                    {final.fundingStages.length > 0 && <Row k="Funding stage" v={final.fundingStages.join(", ")} />}
                    {final.businessModel && <Row k="Business model" v={final.businessModel} />}
                    {range(final.storesMin, final.storesMax) && <Row k="Store count" v={range(final.storesMin, final.storesMax)} />}
                    {final.categories.length > 0 && <Row k="Category" v={final.categories.join(", ")} />}
                    {addons.length > 0 && <Row k="Premium columns" v={<>{addonLabels.join(", ")}<br /><span className="text-slate-500 text-[12.5px]">{addons.map((k) => `${ACCOUNT_FIELDS.find((f) => f.key === k)?.label} ${premiumPrice(k)}`).join(" + ")} credit{addons.reduce((n, k) => n + premiumPrice(k), 0) === 1 ? "" : "s"} per account where a value is found.</span></>} />}
                    <Row k={forProfile && !forProfile.own ? "Built for" : "Your company"} v={<>{forProfile && !forProfile.own ? <><span className="font-medium">{forProfile.name}</span><br />{forProfile.context.overview}</> : company.context.overview}<br /><span className="text-slate-500 text-[12.5px]">From the Company Profile.</span></>} />
                  </dl>
                </Section>

              </>
            ) : (
              <Section title="Uploaded data">
                <dl>
                  {accounts && <Row k="Accounts sheet" v={<>{accounts.fileName} · {acctRows.length.toLocaleString()} accounts<br /><span className="text-slate-500 text-[12.5px]">{acctCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  {leads && <Row k="Leads sheet" v={<>{leads.fileName} · {leadRows.length.toLocaleString()} leads{fromLeads ? ` (${fromLeads} companies from leads)` : ""}<br /><span className="text-slate-500 text-[12.5px]">{leadCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  <Row k="Fields to fill" v={gaps.length ? gaps.map((c) => `${c.kind} ${c.label.toLowerCase()} (${c.column ? `${100 - c.pct}% empty` : "missing"})`).join(", ") : "None"} />
                  <Row k="Scoring" v={`Against ${profile?.name || "your Target Profile"}`} />
                  {!noPeople && <Row k="Job titles" v={titles.map((t, i) => `${i + 1}. ${t}`).join("  ")} />}
                  {!noPeople && <Row k="People per company" v={pickMode ? `Up to ${perAccount} at each company you pick` : `Up to ${perAccount}`} />}
                  {!noPeople && <Row k="Lead location" v={leadPlaces.length ? leadPlaces.join(", ") : "Anywhere"} />}
                  {!leadsOnly && <Row k="Lead search" v={skipLeads ? "Skipped. Find people later from the list" : pickMode ? "Score first; you choose which accounts get leads" : "Find leads for every account"} />}
                </dl>
                <p className="text-[12.5px] text-slate-500 mt-3">Values Harvin can&apos;t confirm are marked as estimates. Anything it can&apos;t find stays empty.</p>
              </Section>
            )}
            {leadsOnly && collectBlock}
            <Section title="Expected output">
              <dl>
                {journey === "enrich" ? (
                  <>
                    <Row k="Accounts" v={`${allAccounts.toLocaleString()}, details filled${scoring ? " and each scored against your Target Profile" : ""}`} />
                    {!leadsOnly && <Row k="Leads" v={skipLeads ? "None. You chose to skip finding people" : pickMode ? "None yet. You pick the accounts after scoring" : `Up to ${perAccount} per account, following your title order`} />}
                    {leads && <Row k="Your leads" v={[`${leadRows.length.toLocaleString()} linked to their accounts`, liGaps ? `LinkedIn searched for ${liGaps.toLocaleString()}` : "", emailGaps ? `emails searched for ${emailGaps.toLocaleString()}` : "", phoneGaps ? `phone numbers searched for ${phoneGaps.toLocaleString()}` : ""].filter(Boolean).join("; ")} />}
                  </>
                ) : (
                  <>
                    <Row k="Accounts" v="Every company that matches your Target Profile, each scored 0–100. Companies already found by earlier lists for this Target Profile are skipped." />
                    <Row k="Leads" v="None yet. After Harvin finds and scores the accounts, you pick the ones you want and choose the job titles, people location and lead details." />
                    <Row k="Excluded" v="Active customers, existing domains, Do Not Contact and your own company" />
                  </>
                )}
                {company.plan.free && <Row k="Free plan" v={<>Searches are free on the free plan. You&apos;ll see the top {company.plan.preview || PREVIEW_COMPANIES} companies of each search with the reasons they fit, and their leads.<br /><span className="text-slate-500 text-[12.5px]">You have {(company.plan.balance || 0).toLocaleString()} credits{company.plan.freeReveals ? ` and ${company.plan.freeReveals} free contact reveals` : ""} for emails and phone numbers. Upgrade to see every company and export.</span></>} />}
                <Row k="Credits" v={<>{journey === "enrich" ? `Up to ${(creditCap + researchCap).toLocaleString()} credits${emailGaps ? `, plus ${CREDIT_RATES.verifiedEmail} per email found` : ""}${phoneGaps ? `, plus ${CREDIT_RATES.phone} per phone found` : ""}` : company.plan.free ? "Free preview" : `${CREDIT_RATES.companyResearch} credits per company researched and scored, after the first ${PREVIEW_COMPANIES}`}<br /><span className="text-slate-500 text-[12.5px]">{journey === "enrich" ? `${scoring ? `Each company scored uses ${CREDIT_RATES.companyResearch} credits (the first ${PREVIEW_COMPANIES} are free). ` : ""}Standard research columns use ${CREDIT_RATES.standardField} credit per company and deep-research columns (store count, MAU, location count) ${CREDIT_RATES.deepField}, only where a value is found. Industry, employee size, revenue and location are free. Finding people is free.` : `Harvin researches up to ${DISCOVER_BATCH_SIZE.toLocaleString()} companies per batch and stops when your credits run out. Finding people is free.${addons.length ? ` Your research criteria (${addonLabels.join(", ")}) also use credits per company where a value is found; the list needs enough credits for the first ${PREMIUM_CHECK_ACCOUNTS.toLocaleString()} companies to start.` : ""}`}</span></>} />
                <Row k="Estimated time" v={`About ${estimate < 60 ? `${estimate} minutes` : `${Math.round(estimate / 6) / 10} hours`}. Runs in the background.${health.busy ? " The enrichment service is busy, so it may start a little later." : ""}${health.down ? " The enrichment service isn't responding; the job starts when it's back." : ""}`} />
              </dl>
            </Section>
          </>
        )}

        {cur !== "pick" && cur !== "leads" && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
            {step === 0 ? <SecondaryButton onClick={onExit}>Cancel</SecondaryButton> : <SecondaryButton onClick={() => setStep(step - 1)}><ArrowLeft size={14} />Back</SecondaryButton>}
            {isLast && pickMode && !runId && <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Starts scoring now. No people are searched until you pick companies.</span>}
            <span className="inline-flex items-center gap-2">
              {cur === "titles" && <SecondaryButton onClick={() => { setSkipLeads(true); setErrors({}); setMaxStep((m) => Math.max(m, 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Skip finding people</SecondaryButton>}
              <PrimaryButton onClick={isLast ? () => void submit() : () => goTo(step + 1)} busy={busy}>{nextLabel}</PrimaryButton>
            </span>
          </div>
        )}
      </div>

      {noCredits && (
        <Modal title="Insufficient credits" subtitle="This list can't start with your current balance." onClose={() => setNoCredits(null)} width={520}
          footer={<><SecondaryButton onClick={() => setNoCredits(null)}>Close</SecondaryButton><PrimaryButton onClick={() => { window.location.href = withBase("/billing"); }}>Add credits</PrimaryButton></>}>
          <div className="space-y-3 text-[13.5px] text-slate-700">
            {noCredits.need > 0 && <p>This list needs up to <strong>{noCredits.need.toLocaleString()} credits</strong> to start.</p>}
            <p>Your team has <strong>{noCredits.balance.toLocaleString()} credits</strong> left.</p>
            <p className="text-slate-500 text-[12.5px]">Add credits from Account &amp; Billing, then try again.</p>
          </div>
        </Modal>
      )}
      {modal && (
        <ProfileModal ctx={ctx} profile={modal === "edit" ? profile : null} onClose={() => setModal("")}
          onSaved={(id) => { setModal(""); setProfilesVersion((v) => v + 1); if (id) { setProfileId(id); setTitlesTouched(false); } }} />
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
