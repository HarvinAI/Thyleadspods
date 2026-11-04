"use client";

import { withBase } from "@/lib/base-path";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Loader2, Pencil, Plus } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { dbPost, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import IcpForm, { CRITERION_ADDON, EMPTY_ICP, Section, TitlesField, cleanDraft, draftFromProfile, icpErrors, targetingErrors, withFreeCriteria, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import SheetCard, { ACCT_PREFIX, canonicalRows, coverage, fieldsFor, uploadProblems, type SheetUpload } from "@/components/enterprise/data-building/column-mapper";
import CompanyProfile, { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { ACCOUNT_FIELDS, DEFAULT_TITLES, LEAD_FIELDS, PREMIUM_CHECK_ACCOUNTS, estimateMinutes, normDomain, premiumPrice, resolveColumn } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES } from "@/lib/enterprise/pricing";

const LEAD_PROFILE = LEAD_FIELDS.filter((f) => f.profile);
const ACCOUNT_PROFILE = ACCOUNT_FIELDS.filter((f) => f.profile);
import { fmtCompact, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { TagInput } from "@/components/enterprise/data-building/shared";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";
import BuildPick from "@/components/enterprise/data-building/build-pick";

type Step = { key: "upload" | "titles" | "review" | "pick" | "target" | "leads"; title: string; sub: string };

const NEW_TARGET = "__new__";

const range = (a: number | null, b: number | null, money?: boolean, unit = "") => (a == null && b == null ? "" : `${a != null ? fmtCompact(a, money) : "Any"} – ${b != null ? fmtCompact(b, money) : "Any"}${unit}`);

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-4 py-2.5 border-t border-slate-100 first:border-t-0 text-[13.5px]">
      <dt className="text-slate-500">{k}</dt><dd className="text-slate-900 break-words">{v || <span className="text-slate-400">Not set</span>}</dd>
    </div>
  );
}

function PrimaryButton({ children, onClick, busy, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-60">
      {busy && <Loader2 size={15} className="animate-spin" />}{children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">{children}</button>;
}

function Stepper({ steps, step, maxStep, locked, onGo, openFrom = Infinity }: { steps: Step[]; step: number; maxStep: number; locked: boolean; onGo: (i: number) => void; openFrom?: number }) {
  return (
    <nav aria-label="Steps" className="bg-white rounded-xl border border-slate-200 px-2 py-2 mb-5 overflow-x-auto">
      <ol className="flex items-stretch min-w-max">
        {steps.map((s, i) => {
          const on = i === step, done = i < step || (i <= maxStep && i !== step), can = locked ? i === step || (i >= openFrom && i <= maxStep) : i <= maxStep;
          return (
            <li key={s.key} className="flex items-center flex-1 min-w-[200px]">
              <button type="button" disabled={!can} onClick={() => onGo(i)}
                className={cx("flex-1 flex items-start gap-3 rounded-lg px-3 py-2.5 text-left disabled:cursor-not-allowed", on ? "bg-amber-50 ring-1 ring-inset ring-[#C94C1E]/25 shadow-[inset_3px_0_0_#C94C1E]" : can ? "hover:bg-slate-50" : "")}>
                <span className={cx("w-6 h-6 rounded-full grid place-items-center text-[12px] font-semibold shrink-0 mt-0.5 border",
                  on ? "bg-[#C94C1E] border-[#C94C1E] text-white" : done ? "bg-amber-50 border-[#C94C1E] text-[#C94C1E]" : "bg-white border-slate-300 text-slate-400")}>
                  {done && !on ? <Check size={13} strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={cx("block text-[13.5px] font-semibold", on || done ? "text-slate-900" : "text-slate-500")}>{s.title}</span>
                  <span className="block text-[12px] text-slate-500 mt-0.5">{s.sub}</span>
                </span>
              </button>
              {i < steps.length - 1 && <span className="w-6 h-px bg-slate-200 mx-1 shrink-0" />}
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

export default function BuildWizard({ ctx, journey, onExit, onStarted }: { ctx: Ctx; journey: "enrich" | "generate"; onExit: () => void; onStarted: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [icp, setIcp] = useState<IcpDraft>(EMPTY_ICP);
  const [accounts, setAccounts] = useState<SheetUpload | null>(null);
  const [leads, setLeads] = useState<SheetUpload | null>(null);
  const [scoring, setScoring] = useState(true);
  const [pickedProfile, setProfileId] = useState("");
  const [ownTitles, setTitles] = useState<string[]>(DEFAULT_TITLES);
  const [titlesTouched, setTitlesTouched] = useState(false);
  const [leadMode] = useState<"all" | "selected">("all");
  const [leadPlaces, setLeadPlaces] = useState<string[]>([]);
  const [perAccount, setPerAccount] = useState(5);
  const [targetSource, setTargetSource] = useState<"" | "new" | "saved">("");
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
  const profilesResp = useDb<Base & { profiles: Array<IcpProfileDto>; summary: Summary }>(ctx.actor, { view: "profiles" }, profilesVersion);
  const health = useHealth(ctx.actor);
  const profiles = useMemo(() => profilesResp.data?.profiles || [], [profilesResp.data]);
  const profileId = pickedProfile === "-" ? "" : pickedProfile || profiles[0]?.id || "";
  const profile = profiles.find((p) => p.id === profileId) || null;
  const titles = titlesTouched ? ownTitles : scoring && profile?.titles?.length ? profile.titles : ownTitles;

  const leadsOnly = journey === "enrich" && !!leads && !accounts;
  const pickMode = journey === "enrich" && !leadsOnly && scoring && leadMode === "selected";
  const steps: Step[] = journey === "generate"
    ? [
      { key: "target", title: "Target companies", sub: "Who to find" },
      { key: "review", title: "Review and find accounts", sub: "Harvin finds and scores them" },
      { key: "pick", title: "Pick accounts", sub: "Choose who gets people" },
      { key: "leads", title: "Lead details", sub: "Titles, location and details" },
    ]
    : leadsOnly
      ? [
        { key: "upload", title: "Upload", sub: "Your people sheet and the columns to fill" },
        { key: "review", title: "Review and enrich", sub: "Confirm and fill the gaps" },
      ]
      : [
        { key: "upload", title: "Upload", sub: "Your sheet and the columns to fill" },
        { key: "titles", title: "Job titles", sub: "The roles to find, in priority order" },
        { key: "review", title: "Review and start", sub: "Confirm and run the enrichment" },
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
  const findsLeads = journey === "enrich" && !leadsOnly && !pickMode;
  const premiumPerAccount = accounts ? fieldsFor("accounts", accounts).filter((f) => f.premium).reduce((n, f) => n + premiumPrice(f.key), 0) : 0;
  const creditCap = premiumPerAccount * allAccounts;
  const estimate = estimateMinutes({ journey, accounts: allAccounts, leadSearchAccounts: Math.min(400, journey === "generate" ? 400 : findsLeads ? allAccounts : 0), linkedinGaps: liGaps + emailGaps + phoneGaps, scoring: true });
  const gaps = [...acctCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Account" })), ...leadCov.filter((c) => c.enrichable && c.pct < 100).map((c) => ({ ...c, kind: "Lead" }))];

  function validate(key: Step["key"]): boolean {
    const e: Record<string, string> = {};
    if (key === "upload") {
      if (!accounts && !leads) e.upload = "Upload an accounts sheet, a leads sheet, or both.";
      const probs = [...(accounts ? uploadProblems("accounts", accounts) : []), ...(leads ? uploadProblems("leads", leads) : [])];
      if (probs.length) e.upload = probs[0];
      if (scoring && !profileId) e.profile = "Choose the Target Profile to score against, or untick scoring.";
    }
    if (key === "titles" && titles.length === 0) e.titles = "Add at least one lead title.";
    if (key === "target") { if (journey === "generate" && !targetSource) e.targetSource = "Start a new target profile or choose a saved one."; else Object.assign(e, targetingErrors(withFreeCriteria(icp))); }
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
    setBusy(true);
    const mapOut = (u: SheetUpload | null, kind: "accounts" | "leads") => u ? {
      fileName: u.fileName,
      mapping: Object.fromEntries(Object.entries(u.mapping).filter(([, v]) => v?.column).map(([k, v]) => [k, resolveColumn(u.headers, v) || v?.column || ""])),
      missing: (kind === "accounts" ? acctCov : leadCov).filter((c) => c.pct < 100).map((c) => c.label),
    } : null;
    const body = journey === "generate"
      ? { journey, scoring: true, leadMode: "selected", profileId: final.profileId, icp: { ...final, titles: [], description: final.customerProfile, leadLocations: [], leadsPerAccount: perAccount }, ...(addons.length ? { fields: { accounts: [...ACCOUNT_FIELDS.filter((f) => !f.optional).map((f) => f.key), ...addons], leads: [] } } : {}), profileFields: { leads: [], accounts: [] } }
      : {
        journey, scoring, profileId: scoring ? profileId : "", leadMode: leadsOnly ? "none" : scoring ? leadMode : "all",
        icp: { titles: leadsOnly ? [] : titles, leadLocations: leadCodes, leadsPerAccount: perAccount },
        accounts: accounts ? acctRows : accountsFromLeads, leads: leadRows, uploads: { accounts: mapOut(accounts, "accounts"), leads: mapOut(leads, "leads") },
        fields: {
          accounts: accounts ? fieldsFor("accounts", accounts).map((f) => f.key) : leadAcctKeys.length ? Array.from(new Set([...ACCOUNT_FIELDS.filter((f) => !f.optional).map((f) => f.key), ...leadAcctKeys])) : [],
          leads: leadKeys,
        },
        customFields: accounts?.custom || [],
        profileFields: { leads: collectLeads, accounts: collectAccts },
        leadCustomFields: leads?.custom || [],
      };
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "create", ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) {
      if (j.code === "insufficient_credits") { setNoCredits({ need: Number(j.need) || 0, balance: Number(j.balance) || 0 }); return; }
      ctx.say(false, j.error || "Could not start.");
      return;
    }
    ctx.refresh();
    if (pickMode) { setRunId(String(j.id)); setStep(3); setMaxStep(3); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (journey === "generate") { setRunId(String(j.id)); setStep(2); setMaxStep(2); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    onStarted(String(j.id));
  }

  if (company.ready && !company.filled) {
    return <CompanyProfile ctx={ctx} first onDone={() => setCtxVersion((v) => v + 1)} onBack={onExit} />;
  }

  const leadCodes = leadPlaces.map(countryCode).filter(Boolean);
  const startFrom = targetSource === "new" ? NEW_TARGET : targetSource === "saved" ? icp.profileId : "";
  const pickStart = (v: string) => {
    const p = profiles.find((x) => x.id === v);
    if (p) { setIcp(draftFromProfile(p)); setTargetSource("saved"); }
    else if (v === NEW_TARGET) { setIcp({ ...EMPTY_ICP, criteria: [] }); setTargetSource("new"); }
    else { setIcp({ ...EMPTY_ICP, criteria: [] }); setTargetSource(""); }
    setErrors({});
  };
  const perAccountBlock = (
    <Section title="People per company" sub="How many people Harvin finds at each company, following your job title order. Up to 10.">
      <select value={perAccount} onChange={(e) => setPerAccount(Number(e.target.value))} aria-label="People per company"
        className="h-10 w-[200px] px-3 rounded-lg border border-slate-300 bg-white text-[14px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/15 focus:border-[#C94C1E]">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "person" : "people"}</option>)}
      </select>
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
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-[13.5px] font-semibold text-slate-800">{title}</p>
        <button type="button" onClick={() => set(on.length === all.length ? [] : all.map((f) => f.key))} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline">{on.length === all.length ? "Clear all" : "Select all"}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {all.map((f) => {
          const sel = on.includes(f.key);
          return (
            <button key={f.key} type="button" aria-pressed={sel} onClick={() => set(sel ? on.filter((k) => k !== f.key) : [...on, f.key])}
              className={cx("inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-[13px] font-medium", sel ? "border-[#C94C1E] bg-[#C94C1E] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}>
              {sel && <Check size={13} />}{f.label}
            </button>
          );
        })}
      </div>
    </div>
  );
  const collectBlock = (
    <Section title="Collect from LinkedIn" sub="Harvin reads each person's and each company's LinkedIn profile and adds these details. Included in your credits.">
      <div className="space-y-5">
        {chipGroup("Lead details", LEAD_PROFILE, collectLeads, setCollectLeads)}
        {chipGroup("Company details", ACCOUNT_PROFILE, collectAccts, setCollectAccts)}
      </div>
    </Section>
  );
  const isLast = cur === "review";
  const nextLabel = isLast
    ? journey === "generate" ? (runId ? "Back to accounts" : "Find accounts") : leadsOnly ? "Enrich Leads + Fill Gaps" : pickMode ? (runId ? "Back to account picker" : "Score accounts") : "Enrich Accounts & Leads + Fill Gaps"
    : steps[step + 1] ? `Continue to ${steps[step + 1].title.toLowerCase()}` : "Continue";

  const scoreBlock = (
    <section className="bg-white rounded-xl border border-slate-200 px-5 py-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={scoring} onChange={(e) => setScoring(e.target.checked)} className="mt-1 w-4 h-4 accent-[#C94C1E]" />
        <span><span className="block text-[14px] font-semibold text-slate-900">Also score the companies against your Target Profile</span>
          <span className="block text-[13px] text-slate-500">Each company gets a 0–100 fit score, so you can filter down to the best fits. Company details are filled either way.</span></span>
      </label>
      {scoring && (
        <div className="mt-3.5 pl-7 flex flex-wrap items-center gap-2">
          {profiles.length > 0 ? (
            <span className="relative">
              <select value={profileId} onChange={(e) => { setProfileId(e.target.value || "-"); setTitlesTouched(false); }} aria-label="Target Profile to score against"
                className={cx("appearance-none h-10 min-w-[260px] pl-3.5 pr-9 rounded-lg border bg-white text-[13.5px] font-medium text-slate-800 focus:outline-none focus:border-[#C94C1E]", errors.profile ? "border-rose-300" : "border-slate-300")}>
                <option value="">Choose a Target Profile…</option>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </span>
          ) : <span className="text-[13px] text-slate-600">You don&apos;t have a Target Profile yet.</span>}
          {profile && <button type="button" onClick={() => setModal("edit")} className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><Pencil size={14} />Edit Target Profile</button>}
          <button type="button" onClick={() => setModal("new")} className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><Plus size={15} />New Target Profile</button>
          {profile && <span className="w-full text-[12.5px] text-slate-500">{[profile.industries.slice(0, 3).join(", "), profile.locations.slice(0, 2).join(", "), range(profile.sizeMin, profile.sizeMax, false, " employees")].filter(Boolean).join(" · ")}</span>}
          {errors.profile && <p className="w-full text-[12.5px] text-rose-600">{errors.profile}</p>}
        </div>
      )}
    </section>
  );

  return (
    <div className="max-w-[1320px]">
      <div className="flex items-center justify-between gap-4 mb-3">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-[#C94C1E]"><ArrowLeft size={15} />Data Building</button>
        <HeadCorner />
      </div>
      <div className="mb-5">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{journey === "enrich" ? "Enrich existing data" : "Generate from scratch"}</p>
        <h1 className="text-[26px] leading-tight font-semibold text-slate-900 mt-1">{journey === "enrich" ? (leadsOnly ? "Enrich leads" : "Enrich accounts and leads") : "Generate accounts and leads"}</h1>
      </div>

      <Stepper steps={steps} step={step} maxStep={maxStep} locked={!!runId} openFrom={journey === "generate" ? 2 : Infinity} onGo={(i) => (runId ? (setStep(i), window.scrollTo({ top: 0, behavior: "smooth" })) : goTo(i))} />

      <div className="min-w-0 space-y-5">
        {cur === "upload" && (
          <>
            <Section title={accounts ? "Upload accounts" : leads ? "Upload leads" : "Upload accounts or leads"} sub={accounts || leads ? "Match your columns, remove the ones you don't need, and add any you want Harvin to enrich. Remove the sheet to switch to the other kind." : "Upload an accounts sheet or a leads sheet. Use your own file, no template needed."}>
              <div className="space-y-4">
                {(profilesResp.data?.summary?.accounts || 0) > 0 && <p className="text-[12.5px] text-slate-500">Your workspace already has {(profilesResp.data?.summary.accounts || 0).toLocaleString()} accounts. Matching accounts are updated, not duplicated.</p>}
                {!leads && <SheetCard kind="accounts" value={accounts} onChange={setAccounts} onError={(m) => ctx.say(false, m)} />}
                {accounts && scoreBlock}
                {!accounts && <SheetCard kind="leads" value={leads} onChange={setLeads} onError={(m) => ctx.say(false, m)} />}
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
          <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_3px_rgba(15,23,42,0.06)] px-6 py-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <label htmlFor="icp-start-from" className="text-[13.5px] font-semibold text-slate-800">Start from</label>
            <span className="relative">
              <select id="icp-start-from" value={startFrom} onChange={(e) => pickStart(e.target.value)}
                className={cx("appearance-none h-10 min-w-[300px] max-w-full pl-3.5 pr-9 rounded-lg border bg-white text-[13.5px] font-medium text-slate-800 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15", errors.targetSource ? "border-rose-300" : "border-slate-300")}>
                {!targetSource && <option value="">Choose a saved Target Profile or start new…</option>}
                <option value={NEW_TARGET}>New target profile</option>
                {profiles.length > 0 && (
                  <optgroup label="Saved Target Profiles">
                    {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                )}
              </select>
              <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </span>
            {profilesResp.loading && profiles.length === 0 && <Loader2 size={15} className="animate-spin text-slate-400" />}
            {errors.targetSource && <p className="w-full text-[12.5px] text-rose-600">{errors.targetSource}</p>}
          </section>
        )}
        {cur === "target" && targetSource && (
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
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3.5">
              <SecondaryButton onClick={() => setStep(2)}><ArrowLeft size={15} />Back to accounts</SecondaryButton>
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
                    {final.technologies.length > 0 && <Row k="Technologies" v={final.technologies.join(", ")} />}
                    {final.fundingStages.length > 0 && <Row k="Funding stage" v={final.fundingStages.join(", ")} />}
                    {final.businessModel && <Row k="Business model" v={final.businessModel} />}
                    {range(final.storesMin, final.storesMax) && <Row k="Store count" v={range(final.storesMin, final.storesMax)} />}
                    {final.categories.length > 0 && <Row k="Category" v={final.categories.join(", ")} />}
                    {addons.length > 0 && <Row k="Premium columns" v={<>{addonLabels.join(", ")}<br /><span className="text-slate-500 text-[12.5px]">{addons.map((k) => `${ACCOUNT_FIELDS.find((f) => f.key === k)?.label} ${premiumPrice(k)}`).join(" + ")} credit{addons.reduce((n, k) => n + premiumPrice(k), 0) === 1 ? "" : "s"} per account where a value is found.</span></>} />}
                    <Row k="Your company" v={<>{company.context.overview}<br /><span className="text-slate-500 text-[12.5px]">From your Company Profile.</span></>} />
                  </dl>
                </Section>

              </>
            ) : (
              <Section title="Uploaded data">
                <dl>
                  {accounts && <Row k="Accounts sheet" v={<>{accounts.fileName} · {acctRows.length.toLocaleString()} accounts<br /><span className="text-slate-500 text-[12.5px]">{acctCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  {leads && <Row k="Leads sheet" v={<>{leads.fileName} · {leadRows.length.toLocaleString()} leads{fromLeads ? ` (${fromLeads} companies from leads)` : ""}<br /><span className="text-slate-500 text-[12.5px]">{leadCov.filter((c) => c.column).map((c) => `${c.label} ← ${c.column}`).join(" · ")}</span></>} />}
                  <Row k="Fields to fill" v={gaps.length ? gaps.map((c) => `${c.kind} ${c.label.toLowerCase()} (${c.column ? `${100 - c.pct}% empty` : "missing"})`).join(", ") : "None"} />
                  <Row k="Scoring" v={scoring ? `On, against ${profile?.name || "your Target Profile"}` : "Off"} />
                  {!leadsOnly && <Row k="Job titles" v={titles.map((t, i) => `${i + 1}. ${t}`).join("  ")} />}
                   {!leadsOnly && <Row k="People per company" v={pickMode ? `Up to ${perAccount} at each company you pick` : `Up to ${perAccount}`} />}
                  {!leadsOnly && <Row k="Lead location" v={leadPlaces.length ? leadPlaces.join(", ") : "Anywhere"} />}
                  {!leadsOnly && <Row k="Lead search" v={pickMode ? "Score first; you choose which accounts get leads" : "Find leads for every account"} />}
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
                    {!leadsOnly && <Row k="Leads" v={pickMode ? "None yet. You pick the accounts after scoring" : `Up to ${perAccount} per account, following your title order`} />}
                    {leads && <Row k="Your leads" v={[`${leadRows.length.toLocaleString()} linked to their accounts`, liGaps ? `LinkedIn searched for ${liGaps.toLocaleString()}` : "", emailGaps ? `emails searched for ${emailGaps.toLocaleString()}` : "", phoneGaps ? `phone numbers searched for ${phoneGaps.toLocaleString()}` : ""].filter(Boolean).join("; ")} />}
                  </>
                ) : (
                  <>
                    <Row k="Accounts" v="Every company that matches your Target Profile, each scored 0–100. Companies already found by earlier lists for this Target Profile are skipped." />
                    <Row k="Leads" v="None yet. After Harvin finds and scores the accounts, you pick the ones you want and choose the job titles, people location and lead details." />
                    <Row k="Excluded" v="Current clients, Do Not Contact and your own company" />
                  </>
                )}
                <Row k="Credits" v={<>{journey === "enrich" ? `Up to ${creditCap.toLocaleString()} credits${emailGaps ? `, plus ${CREDIT_RATES.verifiedEmail} per email found` : ""}${phoneGaps ? `, plus ${CREDIT_RATES.phone} per phone found` : ""}` : "Depends on how many leads are found"}<br /><span className="text-slate-500 text-[12.5px]">{journey === "enrich" ? `Finding accounts and leads is free. Premium columns cost per account where a value is found: Category, Business Model, MAU and Annual Revenue ${CREDIT_RATES.premiumField} credit; Store Count and Funding Stage ${CREDIT_RATES.premiumFieldHigh} credits. Nothing is charged when nothing is found.` : addons.length ? `Finding accounts and leads is free. Your premium criteria (${addonLabels.join(", ")}) cost credits per account where a value is found. The list needs enough credits for the first ${PREMIUM_CHECK_ACCOUNTS.toLocaleString()} accounts to start.` : "Finding accounts and leads is free. Add more columns later from the list with Enrich more columns."}</span></>} />
                <Row k="Estimated time" v={`About ${estimate < 60 ? `${estimate} minutes` : `${Math.round(estimate / 6) / 10} hours`}. Runs in the background.${health.busy ? " The enrichment service is busy, so it may start a little later." : ""}${health.down ? " The enrichment service isn't responding; the job starts when it's back." : ""}`} />
              </dl>
            </Section>
          </>
        )}

        {cur !== "pick" && cur !== "leads" && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3.5">
            {step === 0 ? <SecondaryButton onClick={onExit}>Cancel</SecondaryButton> : <SecondaryButton onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</SecondaryButton>}
            {isLast && pickMode && !runId && <span className="text-[12.5px] text-slate-500 mr-auto ml-1">Starts scoring now. No people are searched until you pick companies.</span>}
            <PrimaryButton onClick={isLast ? () => void submit() : () => goTo(step + 1)} busy={busy}>{nextLabel}</PrimaryButton>
          </div>
        )}
      </div>

      {noCredits && (
        <Modal title="Insufficient credits" subtitle="This list can't start with your current balance." onClose={() => setNoCredits(null)} width={520}
          footer={<><SecondaryButton onClick={() => setNoCredits(null)}>Close</SecondaryButton><PrimaryButton onClick={() => { window.location.href = withBase("/profile?tab=billing"); }}>Add credits</PrimaryButton></>}>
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
