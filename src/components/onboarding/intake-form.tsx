"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Building2, Users, ClipboardList, Target, FileUp, CheckSquare, Check, ArrowLeft, ArrowRight, UploadCloud, FileText, X, Loader2 } from "lucide-react";

// ---- Inline document uploads (Section E) ----
export type IntakeUploadedDoc = { id: string; name: string; category: string; size?: number };
export type IntakeUploadsApi = {
  documents: IntakeUploadedDoc[];
  onUpload: (category: string, files: File[]) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  busyCategory: string;
};

// Shared hook: fetch + upload + delete a project's documents, keyed by category.
// Returns null when there's no project to attach documents to (falls back to checkboxes).
export function useIntakeDocuments(projectId?: string, actorEmail?: string): IntakeUploadsApi | null {
  const [documents, setDocuments] = useState<IntakeUploadedDoc[]>([]);
  const [busyCategory, setBusyCategory] = useState("");

  const refresh = useCallback(async () => {
    if (!projectId) return;
    try {
      const r = await fetch(`/api/portal/documents?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok && Array.isArray(j.documents)) {
        setDocuments(j.documents.map((d: { id: string; name: string; category?: string; size?: number }) => ({ id: d.id, name: d.name, category: d.category || "general", size: d.size })));
      }
    } catch { /* ignore */ }
  }, [projectId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const onUpload = useCallback(async (category: string, files: File[]) => {
    if (!projectId || files.length === 0) return;
    setBusyCategory(category);
    try {
      for (const file of files) {
        const fd = new FormData();
        fd.set("projectId", projectId);
        fd.set("actor", actorEmail || "");
        fd.set("category", category);
        fd.set("file", file);
        await fetch("/api/portal/documents", { method: "POST", body: fd });
      }
      await refresh();
    } finally { setBusyCategory(""); }
  }, [projectId, actorEmail, refresh]);

  const onDelete = useCallback(async (id: string) => {
    try { await fetch(`/api/portal/documents/${id}`, { method: "DELETE" }); await refresh(); } catch { /* ignore */ }
  }, [refresh]);

  if (!projectId) return null;
  return { documents, onUpload, onDelete, busyCategory };
}

type Impact = "critical" | "high" | "useful";

type Customer = { name: string; industry: string; employeeCount: string; useCase: string };
type Champion = { name: string; previousCompany: string; currentCompany: string; linkedinUrl: string };
type Deal = {
  industry: string;
  companySize: string;
  product: string;
  dealSize: string;
  cycleLength: string;
  keyPain: string;
  championTitle: string;
  economicBuyerTitle: string;
  topObjection: string;
  signalEvent: string;
};
type Competitor = { name: string; website: string };
type IndirectCompetitor = { name: string; note: string };
type NeverIndustry = { name: string; reason: string };
type MeetingHandler = { name: string; email: string; calendarLink: string; segments: string };

export type IntakeAnswers = {
  // Section A
  companyWebsite: string;
  productSegment: string;
  productSegmentOther: string;
  companyStage: string;
  geoSplit: string;
  yourName: string;
  yourRole: string;
  yourEmail: string;
  yourPhone: string;
  productDescription: string;
  usps: string[];
  directCompetitors: Competitor[];
  indirectCompetitors: IndirectCompetitor[];
  reasonsBuyersChoose: string[];
  commonObjections: string[];

  // Section B
  activeCustomers: Customer[];
  champions: Champion[];
  deals: Deal[];
  antiIcp: string;
  fastestDealDays: string;
  typicalDealDays: string;
  longestDealDays: string;
  smallestAcv: string;
  medianAcv: string;
  largestAcv: string;

  // Section C
  primaryIndustries: string[];
  secondaryIndustries: string[];
  neverIndustries: NeverIndustry[];
  sweetSpotMin: string;
  sweetSpotMax: string;
  acceptableMin: string;
  acceptableMax: string;
  tooSmallUnder: string;
  tooLargeOver: string;
  championPersonaTitles: string;
  championPersonaWhy: string;
  championPersonaKpis: string;
  economicBuyerTitles: string;
  economicBuyerBlockers: string;
  technicalBuyerTitles: string;
  technicalBuyerVeto: string;
  painPoints: string[];
  strongTriggers: string[];
  strongTriggersOther: string;
  strongTriggersCompetitor: string;
  moderateTriggers: string[];
  moderateTriggersOther: string;
  customerPhrases: string;
  complianceTriggers: string;
  buyerMediaSources: string;
  inboundConvertorPattern: string;
  inboundGhostPattern: string;
  hasApollo: boolean;
  apolloSeats: string;
  hasLinkedInSalesNav: boolean;
  hasSmartlead: boolean;
  crm: string;
  outreachTool: string;
  otherTools: string;
  bestSubjectLines: string;
  targetCompetitors: string;

  // Section D
  meetingTarget: string;
  meetingHandlers: MeetingHandler[];
  podLead: string;
  sdrs: string;
  senderDomains: string;
  senderMailboxes: string;
  domainAge: string;

  // Section E
  docsSalesDeck: boolean;
  docsCaseStudies: boolean;
  docsTestimonials: boolean;
  docsCompetitorAnalysis: boolean;
  docsPastMeetings: boolean;
  docsActiveCustomers: boolean;
  docsDnc: boolean;
  docsDemoRecording: boolean;

  // Section F
  signoffAllCritical: boolean;
  signoffCustomers: boolean;
  signoffDeals: boolean;
  signoffAntiIcp: boolean;
  signoffDocs: boolean;
  signoffName: string;
  signoffDate: string;
  podLeadApproval: string;
};

export function emptyAnswers(): IntakeAnswers {
  return {
    companyWebsite: "", productSegment: "", productSegmentOther: "", companyStage: "", geoSplit: "",
    yourName: "", yourRole: "", yourEmail: "", yourPhone: "",
    productDescription: "",
    usps: ["", "", ""],
    directCompetitors: [{ name: "", website: "" }, { name: "", website: "" }, { name: "", website: "" }],
    indirectCompetitors: [{ name: "", note: "" }, { name: "", note: "" }],
    reasonsBuyersChoose: ["", "", ""],
    commonObjections: ["", "", ""],
    activeCustomers: [emptyCustomer(), emptyCustomer(), emptyCustomer(), emptyCustomer(), emptyCustomer()],
    champions: [emptyChampion(), emptyChampion()],
    deals: [emptyDeal(), emptyDeal(), emptyDeal(), emptyDeal(), emptyDeal()],
    antiIcp: "",
    fastestDealDays: "", typicalDealDays: "", longestDealDays: "",
    smallestAcv: "", medianAcv: "", largestAcv: "",
    primaryIndustries: ["", "", ""],
    secondaryIndustries: ["", ""],
    neverIndustries: [{ name: "", reason: "" }, { name: "", reason: "" }],
    sweetSpotMin: "", sweetSpotMax: "", acceptableMin: "", acceptableMax: "", tooSmallUnder: "", tooLargeOver: "",
    championPersonaTitles: "", championPersonaWhy: "", championPersonaKpis: "",
    economicBuyerTitles: "", economicBuyerBlockers: "",
    technicalBuyerTitles: "", technicalBuyerVeto: "",
    painPoints: ["", "", ""],
    strongTriggers: [], strongTriggersOther: "", strongTriggersCompetitor: "",
    moderateTriggers: [], moderateTriggersOther: "",
    customerPhrases: "", complianceTriggers: "", buyerMediaSources: "",
    inboundConvertorPattern: "", inboundGhostPattern: "",
    hasApollo: false, apolloSeats: "",
    hasLinkedInSalesNav: false, hasSmartlead: false,
    crm: "", outreachTool: "", otherTools: "",
    bestSubjectLines: "", targetCompetitors: "",
    meetingTarget: "",
    meetingHandlers: [{ name: "", email: "", calendarLink: "", segments: "" }],
    podLead: "", sdrs: "",
    senderDomains: "", senderMailboxes: "", domainAge: "",
    docsSalesDeck: false, docsCaseStudies: false, docsTestimonials: false, docsCompetitorAnalysis: false,
    docsPastMeetings: false, docsActiveCustomers: false, docsDnc: false, docsDemoRecording: false,
    signoffAllCritical: false, signoffCustomers: false, signoffDeals: false, signoffAntiIcp: false, signoffDocs: false,
    signoffName: "", signoffDate: "", podLeadApproval: "",
  };
}

function emptyCustomer(): Customer { return { name: "", industry: "", employeeCount: "", useCase: "" }; }
function emptyChampion(): Champion { return { name: "", previousCompany: "", currentCompany: "", linkedinUrl: "" }; }
function emptyDeal(): Deal {
  return { industry: "", companySize: "", product: "", dealSize: "", cycleLength: "", keyPain: "", championTitle: "", economicBuyerTitle: "", topObjection: "", signalEvent: "" };
}

type Section = "A" | "B" | "C" | "D" | "E" | "F";

const SECTIONS: { key: Section; title: string; subtitle: string; blurb: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
  { key: "A", title: "Company & positioning", subtitle: "~10 min", blurb: "Who you are and what makes you different.", icon: Building2 },
  { key: "B", title: "Customers & deals", subtitle: "~15 min", blurb: "Your best customers — so we can find more like them.", icon: Users },
  { key: "C", title: "Ideal customer & triggers", subtitle: "~12 min", blurb: "Exactly who to target and when to reach out.", icon: Target },
  { key: "D", title: "Engagement targets", subtitle: "~5 min", blurb: "Goals and who handles the meetings we book.", icon: ClipboardList },
  { key: "E", title: "Documents", subtitle: "~3 min", blurb: "A few assets that sharpen our messaging.", icon: FileUp },
  { key: "F", title: "Review & sign-off", subtitle: "~2 min", blurb: "Confirm everything looks right.", icon: CheckSquare },
];

function sectionCompletion(a: IntakeAnswers): Record<Section, number> {
  const ratio = (checks: boolean[]) => (checks.length ? checks.filter(Boolean).length / checks.length : 0);
  return {
    A: ratio([!!a.companyWebsite, !!a.productDescription, !!a.yourName, !!a.yourEmail, a.usps.some((u) => u.trim()), a.directCompetitors.some((c) => c.name.trim())]),
    B: ratio([a.activeCustomers.some((c) => c.name.trim()), a.deals.some((d) => d.industry.trim()), !!a.antiIcp, !!a.typicalDealDays, !!a.medianAcv]),
    C: ratio([a.primaryIndustries.some((x) => x.trim()), a.painPoints.some((x) => x.trim()), !!a.sweetSpotMin, !!a.championPersonaTitles, a.strongTriggers.length > 0]),
    D: ratio([!!a.meetingTarget, a.meetingHandlers.some((h) => h.name.trim()), !!a.senderDomains]),
    E: ratio([a.docsSalesDeck || a.docsCaseStudies || a.docsTestimonials || a.docsActiveCustomers || a.docsPastMeetings]),
    F: ratio([a.signoffAllCritical, !!a.signoffName, a.signoffCustomers, a.signoffDeals]),
  };
}

export default function IntakeForm({ clientName, onClientNameChange, answers, onChange, disabled, uploads }: {
  clientName: string;
  onClientNameChange: (v: string) => void;
  answers: IntakeAnswers;
  onChange: (v: IntakeAnswers) => void;
  disabled?: boolean;
  uploads?: IntakeUploadsApi | null;
}) {
  const [section, setSection] = useState<Section>("A");

  function set<K extends keyof IntakeAnswers>(key: K, value: IntakeAnswers[K]) {
    onChange({ ...answers, [key]: value });
  }
  function setMany(patch: Partial<IntakeAnswers>) {
    onChange({ ...answers, ...patch });
  }

  const completion = useMemo(() => sectionCompletion(answers), [answers]);
  const completedCount = SECTIONS.filter((s) => completion[s.key] >= 0.999).length;
  const idx = SECTIONS.findIndex((s) => s.key === section);
  const current = SECTIONS[idx];
  const CurrentIcon = current.icon;
  const overallPct = Math.round((SECTIONS.reduce((sum, s) => sum + Math.min(1, completion[s.key]), 0) / SECTIONS.length) * 100);

  function goTo(key: Section) {
    setSection(key);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
      <div>
        <aside className="lg:sticky lg:top-6">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="px-4 pt-4 pb-3.5 border-b border-slate-100 bg-gradient-to-br from-[#f7f2ff] to-white">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#6800FF] text-white flex items-center justify-center shrink-0 shadow-sm">
                <ClipboardList size={17} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[14px] font-bold text-slate-900 leading-tight truncate">Onboarding form</h2>
                <p className="text-[11px] text-slate-500 truncate">{clientName || "New client"}</p>
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Progress</span>
                <span className="text-[11px] font-bold text-[#6800FF] tabular-nums">{overallPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-[#6800FF] to-[#9a5cff] transition-all duration-500" style={{ width: `${overallPct}%` }} />
              </div>
              <p className="text-[10px] text-slate-400 mt-1.5">{completedCount} of {SECTIONS.length} sections complete</p>
            </div>
          </div>
          <nav className="p-2 space-y-0.5">
            {SECTIONS.map((s, i) => {
              const active = section === s.key;
              const done = completion[s.key] >= 0.999;
              const pct = Math.round(Math.min(1, completion[s.key]) * 100);
              const Icon = s.icon;
              return (
                <button
                  key={s.key}
                  onClick={() => goTo(s.key)}
                  className={`group w-full text-left px-2.5 py-2 rounded-xl text-[13px] flex items-center gap-2.5 transition-all ${
                    active ? "bg-[#6800FF] text-white shadow-sm" : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                    done ? "bg-emerald-500 text-white" : active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500 group-hover:bg-slate-200"
                  }`}>
                    {done ? <Check size={14} /> : <Icon size={14} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={`text-[9px] font-bold tabular-nums ${active ? "text-white/60" : "text-slate-400"}`}>{String.fromCharCode(65 + i)}</span>
                      <span className="block font-semibold truncate">{s.title}</span>
                    </span>
                    <span className={`block text-[10px] mt-0.5 ${active ? "text-white/75" : "text-slate-400"}`}>{s.subtitle}</span>
                  </span>
                  {!done && pct > 0 && (
                    <span className={`shrink-0 text-[9.5px] font-bold tabular-nums ${active ? "text-white/70" : "text-slate-400"}`}>{pct}%</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        </aside>
      </div>

      <div className="min-w-0">
        <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-[#6800FF] to-[#8a3cff] text-white px-5 py-4 shadow-sm flex items-center gap-4">
          <span className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0">
            <CurrentIcon size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-white/70">Step {idx + 1} of {SECTIONS.length}</p>
            <h3 className="text-[16px] font-bold leading-tight truncate">{current.title}</h3>
            <p className="text-[11.5px] text-white/80 mt-0.5 truncate">{current.blurb}</p>
          </div>
          <div className="hidden sm:flex flex-col items-end shrink-0">
            <span className="text-[20px] font-bold tabular-nums leading-none">{Math.round(Math.min(1, completion[current.key]) * 100)}%</span>
            <span className="text-[10px] text-white/70 mt-0.5">this section</span>
          </div>
        </div>

        <div key={section} className="step-fade mt-5">
          {section === "A" && <SectionA clientName={clientName} onClientNameChange={onClientNameChange} a={answers} set={set} disabled={disabled} />}
          {section === "B" && <SectionB a={answers} set={set} disabled={disabled} />}
          {section === "C" && <SectionC a={answers} set={set} disabled={disabled} />}
          {section === "D" && <SectionD a={answers} set={set} disabled={disabled} />}
          {section === "E" && <SectionE a={answers} set={set} setMany={setMany} disabled={disabled} uploads={uploads} />}
          {section === "F" && <SectionF a={answers} set={set} disabled={disabled} />}
        </div>

        <div className="sticky bottom-0 mt-5 -mx-1 px-1 pt-3 pb-1 bg-gradient-to-t from-white via-white/95 to-transparent">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => idx > 0 && goTo(SECTIONS[idx - 1].key)}
              disabled={idx === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowLeft size={15} /> Back
            </button>
            <div className="hidden md:flex items-center gap-1.5">
              {SECTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => goTo(s.key)}
                  aria-label={s.title}
                  className={`h-1.5 rounded-full transition-all ${
                    s.key === section ? "w-6 bg-[#6800FF]" : completion[s.key] >= 0.999 ? "w-1.5 bg-emerald-400" : "w-1.5 bg-slate-200 hover:bg-slate-300"
                  }`}
                />
              ))}
            </div>
            {idx < SECTIONS.length - 1 ? (
              <button
                type="button"
                onClick={() => goTo(SECTIONS[idx + 1].key)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg shadow-sm transition-colors"
              >
                Next <ArrowRight size={15} />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
                <Check size={15} /> Ready to submit
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- shared bits ----------

function ImpactDot({ impact }: { impact: Impact }) {
  const cls = impact === "critical" ? "bg-rose-500" : impact === "high" ? "bg-amber-500" : "bg-yellow-400";
  const title = impact === "critical" ? "Critical — engine fails without this" : impact === "high" ? "High — output is 30-40% weaker without this" : "Useful — improves quality on the margin";
  return <span className={`inline-block w-2 h-2 rounded-full ${cls}`} title={title} />;
}

function FieldLabel({ id, label, impact, hint, example }: { id: string; label: string; impact?: Impact; hint?: string; example?: string }) {
  return (
    <div className="mb-1.5">
      <label htmlFor={id} className="text-[12px] font-semibold text-slate-800 flex items-center gap-1.5">
        <span>{label}</span>
        {impact && <ImpactDot impact={impact} />}
      </label>
      {hint && <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{hint}</p>}
      {example && <p className="text-[10.5px] text-slate-400 mt-0.5 italic">{example}</p>}
    </div>
  );
}

function SectionCard({ title, subtitle, intro, children }: { title: string; subtitle?: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <header className="px-5 py-4 border-b border-slate-200 bg-slate-50/40">
        <h2 className="text-[15px] font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="text-[11.5px] text-slate-500 mt-0.5">{subtitle}</p>}
      </header>
      {intro && (
        <div className="px-5 pt-4">
          {intro}
        </div>
      )}
      <div className="px-5 py-5 space-y-5">{children}</div>
    </section>
  );
}

function Text({ id, value, onChange, placeholder, disabled, type = "text" }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; type?: string }) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      className="w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60 disabled:cursor-not-allowed"
    />
  );
}

function TextArea({ id, value, onChange, placeholder, rows = 3, disabled }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; disabled?: boolean }) {
  return (
    <textarea
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      disabled={disabled}
      className="w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60 disabled:cursor-not-allowed resize-y"
    />
  );
}

function RadioGroup({ name, options, value, onChange, disabled }: { name: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="space-y-1">
      {options.map((opt) => (
        <label key={opt.value} className={`flex items-start gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${value === opt.value ? "border-[#6800FF] bg-[#f0e6ff]/40" : "border-slate-200 hover:bg-slate-50"} ${disabled ? "opacity-60 cursor-not-allowed" : ""}`}>
          <input
            type="radio"
            name={name}
            value={opt.value}
            checked={value === opt.value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className="mt-0.5 accent-[#6800FF] shrink-0"
          />
          <span className="text-[12.5px] text-slate-700">{opt.label}</span>
        </label>
      ))}
    </div>
  );
}

function CheckList({ options, values, onChange, disabled }: { options: { value: string; label: string }[]; values: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  function toggle(v: string) {
    if (values.includes(v)) onChange(values.filter((x) => x !== v));
    else onChange([...values, v]);
  }
  return (
    <div className="space-y-1">
      {options.map((opt) => (
        <label key={opt.value} className={`flex items-start gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${values.includes(opt.value) ? "border-[#6800FF] bg-[#f0e6ff]/40" : "border-slate-200 hover:bg-slate-50"} ${disabled ? "opacity-60 cursor-not-allowed" : ""}`}>
          <input
            type="checkbox"
            checked={values.includes(opt.value)}
            onChange={() => toggle(opt.value)}
            disabled={disabled}
            className="mt-0.5 accent-[#6800FF] shrink-0"
          />
          <span className="text-[12.5px] text-slate-700">{opt.label}</span>
        </label>
      ))}
    </div>
  );
}

// ---------- Section A ----------

function SectionA({ clientName, onClientNameChange, a, set, disabled }: { clientName: string; onClientNameChange: (v: string) => void; a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; disabled?: boolean }) {
  return (
    <SectionCard
      title="Section A · Company & positioning"
      subtitle="Filled at kickoff, ~30 minutes"
    >
      <div>
        <FieldLabel id="a1" label="A1. Company name" impact="critical" hint="Used as the canonical client identifier across all artifacts." />
        <Text id="a1" value={clientName} onChange={onClientNameChange} placeholder="Company name" disabled={disabled} />
      </div>
      <div>
        <FieldLabel id="a2" label="A2. Company website" impact="critical" hint="Full URL with https://" />
        <Text id="a2" value={a.companyWebsite} onChange={(v) => set("companyWebsite", v)} placeholder="https://www.example.com" type="url" disabled={disabled} />
      </div>
      <div>
        <FieldLabel id="a3" label="A3. Primary product segment" impact="critical" hint="Maps to the Thyleads per-product scoring template." />
        <RadioGroup
          name="a3"
          value={a.productSegment}
          onChange={(v) => set("productSegment", v)}
          disabled={disabled}
          options={[
            { value: "MarTech", label: "MarTech (sells to CMO, VP Marketing, Head of Growth)" },
            { value: "HRTech", label: "HRTech (sells to CHRO, VP People, Head of HR)" },
            { value: "FinTech", label: "FinTech (sells to CFO, VP Finance, Finance Controller)" },
            { value: "SalesTech", label: "SalesTech (sells to CRO, VP Sales)" },
            { value: "DevTools", label: "DevTools (sells to CTO, VP Engineering)" },
            { value: "Vertical SaaS", label: "Vertical SaaS" },
            { value: "Other", label: "Other" },
          ]}
        />
        {(a.productSegment === "Vertical SaaS" || a.productSegment === "Other") && (
          <div className="mt-2">
            <Text id="a3-other" value={a.productSegmentOther} onChange={(v) => set("productSegmentOther", v)} placeholder={a.productSegment === "Vertical SaaS" ? "Specify industry" : "Specify segment"} disabled={disabled} />
          </div>
        )}
      </div>
      <div>
        <FieldLabel id="a4" label="A4. Company stage" impact="critical" hint="Determines persona archetype priority and angle library defaults." />
        <RadioGroup
          name="a4"
          value={a.companyStage}
          onChange={(v) => set("companyStage", v)}
          disabled={disabled}
          options={[
            { value: "Pre-seed/Seed", label: "Pre-seed / Seed (most likely founder-led)" },
            { value: "Series A", label: "Series A (10-50 employees typically)" },
            { value: "Series B", label: "Series B (50-200 employees typically)" },
            { value: "Series C+", label: "Series C+ (200-1000 employees)" },
            { value: "Listed", label: "Listed / late-stage (1000+ employees)" },
          ]}
        />
      </div>
      <div>
        <FieldLabel id="a5" label="A5. Geographic split" impact="critical" hint="The engine is India-only by design." />
        <RadioGroup
          name="a5"
          value={a.geoSplit}
          onChange={(v) => set("geoSplit", v)}
          disabled={disabled}
          options={[
            { value: "India-only", label: "We sell ONLY in India to Indian-HQ companies (engine default)" },
            { value: "India-primary", label: "We sell in India primarily, with some India offices of foreign-HQ companies (engine adds India-decisioned filter)" },
            { value: "Global-including-India", label: "We sell globally including India (engine restricts to India-HQ leads only; global outbound runs separately)" },
            { value: "Outside-India", label: "We sell only outside India (Thyleads cannot serve this engagement; flag for sales team)" },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel id="a6a" label="A6. Your name" impact="critical" />
          <Text id="a6a" value={a.yourName} onChange={(v) => set("yourName", v)} placeholder="Full name" disabled={disabled} />
        </div>
        <div>
          <FieldLabel id="a6b" label="Your role" impact="critical" />
          <Text id="a6b" value={a.yourRole} onChange={(v) => set("yourRole", v)} placeholder="Job title" disabled={disabled} />
        </div>
        <div>
          <FieldLabel id="a7a" label="A7. Your email" impact="critical" />
          <Text id="a7a" value={a.yourEmail} onChange={(v) => set("yourEmail", v)} placeholder="you@company.com" type="email" disabled={disabled} />
        </div>
        <div>
          <FieldLabel id="a7b" label="Your contact number" impact="critical" />
          <Text id="a7b" value={a.yourPhone} onChange={(v) => set("yourPhone", v)} placeholder="+91 …" type="tel" disabled={disabled} />
        </div>
      </div>
      <div>
        <FieldLabel
          id="a8"
          label="A8. Describe your product and the key problem it solves in plain English (1-2 sentences)"
          impact="critical"
          hint="Avoid jargon. Write how a customer would describe it, not how the deck describes it."
          example={`Example: "We help finance teams stop chasing receipts and reconciling spreadsheets…"  ❌ Bad: "Spend management platform that empowers visibility and control"`}
        />
        <TextArea id="a8" value={a.productDescription} onChange={(v) => set("productDescription", v)} rows={4} disabled={disabled} />
      </div>
      <div>
        <FieldLabel id="a9" label="A9. Top 3 USPs" impact="critical" hint='"AI-powered" doesn&apos;t count; "syncs to Tally and Zoho automatically" does.' />
        <RepeatableList strings={a.usps} onChange={(v) => set("usps", v)} placeholder="USP" disabled={disabled} minItems={3} />
      </div>
      <div>
        <FieldLabel id="a10" label="A10. Top 3 direct competitors" impact="critical" hint="Names and websites. Used for competitive intelligence layer + ICP exclusion." />
        <CompetitorList items={a.directCompetitors} onChange={(v) => set("directCompetitors", v)} disabled={disabled} minItems={3} websiteRequired />
      </div>
      <div>
        <FieldLabel id="a11" label="A11. Top 2 indirect competitors" impact="high" hint="Companies that solve a similar problem differently." />
        <IndirectCompetitorList items={a.indirectCompetitors} onChange={(v) => set("indirectCompetitors", v)} disabled={disabled} minItems={2} />
      </div>
      <div>
        <FieldLabel id="a12" label="A12. What do prospects choose you over competitors for?" impact="critical" hint="Top 3 reasons buyers say yes — not your marketing positioning." />
        <RepeatableList strings={a.reasonsBuyersChoose} onChange={(v) => set("reasonsBuyersChoose", v)} placeholder="Reason" disabled={disabled} minItems={3} />
      </div>
      <div>
        <FieldLabel id="a13" label="A13. Most common objections in deals" impact="critical" hint="The 3 biggest reasons prospects say no or push back." />
        <RepeatableList strings={a.commonObjections} onChange={(v) => set("commonObjections", v)} placeholder="Objection" disabled={disabled} minItems={3} />
      </div>
    </SectionCard>
  );
}

// ---------- Section B ----------

function SectionB({ a, set, disabled }: { a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; disabled?: boolean }) {
  function updateCustomer(i: number, patch: Partial<Customer>) {
    const next = [...a.activeCustomers]; next[i] = { ...next[i], ...patch }; set("activeCustomers", next);
  }
  function updateChampion(i: number, patch: Partial<Champion>) {
    const next = [...a.champions]; next[i] = { ...next[i], ...patch }; set("champions", next);
  }
  function updateDeal(i: number, patch: Partial<Deal>) {
    const next = [...a.deals]; next[i] = { ...next[i], ...patch }; set("deals", next);
  }

  return (
    <SectionCard
      title="Section B · Customers & deals"
      subtitle="Week 1 · ~60 min"
    >
      <div>
        <FieldLabel
          id="b1"
          label="B1. Top 5+ active customers, by target industry"
          impact="critical"
          hint="THE single most important field. Used for social proof, exclusion universe, and reverse-engineering your real ICP. List 5 or more with industry tags."
        />
        <div className="space-y-2">
          {a.activeCustomers.map((c, i) => (
            <div key={i} className="grid grid-cols-[1.5fr_1fr_0.8fr_2fr_auto] gap-2 items-start">
              <Text id={`b1-name-${i}`} value={c.name} onChange={(v) => updateCustomer(i, { name: v })} placeholder="Customer name" disabled={disabled} />
              <Text id={`b1-industry-${i}`} value={c.industry} onChange={(v) => updateCustomer(i, { industry: v })} placeholder="Industry" disabled={disabled} />
              <Text id={`b1-emp-${i}`} value={c.employeeCount} onChange={(v) => updateCustomer(i, { employeeCount: v })} placeholder="# employees" disabled={disabled} />
              <Text id={`b1-use-${i}`} value={c.useCase} onChange={(v) => updateCustomer(i, { useCase: v })} placeholder="Main use case" disabled={disabled} />
              <button type="button" onClick={() => set("activeCustomers", a.activeCustomers.filter((_, x) => x !== i))} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => set("activeCustomers", [...a.activeCustomers, emptyCustomer()])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
            <Plus size={12} /> Add customer
          </button>
        </div>
      </div>

      <div>
        <FieldLabel
          id="b2"
          label="B2. Champions at past customers (named individuals)"
          impact="high"
          hint="The single highest-converting individual signal in outbound is &ldquo;known champion just joined a new company.&rdquo;"
        />
        <div className="space-y-2">
          {a.champions.map((c, i) => (
            <div key={i} className="grid grid-cols-[1.4fr_1.4fr_1.4fr_2fr_auto] gap-2 items-start">
              <Text id={`b2-name-${i}`} value={c.name} onChange={(v) => updateChampion(i, { name: v })} placeholder="Champion name" disabled={disabled} />
              <Text id={`b2-prev-${i}`} value={c.previousCompany} onChange={(v) => updateChampion(i, { previousCompany: v })} placeholder="Company at deal" disabled={disabled} />
              <Text id={`b2-cur-${i}`} value={c.currentCompany} onChange={(v) => updateChampion(i, { currentCompany: v })} placeholder="Current company" disabled={disabled} />
              <Text id={`b2-li-${i}`} value={c.linkedinUrl} onChange={(v) => updateChampion(i, { linkedinUrl: v })} placeholder="LinkedIn URL" type="url" disabled={disabled} />
              <button type="button" onClick={() => set("champions", a.champions.filter((_, x) => x !== i))} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => set("champions", [...a.champions, emptyChampion()])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
            <Plus size={12} /> Add champion
          </button>
        </div>
      </div>

      <div>
        <FieldLabel
          id="b3"
          label="B3. Last 5 deal closures — full breakdown per deal"
          impact="critical"
          hint="Critical for ICP reverse-engineering and angle calibration. ONE deal per row."
        />
        <div className="space-y-4">
          {a.deals.map((d, i) => (
            <details key={i} className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/30" open={i === 0}>
              <summary className="px-4 py-2.5 text-[12.5px] font-semibold text-slate-800 cursor-pointer hover:bg-slate-100 flex items-center justify-between">
                <span>Deal {i + 1}{d.industry ? ` · ${d.industry}` : ""}</span>
                <span className="text-[10.5px] text-slate-400">{d.product || "(no product specified)"}</span>
              </summary>
              <div className="px-4 pb-4 grid grid-cols-2 gap-3 pt-3 border-t border-slate-200 bg-white">
                <Text id={`b3-ind-${i}`} value={d.industry} onChange={(v) => updateDeal(i, { industry: v })} placeholder="Industry" disabled={disabled} />
                <Text id={`b3-size-${i}`} value={d.companySize} onChange={(v) => updateDeal(i, { companySize: v })} placeholder="Company size (employees)" disabled={disabled} />
                <Text id={`b3-prod-${i}`} value={d.product} onChange={(v) => updateDeal(i, { product: v })} placeholder="Product / module purchased" disabled={disabled} />
                <Text id={`b3-deal-${i}`} value={d.dealSize} onChange={(v) => updateDeal(i, { dealSize: v })} placeholder="Deal size (ACV or seats)" disabled={disabled} />
                <Text id={`b3-cycle-${i}`} value={d.cycleLength} onChange={(v) => updateDeal(i, { cycleLength: v })} placeholder="Sales cycle length (days)" disabled={disabled} />
                <Text id={`b3-pain-${i}`} value={d.keyPain} onChange={(v) => updateDeal(i, { keyPain: v })} placeholder="Key pain that drove purchase" disabled={disabled} />
                <Text id={`b3-champ-${i}`} value={d.championTitle} onChange={(v) => updateDeal(i, { championTitle: v })} placeholder="Champion job title" disabled={disabled} />
                <Text id={`b3-eb-${i}`} value={d.economicBuyerTitle} onChange={(v) => updateDeal(i, { economicBuyerTitle: v })} placeholder="Economic Buyer job title" disabled={disabled} />
                <TextArea id={`b3-obj-${i}`} value={d.topObjection} onChange={(v) => updateDeal(i, { topObjection: v })} placeholder="Top objection raised, and how you overcame it" rows={2} disabled={disabled} />
                <TextArea id={`b3-sig-${i}`} value={d.signalEvent} onChange={(v) => updateDeal(i, { signalEvent: v })} placeholder="Signal/event when they bought (new CFO, funding, audit failure…)" rows={2} disabled={disabled} />
              </div>
            </details>
          ))}
        </div>
      </div>

      <div>
        <FieldLabel
          id="b4"
          label="B4. Anti-ICP — companies that LOOK like fit but don't convert"
          impact="high"
          hint="Listing these prevents wasted Apollo credits and keeps positive reply rates high."
          example={`Example: "Indian D2C brands under 50 employees — they want us but can&apos;t afford the SaaS fee. Indian listed companies with internal ERPs — too entrenched to switch."`}
        />
        <TextArea id="b4" value={a.antiIcp} onChange={(v) => set("antiIcp", v)} rows={3} disabled={disabled} />
      </div>

      <div>
        <FieldLabel id="b5" label="B5. Sales cycle range" impact="high" hint="Typical days from first reply to closed-won. Calibrates timing windows." />
        <div className="grid grid-cols-3 gap-3">
          <div><p className="text-[11px] text-slate-500 mb-1">Fastest deal (days)</p><Text id="b5-f" value={a.fastestDealDays} onChange={(v) => set("fastestDealDays", v)} placeholder="e.g. 14" disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Typical deal (days)</p><Text id="b5-t" value={a.typicalDealDays} onChange={(v) => set("typicalDealDays", v)} placeholder="e.g. 45" disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Longest acceptable (days)</p><Text id="b5-l" value={a.longestDealDays} onChange={(v) => set("longestDealDays", v)} placeholder="e.g. 120" disabled={disabled} /></div>
        </div>
      </div>

      <div>
        <FieldLabel id="b6" label="B6. Average deal size (ACV)" impact="useful" hint="Calibrates priority bucket thresholds." />
        <div className="grid grid-cols-3 gap-3">
          <div><p className="text-[11px] text-slate-500 mb-1">Smallest ACV (₹)</p><Text id="b6-s" value={a.smallestAcv} onChange={(v) => set("smallestAcv", v)} placeholder="e.g. 50000" disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Median ACV (₹)</p><Text id="b6-m" value={a.medianAcv} onChange={(v) => set("medianAcv", v)} placeholder="e.g. 300000" disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Largest ACV (₹)</p><Text id="b6-l" value={a.largestAcv} onChange={(v) => set("largestAcv", v)} placeholder="e.g. 2500000" disabled={disabled} /></div>
        </div>
      </div>
    </SectionCard>
  );
}

// ---------- Section C ----------

function SectionC({ a, set, disabled }: { a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; disabled?: boolean }) {
  function updateNever(i: number, patch: Partial<NeverIndustry>) {
    const next = [...a.neverIndustries]; next[i] = { ...next[i], ...patch }; set("neverIndustries", next);
  }
  return (
    <SectionCard title="Section C · ICP, triggers & tooling" subtitle="Week 2 · ~45 min">
      <div>
        <FieldLabel id="c1" label="C1. Industries — primary, secondary, never" impact="critical" hint='"All of the above" is not a valid answer. The engine cannot weight Layer 1 (Fit) without primary/secondary.' />
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Primary (where 80% of revenue comes from)</p>
            <RepeatableList strings={a.primaryIndustries} onChange={(v) => set("primaryIndustries", v)} placeholder="Primary industry" disabled={disabled} minItems={3} />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Secondary (opportunistic)</p>
            <RepeatableList strings={a.secondaryIndustries} onChange={(v) => set("secondaryIndustries", v)} placeholder="Secondary industry" disabled={disabled} minItems={2} />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Never target</p>
            <div className="space-y-2">
              {a.neverIndustries.map((n, i) => (
                <div key={i} className="grid grid-cols-[1fr_2fr_auto] gap-2">
                  <Text id={`c1-never-name-${i}`} value={n.name} onChange={(v) => updateNever(i, { name: v })} placeholder="Industry" disabled={disabled} />
                  <Text id={`c1-never-reason-${i}`} value={n.reason} onChange={(v) => updateNever(i, { reason: v })} placeholder="Reason" disabled={disabled} />
                  <button type="button" onClick={() => set("neverIndustries", a.neverIndustries.filter((_, x) => x !== i))} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => set("neverIndustries", [...a.neverIndustries, { name: "", reason: "" }])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
                <Plus size={12} /> Add industry
              </button>
            </div>
          </div>
        </div>
      </div>

      <div>
        <FieldLabel id="c2" label="C2. Company size ranges" impact="critical" />
        <div className="grid grid-cols-2 gap-3">
          <div><p className="text-[11px] text-slate-500 mb-1">Sweet spot — min (employees)</p><Text id="c2-sn" value={a.sweetSpotMin} onChange={(v) => set("sweetSpotMin", v)} disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Sweet spot — max</p><Text id="c2-sx" value={a.sweetSpotMax} onChange={(v) => set("sweetSpotMax", v)} disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Acceptable — min</p><Text id="c2-an" value={a.acceptableMin} onChange={(v) => set("acceptableMin", v)} disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Acceptable — max</p><Text id="c2-ax" value={a.acceptableMax} onChange={(v) => set("acceptableMax", v)} disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Too small (under …)</p><Text id="c2-ts" value={a.tooSmallUnder} onChange={(v) => set("tooSmallUnder", v)} disabled={disabled} /></div>
          <div><p className="text-[11px] text-slate-500 mb-1">Too large (over …)</p><Text id="c2-tl" value={a.tooLargeOver} onChange={(v) => set("tooLargeOver", v)} disabled={disabled} /></div>
        </div>
      </div>

      <div>
        <FieldLabel id="c3" label="C3. Decision-maker personas" impact="critical" hint="Rank in order: who actually decides? Who advocates? Who signs?" />
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <p className="text-[12px] font-bold text-slate-800">1. Champion (advocates internally)</p>
            <Text id="c3-ct" value={a.championPersonaTitles} onChange={(v) => set("championPersonaTitles", v)} placeholder="Job titles" disabled={disabled} />
            <TextArea id="c3-cw" value={a.championPersonaWhy} onChange={(v) => set("championPersonaWhy", v)} placeholder="Why they advocate" rows={2} disabled={disabled} />
            <TextArea id="c3-ck" value={a.championPersonaKpis} onChange={(v) => set("championPersonaKpis", v)} placeholder="What they're measured on (KPIs)" rows={2} disabled={disabled} />
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <p className="text-[12px] font-bold text-slate-800">2. Economic Buyer (signs the contract)</p>
            <Text id="c3-et" value={a.economicBuyerTitles} onChange={(v) => set("economicBuyerTitles", v)} placeholder="Job titles" disabled={disabled} />
            <TextArea id="c3-eb" value={a.economicBuyerBlockers} onChange={(v) => set("economicBuyerBlockers", v)} placeholder="What blocks them from signing" rows={2} disabled={disabled} />
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <p className="text-[12px] font-bold text-slate-800">3. Technical Buyer (validates fit / evaluates integration)</p>
            <Text id="c3-tt" value={a.technicalBuyerTitles} onChange={(v) => set("technicalBuyerTitles", v)} placeholder="Job titles" disabled={disabled} />
            <TextArea id="c3-tv" value={a.technicalBuyerVeto} onChange={(v) => set("technicalBuyerVeto", v)} placeholder="Their veto criteria" rows={2} disabled={disabled} />
          </div>
        </div>
      </div>

      <div>
        <FieldLabel
          id="c4"
          label="C4. Pain points your ICP feels — concrete, not abstract"
          impact="critical"
          hint='"Tracking expenses" is too abstract. "Spending 6 hours a week reconciling card statements with Tally entries" is concrete and useful.'
        />
        <RepeatableList strings={a.painPoints} onChange={(v) => set("painPoints", v)} placeholder="Pain point" disabled={disabled} minItems={3} multiline />
      </div>

      <div>
        <FieldLabel id="c5" label="C5. Trigger events that cause prospects to look" impact="critical" />
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Strongest triggers</p>
            <CheckList
              values={a.strongTriggers}
              onChange={(v) => set("strongTriggers", v)}
              disabled={disabled}
              options={[
                { value: "new-cfo", label: "New CFO / VP Finance joined (within 90 days)" },
                { value: "funding", label: "Recent funding round (Series A-B, deployed 3-12 months in)" },
                { value: "hiring-spike", label: "Hiring spike (5+ finance roles in 90 days)" },
                { value: "compliance", label: "Compliance event (DPDPA, RBI circular, audit finding)" },
                { value: "geo-expansion", label: "Geographic / office expansion" },
                { value: "failed-recon", label: "Failed reconciliation / accounting error event" },
                { value: "switching-competitor", label: "Switching from a specific competitor" },
              ]}
            />
            {a.strongTriggers.includes("switching-competitor") && (
              <div className="mt-2"><Text id="c5-comp" value={a.strongTriggersCompetitor} onChange={(v) => set("strongTriggersCompetitor", v)} placeholder="Name the competitor(s)" disabled={disabled} /></div>
            )}
            <div className="mt-2"><Text id="c5-other" value={a.strongTriggersOther} onChange={(v) => set("strongTriggersOther", v)} placeholder="Other strong trigger…" disabled={disabled} /></div>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Moderate triggers</p>
            <CheckList
              values={a.moderateTriggers}
              onChange={(v) => set("moderateTriggers", v)}
              disabled={disabled}
              options={[
                { value: "ma-acquirer", label: "M&A activity (as acquirer)" },
                { value: "new-product", label: "New product line / business unit launched" },
                { value: "milestone", label: "Customer milestone (revenue/headcount threshold)" },
              ]}
            />
            <div className="mt-2"><Text id="c5-mother" value={a.moderateTriggersOther} onChange={(v) => set("moderateTriggersOther", v)} placeholder="Other moderate trigger…" disabled={disabled} /></div>
          </div>
        </div>
      </div>

      <div>
        <FieldLabel
          id="c6"
          label="C6. Words and phrases your customers use about your product"
          impact="high"
          hint="Extract from testimonials, sales call transcripts, support tickets. Customer words, not marketing words."
          example={`Example: "saves us 6 hours a week," "finally accounting team and ops team are on the same page," "no more end-of-month panic"`}
        />
        <TextArea id="c6" value={a.customerPhrases} onChange={(v) => set("customerPhrases", v)} rows={3} disabled={disabled} />
      </div>

      <div>
        <FieldLabel id="c7" label="C7. Compliance/regulatory triggers specific to your category" impact="high" />
        <TextArea id="c7" value={a.complianceTriggers} onChange={(v) => set("complianceTriggers", v)} rows={2} disabled={disabled} placeholder="DPDPA enforcement, RBI circulars, GST changes…" />
      </div>

      <div>
        <FieldLabel id="c8" label="C8. Indian press, conferences, podcasts your buyers consume" impact="high" hint="Default Indian sources the engine uses: Inc42, Entrackr, MoneyControl, Livemint, ETtech, ETBrandEquity, ETHRWorld, ETCIO, ETCFO, SaaSBoomi, NASSCOM. Add anything specific." />
        <TextArea id="c8" value={a.buyerMediaSources} onChange={(v) => set("buyerMediaSources", v)} rows={2} disabled={disabled} />
      </div>

      <div>
        <FieldLabel id="c9" label="C9. What CONVERTS your inbound leads (qualitative)" impact="critical" hint="Look at the last 10 inbound that became customers vs the last 10 that ghosted. What's different?" />
        <div className="grid grid-cols-2 gap-3">
          <TextArea id="c9-c" value={a.inboundConvertorPattern} onChange={(v) => set("inboundConvertorPattern", v)} rows={3} disabled={disabled} placeholder="Pattern in convertors" />
          <TextArea id="c9-g" value={a.inboundGhostPattern} onChange={(v) => set("inboundGhostPattern", v)} rows={3} disabled={disabled} placeholder="Pattern in ghosts" />
        </div>
      </div>

      <div>
        <FieldLabel id="c10" label="C10. Existing tooling we should know about" impact="high" />
        <div className="space-y-2">
          <div className="grid grid-cols-[auto_1fr] gap-3 items-center">
            <label className="flex items-center gap-2 text-[12.5px] text-slate-700">
              <input type="checkbox" checked={a.hasApollo} onChange={(e) => set("hasApollo", e.target.checked)} disabled={disabled} className="accent-[#6800FF]" />
              Apollo seats already
            </label>
            {a.hasApollo && <Text id="c10-as" value={a.apolloSeats} onChange={(v) => set("apolloSeats", v)} placeholder="Number of seats" disabled={disabled} />}
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-700">
            <input type="checkbox" checked={a.hasLinkedInSalesNav} onChange={(e) => set("hasLinkedInSalesNav", e.target.checked)} disabled={disabled} className="accent-[#6800FF]" />
            LinkedIn Sales Navigator
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-700">
            <input type="checkbox" checked={a.hasSmartlead} onChange={(e) => set("hasSmartlead", e.target.checked)} disabled={disabled} className="accent-[#6800FF]" />
            Cold-email sending account already
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-[11px] text-slate-500 mb-1">CRM in use</p><Text id="c10-crm" value={a.crm} onChange={(v) => set("crm", v)} disabled={disabled} /></div>
            <div><p className="text-[11px] text-slate-500 mb-1">Outreach tool (if any)</p><Text id="c10-out" value={a.outreachTool} onChange={(v) => set("outreachTool", v)} disabled={disabled} /></div>
          </div>
          <div><p className="text-[11px] text-slate-500 mb-1">Other relevant tools</p><Text id="c10-oth" value={a.otherTools} onChange={(v) => set("otherTools", v)} disabled={disabled} /></div>
        </div>
      </div>

      <div>
        <FieldLabel id="c11" label="C11. Best-performing subject lines or messages from past outbound" impact="useful" hint="Even one or two seeds the persona_subject_library." />
        <TextArea id="c11" value={a.bestSubjectLines} onChange={(v) => set("bestSubjectLines", v)} rows={3} disabled={disabled} />
      </div>

      <div>
        <FieldLabel id="c12" label="C12. Specific competitors whose customers we should target" impact="high" hint="If displacement is part of your strategy." />
        <TextArea id="c12" value={a.targetCompetitors} onChange={(v) => set("targetCompetitors", v)} rows={2} disabled={disabled} />
      </div>
    </SectionCard>
  );
}

// ---------- Section D ----------

function SectionD({ a, set, disabled }: { a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; disabled?: boolean }) {
  function updateHandler(i: number, patch: Partial<MeetingHandler>) {
    const next = [...a.meetingHandlers]; next[i] = { ...next[i], ...patch }; set("meetingHandlers", next);
  }
  return (
    <SectionCard title="Section D · Engagement targets" subtitle="Day 0 · ~10 min">
      <div>
        <FieldLabel id="d1" label="D1. Meeting volume target per month" impact="critical" hint="Calibrates campaign cadence and lead volume per cycle." />
        <Text id="d1" value={a.meetingTarget} onChange={(v) => set("meetingTarget", v)} placeholder="e.g. 8" disabled={disabled} />
      </div>
      <div>
        <FieldLabel id="d2" label="D2. Who handles booked meetings" impact="critical" hint="Names, emails, calendar links. Required for handoff routing." />
        <div className="space-y-2">
          {a.meetingHandlers.map((m, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1.4fr_1.4fr_auto] gap-2">
              <Text id={`d2-n-${i}`} value={m.name} onChange={(v) => updateHandler(i, { name: v })} placeholder="Name" disabled={disabled} />
              <Text id={`d2-e-${i}`} value={m.email} onChange={(v) => updateHandler(i, { email: v })} placeholder="Email" type="email" disabled={disabled} />
              <Text id={`d2-c-${i}`} value={m.calendarLink} onChange={(v) => updateHandler(i, { calendarLink: v })} placeholder="Calendar link" type="url" disabled={disabled} />
              <Text id={`d2-s-${i}`} value={m.segments} onChange={(v) => updateHandler(i, { segments: v })} placeholder="Geos / segments owned" disabled={disabled} />
              <button type="button" onClick={() => set("meetingHandlers", a.meetingHandlers.filter((_, x) => x !== i))} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => set("meetingHandlers", [...a.meetingHandlers, { name: "", email: "", calendarLink: "", segments: "" }])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
            <Plus size={12} /> Add handler
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel id="d3a" label="D3. Pod Lead / GTME on Thyleads side" impact="critical" />
          <Text id="d3a" value={a.podLead} onChange={(v) => set("podLead", v)} placeholder="Pod Lead name" disabled={disabled} />
        </div>
        <div>
          <FieldLabel id="d3b" label="SDR(s) on Thyleads side" impact="critical" />
          <Text id="d3b" value={a.sdrs} onChange={(v) => set("sdrs", v)} placeholder="SDR names" disabled={disabled} />
        </div>
      </div>
      <div>
        <FieldLabel id="d4" label="D4. Acceptable sender domains" impact="high" hint="Domain warmup status. Engine checks SPF/DKIM/DMARC before send." />
        <div className="grid grid-cols-3 gap-3">
          <Text id="d4-d" value={a.senderDomains} onChange={(v) => set("senderDomains", v)} placeholder="Sender domains" disabled={disabled} />
          <Text id="d4-m" value={a.senderMailboxes} onChange={(v) => set("senderMailboxes", v)} placeholder="Sender mailboxes" disabled={disabled} />
          <Text id="d4-a" value={a.domainAge} onChange={(v) => set("domainAge", v)} placeholder="Domain age" disabled={disabled} />
        </div>
      </div>
    </SectionCard>
  );
}

// ---------- Section E ----------

const DOC_ITEMS: { key: keyof IntakeAnswers; label: string; required: boolean; hint: string; accept: string }[] = [
  { key: "docsSalesDeck",          required: true,  label: "Sales deck (PDF/PPTX)",                          hint: "Primary product positioning source",                                   accept: ".pdf,.ppt,.pptx" },
  { key: "docsCaseStudies",        required: true,  label: "2-3 case studies (PDF)",                          hint: "Social proof + exclusion universe",                                    accept: ".pdf,.doc,.docx" },
  { key: "docsTestimonials",       required: true,  label: "Customer testimonials",                           hint: "Voice-of-customer copy source (text or video transcripts)",            accept: ".pdf,.doc,.docx,.txt" },
  { key: "docsCompetitorAnalysis", required: false, label: "Competitor analysis deck",                        hint: "High-value — calibrates competitive angles",                           accept: ".pdf,.ppt,.pptx" },
  { key: "docsPastMeetings",       required: true,  label: "Last 12 months of past meetings (CSV)",           hint: "Exclusion universe — columns: company, contact, date, outcome",        accept: ".csv,.xlsx,.xls" },
  { key: "docsActiveCustomers",    required: true,  label: "Active customer list (CSV)",                      hint: "Columns: company, industry, ACV",                                      accept: ".csv,.xlsx,.xls" },
  { key: "docsDnc",                required: true,  label: "DNC list (CSV)",                                  hint: "Companies you cannot contact for any reason",                          accept: ".csv,.xlsx,.xls" },
  { key: "docsDemoRecording",      required: false, label: "Product demo recording or transcript",            hint: "Useful for technical buyer angles",                                    accept: ".pdf,.txt,.mp4,.mov,.doc,.docx" },
];

function SectionE({ a, set, setMany, disabled, uploads }: { a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; setMany: (patch: Partial<IntakeAnswers>) => void; disabled?: boolean; uploads?: IntakeUploadsApi | null }) {
  // Keep each doc's checkbox in sync with whether a file of that category exists,
  // so completion + sign-off stay accurate without the user touching a checkbox.
  const docs = uploads?.documents;
  useEffect(() => {
    if (!uploads) return;
    const patch: Record<string, boolean> = {};
    for (const it of DOC_ITEMS) {
      const has = (docs || []).some((d) => d.category === it.key);
      if (Boolean(a[it.key]) !== has) patch[String(it.key)] = has;
    }
    if (Object.keys(patch).length > 0) setMany(patch as Partial<IntakeAnswers>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs]);

  const doneCount = DOC_ITEMS.filter((it) => (uploads ? (docs || []).some((d) => d.category === it.key) : Boolean(a[it.key]))).length;

  return (
    <SectionCard
      title="Section E · Documents"
      subtitle={uploads ? "Drop each file right here — no separate upload step" : "Required source material for the ingestion engine"}
      intro={
        <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
          <span className="inline-flex items-center gap-1"><UploadCloud size={13} className="text-[#6800FF]" /> {doneCount}/{DOC_ITEMS.length} provided</span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" /> required</span>
        </div>
      }
    >
      {uploads ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {DOC_ITEMS.map((it) => (
            <DocSlot
              key={String(it.key)}
              item={it}
              files={(docs || []).filter((d) => d.category === it.key)}
              busy={uploads.busyCategory === String(it.key)}
              disabled={disabled}
              onUpload={(files) => uploads.onUpload(String(it.key), files)}
              onDelete={uploads.onDelete}
            />
          ))}
        </div>
      ) : (
        <ul className="space-y-2">
          {DOC_ITEMS.map((it) => (
            <li key={String(it.key)} className="rounded-lg border border-slate-200 p-3 bg-slate-50/40">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(a[it.key])}
                  onChange={(e) => set(it.key, e.target.checked as IntakeAnswers[typeof it.key])}
                  disabled={disabled}
                  className="mt-0.5 accent-[#6800FF] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold text-slate-800 flex items-center gap-1.5">
                    {it.label}
                    {it.required && <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" title="Required" />}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{it.hint}</p>
                </div>
              </label>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function DocSlot({ item, files, busy, disabled, onUpload, onDelete }: {
  item: { key: keyof IntakeAnswers; label: string; required: boolean; hint: string; accept: string };
  files: IntakeUploadedDoc[];
  busy: boolean;
  disabled?: boolean;
  onUpload: (files: File[]) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [drag, setDrag] = useState(false);
  const has = files.length > 0;
  const readOnly = disabled;

  function pick(list: FileList | null) {
    if (!list || list.length === 0) return;
    void onUpload(Array.from(list));
  }

  return (
    <div
      className={`relative rounded-xl border p-3 transition-all ${
        has ? "border-emerald-300 bg-emerald-50/40" : drag ? "border-[#6800FF] bg-[#f0e6ff]/60 ring-2 ring-[#6800FF]/20" : "border-slate-200 bg-slate-50/40 hover:border-slate-300"
      }`}
      onDragOver={(e) => { if (readOnly) return; e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { if (readOnly) return; e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}
    >
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 shrink-0 w-6 h-6 rounded-lg flex items-center justify-center ${has ? "bg-emerald-500 text-white" : "bg-white border border-slate-200 text-slate-400"}`}>
          {busy ? <Loader2 size={12} className="animate-spin" /> : has ? <Check size={13} /> : <FileText size={12} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-slate-800 flex items-center gap-1.5 leading-tight">
            {item.label}
            {item.required && <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" title="Required" />}
          </p>
          <p className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">{item.hint}</p>
        </div>
      </div>

      {has && (
        <ul className="mt-2 space-y-1">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white border border-emerald-200 text-[11px] text-slate-700">
              <FileText size={11} className="text-emerald-600 shrink-0" />
              <span className="truncate flex-1" title={f.name}>{f.name}</span>
              {!readOnly && (
                <button type="button" onClick={() => onDelete(f.id)} className="p-0.5 text-slate-400 hover:text-rose-600 shrink-0" title="Remove file">
                  <X size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={`mt-2 w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors disabled:opacity-60 ${
            has ? "text-slate-600 bg-white border border-slate-200 hover:bg-slate-50" : "text-[#6800FF] bg-white border border-[#6800FF]/30 hover:bg-[#f0e6ff]"
          }`}
        >
          <UploadCloud size={12} /> {busy ? "Uploading…" : has ? "Add another" : "Upload or drop file"}
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={item.accept}
        multiple
        className="hidden"
        disabled={readOnly}
        onChange={(e) => { pick(e.target.files); e.target.value = ""; }}
      />
    </div>
  );
}

// ---------- Section F ----------

function SectionF({ a, set, disabled }: { a: IntakeAnswers; set: <K extends keyof IntakeAnswers>(k: K, v: IntakeAnswers[K]) => void; disabled?: boolean }) {
  return (
    <SectionCard
      title="Section F · Operator sign-off"
      subtitle="Final review before the engine starts"
    >
      <ul className="space-y-2">
        {([
          { key: "signoffAllCritical", label: "All Critical (🔴) fields are filled — not blank, not &ldquo;unknown&rdquo; without a reason" },
          { key: "signoffCustomers",   label: "At least 5 active customers are listed in B1 with industry tags" },
          { key: "signoffDeals",       label: "All 5 last-deal-closures rows in B3 are complete" },
          { key: "signoffAntiIcp",     label: "Anti-ICP is specified (at least 2 patterns)" },
          { key: "signoffDocs",        label: "Required documents are uploaded in Section E" },
        ] as const).map((it) => (
          <li key={it.key}>
            <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={Boolean(a[it.key])}
                onChange={(e) => set(it.key, e.target.checked as IntakeAnswers[typeof it.key])}
                disabled={disabled}
                className="mt-0.5 accent-[#6800FF] shrink-0"
              />
              <span className="text-[12.5px] text-slate-700" dangerouslySetInnerHTML={{ __html: it.label }} />
            </label>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-3">
        <div><p className="text-[11px] text-slate-500 mb-1">Form submitted by</p><Text id="f-n" value={a.signoffName} onChange={(v) => set("signoffName", v)} disabled={disabled} /></div>
        <div><p className="text-[11px] text-slate-500 mb-1">Date</p><Text id="f-d" value={a.signoffDate} onChange={(v) => set("signoffDate", v)} type="date" disabled={disabled} /></div>
        <div className="col-span-2"><p className="text-[11px] text-slate-500 mb-1">Pod Lead approval</p><Text id="f-p" value={a.podLeadApproval} onChange={(v) => set("podLeadApproval", v)} placeholder="Pod Lead name" disabled={disabled} /></div>
      </div>
    </SectionCard>
  );
}

// ---------- Reusable sub-components ----------

function RepeatableList({ strings, onChange, placeholder, disabled, minItems = 1, multiline }: { strings: string[]; onChange: (v: string[]) => void; placeholder: string; disabled?: boolean; minItems?: number; multiline?: boolean }) {
  function set(i: number, v: string) { const next = [...strings]; next[i] = v; onChange(next); }
  function remove(i: number) { if (strings.length <= minItems) { set(i, ""); return; } onChange(strings.filter((_, x) => x !== i)); }
  function add() { onChange([...strings, ""]); }
  return (
    <div className="space-y-2">
      {strings.map((s, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className="flex items-center justify-center w-7 h-9 shrink-0 text-[11px] font-semibold text-slate-400 tabular-nums">{i + 1}.</div>
          {multiline ? (
            <textarea
              value={s}
              onChange={(e) => set(i, e.target.value)}
              placeholder={placeholder}
              rows={2}
              disabled={disabled}
              className="flex-1 px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60 resize-y"
            />
          ) : (
            <input
              type="text"
              value={s}
              onChange={(e) => set(i, e.target.value)}
              placeholder={placeholder}
              disabled={disabled}
              className="flex-1 px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60"
            />
          )}
          <button type="button" onClick={() => remove(i)} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button type="button" onClick={add} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
        <Plus size={12} /> Add row
      </button>
    </div>
  );
}

function CompetitorList({ items, onChange, disabled, minItems = 0, websiteRequired }: { items: Competitor[]; onChange: (v: Competitor[]) => void; disabled?: boolean; minItems?: number; websiteRequired?: boolean }) {
  function update(i: number, patch: Partial<Competitor>) { const next = [...items]; next[i] = { ...next[i], ...patch }; onChange(next); }
  function remove(i: number) { if (items.length <= minItems) { update(i, { name: "", website: "" }); return; } onChange(items.filter((_, x) => x !== i)); }
  return (
    <div className="space-y-2">
      {items.map((c, i) => (
        <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
          <input type="text" value={c.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="Competitor name" disabled={disabled} className="px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60" />
          <input type="url" value={c.website} onChange={(e) => update(i, { website: e.target.value })} placeholder={websiteRequired ? "Website (required)" : "Website"} disabled={disabled} className="px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60" />
          <button type="button" onClick={() => remove(i)} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { name: "", website: "" }])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
        <Plus size={12} /> Add competitor
      </button>
    </div>
  );
}

function IndirectCompetitorList({ items, onChange, disabled, minItems = 0 }: { items: IndirectCompetitor[]; onChange: (v: IndirectCompetitor[]) => void; disabled?: boolean; minItems?: number }) {
  function update(i: number, patch: Partial<IndirectCompetitor>) { const next = [...items]; next[i] = { ...next[i], ...patch }; onChange(next); }
  function remove(i: number) { if (items.length <= minItems) { update(i, { name: "", note: "" }); return; } onChange(items.filter((_, x) => x !== i)); }
  return (
    <div className="space-y-2">
      {items.map((c, i) => (
        <div key={i} className="grid grid-cols-[1fr_2fr_auto] gap-2">
          <input type="text" value={c.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="Competitor name" disabled={disabled} className="px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60" />
          <input type="text" value={c.note} onChange={(e) => update(i, { note: e.target.value })} placeholder="How they're different / what they replace" disabled={disabled} className="px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 disabled:opacity-60" />
          <button type="button" onClick={() => remove(i)} disabled={disabled} className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { name: "", note: "" }])} disabled={disabled} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
        <Plus size={12} /> Add competitor
      </button>
    </div>
  );
}
