"use client";

import { createPortal } from "react-dom";
import { GlideTabs } from "@/components/ui/motion";
import UploadColumns from "@/components/enterprise/data-building/upload-columns";
import { withBase } from "@/lib/base-path";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Loader2, Lock, Pencil, Plus, Search } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { cx } from "@/components/enterprise/head/kit";
import { useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import IcpForm, { CRITERION_ADDON, EMPTY_ICP, Section, TitlesField, cleanDraft, draftFromProfile, targetingErrors, withFreeCriteria, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import SheetCard, { ACCT_PREFIX, canonicalRows, coverage, fieldsFor, uploadProblems, type SheetUpload } from "@/components/enterprise/data-building/column-mapper";
import { markWelcomeSeen, welcomeSeen } from "@/components/enterprise/onboarding/get-started";
import CompanyProfile, { NewCompany, SellsToPicker, useCompanyContext, type CompanyProfileRow } from "@/components/enterprise/data-building/company-profile";
import { sellsToOf } from "@/lib/enterprise/data-building-rules";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { ACCOUNT_FIELDS, DEFAULT_TITLES, LEAD_FIELDS, PREMIUM_CHECK_ACCOUNTS, estimateMinutes, normDomain, premiumPrice, resolveColumn } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, FREE_LEADS_PER_COMPANY, creditsLabel, LOOKALIKE_RATE_TEXT, MAX_LEADS_PER_COMPANY, PREVIEW_COMPANIES, PEOPLE_RATE_TEXT, SCORING_RATE_TEXT, peopleCredits, scoringCredits } from "@/lib/enterprise/pricing";

const DISCOVER_BATCH_SIZE = 6000;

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

const COUNTRY_ALIASES: Record<string, string> = {
  us: "United States", usa: "United States", "u.s.": "United States", "u.s.a.": "United States", america: "United States", "united states of america": "United States",
  uk: "United Kingdom", "u.k.": "United Kingdom", england: "United Kingdom", britain: "United Kingdom", "great britain": "United Kingdom",
  uae: "United Arab Emirates", emirates: "United Arab Emirates", dubai: "United Arab Emirates", korea: "South Korea", bharat: "India",
};
const profileTokens = (s: string) => String(s || "").split(/[\n,;|]+/).map((x) => x.replace(/^[\s\-•*\d.)]+/, "").trim()).filter(Boolean);

export function titlesFromProfile(c: { topTitles?: string; leadTargets?: string }): string[] {
  const pick = (s?: string) => profileTokens(s || "").filter((t) => t.length <= 60);
  const top = pick(c.topTitles);
  return Array.from(new Set(top.length ? top : pick(c.leadTargets))).slice(0, 25);
}

export function countriesFromProfile(regions?: string): string[] {
  const out: string[] = [];
  for (const raw of profileTokens(regions || "")) {
    const t = raw.toLowerCase().replace(/\s+/g, " ");
    const hit = COUNTRIES.find((c) => c.name.toLowerCase() === t)?.name || COUNTRY_ALIASES[t] || (/^[a-z]{2}$/.test(t) ? COUNTRIES.find((c) => c.code === t.toUpperCase())?.name : "");
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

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
      className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-[#8B2E3A] text-white text-[13px] font-medium hover:bg-[#70232E] disabled:opacity-60">
      {busy && <Loader2 size={14} className="animate-spin" />}{children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-md border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">{children}</button>;
}

export default function BuildWizard({ ctx, journey, fromRun = "", lookalike = "", startLookalike = false, uploadKind: initialKind = "accounts", embedded = false, pickerSlot = null, onExit, onStarted }: { ctx: Ctx; journey: "enrich" | "generate"; fromRun?: string; lookalike?: string; startLookalike?: boolean; uploadKind?: "accounts" | "leads"; embedded?: boolean; pickerSlot?: HTMLElement | null; onExit: () => void; onStarted: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [icp, setIcp] = useState<IcpDraft>(journey === "generate" ? { ...EMPTY_ICP, criteria: [] } : EMPTY_ICP);
  const [accounts, setAccounts] = useState<SheetUpload | null>(null);
  const [leads, setLeads] = useState<SheetUpload | null>(null);
  const [scoreAccounts, setScoreAccounts] = useState(false);
  const scoring = scoreAccounts;
  const [skipProfile, setSkipProfile] = useState(() => welcomeSeen(ctx.actor));
  const [skipLeads, setSkipLeads] = useState(false);
  const [ownTitles, setTitles] = useState<string[]>(DEFAULT_TITLES);
  const [leadMode] = useState<"all" | "selected">("all");
  const [leadPlaces, setLeadPlaces] = useState<string[]>([]);
  const [perAccount, setPerAccount] = useState(FREE_LEADS_PER_COMPANY);
  const [uploadKind, setUploadKind] = useState<"accounts" | "leads">(initialKind);
  const collectLeads = LEAD_PROFILE.map((f) => f.key);
  const collectAccts = ACCOUNT_PROFILE.map((f) => f.key);
  const [runId, setRunId] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [ctxVersion, setCtxVersion] = useState(0);
  const [noCredits, setNoCredits] = useState<{ need: number; balance: number } | null>(null);
  const company = useCompanyContext(ctx.actor, ctxVersion);
  const [forCompany, setForCompany] = useState("own");
  const forProfile = company.profiles.find((p) => p.id === forCompany) || company.profiles[0];
  const [askedSellsTo, setAskedSellsTo] = useState<Record<string, string>>({});
  const needSellsTo = !!forProfile && !sellsToOf(forProfile.context.sellsTo);
  const pickedSellsTo = forProfile ? sellsToOf(askedSellsTo[forProfile.id]) : "";
  const profilesResp = useDb<Base & { profiles: Array<IcpProfileDto>; summary: Summary }>(ctx.actor, { view: "profiles" }, 0);
  const health = useHealth(ctx.actor);
  const profiles = useMemo(() => profilesResp.data?.profiles || [], [profilesResp.data]);
  const titles = ownTitles;
  const [addingProfile, setAddingProfile] = useState(false);
  const [appliedProfile, setAppliedProfile] = useState("");
  const profileKey = forProfile ? `${forProfile.id}|${forProfile.context.topTitles}|${forProfile.context.leadTargets}|${forProfile.context.leadRegions}` : "";
  if (forProfile && profileKey !== appliedProfile) {
    setAppliedProfile(profileKey);
    const t = titlesFromProfile(forProfile.context);
    setTitles(t.length ? t : DEFAULT_TITLES);
    setLeadPlaces(countriesFromProfile(forProfile.context.leadRegions));
  }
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
      { key: "review", title: "Review", sub: "Harvin finds the companies" },
    ]
    : noPeople
      ? [
        { key: "upload", title: "Upload", sub: leadsOnly ? "Your people file and the columns to fill" : "Your file and the columns to fill" },
        { key: "review", title: "Review", sub: "Confirm and fill the gaps" },
      ]
      : [
        { key: "upload", title: "Upload", sub: "Your file and the columns to fill" },
        { key: "titles", title: "Job titles", sub: "The roles to find, in priority order" },
        { key: "review", title: "Review", sub: "Confirm and run the enrichment" },
        ...(pickMode && runId ? [{ key: "pick" as const, title: "Pick companies", sub: "Choose which companies get people" }] : []),
      ];
  const cur = steps[Math.min(step, steps.length - 1)]?.key || "upload";
  const final = cleanDraft(journey === "generate" ? withFreeCriteria(icp) : icp);
  const scoreProfile = journey === "generate" ? company.profiles.find((p) => p.id === final.profileId) || forProfile : forProfile;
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
  const premiumPicked = accounts ? fieldsFor("accounts", accounts).filter((f) => f.premium) : [];
  const enrichCreditNote = [
    scoring ? `Scoring uses ${SCORING_RATE_TEXT}.` : "",
    premiumPicked.length ? `${premiumPicked.map((f) => `${f.label} ${premiumPrice(f.key)} credit${premiumPrice(f.key) === 1 ? "" : "s"}`).join(", ")} per company, only where a value is found.` : "",
    emailGaps || phoneGaps ? "Emails and phone numbers are charged only when found." : "",
    !noPeople && !pickMode ? `Finding people uses ${PEOPLE_RATE_TEXT} where people are found, however many.` : "",
  ].filter(Boolean).join(" ");
  const researchCap = (scoring ? scoringCredits(allAccounts) : 0) + (findsLeads ? peopleCredits(allAccounts) : 0);
  const estimate = estimateMinutes({ journey, accounts: allAccounts, leadSearchAccounts: Math.min(400, journey === "generate" ? 400 : findsLeads ? allAccounts : 0), linkedinGaps: liGaps + emailGaps + phoneGaps, scoring });
  const gaps = [...acctCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Account" })), ...leadCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Lead" }))];

  function validate(key: Step["key"]): boolean {
    const e: Record<string, string> = {};
    if (key === "upload") {
      if (!accounts && !leads) e.upload = "Upload a company file, a people file or both.";
      const probs = [...(accounts ? uploadProblems("accounts", accounts) : []), ...(leads ? uploadProblems("leads", leads) : [])];
      if (probs.length) e.upload = probs[0];
    }
    if (key === "titles" && titles.length === 0) e.titles = "Add at least one job title.";
    if (key === "target") Object.assign(e, targetingErrors(withFreeCriteria(icp)));
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function goTo(n: number) {
    for (let i = 0; i < n; i++) if (!validate(steps[i].key)) { setStep(i); return; }
    setStep(n);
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
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't start the lead search. Try again.");
    if (r?.ok) { ctx.refresh(); onStarted(runId); }
  }

  async function submit() {
    if (runId) { setStep(steps.length - 1); return; }
    for (let i = 0; i < steps.length - 1; i++) if (!validate(steps[i].key)) { setStep(i); return; }
    if (needSellsTo && !pickedSellsTo) { ctx.say(false, `Select who ${forProfile?.own ? "your" : `${forProfile?.name || "this company"}'s`} customers are at the top of this page.`); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true);
    const mapOut = (u: SheetUpload | null, kind: "accounts" | "leads") => u ? {
      fileName: u.fileName,
      mapping: Object.fromEntries(Object.entries(u.mapping).filter(([, v]) => v?.column).map(([k, v]) => [k, resolveColumn(u.headers, v) || v?.column || ""])),
      missing: (kind === "accounts" ? acctCov : leadCov).filter((c) => c.pct < 100).map((c) => c.label),
    } : null;
    const body = journey === "generate"
      ? { journey, scoring: scoreAccounts && !noProfile, leadMode: "selected", profileId: final.profileId, icp: { ...final, titles: [], description: final.customerProfile, leadLocations: [], leadsPerAccount: perAccount }, ...(addons.length ? { fields: { accounts: [...ACCOUNT_FIELDS.filter((f) => !f.optional).map((f) => f.key), ...addons], leads: [] } } : {}), profileFields: { leads: [], accounts: [] } }
      : {
        journey, scoring, profileId: "", leadMode: noPeople ? "none" : scoring ? leadMode : "all",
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
      ctx.say(false, j.error || "Couldn't start this list. Try again.");
      return;
    }
    ctx.refresh();
    if (needSellsTo) setCtxVersion((v) => v + 1);
    if (pickMode) { setRunId(String(j.id)); setStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    onStarted(String(j.id));
  }

  const noProfile = company.ready && !company.filled;
  if (noProfile && !skipProfile) {
    return <CompanyProfile ctx={ctx} first onDone={() => setCtxVersion((v) => v + 1)} onBack={onExit} onSkip={() => { markWelcomeSeen(ctx.actor); setSkipProfile(true); setScoreAccounts(false); }} />;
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
  const isLast = cur === "review";
  const lookalikeLocked = !!company.plan.free && journey === "generate" && (startLookalike || !!icp.lookalike);
  const nextLabel = isLast
    ? journey === "generate" ? "Find companies" : noPeople ? (skipLeads ? "Score companies" : "Start enrichment") : pickMode ? (runId ? "Back to company picker" : "Score companies") : "Start enrichment"
    : "Continue";

  const peopleBlock = (
    <section className={cx("rounded-lg border px-4 py-3 flex flex-wrap items-center gap-3", skipLeads ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200")}>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-slate-900">{skipLeads ? "Skipping people search" : "Find people at each company"}</span>
        <span className="block text-[12.5px] text-slate-500">{skipLeads ? "Harvin only fills company details and scores each company. You can find people later from the list." : "Harvin finds the people you choose next, following your job title order."}</span>
      </span>
      {skipLeads
        ? <SecondaryButton onClick={() => { setSkipLeads(false); setErrors({}); }}><Plus size={14} />Find people too</SecondaryButton>
        : <SecondaryButton onClick={() => { setSkipLeads(true); setErrors({}); }}>Skip finding people</SecondaryButton>}
    </section>
  );

  const picker = company.profiles.length > 0 && !runId && forProfile ? (
    <ForCompanyPicker profiles={company.profiles} selected={forProfile} onPick={setForCompany}
      onAdd={company.data?.head ? () => { setAddingProfile(true); window.scrollTo({ top: 0, behavior: "smooth" }); } : undefined} />
  ) : null;
  return (
    <div className="w-full min-w-0">
      {addingProfile && (
        <div>
          <div className="flex items-center justify-between gap-4 mb-4">
            <button type="button" onClick={() => setAddingProfile(false)} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900"><ArrowLeft size={14} />Back to {journey === "enrich" ? "Enrich existing data" : "Create a new list"}</button>
            <HeadCorner />
          </div>
          <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] text-slate-600">Your {journey === "enrich" ? "uploaded file and " : ""}progress are kept. Once you add this company, you go straight back to your list with it selected.</p>
          <NewCompany ctx={ctx} onCancel={() => setAddingProfile(false)} onSaved={(id) => { setAddingProfile(false); if (id) setForCompany(id); setCtxVersion((v) => v + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
        </div>
      )}
      <div className={addingProfile ? "hidden" : undefined}>
      {!embedded && (
      <div className="flex items-center justify-between gap-4 mb-4">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900"><ArrowLeft size={14} />Data Building</button>
        <HeadCorner />
      </div>
      )}
      <div className={cx("flex flex-wrap items-center justify-between gap-x-6 gap-y-3", embedded ? "hidden" : "mb-5")}>
        <div className={cx("min-w-0", embedded && "hidden")}>
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">{journey === "enrich" ? "Enrich existing data" : "Create a new list"}</h1>
          {journey === "enrich" && <p className="text-[13.5px] text-slate-500 mt-1">Upload companies or people. Harvin fills missing data, finds the right contacts and, if you choose, scores every company.</p>}
        </div>
        {!embedded && picker}
      </div>
      {embedded && picker && pickerSlot && createPortal(picker, pickerSlot)}

      {needSellsTo && !runId && forProfile && (
        <div className="mb-4 rounded-lg border border-[#8B2E3A]/40 bg-[#8B2E3A]/[0.04] px-4 py-3.5">
          <p className="text-[13.5px] font-semibold text-slate-900">Business model: who are {forProfile.own ? "your" : `${forProfile.name}'s`} customers?<span className="text-rose-500 ml-0.5">*</span></p>
          <p className="text-[12.5px] text-slate-500 mt-0.5 mb-3">Select all that apply. Your answer is saved to the Company Profile. Harvin only includes companies with these business models, so a B2B-only seller won&apos;t see consumer apps.</p>
          <SellsToPicker value={pickedSellsTo} onChange={(v) => setAskedSellsTo((a) => ({ ...a, [forProfile.id]: v }))} />
        </div>
      )}


      <div className="min-w-0 space-y-4">
        {cur === "upload" && (
          <>
            <Section title={accounts ? "Match your columns" : leads ? "Match your columns" : "Upload a file"}
              sub={accounts || leads ? "Check that each field maps to the right column. Remove fields you don't need or add columns for Harvin to fill." : "Use your own file. No template needed."}
              action={!accounts && !leads ? (
                <GlideTabs label="What are you uploading" size="sm" value={uploadKind} onChange={setUploadKind}
                  options={[{ key: "accounts", label: "Companies" }, { key: "leads", label: "People" }]} />
              ) : undefined}>
              <div className="space-y-4">
                {(accounts || (!leads && uploadKind === "accounts")) && <SheetCard kind="accounts" value={accounts} onChange={setAccounts} onError={(m) => ctx.say(false, m)} />}
                {(leads || (!accounts && uploadKind === "leads")) && <SheetCard kind="leads" value={leads} onChange={setLeads} onError={(m) => ctx.say(false, m)} />}
                {accounts && peopleBlock}
                {!accounts && !leads && (profilesResp.data?.summary?.accounts || 0) > 0 && <p className="text-[12px] text-slate-500">Your workspace has {(profilesResp.data?.summary.accounts || 0).toLocaleString()} companies. Matching companies are updated, not duplicated.</p>}
                {leadsOnly && <p className="text-[12.5px] text-slate-500">Harvin fills each lead&apos;s account details from its company domain{fromLeads ? ` (${fromLeads.toLocaleString()} companies)` : ""}.</p>}
                {!accounts && !leads && <UploadColumns kind={uploadKind} />}
                {errors.upload && <p className="text-[13px] text-rose-600">{errors.upload}</p>}
              </div>
            </Section>
          </>
        )}

        {cur === "titles" && (
          <>
            <Section title="Job titles" sub={`Rank the roles to find at each company. Harvin searches in this order and stops once it has the number of people you choose below, so put the most important role first. If a title isn't at a company, Harvin takes someone more senior in the same department, never someone from another department.${forProfile && titlesFromProfile(forProfile.context).length ? ` Filled in from ${forProfile.own ? "your" : `${forProfile.name}'s`} Company Profile.` : ""}`}>
              <TitlesField value={titles} onChange={setTitles} error={errors.titles} />
            </Section>
            {perAccountBlock}
            {leadLocationBlock}
          </>
        )}

        {cur === "target" && (
          <IcpForm variant="targeting" value={icp} onChange={setIcp} errors={errors} actor={ctx.actor} lookalikeSeed={journey === "generate" ? lookalike : ""} startLookalike={journey === "generate" && startLookalike} hideModeSwitch={embedded} />
        )}

        {cur === "pick" && runId && (journey === "generate"
          ? <BuildPick ctx={ctx} runId={runId} onDone={() => onStarted(runId)} onPicked={(d) => { setChosen(d); setStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          : <BuildPick ctx={ctx} runId={runId} onDone={() => onStarted(runId)} />)}

        {cur === "leads" && runId && (
          <>
            <Section title="Job titles" sub={`Rank the roles to find at each of the ${chosen.length.toLocaleString()} accounts you picked. Harvin searches in this order. If a title isn't at a company, it takes someone more senior in the same department (for VP of Finance: SVP Finance or CFO), otherwise it marks the company Not available. It never fills the count with people from other departments.`}>
              <TitlesField value={titles} onChange={setTitles} error={errors.titles} />
            </Section>
            {perAccountBlock}
            {leadLocationBlock}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <SecondaryButton onClick={() => setStep(2)}><ArrowLeft size={14} />Back to accounts</SecondaryButton>
              <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Up to {(chosen.length * perAccount).toLocaleString()} leads · up to {creditsLabel(peopleCredits(chosen.length))}, only for companies where people are found.</span>
              <PrimaryButton onClick={() => void findLeads()} busy={busy}>Find leads for {chosen.length.toLocaleString()} account{chosen.length === 1 ? "" : "s"}</PrimaryButton>
            </div>
          </>
        )}

        {cur === "review" && (
          <div className="grid grid-cols-1 @min-[1000px]:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
            <div className="min-w-0 space-y-5">
              {journey === "generate" ? (
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
                    <div>
                      <h2 className="text-[16px] text-slate-900">Target companies</h2>
                      <p className="mt-0.5 text-[13px] text-slate-500">{icp.lookalike ? `Companies like ${icp.lookalike.name || icp.lookalike.domain}` : "Who Harvin will look for"}</p>
                    </div>
                    <button type="button" onClick={() => setStep(0)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50"><Pencil size={13} />Edit</button>
                  </div>
                  <div className="px-6 pb-6 grid grid-cols-1 @min-[640px]:grid-cols-2 gap-3">
                    {([
                      ["Industries", final.industries.join(", ") || "Any"],
                      ["Company size", range(final.sizeMin, final.sizeMax, false, " employees") || "Any size"],
                      ["Company HQ", [final.locations.join(", "), final.excludeLocations.length ? `Excluding ${final.excludeLocations.join(", ")}` : ""].filter(Boolean).join(" · ") || "Anywhere"],
                      ["Workforce location", [final.staffLocations.length ? `${final.staffLocations.join(", ")}${(final.staffMinPct ?? 10) > 10 ? ` (at least ${final.staffMinPct}% of staff)` : ""}` : "", (final.excludeStaffLocations || []).length ? `Excluding ${final.excludeStaffLocations.join(", ")}` : ""].filter(Boolean).join(" · ") || "Anywhere"],
                      ...(range(final.revenueMin, final.revenueMax) ? [["Annual revenue", range(final.revenueMin, final.revenueMax, true)]] : []),
                      ...(range(final.mauMin, final.mauMax) ? [["MAU", range(final.mauMin, final.mauMax)]] : []),
                      ...(range(final.storesMin, final.storesMax) ? [["Store count", range(final.storesMin, final.storesMax)]] : []),
                      ...(final.fundingStages.length ? [["Funding stage", final.fundingStages.join(", ")]] : []),
                      ...(final.categories.length ? [["Category", final.categories.join(", ")]] : []),
                      ...(sellsToOf(pickedSellsTo || forProfile?.context.sellsTo) ? [["Business model", `${sellsToOf(pickedSellsTo || forProfile?.context.sellsTo).split(",").join(", ")} companies only`]] : []),
                    ] as Array<[string, string]>).map(([k, v]) => (
                      <div key={k} className="rounded-xl bg-slate-50 px-4 py-3 min-w-0">
                        <p className="text-[12.5px] text-slate-500">{k}</p>
                        <p className="mt-0.5 text-[14px] text-slate-900 break-words">{v}</p>
                      </div>
                    ))}
                    {addons.length > 0 && (
                      <div className="@min-[640px]:col-span-2 rounded-xl bg-slate-50 px-4 py-3">
                        <p className="text-[12.5px] text-slate-500">Premium columns</p>
                        <p className="mt-0.5 text-[14px] text-slate-900">{addonLabels.join(", ")}</p>
                        <p className="mt-0.5 text-[12px] text-slate-500">{addons.map((k) => `${ACCOUNT_FIELDS.find((f) => f.key === k)?.label} ${premiumPrice(k)}`).join(" + ")} credit{addons.reduce((n, k) => n + premiumPrice(k), 0) === 1 ? "" : "s"} per account where a value is found.</p>
                      </div>
                    )}
                    <div className="@min-[640px]:col-span-2 rounded-xl border border-slate-200 px-4 py-3">
                      <p className="text-[12.5px] text-slate-500">{forProfile && !forProfile.own ? `Built for ${forProfile.name}` : "Your company"} · from the Company Profile</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-slate-700 line-clamp-3">{forProfile && !forProfile.own ? forProfile.context.overview : company.context.overview}</p>
                    </div>
                  </div>
                </section>
              ) : (
                <Section title="Uploaded data">
                <dl>
                  {accounts && <Row k="Company file" v={<>{accounts.fileName} · {acctRows.length.toLocaleString()} accounts<br /><span className="text-slate-500 text-[12.5px]">{acctCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  {leads && <Row k="People file" v={<>{leads.fileName} · {leadRows.length.toLocaleString()} leads{fromLeads ? ` (${fromLeads} companies from leads)` : ""}<br /><span className="text-slate-500 text-[12.5px]">{leadCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  <Row k="Fields to fill" v={gaps.length ? gaps.map((c) => `${c.kind} ${c.label.toLowerCase()} (${c.column ? `${100 - c.pct}% empty` : "missing"})`).join(", ") : "None"} />
                  <Row k="Scoring" v={scoring ? `Against ${forProfile && !forProfile.own ? `${forProfile.name}'s` : "your"} Company Profile` : "Off"} />
                  {!noPeople && <Row k="Job titles" v={titles.map((t, i) => `${i + 1}. ${t}`).join("  ")} />}
                  {!noPeople && <Row k="People per company" v={pickMode ? `Up to ${perAccount} at each company you pick` : `Up to ${perAccount}`} />}
                  {!noPeople && <Row k="Lead location" v={leadPlaces.length ? leadPlaces.join(", ") : "Anywhere"} />}
                  {!leadsOnly && <Row k="Lead search" v={skipLeads ? "Skipped. Find people later from the list" : pickMode ? "Score first, then choose which accounts get leads" : "Find leads for every account"} />}
                </dl>
                <p className="text-[12.5px] text-slate-500 mt-3">Values Harvin can&apos;t confirm are marked as estimates. Anything it can&apos;t find stays empty.</p>
                </Section>
              )}
              {<section className="rounded-xl border border-slate-200 bg-white">
                <div className="px-6 pt-5 pb-4">
                  <h2 className="text-[16px] text-slate-900">Fit scoring</h2>
                  <p className="mt-0.5 text-[13px] text-slate-500">{`Choose whether Harvin scores each ${journey === "generate" ? "company it finds" : "uploaded company"} against ${scoreProfile && !scoreProfile.own ? `${scoreProfile.name}'s` : "your"} Company Profile.`}{noProfile ? " Add your Company Profile to turn scoring on." : ""}</p>
                </div>
                <div role="radiogroup" aria-label="Fit scoring" className="px-6 grid grid-cols-1 @min-[720px]:grid-cols-2 gap-3">
                  {([
                    { on: false, title: "Don't score", tag: "Free", body: journey === "generate" ? "Find matching companies without a fit score." : "Fill in the missing details without a fit score." },
                    { on: true, title: "Score every company", tag: "Uses credits", body: "Each company gets a 0–100 fit score and the reason it fits, so you can sort and filter by fit." },
                  ] as const).map((o) => {
                    const active = scoreAccounts === o.on;
                    const locked = o.on && noProfile;
                    return (
                      <button key={o.title} type="button" role="radio" aria-checked={active} disabled={locked} title={locked ? "Add your Company Profile to score companies" : undefined} onClick={() => setScoreAccounts(o.on)}
                        className={cx("relative text-left rounded-xl border px-4 py-4 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                          active ? "border-[var(--select-border)] bg-[var(--select-soft)] ring-1 ring-[var(--select-border)]" : "border-slate-200 bg-white hover:border-slate-300")}>
                        <span className="flex items-center gap-2.5">
                          <span className={cx("grid place-items-center w-5 h-5 rounded-full border-2 shrink-0", active ? "border-[var(--select)]" : "border-slate-300")}>
                            {active && <span className="w-2.5 h-2.5 rounded-full bg-[var(--select)]" />}
                          </span>
                          <span className="text-[14px] text-slate-900">{o.title}</span>
                          <span className="ml-auto inline-flex items-center h-6 px-2.5 rounded-md border border-slate-200 text-[11.5px] text-slate-600">{o.tag}</span>
                        </span>
                        <span className="block text-[12.5px] text-slate-500 mt-2 pl-[30px]">{o.body}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="px-6 pt-3 pb-5 text-[12.5px] text-slate-500">You can also score a finished list later from its page.</p>
              </section>}
            </div>
            <aside className="rounded-xl border border-slate-200 bg-white @min-[1000px]:sticky @min-[1000px]:top-4">
              <h2 className="px-6 pt-5 pb-1 text-[16px] text-slate-900">What you&apos;ll get</h2>
              <dl className="px-6 pb-5 [&>div]:grid-cols-1 [&>div]:gap-0.5 [&>div]:py-3 [&_dt]:text-[12.5px] [&_dd]:text-[13.5px] [&_dd]:leading-relaxed">
                {journey === "enrich" ? (
                  <>
                    <Row k="Accounts" v={`${allAccounts.toLocaleString()}, details filled${scoring ? " and each scored against your Company Profile" : ""}`} />
                    {!leadsOnly && <Row k="Leads" v={skipLeads ? "None. People search is skipped" : pickMode ? "None yet. You choose accounts after scoring" : `Up to ${perAccount} per account, following your title order`} />}
                    {leads && <Row k="Your leads" v={[`${leadRows.length.toLocaleString()} linked to their accounts`, liGaps ? `LinkedIn searched for ${liGaps.toLocaleString()}` : "", emailGaps ? `emails searched for ${emailGaps.toLocaleString()}` : "", phoneGaps ? `phone numbers searched for ${phoneGaps.toLocaleString()}` : ""].filter(Boolean).join("; ")} />}
                  </>
                ) : (
                  <>
                    <Row k="Accounts" v={`Every company that matches your Target Profile${scoreAccounts ? ", each scored 0–100" : ""}. Companies found by your other lists can appear again.`} />
                    <Row k="Leads" v="None yet. When the companies are found, name the list to save it, then select companies and choose Find people." />
                    <Row k="Excluded" v="Active customers, existing domains, Do Not Contact and your own company" />
                  </>
                )}
                {company.plan.free && <Row k="Free plan" v={<>Searches are free on the Free plan. You&apos;ll see the top {company.plan.preview || PREVIEW_COMPANIES} companies per search, why they fit, and their leads.<br /><span className="text-slate-500 text-[12.5px]">You have {(company.plan.balance || 0).toLocaleString()} credits{company.plan.freeReveals ? ` and ${company.plan.freeReveals} free contact reveals` : ""} for emails and phone numbers. Upgrade to see every company and export.</span></>} />}
                <Row k="Credits" v={<>{journey === "enrich" ? (creditCap + researchCap > 0 ? `Up to ${(creditCap + researchCap).toLocaleString()} credits` : emailGaps || phoneGaps ? "" : "No credits needed") + (creditCap + researchCap > 0 && (emailGaps || phoneGaps) ? ", plus " : "") + [emailGaps ? `${CREDIT_RATES.verifiedEmail} per email found` : "", phoneGaps ? `${CREDIT_RATES.phone} per phone found` : ""].filter(Boolean).join(" and ") : icp.lookalike ? [`Look-alikes: ${LOOKALIKE_RATE_TEXT}`, scoreAccounts ? `scoring: ${SCORING_RATE_TEXT}` : ""].filter(Boolean).join("; ") : company.plan.free ? "Free preview" : scoreAccounts ? `Scoring: ${SCORING_RATE_TEXT}` : "Finding companies is free"}<br /><span className="text-slate-500 text-[12.5px]">{journey === "enrich" ? enrichCreditNote : `Harvin finds up to ${DISCOVER_BATCH_SIZE.toLocaleString()} of the best-matching companies in the background${scoreAccounts ? " and scores them until your credits run out" : ""}. Finding people later uses ${PEOPLE_RATE_TEXT} where people are found.${addons.length ? ` Your premium filters (${addonLabels.join(", ")}) also use credits per company where a value is found; the list needs enough credits for the first ${PREMIUM_CHECK_ACCOUNTS.toLocaleString()} companies to start.` : ""}`}</span></>} />
                <Row k="Estimated time" v={`About ${estimate < 60 ? `${estimate} minutes` : `${Math.round(estimate / 6) / 10} hours`}. Runs in the background.${health.busy ? " The enrichment service is busy, so it may start a little later." : ""}${health.down ? " The enrichment service isn't responding. The job starts once it's available." : ""}`} />
              </dl>
            </aside>
          </div>
        )}

        {cur !== "pick" && cur !== "leads" && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
            {step === 0 ? (embedded ? <span /> : <SecondaryButton onClick={onExit}>Cancel</SecondaryButton>) : <SecondaryButton onClick={() => setStep(step - 1)}><ArrowLeft size={14} />Back</SecondaryButton>}
            {isLast && pickMode && !runId && <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Starts scoring now. No people are searched until you pick companies.</span>}
            <span className="inline-flex items-center gap-2">
              {cur === "titles" && <SecondaryButton onClick={() => { setSkipLeads(true); setErrors({}); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Skip finding people</SecondaryButton>}
              {lookalikeLocked
                ? <PrimaryButton onClick={() => requestUpgrade("Look-alike lists aren't included on the free plan. Upgrade your plan to build a list of companies like this one.")} busy={false}><Lock size={14} />{nextLabel}</PrimaryButton>
                : <PrimaryButton onClick={isLast ? () => void submit() : () => goTo(step + 1)} busy={busy}>{nextLabel}</PrimaryButton>}
            </span>
          </div>
        )}
      </div>

      {noCredits && (
        <Modal title="Not enough credits" subtitle="This list can't start with your current balance." onClose={() => setNoCredits(null)} width={520}
          footer={<><SecondaryButton onClick={() => setNoCredits(null)}>Close</SecondaryButton><PrimaryButton onClick={() => { window.location.href = withBase("/billing"); }}>Add credits</PrimaryButton></>}>
          <div className="space-y-3 text-[13.5px] text-slate-700">
            {noCredits.need > 0 && <p>This list needs up to <strong>{noCredits.need.toLocaleString()} credits</strong> to start.</p>}
            <p>Your team has <strong>{noCredits.balance.toLocaleString()} credits</strong> left.</p>
            <p className="text-slate-500 text-[12.5px]">Add credits from Account &amp; billing, then try again.</p>
          </div>
        </Modal>
      )}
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


function ForCompanyPicker({ profiles, selected, onPick, onAdd }: { profiles: CompanyProfileRow[]; selected: CompanyProfileRow; onPick: (id: string) => void; onAdd?: () => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  const needle = q.trim().toLowerCase();
  const list = profiles.filter((p) => !needle || p.name.toLowerCase().includes(needle) || (p.domain || "").toLowerCase().includes(needle));
  return (
    <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center gap-3 pl-2.5 pr-2 py-2">
        <span className="theme-static shrink-0 grid place-items-center w-10 h-10 rounded-lg bg-white border border-slate-200"><CompanyAvatar domain={selected.domain} company={selected.name} size={30} /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <p className="text-[17px] leading-tight font-semibold tracking-tight text-slate-900 truncate">{selected.name}</p>
            {selected.own && <span className="shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded bg-[#8B2E3A]/10 text-[#8B2E3A]">Your company</span>}
          </div>
          {selected.domain && <p className="text-[12.5px] text-slate-500 truncate mt-0.5">{selected.domain}</p>}
        </div>
        <div ref={ref} className="relative shrink-0 ml-3 pl-3 border-l border-slate-200">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            Switch<span className="text-slate-400 tabular-nums">· {profiles.length}</span><ChevronDown size={14} className={cx("text-slate-400 transition-transform", open && "rotate-180")} />
          </button>
          {open && (
            <div className="absolute right-0 top-11 z-40 w-[340px] rounded-xl border border-slate-200 bg-white shadow-[0_12px_32px_rgba(15,23,42,0.16)] overflow-hidden">
              <div className="p-2 border-b border-slate-100">
                <label className="flex items-center gap-2 h-9 px-2.5 rounded-md border border-slate-200 bg-white focus-within:border-slate-400">
                  <Search size={14} className="text-slate-400 shrink-0" />
                  <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" aria-label="Search companies" className="w-full bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
                </label>
              </div>
              <ul role="listbox" aria-label="Company this list is for" className="max-h-[320px] overflow-auto py-1">
                {list.map((p) => {
                  const on = p.id === selected.id;
                  const ready = !!p.context.overview.trim();
                  return (
                    <li key={p.id} role="option" aria-selected={on}>
                      <button type="button" disabled={!ready} onClick={() => { onPick(p.id); setOpen(false); setQ(""); }}
                        title={ready ? undefined : "Fill in this Company Profile first"}
                        className={cx("w-full flex items-center gap-2.5 px-3 py-2 text-left disabled:opacity-45 disabled:cursor-not-allowed", on ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")}>
                        <span className="theme-static shrink-0 grid place-items-center w-7 h-7 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={p.domain} company={p.name} size={22} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-slate-900 truncate">{p.name}{p.own && <span className="font-normal text-slate-500"> · you</span>}</span>
                          <span className="block text-[11.5px] text-slate-500 truncate">{ready ? p.domain || "No website" : "Profile not filled in yet"}</span>
                        </span>
                        {on && <Check size={14} className="shrink-0 text-[#8B2E3A]" />}
                      </button>
                    </li>
                  );
                })}
                {list.length === 0 && <li className="px-3 py-3 text-[12.5px] text-slate-500">No company matches &ldquo;{q}&rdquo;.</li>}
              </ul>
              {onAdd && (
                <button type="button" onClick={() => { setOpen(false); onAdd(); }} className="w-full flex items-center gap-2 px-3 py-2.5 border-t border-slate-100 text-[13px] font-medium text-[#8B2E3A] hover:bg-slate-50">
                  <Plus size={14} />Add a company profile
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
