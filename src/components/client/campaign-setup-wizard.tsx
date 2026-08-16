"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { defaultCampaignName } from "@/lib/campaign-naming";
import { X, Loader2, Check, ArrowLeft, ArrowRight, Search, Database, Layers, Zap, AlertTriangle, Megaphone, Clock, Mail, ChevronRight, CheckCircle2, Calendar, Send, Sparkles, Monitor, Smartphone, ShieldCheck, Play, Building2, Briefcase, Trash2, Star, Users, Folder, LayoutGrid, UserSquare } from "lucide-react";
import { personaOf, segmentOf, sortShelves } from "@/lib/template-grouping";
import { sanitizeEmailHtml, normalizeComposedBodyHtml } from "@/lib/sanitize-email-html";
import { htmlToReadableText, readableTextToHtml, expandSpintax, resolveTimeTokens, templateBodyToHtml } from "@/lib/templates-helpers";
import RichBody from "@/components/rich-body-editor";

// Canonicalize to the <div> dialect the send path produces: pasted <p> paragraphs pick
// up a margin in the preview and in real email clients that the editor never shows, and
// stacked blank-line separators read as double spacing. Editor, preview and delivered
// mail all have to agree with what was typed.
const toBodyHtml = (b: string): string => normalizeComposedBodyHtml(b && !/<[a-z][\s\S]*>/i.test(b) ? readableTextToHtml(b) : (b || ""));
import dynamic from "next/dynamic";

const ClientLeadsPicker = dynamic(() => import("@/components/client/client-leads"), { ssr: false });

type EmailAccount = {
  id: number;
  from_email?: string;
  from_name?: string;
  message_per_day?: number;
  warmup_details?: { warmup_reputation?: string; status?: string };
  daily_sent_count?: number;
  min_time_btwn_emails?: number;
  type?: string;
};

export type LeadInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  website?: string;
  job_title?: string;
  linkedin_url?: string;
  custom_fields?: Record<string, string>;
};

type LocalCampaignSummary = {
  id: string;
  name: string;
  month?: string;
  year?: number;
  smartleadCampaignId?: number | null;
};

type StoredLeadRow = { id: string; extras?: Record<string, string> };

type StepKey = "leads" | "sequences" | "setup" | "review";
type LeadSource = "existing" | "previous";
type StopCondition = "REPLY" | "CLICK" | "OPEN";
type Distribution = "PATTERN" | "RANDOM";

const STEPS: { key: StepKey; label: string }[] = [
  { key: "leads", label: "Import Leads" },
  { key: "sequences", label: "Sequences" },
  { key: "setup", label: "Setup" },
  { key: "review", label: "Final Review" },
];

const WEEK = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

const COMMON_TZ = [
  "Asia/Kolkata", "UTC", "America/New_York", "America/Los_Angeles", "America/Chicago",
  "Europe/London", "Europe/Berlin", "Asia/Singapore", "Asia/Dubai", "Australia/Sydney",
];

const inputCls = "w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]";

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

function dedupe(rows: LeadInput[]): LeadInput[] {
  const seen = new Set<string>();
  const out: LeadInput[] = [];
  for (const r of rows) {
    const k = r.email.toLowerCase().trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ ...r, email: k });
  }
  return out;
}

type SeqStep = { subject: string; body: string; delayDays: number };
type ReviewLead = { email: string; first_name: string; last_name: string; company_name: string };
type SetupState = { sender: boolean; schedule: boolean; settings: boolean };
type DraftShape = { step?: StepKey; name?: string; done?: StepKey[]; seqSteps?: SeqStep[] | null; importedLeads?: ReviewLead[]; setupDone?: SetupState };

const MERGE_TAGS = [
  { tag: "{{first_name}}", label: "First name" },
  { tag: "{{last_name}}", label: "Last name" },
  { tag: "{{company_name}}", label: "Company" },
  { tag: "{{email}}", label: "Email" },
];

function fillMergeTags(text: string, lead: ReviewLead | null): string {
  if (!text) return "";
  const map: Record<string, string> = {
    first_name: lead?.first_name || "there",
    firstname: lead?.first_name || "there",
    "first name": lead?.first_name || "there",
    last_name: lead?.last_name || "",
    lastname: lead?.last_name || "",
    "last name": lead?.last_name || "",
    company_name: lead?.company_name || "your company",
    company: lead?.company_name || "your company",
    email: lead?.email || "",
  };
  return text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, key: string) => {
    const k = String(key).toLowerCase().trim();
    return k in map ? map[k] : `{{${key}}}`;
  });
}

function renderPreview(text: string, lead: ReviewLead | null, senderName = "Your Name"): string {
  if (!text) return "";
  let out = expandSpintax(text);                 // robustly collapse spintax { a | b | c }
  out = fillMergeTags(out, lead);                // {{first_name}} etc. from the lead
  out = resolveTimeTokens(out, new Date());      // {{sl_time_of_day}} / {{sl_day_of_week}}
  out = out.replace(/%sender[-_ ]?name%/gi, senderName);
  // NOTE: do NOT strip arbitrary %…% — that ate the text between two percent signs
  // (e.g. "26%, while … 10%"). %sender-name% is the only real %token%; it's resolved
  // above, so everything else (real percentages) is left intact.
  out = out.replace(/\{\{[^{}]+\}\}/g, "");       // drop any remaining unknown merge tags
  return out;
}

// Resolve %sender-name% in previews/tests to the campaign's actual sender account
// name (the person the email sends from), falling back to "Your Name".
function useSenderName(smartleadCampaignId: number, actorEmail: string): string {
  const [name, setName] = useState("Your Name");
  useEffect(() => {
    if (!smartleadCampaignId) return;
    let cancel = false;
    (async () => {
      try {
        const r = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        if (!r.ok) return;
        const d = await r.json();
        const accts = (Array.isArray(d.accounts) ? d.accounts : []) as Array<Record<string, unknown>>;
        // Use the first mailbox that actually has a name (not just index 0, which can
        // have a blank from_name), so the signature preview shows a real sender.
        let nm = "";
        for (const a of accts) {
          const cand = String(a.from_name || [a.first_name, a.last_name].filter(Boolean).join(" ") || "").trim();
          if (cand) { nm = cand; break; }
        }
        if (!cancel && nm) setName(nm);
      } catch { /* keep fallback */ }
    })();
    return () => { cancel = true; };
  }, [smartleadCampaignId, actorEmail]);
  return name;
}

const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function scheduleSummary(s: Record<string, unknown> | null | undefined): string {
  if (!s) return "";
  const daysArr = Array.isArray(s.days_of_the_week) ? (s.days_of_the_week as number[]) : [];
  const days = daysArr.length ? daysArr.map((d) => DAY_ABBR[d] || "").filter(Boolean).join(", ") : "";
  const from = String(s.start_hour || "");
  const to = String(s.end_hour || "");
  const window = from && to ? `${from}–${to}` : "";
  return [days, window, String(s.timezone || "")].filter(Boolean).join("  ·  ");
}

const SPAM_WORDS = ["free", "guarantee", "guaranteed", "act now", "limited time", "click here", "buy now", "cash", "cheap", "discount", "earn money", "winner", "congratulations", "risk-free", "100%", "urgent", "offer expires", "no obligation", "credit card", "$$$", "income", "investment", "no cost"];

function spamCheck(subject: string, bodyHtml: string): { score: number; issues: string[] } {
  const text = bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const issues: string[] = [];
  let penalty = 0;
  const hay = `${subject} ${text}`.toLowerCase();
  const hits = SPAM_WORDS.filter((w) => hay.includes(w));
  if (hits.length) { penalty += hits.length * 8; issues.push(`Spam-trigger words: ${hits.slice(0, 6).join(", ")}${hits.length > 6 ? "…" : ""}`); }
  const links = (bodyHtml.match(/<a\s/gi) || []).length;
  if (links > 3) { penalty += (links - 3) * 6; issues.push(`${links} links — keep it to 1–2 for cold email.`); }
  const exclaims = (subject.match(/!/g) || []).length + (text.match(/!/g) || []).length;
  if (exclaims > 2) { penalty += exclaims * 4; issues.push("Too many exclamation marks."); }
  if (subject === subject.toUpperCase() && subject.length > 6) { penalty += 15; issues.push("Subject is ALL CAPS."); }
  if (subject.length > 70) { penalty += 8; issues.push(`Subject is long (${subject.length} chars) — aim for under 60.`); }
  if (!text || text.length < 25) { penalty += 10; issues.push("Body is very short / empty."); }
  const wordCount = text ? text.split(" ").length : 0;
  if (wordCount > 220) { penalty += 8; issues.push(`Body is long (${wordCount} words) — short cold emails perform better.`); }
  if (/unsubscribe/i.test(text)) { /* good, no penalty */ }
  const score = Math.max(0, 100 - penalty);
  return { score, issues };
}

export default function CampaignSetupWizard({
  smartleadCampaignId,
  campaignName,
  clientName = "",
  localCampaignId,
  projectId,
  actorEmail,
  initialSequences,
  initialLeads,
  initialStagedLeads,
  initialStatus,
  onClose,
  onDone,
}: {
  smartleadCampaignId: number;
  campaignName: string;
  /** Only used to name an unnamed campaign; the server enforces the real name. */
  clientName?: string;
  localCampaignId?: string;
  projectId: string;
  actorEmail: string;
  initialSequences?: SeqStep[];
  initialLeads?: ReviewLead[];
  initialStagedLeads?: LeadInput[];
  initialStatus?: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const isRunning = ["active", "paused", "start", "started", "running", "completed"].includes(String(initialStatus || "").toLowerCase());
  const isEdit = !!((initialSequences && initialSequences.length) || (initialLeads && initialLeads.length));
  const draftKey = isEdit ? `campaign-draft:v1:edit:${smartleadCampaignId}` : `campaign-draft:v1:new:${projectId}`;
  const draft = useMemo<DraftShape | null>(() => {
    // Drafts are ONLY for new-campaign creation. When editing an existing campaign we
    // must always reflect the LIVE Smartlead state — never a stale localStorage draft
    // (which is what made a just-saved edit reappear as the old template on reopen).
    if (typeof window === "undefined" || isEdit) return null;
    try { const raw = window.localStorage.getItem(draftKey); return raw ? (JSON.parse(raw) as DraftShape) : null; } catch { return null; }
  }, [draftKey, isEdit]);
  const [step, setStep] = useState<StepKey>(() => draft?.step || "leads");
  const [name, setName] = useState(() => draft?.name ?? (campaignName || defaultCampaignName(clientName)));
  const [done, setDone] = useState<Set<StepKey>>(() => draft?.done ? new Set(draft.done) : (isEdit ? new Set(STEPS.map((s) => s.key)) : new Set()));
  // For edit mode, always seed from the fresh LIVE Smartlead sequence — never a stale
  // localStorage draft (which could hold an old, fewer-step version).
  const [seqSteps, setSeqSteps] = useState<SeqStep[] | null>(() => {
    if (isEdit && initialSequences && initialSequences.length) return initialSequences;
    return draft?.seqSteps !== undefined ? draft.seqSteps : (initialSequences && initialSequences.length ? initialSequences : null);
  });
  const [importedLeads, setImportedLeads] = useState<ReviewLead[]>(() => draft?.importedLeads ?? (initialLeads || []));
  const [setupDone, setSetupDone] = useState<SetupState>(() => draft?.setupDone ?? (isEdit ? { sender: true, schedule: true, settings: true } : { sender: false, schedule: false, settings: false }));
  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const [dirty, setDirty] = useState(false);
  const markDirty = useCallback(() => setDirty(true), []);

  const [draftRestored, setDraftRestored] = useState(!!draft && (!!(draft.seqSteps && draft.seqSteps.some((s) => s.subject || s.body)) || (draft.importedLeads?.length || 0) > 0));
  const clearDraft = useCallback(() => { try { if (typeof window !== "undefined") window.localStorage.removeItem(draftKey); } catch {} }, [draftKey]);
  const discardDraft = useCallback(() => {
    clearDraft();
    setDraftRestored(false);
    setStep("leads");
    setName(campaignName || defaultCampaignName(clientName));
    setDone(isEdit ? new Set(STEPS.map((s) => s.key)) : new Set());
    setSeqSteps(initialSequences && initialSequences.length ? initialSequences : null);
    setImportedLeads(initialLeads || []);
    setSetupDone(isEdit ? { sender: true, schedule: true, settings: true } : { sender: false, schedule: false, settings: false });
  }, [clearDraft, campaignName, isEdit, initialSequences, initialLeads]);
  useEffect(() => {
    // Never persist a draft while editing an existing campaign (see the draft memo).
    if (typeof window === "undefined" || isEdit) return;
    try {
      const payload: DraftShape = { step, name, done: Array.from(done), seqSteps, importedLeads, setupDone };
      const s = JSON.stringify(payload);
      window.localStorage.setItem(draftKey, s.length < 2_000_000 ? s : JSON.stringify({ ...payload, importedLeads: importedLeads.slice(0, 500) }));
    } catch {}
  }, [draftKey, step, name, done, seqSteps, importedLeads, setupDone, isEdit]);

  const markDone = useCallback((k: StepKey) => setDone((p) => new Set(p).add(k)), []);
  const goNext = useCallback(() => {
    markDone(step);
    const next = STEPS[Math.min(STEPS.length - 1, stepIndex + 1)];
    setStep(next.key);
  }, [step, stepIndex, markDone]);
  const goBack = useCallback(() => {
    const prev = STEPS[Math.max(0, stepIndex - 1)];
    setStep(prev.key);
  }, [stepIndex]);

  const addImported = useCallback((rows: ReviewLead[]) => {
    setImportedLeads((prev) => {
      const seen = new Set(prev.map((l) => l.email));
      const merged = [...prev];
      for (const r of rows) { if (r.email && !seen.has(r.email)) { seen.add(r.email); merged.push(r); } }
      return merged;
    });
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-[#F8F9FA] flex flex-col">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center gap-4">
        <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" title="Back to campaigns"><ArrowLeft size={18} /></button>
        <div className="h-9 w-9 rounded-xl bg-[#6800FF] flex items-center justify-center flex-shrink-0"><Megaphone size={16} className="text-white" /></div>
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); markDirty(); }}
          onBlur={() => {
            // Persist the name so it survives reload / Start (it was only kept in
            // local state before, so it reverted to "Untitled").
            const nm = name.trim();
            if (localCampaignId && nm) {
              // Read the stored name back: the server prefixes it with the client, and the
              // field should show what was actually saved rather than what was typed.
              void fetch(`/api/client-campaigns/${encodeURIComponent(localCampaignId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: nm }),
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => { const saved = d?.campaign?.name; if (saved && saved !== nm) setName(saved); })
                .catch(() => undefined);
            }
          }}
          className="w-[300px] max-w-[36vw] px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]"
          placeholder={defaultCampaignName(clientName)}
        />
        <div className="flex-1 flex items-center justify-center">
          <Stepper step={step} done={done} onJump={(k) => setStep(k)} />
        </div>
        <div className="w-[300px] max-w-[36vw] flex items-center justify-end">
          {draftRestored && (
            <span className="inline-flex items-center gap-2 text-[11.5px] text-slate-500">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 text-amber-700 font-semibold"><Clock size={11} /> Draft restored</span>
              <button onClick={discardDraft} className="text-slate-400 hover:text-rose-500 font-semibold">Discard</button>
            </span>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        {step === "leads" && (
          <ImportLeadsStep smartleadCampaignId={smartleadCampaignId} projectId={projectId} actorEmail={actorEmail} importedLeads={importedLeads} initialStagedLeads={initialStagedLeads} onImported={addImported} onNext={goNext} />
        )}
        {step === "sequences" && (
          <SequencesStep smartleadCampaignId={smartleadCampaignId} projectId={projectId} actorEmail={actorEmail} value={seqSteps} importedLeads={importedLeads} onChange={setSeqSteps} onDirty={markDirty} onBack={goBack} onNext={goNext} />
        )}
        {step === "setup" && (
          <SetupStep smartleadCampaignId={smartleadCampaignId} localCampaignId={localCampaignId} name={name} setName={setName} clientName={clientName} actorEmail={actorEmail} setupDone={setupDone} setSetupDone={setSetupDone} onDirty={markDirty} onBack={goBack} onNext={goNext} />
        )}
        {step === "review" && (
          <FinalReviewStep smartleadCampaignId={smartleadCampaignId} localCampaignId={localCampaignId} actorEmail={actorEmail} name={name} seqSteps={seqSteps || []} importedLeads={importedLeads} isRunning={isRunning} dirty={dirty} onBack={goBack} onDone={() => { clearDraft(); onDone?.(); onClose(); }} />
        )}
      </div>
    </div>
  );
}

function Stepper({ step, done, onJump }: { step: StepKey; done: Set<StepKey>; onJump: (k: StepKey) => void }) {
  const activeIdx = STEPS.findIndex((s) => s.key === step);
  return (
    <div className="flex items-center">
      {STEPS.map((s, i) => {
        const isActive = s.key === step;
        const isDone = done.has(s.key) && !isActive;
        const reachable = isDone || i <= activeIdx;
        return (
          <div key={s.key} className="flex items-center">
            <button
              onClick={() => reachable && onJump(s.key)}
              className={`inline-flex items-center gap-2 ${reachable ? "cursor-pointer" : "cursor-default"}`}
            >
              <span className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                isDone ? "bg-[#6800FF] text-white" : isActive ? "border-2 border-[#6800FF] text-[#6800FF]" : "border-2 border-slate-300 text-slate-400"
              }`}>
                {isDone ? <Check size={11} /> : i + 1}
              </span>
              <span className={`text-[13px] font-semibold ${isActive ? "text-[#6800FF]" : isDone ? "text-slate-700" : "text-slate-400"}`}>{s.label}</span>
            </button>
            {i < STEPS.length - 1 && <span className="w-10 h-px bg-slate-200 mx-3" />}
          </div>
        );
      })}
    </div>
  );
}

function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex items-center justify-end gap-3">
      {children}
    </div>
  );
}

function PrimaryBtn({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold rounded-xl">
      {children}
    </button>
  );
}

function GhostBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-xl">
      {children}
    </button>
  );
}

// Full-screen picker so the lead table gets the whole viewport — picking 200 leads in a
// 360px-tall inline box was the main complaint about this step.
function PickerOverlay({ title, subtitle, count, adding, onCancel, onAdd, children }: {
  title: string; subtitle: string; count: number; adding?: boolean;
  onCancel: () => void; onAdd: () => void; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[80] bg-white flex flex-col">
      <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-[16px] font-bold text-slate-900 truncate">{title}</h2>
          <p className="text-[12px] text-slate-500 mt-0.5 truncate">{subtitle}</p>
        </div>
        <button onClick={onCancel} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={18} /></button>
      </header>
      <div className="flex-1 min-h-0 overflow-hidden">{children}</div>
      <footer className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
        <span className="text-[13px] text-slate-600">
          <span className="font-bold text-slate-900 tabular-nums">{count.toLocaleString()}</span> selected
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button onClick={onAdd} disabled={count === 0 || adding} className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            {adding ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Add {count > 0 ? count.toLocaleString() : ""} lead{count === 1 ? "" : "s"}
          </button>
        </div>
      </footer>
    </div>
  );
}

type WLItem = { id: string; name: string; count: number };
type WLContactRow = { name: string; firstName: string; lastName: string; title: string; email: string; linkedin: string; accountDomain: string; company: string };

// Watchlist route: pick a shortlist on the left, tick its contacts on the right.
function WatchlistPicker({ projectId, actorEmail, alreadyStaged, onCancel, onAdd }: {
  projectId: string; actorEmail: string; alreadyStaged: Set<string>;
  onCancel: () => void; onAdd: (leads: LeadInput[]) => void;
}) {
  const [lists, setLists] = useState<WLItem[] | null>(null);
  const [activeId, setActiveId] = useState("");
  const [contacts, setContacts] = useState<WLContactRow[] | null>(null);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/watchlists?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        const rows: WLItem[] = (j.watchlists || []).map((w: { _id?: string; id?: string; name?: string; count?: number }) => ({ id: String(w._id || w.id || ""), name: w.name || "Untitled", count: Number(w.count) || 0 }));
        setLists(rows);
        if (rows[0]) setActiveId(rows[0].id);
      } catch { setLists([]); }
    })();
  }, [projectId, actorEmail]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setLoadingContacts(true); setContacts(null);
    (async () => {
      try {
        const r = await fetch(`/api/watchlists/${activeId}/leads?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        if (!cancelled) setContacts(Array.isArray(j.contacts) ? j.contacts : []);
      } catch { if (!cancelled) setContacts([]); } finally { if (!cancelled) setLoadingContacts(false); }
    })();
    return () => { cancelled = true; };
  }, [activeId, actorEmail]);

  const withEmail = useMemo(() => (contacts || []).filter((c) => c.email), [contacts]);
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return withEmail;
    return withEmail.filter((c) => `${c.name} ${c.email} ${c.company} ${c.title}`.toLowerCase().includes(ql));
  }, [withEmail, q]);
  const allShown = rows.length > 0 && rows.every((c) => picked.has(c.email));

  const commit = () => {
    const byEmail = new Map(withEmail.map((c) => [c.email, c]));
    const leads: LeadInput[] = Array.from(picked).map((em) => {
      const c = byEmail.get(em);
      return {
        email: em,
        first_name: c?.firstName || "",
        last_name: c?.lastName || "",
        company_name: c?.company || "",
        website: c?.accountDomain || "",
        job_title: c?.title || "",
        linkedin_url: c?.linkedin || "",
      };
    });
    onAdd(leads);
  };

  return (
    <PickerOverlay
      title="Select leads from a watchlist"
      subtitle="Pick a shortlist, then choose the contacts to add to this campaign"
      count={picked.size}
      onCancel={onCancel}
      onAdd={commit}
    >
      <div className="h-full grid grid-cols-[280px_1fr]">
        <div className="border-r border-slate-200 overflow-y-auto p-3 space-y-1.5 bg-slate-50/40">
          {lists === null ? (
            <p className="text-[12.5px] text-slate-400 p-3">Loading watchlists…</p>
          ) : lists.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 p-3">No watchlists yet. Create one in the Watchlist tab.</p>
          ) : lists.map((w) => (
            <button
              key={w.id}
              onClick={() => { setActiveId(w.id); setQ(""); }}
              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${activeId === w.id ? "border-[#6800FF] bg-violet-50/60" : "border-slate-200 bg-white hover:bg-slate-50"}`}
            >
              <div className="flex items-center gap-2">
                <Star size={14} className="text-amber-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-800 truncate flex-1">{w.name}</span>
                <span className="text-[10.5px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full">{w.count}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-col min-h-0">
          <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts…" className="w-full pl-8 pr-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
            </div>
            <button
              onClick={() => setPicked((prev) => { const n = new Set(prev); if (allShown) for (const c of rows) n.delete(c.email); else for (const c of rows) n.add(c.email); return n; })}
              disabled={rows.length === 0}
              className="text-[12px] font-semibold text-[#6800FF] hover:underline disabled:text-slate-300"
            >
              {allShown ? "Clear all" : `Select all ${rows.length.toLocaleString()}`}
            </button>
          </div>
          <div className="flex-1 overflow-auto">
            {loadingContacts ? (
              <p className="text-[12.5px] text-slate-400 p-6 text-center">Loading contacts…</p>
            ) : rows.length === 0 ? (
              <p className="text-[12.5px] text-slate-400 p-6 text-center">{contacts === null ? "Pick a watchlist to see its contacts." : "No contacts with an email address in this watchlist."}</p>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 z-10"><tr>
                  <th className="w-10 px-3 py-2.5" />
                  <th className="text-left px-4 py-2.5">Name</th>
                  <th className="text-left px-4 py-2.5">Title</th>
                  <th className="text-left px-4 py-2.5">Company</th>
                  <th className="text-left px-4 py-2.5">Email</th>
                </tr></thead>
                <tbody>
                  {rows.map((c) => {
                    const on = picked.has(c.email);
                    const already = alreadyStaged.has(c.email);
                    return (
                      <tr key={c.email} onClick={() => setPicked((prev) => { const n = new Set(prev); if (n.has(c.email)) n.delete(c.email); else n.add(c.email); return n; })} className={`border-t border-slate-50 cursor-pointer ${on ? "bg-violet-50/50" : "hover:bg-slate-50"}`}>
                        <td className="w-10 px-3 py-2 text-center"><input type="checkbox" readOnly checked={on} className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]" /></td>
                        <td className="px-4 py-2 font-semibold text-slate-800">
                          {c.name || "—"}
                          {already && <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">already added</span>}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{c.title || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{c.company || "—"}</td>
                        <td className="px-4 py-2 text-[#6800FF]">{c.email}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </PickerOverlay>
  );
}

function SourceCard({ icon, title, desc, cta, onClick }: { icon: React.ReactNode; title: string; desc: string; cta: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="group text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-[#6800FF] hover:shadow-sm transition-all">
      <span className="w-10 h-10 rounded-xl bg-violet-50 text-[#6800FF] inline-flex items-center justify-center">{icon}</span>
      <h3 className="text-[14.5px] font-bold text-slate-900 mt-3">{title}</h3>
      <p className="text-[12px] text-slate-500 mt-1 leading-relaxed">{desc}</p>
      <span className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#6800FF]">{cta} <ChevronRight size={14} className="group-hover:translate-x-0.5 transition-transform" /></span>
    </button>
  );
}

function ImportLeadsStep({ smartleadCampaignId, projectId, actorEmail, importedLeads, initialStagedLeads, onImported, onNext }: { smartleadCampaignId: number; projectId: string; actorEmail: string; importedLeads: ReviewLead[]; initialStagedLeads?: LeadInput[]; onImported: (rows: ReviewLead[]) => void; onNext: () => void }) {
  const [stagedLeads, setStagedLeads] = useState<LeadInput[]>(() => dedupe(initialStagedLeads || []));
  const [pushing, setPushing] = useState(false);
  const [result, setResult] = useState<string>("");
  const [source, setSource] = useState<"none" | "verified" | "watchlist">("none");
  const [pendingVerified, setPendingVerified] = useState<LeadInput[]>([]);
  const [q, setQ] = useState("");
  // Which picker each staged lead came from, so re-opening a picker and unticking a lead
  // removes it instead of the union silently re-adding it.
  const [sourceByEmail, setSourceByEmail] = useState<Record<string, "verified" | "watchlist">>({});
  const stagedCount = stagedLeads.length;

  async function pushLeads(): Promise<boolean> {
    if (stagedCount === 0) return true;
    setPushing(true);
    setResult("");
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, leads: stagedLeads }),
      });
      const text = await res.text();
      let data: { error?: string; background?: boolean; submitted?: number; result?: Record<string, number> } = {};
      try { data = JSON.parse(text); } catch { throw new Error(res.ok ? "Unexpected server response" : `Server error (${res.status})`); }
      if (!res.ok) throw new Error(data.error || "Push failed");
      if (data.background) {
        const n = data.submitted ?? stagedLeads.length;
        setResult(`Importing ${n} lead${n === 1 ? "" : "s"} — syncing to the sending platform…`);
      } else {
        const r = data.result || {};
        const added = r.upload_count ?? r.total_leads ?? data.submitted ?? 0;
        const dupes = r.already_added_to_campaign ?? r.duplicate_count ?? 0;
        setResult(`Added ${added} · ${dupes} duplicates`);
      }
      onImported(stagedLeads.map((l) => ({ email: l.email, first_name: l.first_name || "", last_name: l.last_name || "", company_name: l.company_name || "" })));
      setStagedLeads([]);
      setSourceByEmail({});
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to push leads");
      return false;
    } finally {
      setPushing(false);
    }
  }

  const stagedEmails = useMemo(() => stagedLeads.map((l) => l.email), [stagedLeads]);
  const stagedEmailSet = useMemo(() => new Set(stagedEmails), [stagedEmails]);
  const importedEmailSet = useMemo(() => new Set(importedLeads.map((l) => l.email)), [importedLeads]);

  // Commit a picker's selection: replace everything previously taken from THAT source.
  const commitFrom = useCallback((src: "verified" | "watchlist", picked: LeadInput[]) => {
    setStagedLeads((prev) => {
      const kept = prev.filter((l) => sourceByEmail[l.email] !== src);
      return dedupe([...kept, ...picked]);
    });
    setSourceByEmail((prev) => {
      const next: Record<string, "verified" | "watchlist"> = {};
      for (const [em, s] of Object.entries(prev)) if (s !== src) next[em] = s;
      for (const l of picked) next[l.email] = src;
      return next;
    });
    setSource("none");
  }, [sourceByEmail]);

  const removeStaged = (email: string) => {
    setStagedLeads((prev) => prev.filter((l) => l.email !== email));
    setSourceByEmail((prev) => { const n = { ...prev }; delete n[email]; return n; });
  };

  const shownStaged = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return stagedLeads;
    return stagedLeads.filter((l) => `${l.first_name || ""} ${l.last_name || ""} ${l.email} ${l.company_name || ""} ${l.job_title || ""}`.toLowerCase().includes(ql));
  }, [stagedLeads, q]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 w-full px-8 py-6 space-y-5 overflow-y-auto">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Import your leads</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {stagedCount > 0
              ? <><strong className="text-slate-700">{stagedCount.toLocaleString()}</strong> lead{stagedCount === 1 ? "" : "s"} ready to import{importedLeads.length > 0 ? <> · {importedLeads.length.toLocaleString()} already in this campaign</> : null}</>
              : importedLeads.length > 0
                ? <><strong className="text-slate-700">{importedLeads.length.toLocaleString()}</strong> lead{importedLeads.length === 1 ? "" : "s"} already in this campaign — add more below</>
                : "Choose where to bring leads in from."}
            {result && <span className="ml-2 text-emerald-600 font-semibold">· ✓ {result}</span>}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl">
          <SourceCard
            icon={<Database size={18} />}
            title="Verified Database"
            desc="Browse every verified lead for this client and pick the ones you want."
            cta="Choose leads"
            onClick={() => { setPendingVerified(stagedLeads.filter((l) => sourceByEmail[l.email] === "verified")); setSource("verified"); }}
          />
          <SourceCard
            icon={<Star size={18} />}
            title="Watchlist"
            desc="Start from an account shortlist and pick the decision-makers on those accounts."
            cta="Choose a watchlist"
            onClick={() => setSource("watchlist")}
          />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-bold text-slate-900">Selected leads</h3>
              <span className="text-[11px] font-bold text-white bg-[#6800FF] px-2 py-0.5 rounded-full tabular-nums">{stagedCount.toLocaleString()}</span>
            </div>
            {stagedCount > 0 && (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search selected…" className="w-56 pl-8 pr-3 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                </div>
                <button onClick={() => { setStagedLeads([]); setSourceByEmail({}); }} className="text-[12px] font-semibold text-slate-500 hover:text-rose-600">Clear all</button>
              </div>
            )}
          </div>
          {stagedCount === 0 ? (
            <div className="px-5 py-14 text-center">
              <span className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 inline-flex items-center justify-center"><Users size={19} /></span>
              <p className="text-[13px] font-semibold text-slate-700 mt-3">No leads selected yet</p>
              <p className="text-[12px] text-slate-400 mt-1">Pick a source above to choose who this campaign goes to.</p>
            </div>
          ) : (
            <div className="max-h-[42vh] overflow-auto">
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 z-10"><tr>
                  <th className="text-left px-5 py-2.5">Name</th>
                  <th className="text-left px-4 py-2.5">Title</th>
                  <th className="text-left px-4 py-2.5">Company</th>
                  <th className="text-left px-4 py-2.5">Email</th>
                  <th className="text-left px-4 py-2.5 w-28">Source</th>
                  <th className="w-10 px-3 py-2.5" />
                </tr></thead>
                <tbody>
                  {shownStaged.map((l) => {
                    const name = [l.first_name, l.last_name].filter(Boolean).join(" ");
                    const src = sourceByEmail[l.email];
                    return (
                      <tr key={l.email} className="border-t border-slate-50 hover:bg-slate-50/70">
                        <td className="px-5 py-2 font-semibold text-slate-800">
                          {name || "—"}
                          {importedEmailSet.has(l.email) && <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">already added</span>}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{l.job_title || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{l.company_name || "—"}</td>
                        <td className="px-4 py-2 text-[#6800FF]">{l.email}</td>
                        <td className="px-4 py-2 text-slate-400 text-[11.5px]">{src === "watchlist" ? "Watchlist" : src === "verified" ? "Verified DB" : "—"}</td>
                        <td className="px-3 py-2 text-center">
                          <button onClick={() => removeStaged(l.email)} title="Remove from this campaign" className="text-slate-300 hover:text-rose-600"><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    );
                  })}
                  {shownStaged.length === 0 && (
                    <tr><td colSpan={6} className="px-5 py-8 text-center text-[12.5px] text-slate-400">No selected leads match your search.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {importedLeads.length > 0 && (
          <details className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <summary className="cursor-pointer px-5 py-3 text-[13px] font-semibold text-slate-700 flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600" />
              {importedLeads.length.toLocaleString()} lead{importedLeads.length === 1 ? "" : "s"} already in this campaign
            </summary>
            <div className="max-h-[240px] overflow-auto border-t border-slate-100">
              <table className="w-full text-[12.5px]">
                <tbody>
                  {importedLeads.slice(0, 500).map((l, i) => (
                    <tr key={l.email + i} className="border-b border-slate-50 last:border-0">
                      <td className="px-5 py-2 font-medium text-slate-800">{[l.first_name, l.last_name].filter(Boolean).join(" ") || "—"}</td>
                      <td className="px-4 py-2 text-slate-500">{l.company_name || "—"}</td>
                      <td className="px-4 py-2 text-slate-500">{l.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {importedLeads.length > 500 && <p className="px-5 py-2 text-[11px] text-slate-400">…and {(importedLeads.length - 500).toLocaleString()} more</p>}
            </div>
          </details>
        )}
      </div>

      {source === "verified" && (
        <PickerOverlay
          title="Select from the Verified Database"
          subtitle="Every verified lead for this client — tick the ones this campaign should reach"
          count={pendingVerified.length}
          onCancel={() => setSource("none")}
          onAdd={() => commitFrom("verified", pendingVerified)}
        >
          <ClientLeadsPicker
            projectId={projectId}
            clientName=""
            actorEmail={actorEmail}
            verifiedOnly
            hideStats
            isAdmin
            pickMode={{ onStage: setPendingVerified, selectedEmails: stagedEmails, label: "Add to campaign", fill: true }}
          />
        </PickerOverlay>
      )}

      {source === "watchlist" && (
        <WatchlistPicker
          projectId={projectId}
          actorEmail={actorEmail}
          alreadyStaged={stagedEmailSet}
          onCancel={() => setSource("none")}
          onAdd={(leads) => commitFrom("watchlist", leads)}
        />
      )}

      <BottomBar>
        <PrimaryBtn onClick={async () => { const ok = await pushLeads(); if (ok) onNext(); }} disabled={pushing}>
          {pushing ? <Loader2 size={14} className="animate-spin" /> : null}
          {pushing ? "Importing…" : stagedCount > 0 ? `Import ${stagedCount.toLocaleString()} & Next` : "Save & Next"} {!pushing && <ChevronRight size={15} />}
        </PrimaryBtn>
      </BottomBar>
    </div>
  );
}

type TemplateRow = {
  id: string; name: string; subject: string; body: string;
  status?: string; temperature?: string; updatedAt?: string;
  tags?: string[]; persona?: string; segment?: string;
  stats?: { sent?: number; replies?: number; positive?: number; positiveRate?: number };
  linkedCampaigns?: Array<{ id: number; name: string; status?: string }>;
};

type TemplateFolder = { id: string; name: string; color?: string; templateIds: string[] };
type TplGroupBy = "persona" | "segment" | "campaign" | "folder";

// Auto-imported templates carry vendor-named titles ("Smartlead Step 3"). The client
// must never see the vendor name, so scrub it for DISPLAY — what gets applied to the
// campaign is untouched.
function scrubVendorName(s: string): string {
  return (s || "").replace(/smart\s*lead/gi, "Campaign").replace(/\s{2,}/g, " ").trim();
}

const TEMP_PILL: Record<string, string> = {
  hot: "bg-rose-50 text-rose-700 border-rose-200",
  mild: "bg-amber-50 text-amber-700 border-amber-200",
  cold: "bg-sky-50 text-sky-700 border-sky-200",
  unknown: "bg-slate-100 text-slate-500 border-slate-200",
};

function relativeDay(iso?: string): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((Date.now() - t) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// A searchable, previewable template browser. The old picker was a 320px dropdown of
// names — unusable for a client with 100+ templates, many of which share a name and
// differ only in subject or body.
function TemplateRail({ groupBy, setGroupBy, shelves, activeShelf, setActiveShelf, overviewCount, folders, folderFilter, setFolderFilter, unfiledCount, totalCount }: {
  groupBy: TplGroupBy;
  setGroupBy: (g: TplGroupBy) => void;
  shelves: Array<[string, TemplateRow[]]>;
  activeShelf: string | null;
  setActiveShelf: (s: string | null) => void;
  overviewCount: number;
  folders: TemplateFolder[];
  folderFilter: string;
  setFolderFilter: (f: string) => void;
  unfiledCount: number;
  totalCount: number;
}) {
  const icon = groupBy === "folder" ? <Folder size={14} /> : groupBy === "campaign" ? <Megaphone size={14} /> : <UserSquare size={14} />;
  return (
    <aside className="w-[236px] shrink-0 border-r border-slate-200 bg-slate-50/60 overflow-y-auto p-3 space-y-3">
      <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
        <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Group by</p>
        <div className="grid grid-cols-2 gap-1">
          {(["persona", "segment", "campaign", "folder"] as const).map((g) => (
            <button
              key={g}
              onClick={() => { setGroupBy(g); setActiveShelf(null); }}
              className={`px-2 py-1.5 text-[12px] font-semibold rounded-lg capitalize transition-colors ${groupBy === g ? "bg-[#6800FF] text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-100"}`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
        <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Categories</p>
        <nav className="space-y-0.5">
          <TplRailItem active={!activeShelf} icon={<LayoutGrid size={14} />} label="Overview" count={overviewCount} onClick={() => setActiveShelf(null)} />
          {shelves.map(([label, items]) => (
            <TplRailItem key={label} active={activeShelf === label} icon={icon} label={label} count={items.length} onClick={() => setActiveShelf(label)} />
          ))}
        </nav>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
        <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
          <Folder size={12} /> My folders
        </p>
        <nav className="space-y-0.5">
          <TplRailItem active={folderFilter === "all"} icon={<Folder size={14} />} label="All templates" count={totalCount} onClick={() => setFolderFilter("all")} />
          {folders.map((f) => (
            <TplRailItem key={f.id} active={folderFilter === f.id} icon={<Folder size={14} />} label={f.name} count={f.templateIds.length} onClick={() => setFolderFilter(f.id)} />
          ))}
          <TplRailItem active={folderFilter === "unfiled"} icon={<Folder size={14} />} label="Unfiled" count={unfiledCount} onClick={() => setFolderFilter("unfiled")} muted />
        </nav>
      </div>
    </aside>
  );
}

function TplRailItem({ active, icon, label, count, onClick, muted }: {
  active: boolean; icon: React.ReactNode; label: string; count: number; onClick: () => void; muted?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
        active ? "bg-[#F0E6FF] text-[#6800FF]" : muted ? "text-slate-400 hover:bg-slate-50" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className={active ? "text-[#6800FF]" : "text-slate-400"}>{icon}</span>
      <span className={`flex-1 min-w-0 truncate text-[12.5px] ${active ? "font-bold" : "font-medium"}`}>{label}</span>
      <span className={`text-[11.5px] tabular-nums ${active ? "text-[#6800FF]" : "text-slate-400"}`}>{count}</span>
    </button>
  );
}

function TemplatePickerModal({ templates, folders, loading, onPick, onClose }: {
  templates: TemplateRow[]; folders: TemplateFolder[]; loading: boolean; onPick: (t: TemplateRow) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [temp, setTemp] = useState<"all" | "hot" | "mild" | "cold">("all");
  const [sort, setSort] = useState<"recent" | "sent" | "name">("recent");
  const [activeId, setActiveId] = useState("");
  const [groupBy, setGroupBy] = useState<TplGroupBy>("persona");
  const [activeShelf, setActiveShelf] = useState<string | null>(null);
  const [folderFilter, setFolderFilter] = useState<string>("all");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // templateId → folders containing it, for the folder grouping and filter.
  const folderOf = useMemo(() => {
    const m = new Map<string, TemplateFolder[]>();
    for (const f of folders) for (const tid of f.templateIds) {
      const list = m.get(tid) || [];
      list.push(f);
      m.set(tid, list);
    }
    return m;
  }, [folders]);

  const searched = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let out = templates.filter((t) => {
      if (temp !== "all" && (t.temperature || "unknown") !== temp) return false;
      if (folderFilter === "unfiled" && (folderOf.get(t.id)?.length ?? 0) > 0) return false;
      if (folderFilter !== "all" && folderFilter !== "unfiled" && !(folderOf.get(t.id) || []).some((f) => f.id === folderFilter)) return false;
      if (!ql) return true;
      return `${scrubVendorName(t.name)} ${t.subject} ${htmlToReadableText(t.body || "").slice(0, 400)}`.toLowerCase().includes(ql);
    });
    out = [...out].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "sent") return (b.stats?.sent || 0) - (a.stats?.sent || 0);
      return Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || "");
    });
    return out;
  }, [templates, q, temp, sort, folderFilter, folderOf]);

  const shelves = useMemo(() => {
    const m = new Map<string, TemplateRow[]>();
    const add = (label: string, t: TemplateRow) => { const list = m.get(label) || []; list.push(t); m.set(label, list); };
    for (const t of searched) {
      if (groupBy === "folder") {
        const fs = folderOf.get(t.id);
        if (!fs || fs.length === 0) add("Unfiled", t);
        else for (const f of fs) add(f.name, t);
      } else if (groupBy === "campaign") {
        if (!t.linkedCampaigns || t.linkedCampaigns.length === 0) add("Not linked to a campaign", t);
        else for (const c of t.linkedCampaigns) add(c.name || `Campaign ${c.id}`, t);
      } else if (groupBy === "segment") {
        add(segmentOf(t), t);
      } else {
        add(personaOf(t), t);
      }
    }
    return sortShelves([...m.entries()]);
  }, [searched, groupBy, folderOf]);

  const rows = useMemo(() => {
    if (!activeShelf) return searched;
    return shelves.find(([l]) => l === activeShelf)?.[1] ?? [];
  }, [searched, shelves, activeShelf]);

  const unfiledCount = useMemo(() => templates.filter((t) => (folderOf.get(t.id)?.length ?? 0) === 0).length, [templates, folderOf]);
  const active = useMemo(() => rows.find((t) => t.id === activeId) || rows[0] || null, [rows, activeId]);
  const isFiltering = !!q.trim() || temp !== "all" || folderFilter !== "all" || !!activeShelf;

  return (
    <div className="fixed inset-0 z-[80] bg-white flex flex-col">
      <header className="px-5 py-3 border-b border-slate-200 flex items-center gap-3 shrink-0">
        <span className="w-9 h-9 rounded-xl bg-[#F0E6FF] text-[#6800FF] flex items-center justify-center shrink-0"><Layers size={17} /></span>
        <div className="min-w-0">
          <h2 className="text-[15.5px] font-bold text-slate-900 leading-tight">Choose a template</h2>
          <p className="text-[11.5px] text-slate-500">Browse the library, preview the email, then apply it to this step.</p>
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-md ml-4">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, subject or body…"
            className="w-full pl-8 pr-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:bg-white"
          />
        </div>
        <div className="inline-flex items-center rounded-lg border border-slate-200 p-0.5 shrink-0">
          {(["all", "hot", "mild", "cold"] as const).map((k) => (
            <button key={k} onClick={() => setTemp(k)} className={`px-2.5 py-1 text-[12px] font-semibold rounded-md capitalize transition-colors ${temp === k ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-slate-50"}`}>{k}</button>
          ))}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as "recent" | "sent" | "name")} className="shrink-0 px-2.5 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]">
          <option value="recent">Recently updated</option>
          <option value="sent">Most sent</option>
          <option value="name">Name (A–Z)</option>
        </select>
        {isFiltering && (
          <button
            onClick={() => { setQ(""); setTemp("all"); setFolderFilter("all"); setActiveShelf(null); }}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 text-[12px] font-semibold text-slate-500 hover:text-[#6800FF] hover:bg-[#F0E6FF] rounded-lg"
          >
            Clear <X size={12} />
          </button>
        )}
        <button onClick={onClose} title="Close (Esc)" className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
      </header>

      <div className="flex-1 flex min-h-0">
        <TemplateRail
          groupBy={groupBy}
          setGroupBy={setGroupBy}
          shelves={shelves}
          activeShelf={activeShelf}
          setActiveShelf={setActiveShelf}
          overviewCount={searched.length}
          folders={folders}
          folderFilter={folderFilter}
          setFolderFilter={setFolderFilter}
          unfiledCount={unfiledCount}
          totalCount={templates.length}
        />

        <div className="w-[360px] shrink-0 border-r border-slate-200 overflow-y-auto bg-white">
          {loading ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-16 rounded-xl" /><div className="skln h-16 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : rows.length === 0 ? (
            <p className="p-5 text-[12.5px] text-slate-400">{templates.length === 0 ? "No templates yet. Create them in the Templates tab." : "No templates match these filters."}</p>
          ) : (
            <div className="p-2.5 space-y-1.5">
              {rows.map((t) => {
                const on = active?.id === t.id;
                const sent = t.stats?.sent || 0;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveId(t.id)}
                    onDoubleClick={() => onPick(t)}
                    className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${on ? "border-[#6800FF] bg-[#F0E6FF]/40 shadow-sm" : "border-slate-200 bg-white hover:bg-slate-50"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13px] font-bold text-slate-900 line-clamp-1 flex-1">{scrubVendorName(t.name)}</span>
                      {t.temperature && <span className={`shrink-0 text-[9.5px] font-bold uppercase tracking-wider border rounded px-1.5 py-0.5 ${TEMP_PILL[t.temperature] || TEMP_PILL.unknown}`}>{t.temperature}</span>}
                    </div>
                    <p className="text-[11.5px] text-slate-500 line-clamp-1 mt-0.5">{scrubVendorName(t.subject) || "(no subject)"}</p>
                    <div className="flex items-center gap-2 mt-1.5 text-[10.5px] text-slate-400">
                      {sent > 0 ? <span className="tabular-nums">{sent.toLocaleString()} sent · {(t.stats?.replies || 0).toLocaleString()} replies</span> : <span>Not sent yet</span>}
                      {t.updatedAt && <><span>·</span><span>{relativeDay(t.updatedAt)}</span></>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-slate-50/40">
          {!active ? (
            <div className="flex-1 grid place-items-center text-[13px] text-slate-400">Select a template to preview it.</div>
          ) : (
            <>
              <div className="px-6 py-4 border-b border-slate-200 bg-white">
                <h3 className="text-[15px] font-bold text-slate-900">{scrubVendorName(active.name)}</h3>
                <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[11.5px] text-slate-500">
                  {(active.stats?.sent || 0) > 0 && <span className="tabular-nums">{(active.stats?.sent || 0).toLocaleString()} sent · {(active.stats?.replies || 0).toLocaleString()} replies · {(active.stats?.positive || 0).toLocaleString()} positive</span>}
                  {active.linkedCampaigns && active.linkedCampaigns.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-slate-400">· used in {active.linkedCampaigns.length} campaign{active.linkedCampaigns.length === 1 ? "" : "s"}</span>
                  )}
                </div>
              </div>
              <div className="flex-1 overflow-auto px-6 py-5">
                <div className="max-w-3xl mx-auto rounded-xl border border-slate-200 overflow-hidden bg-white shadow-sm">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 text-[12.5px]">
                    <span className="text-slate-400">Subject:&nbsp;</span>
                    <span className="font-semibold text-slate-900" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(scrubVendorName(active.subject) || "(no subject)", "chips") }} />
                  </div>
                  <div className="px-5 py-5 text-[13px] leading-relaxed text-slate-800 bg-white" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(active.body || "", "chips") || "<p class='text-slate-400'>This template has no body.</p>" }} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <footer className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <span className="text-[12.5px] text-slate-500">
          {rows.length.toLocaleString()} of {templates.length.toLocaleString()} template{templates.length === 1 ? "" : "s"}
          {activeShelf && <span className="text-slate-400"> · {activeShelf}</span>}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onClose} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button onClick={() => active && onPick(active)} disabled={!active} className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            <Check size={14} /> Use this template
          </button>
        </div>
      </footer>
    </div>
  );
}

function SequencesStep({ smartleadCampaignId, projectId, actorEmail, value, importedLeads, onChange, onDirty, onBack, onNext }: { smartleadCampaignId: number; projectId: string; actorEmail: string; value: SeqStep[] | null; importedLeads: ReviewLead[]; onChange: (s: SeqStep[]) => void; onDirty?: () => void; onBack: () => void; onNext: () => void }) {
  const [steps, setSteps] = useState<SeqStep[]>(value && value.length ? value.map((s) => ({ ...s, body: toBodyHtml(s.body) })) : [{ subject: "", body: "", delayDays: 0 }]);
  const [active, setActive] = useState(0);
  const [saving, setSaving] = useState(false);
  const [bodySync, setBodySync] = useState(0);
  const [preview, setPreview] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [tplLoading, setTplLoading] = useState(false);
  const [tplLoaded, setTplLoaded] = useState(false);
  const [tplFolders, setTplFolders] = useState<TemplateFolder[]>([]);

  // Personal folders power the "My folders" rail; a failure here just means the
  // rail shows no folders — it must never block the picker from opening.
  async function loadFolders() {
    try {
      const res = await fetch(`/api/templates/folders?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok && Array.isArray(json.folders)) {
        setTplFolders(json.folders.map((f: { id?: string; name?: string; color?: string; templateIds?: string[] }) => ({
          id: String(f.id || ""),
          name: f.name || "Untitled folder",
          color: f.color || "",
          templateIds: Array.isArray(f.templateIds) ? f.templateIds.map(String) : [],
        })));
      }
    } catch { /* rail degrades to no folders */ }
  }

  useEffect(() => { onChange(steps); }, [steps, onChange]);

  async function loadTemplates() {
    if (tplLoaded) return;
    void loadFolders();
    setTplLoading(true);
    try {
      const res = await fetch(`/api/templates?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`);
      const data = await res.json();
      const list = Array.isArray(data.templates) ? data.templates : [];
      setTemplates(list.map((t: Partial<TemplateRow> & { id?: string }) => ({
        id: String(t.id || ""),
        name: t.name || "Untitled",
        subject: t.subject || "",
        body: t.body || "",
        status: t.status || "",
        temperature: t.temperature || "",
        updatedAt: t.updatedAt || "",
        tags: Array.isArray(t.tags) ? t.tags : [],
        persona: t.persona || "",
        segment: t.segment || "",
        stats: t.stats || {},
        linkedCampaigns: t.linkedCampaigns || [],
      })));
      setTplLoaded(true);
    } catch { /* ignore */ } finally { setTplLoading(false); }
  }

  function applyTemplate(t: TemplateRow) {
    // Templates are stored as HTML; the body keeps its formatting in the rich
    // editor, the subject is a plain input so we flatten it to readable text.
    update(active, { subject: htmlToReadableText(t.subject), body: toBodyHtml(t.body) });
    setBodySync((v) => v + 1);
    setTplOpen(false);
  }

  function update(i: number, patch: Partial<SeqStep>) {
    onDirty?.();
    setSteps((prev) => prev.map((s, idx) => idx === i ? { ...s, ...patch } : s));
  }
  function addStep() {
    onDirty?.();
    setSteps((prev) => [...prev, { subject: "", body: "", delayDays: 2 }]);
    setActive(steps.length);
  }
  function removeStep(i: number) {
    if (steps.length === 1) return;
    onDirty?.();
    setSteps((prev) => prev.filter((_, idx) => idx !== i));
    setActive((a) => Math.max(0, a >= i ? a - 1 : a));
  }
  function insertSubjectTag(tag: string) {
    const c = steps[active];
    if (!c) return;
    update(active, { subject: (c.subject || "") + tag });
  }

  async function save(): Promise<boolean> {
    const cleaned = steps.map((s, i) => ({ step: i + 1, delayDays: i === 0 ? 0 : Math.max(0, s.delayDays || 0), subject: s.subject.trim(), body: s.body.trim() }));
    if (cleaned.every((s) => !s.subject && !s.body)) return true;
    setSaving(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/sequences`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, steps: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save sequence");
      return false;
    } finally {
      setSaving(false);
    }
  }

  const cur = steps[active];

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 w-full px-8 py-6">
        <h1 className="text-lg font-bold text-slate-900 mb-4">Build your email sequence</h1>
        <div className="grid grid-cols-[240px_1fr] gap-5">
          <div>
            <h3 className="text-[13px] font-bold text-slate-900 mb-3">Sequence Flow</h3>
            <div className="space-y-0">
              {steps.map((s, i) => (
                <div key={i}>
                  {i > 0 && (
                    <div className="flex flex-col items-center">
                      <div className="w-px h-3 bg-slate-200" />
                      <div className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50">
                        <Clock size={13} className="text-slate-400 shrink-0" />
                        <span className="text-[11.5px] text-slate-500">Wait for</span>
                        <input
                          type="number"
                          min={0}
                          value={s.delayDays || 0}
                          onChange={(e) => update(i, { delayDays: Math.max(0, parseInt(e.target.value || "0", 10)) })}
                          className="w-12 text-center text-[12px] font-semibold text-slate-800 border border-slate-200 rounded-md px-1 py-0.5 focus:outline-none focus:border-[#6800FF]"
                        />
                        <span className="text-[11.5px] text-slate-500">day{(s.delayDays || 0) === 1 ? "" : "s"}</span>
                      </div>
                      <div className="w-px h-3 bg-slate-200" />
                    </div>
                  )}
                  <button onClick={() => setActive(i)} className={`w-full text-left px-4 py-3 rounded-xl border transition-colors ${active === i ? "border-[#6800FF] bg-violet-50 ring-1 ring-[#6800FF]/20" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-violet-100 text-[#6800FF] shrink-0"><Mail size={12} /></span>
                        <span className="text-[13px] font-bold text-slate-900 truncate">Email Step {i + 1}</span>
                      </div>
                      {steps.length > 1 && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); removeStep(i); }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); removeStep(i); } }}
                          className="text-slate-300 hover:text-red-500 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-slate-500 truncate mt-1 pl-8">{s.subject ? `Subject – ${s.subject}` : "(no subject)"}</p>
                  </button>
                </div>
              ))}
            </div>
            <button onClick={addStep} className="mt-3 w-full px-4 py-2.5 rounded-xl border border-dashed border-slate-300 text-[12.5px] font-semibold text-[#6800FF] hover:bg-violet-50 hover:border-[#6800FF]/40 transition-colors">+ Add Sequence</button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-slate-900">Email {active + 1}</h2>
              <div className="flex items-center gap-3">
                <button onClick={() => { setTplOpen(true); void loadTemplates(); }} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#6800FF] hover:text-[#5800DD]"><Layers size={13} /> Use template</button>
                <button onClick={() => setPreview(true)} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#6800FF] hover:text-[#5800DD]"><Play size={13} /> Preview</button>
                {steps.length > 1 && <button onClick={() => removeStep(active)} className="text-[12px] font-semibold text-rose-500 hover:text-rose-600">Remove step</button>}
              </div>
            </div>

            {active > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] text-slate-600">Wait</span>
                <input type="number" min={0} value={cur.delayDays} onChange={(e) => update(active, { delayDays: Math.max(0, Number(e.target.value) || 0) })} className="w-20 px-3 py-1.5 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
                <span className="text-[12.5px] text-slate-600">days after the previous email, then send.</span>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[12px] font-bold uppercase tracking-wider text-slate-500">Subject</label>
                <div className="flex items-center gap-1.5">
                  {MERGE_TAGS.map((m) => (
                    <button key={m.tag} onClick={() => insertSubjectTag(m.tag)} title={`Insert ${m.label} into subject`} className="px-2 py-0.5 text-[11px] font-semibold text-[#6800FF] bg-violet-50 hover:bg-violet-100 rounded">{m.label}</button>
                  ))}
                </div>
              </div>
              <input value={cur.subject} onChange={(e) => update(active, { subject: e.target.value })} className={inputCls} placeholder="Quick question, {{first_name}}" />
            </div>

            <div className="flex flex-col">
              <label className="block text-[12px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Body</label>
              <RichBody
                key={active}
                valueHtml={cur.body}
                syncKey={bodySync}
                onChange={(html) => update(active, { body: html })}
                placeholder="Hi {{first_name}}, — write your email and use the toolbar to format it."
                minHeightClass="min-h-[280px]"
              />
              <p className="text-[11.5px] text-slate-400 mt-1.5">Use the toolbar to format, and the <span className="font-semibold text-[#6800FF]">Variables</span> menu to insert merge tags like <code>{"{{first_name}}"}</code> — replaced per lead on send.</p>
            </div>
          </div>
        </div>
      </div>

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={14} /> Back</GhostBtn>
        <PrimaryBtn onClick={async () => { const ok = await save(); if (ok) onNext(); }} disabled={saving}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : null} {saving ? "Saving…" : "Save & Next"} {!saving && <ChevronRight size={15} />}
        </PrimaryBtn>
      </BottomBar>

      {tplOpen && (
        <TemplatePickerModal
          templates={templates}
          folders={tplFolders}
          loading={tplLoading}
          onPick={(t) => applyTemplate(t)}
          onClose={() => setTplOpen(false)}
        />
      )}

      {preview && (
        <SequencePreview
          smartleadCampaignId={smartleadCampaignId}
          actorEmail={actorEmail}
          subject={cur?.subject || ""}
          body={cur?.body || ""}
          stepLabel={`Email ${active + 1}`}
          leads={importedLeads}
          onClose={() => setPreview(false)}
        />
      )}
    </div>
  );
}

function SequencePreview({ smartleadCampaignId, actorEmail, subject, body, stepLabel, leads, onClose }: { smartleadCampaignId: number; actorEmail: string; subject: string; body: string; stepLabel: string; leads: ReviewLead[]; onClose: () => void }) {
  const [selectedEmail, setSelectedEmail] = useState<string>(leads[0]?.email || "");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [sending, setSending] = useState(false);
  const lead = useMemo(() => leads.find((l) => l.email === selectedEmail) || leads[0] || null, [leads, selectedEmail]);
  const senderName = useSenderName(smartleadCampaignId, actorEmail);
  const renderedSubject = renderPreview(subject, lead, senderName);
  // Body is edited as readable text (newlines) — render it to HTML so line breaks
  // show as separate lines in the preview instead of collapsing into one block.
  const renderedBody = sanitizeEmailHtml(renderPreview(toBodyHtml(body), lead, senderName));

  async function sendTest() {
    const to = window.prompt("Send a test of this email to which address?", actorEmail || "");
    if (!to) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) { alert("That doesn't look like a valid email address."); return; }
    setSending(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/test-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, to: to.trim(), subject: renderedSubject, body: renderedBody }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send");
      alert(`Test email sent to ${to.trim()}.`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to send test email");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <div className="fixed z-[60] top-0 right-0 h-full w-full max-w-2xl bg-white shadow-2xl flex flex-col">
        <header className="px-6 py-4 bg-[#F4F2FF] border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Sequence Preview · {stepLabel}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-white"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div>
            <label className="block text-[13px] font-bold text-slate-900 mb-1.5">Select a lead</label>
            {leads.length === 0 ? (
              <p className="text-[12.5px] text-slate-500">No leads imported yet — import leads in step 1 to preview with real values. Showing sample fallbacks.</p>
            ) : (
              <select value={selectedEmail} onChange={(e) => setSelectedEmail(e.target.value)} className={inputCls}>
                {leads.map((l) => <option key={l.email} value={l.email}>{[l.first_name, l.last_name].filter(Boolean).join(" ") || l.email} · {l.email}</option>)}
              </select>
            )}
            <p className="text-[11.5px] text-slate-400 mt-1.5">Merge tags, spintax {"{a|b|c}"} and tokens are resolved as the recipient would see them.</p>
          </div>

          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-slate-900">Email preview</h3>
            <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
              <button onClick={() => setDevice("desktop")} className={`p-1.5 rounded ${device === "desktop" ? "bg-[#6800FF] text-white" : "text-slate-500"}`}><Monitor size={15} /></button>
              <button onClick={() => setDevice("mobile")} className={`p-1.5 rounded ${device === "mobile" ? "bg-[#6800FF] text-white" : "text-slate-500"}`}><Smartphone size={15} /></button>
            </div>
          </div>

          <div className={`mx-auto bg-white border border-slate-200 rounded-2xl overflow-hidden transition-all ${device === "mobile" ? "max-w-sm" : "w-full"}`}>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
              <span className="text-[12px] text-slate-400 w-16">To:</span>
              <span className="text-[13px] text-slate-700">{lead?.email || "sample@lead.com"}</span>
            </div>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
              <span className="text-[12px] text-slate-400 w-16">Subject:</span>
              <span className="text-[14px] font-semibold text-slate-900">{renderedSubject || "(no subject)"}</span>
            </div>
            <div className="px-5 py-5 prose prose-sm max-w-none text-[13.5px] leading-[1.7] text-slate-700 [&_a]:text-[#6800FF] [&_p]:my-2 min-h-[220px]"
              dangerouslySetInnerHTML={{ __html: renderedBody || "<p class='text-slate-400'>This email has no body yet.</p>" }} />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex justify-end">
          <button onClick={sendTest} disabled={sending} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 text-white text-sm font-semibold rounded-xl">
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {sending ? "Sending…" : "Send Test Email"}
          </button>
        </div>
      </div>
    </>
  );
}

function SetupStep({ smartleadCampaignId, localCampaignId, name, setName, clientName, actorEmail, setupDone, setSetupDone, onDirty, onBack, onNext }: {
  smartleadCampaignId: number;
  localCampaignId?: string;
  name: string;
  setName: (s: string) => void;
  clientName: string;
  actorEmail: string;
  setupDone: SetupState;
  setSetupDone: (fn: (prev: SetupState) => SetupState) => void;
  onDirty?: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [modal, setModal] = useState<null | "sender" | "schedule" | "settings">(null);
  const [senders, setSenders] = useState<Array<{ fromEmail?: string; from_email?: string; fromName?: string; from_name?: string }>>([]);
  const [schedule, setSchedule] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!localCampaignId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(localCampaignId)}/smartlead-detail`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        if (cancelled) return;
        const accts = Array.isArray(d.emailAccounts) ? d.emailAccounts : [];
        setSenders(accts);
        setSchedule(d.schedule || null);
        setSetupDone((p) => ({ ...p, sender: p.sender || accts.length > 0, schedule: p.schedule || !!d.schedule }));
      } catch { /* DB-first read; ignore */ }
    })();
    return () => { cancelled = true; };
  }, [localCampaignId, setSetupDone]);

  const senderSummary = senders.length
    ? `${senders.length} mailbox${senders.length === 1 ? "" : "es"}: ${senders.slice(0, 3).map((a) => a.fromEmail || a.from_email).filter(Boolean).join(", ")}${senders.length > 3 ? " …" : ""}`
    : "Who is sending this campaign?";
  const schedSummary = scheduleSummary(schedule) || "Email will be triggered based on time chosen here";

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 max-w-3xl mx-auto w-full px-6 py-10">
        <div className="bg-white border border-slate-200 rounded-2xl p-2">
          <SetupRow
            done={setupDone.sender}
            title="Sender Accounts"
            subtitle={senderSummary}
            action={senders.length ? "Edit Sender Accounts" : "Choose Sender Accounts"}
            onClick={() => setModal("sender")}
          />
          <div className="border-t border-slate-100" />
          <SetupRow
            done={setupDone.schedule}
            title="Schedule Campaign"
            subtitle={schedSummary}
            action={schedule ? "Edit Schedule" : "Schedule Campaign"}
            onClick={() => setModal("schedule")}
          />
          <div className="border-t border-slate-100" />
          <SetupRow
            done={setupDone.settings}
            title="Campaign Settings"
            subtitle="Configure the settings for this campaign"
            action="Modify Settings"
            onClick={() => setModal("settings")}
          />
        </div>
      </div>

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={14} /> Back</GhostBtn>
        <PrimaryBtn onClick={onNext} disabled={!setupDone.sender}>Save & Next <ChevronRight size={15} /></PrimaryBtn>
      </BottomBar>

      {modal === "sender" && (
        <Modal title="Choose Sender Accounts" onClose={() => setModal(null)} wide>
          <EmailAccountsTable smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} saveLabel="Save Sender Accounts" onSaved={(accts) => { if (accts) setSenders(accts); setSetupDone((p) => ({ ...p, sender: (accts?.length ?? 0) > 0 })); onDirty?.(); setModal(null); }} />
        </Modal>
      )}
      {modal === "schedule" && (
        <Modal title="Schedule Settings" onClose={() => setModal(null)}>
          <ScheduleSettings smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} initial={schedule} onSaved={(saved) => { setSchedule(saved); setSetupDone((p) => ({ ...p, schedule: true })); onDirty?.(); setModal(null); }} />
        </Modal>
      )}
      {modal === "settings" && (
        <CampaignSettingsModal
          smartleadCampaignId={smartleadCampaignId}
          localCampaignId={localCampaignId}
          name={name}
          setName={setName}
          clientName={clientName}
          actorEmail={actorEmail}
          onClose={() => setModal(null)}
          onSaved={() => { setSetupDone((p) => ({ ...p, settings: true })); onDirty?.(); }}
        />
      )}
    </div>
  );
}

function SetupRow({ done, title, subtitle, action, onClick }: { done: boolean; title: string; subtitle: string; action: string; onClick: () => void }) {
  return (
    <div className="flex items-center gap-4 px-5 py-5">
      {done ? <CheckCircle2 size={22} className="text-emerald-500 flex-shrink-0" /> : <span className="h-5 w-5 rounded-full border-2 border-slate-300 flex-shrink-0" />}
      <div className="flex-1 min-w-0">
        <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
        <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <button onClick={onClick} className="px-4 py-2 text-[13px] font-semibold text-[#6800FF] bg-violet-50 hover:bg-violet-100 rounded-lg whitespace-nowrap">{action}</button>
    </div>
  );
}

function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <div className={`fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full ${wide ? "max-w-4xl" : "max-w-2xl"} bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] overflow-hidden flex flex-col`}>
        <header className="px-6 py-4 bg-[#F4F2FF] border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-white"><X size={18} /></button>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </>
  );
}

function EmailAccountsTable({ smartleadCampaignId, actorEmail, saveLabel, onSaved }: { smartleadCampaignId: number; actorEmail: string; saveLabel: string; onSaved: (accounts?: EmailAccount[]) => void }) {
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [assignedIds, setAssignedIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [allRes, assignedRes] = await Promise.all([
          fetch(`/api/smartlead/email-accounts?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
          fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
        ]);
        const allData = await allRes.json();
        const assignedData = await assignedRes.json();
        if (cancelled) return;
        const allList = (allRes.ok && Array.isArray(allData?.accounts) ? allData.accounts : []) as EmailAccount[];
        const assignedList = (assignedRes.ok && Array.isArray(assignedData?.accounts) ? assignedData.accounts : []) as EmailAccount[];
        const byId = new Map<number, EmailAccount>();
        for (const a of allList) { const idn = Number(a.id); if (Number.isFinite(idn)) byId.set(idn, a); }
        for (const a of assignedList) { const idn = Number(a.id); if (Number.isFinite(idn) && !byId.has(idn)) byId.set(idn, a); }
        const merged = Array.from(byId.values());
        if (merged.length === 0 && !allRes.ok) { setError(allData?.error || "Failed to load mailboxes"); return; }
        setAccounts(merged);
        const already = new Set<number>(assignedList.map((a) => Number(a.id)).filter((n: number) => Number.isFinite(n)));
        setAssignedIds(already);
        setSelected(new Set(already));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [smartleadCampaignId, actorEmail]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const base = q
      ? accounts.filter((a) => (a.from_email || "").toLowerCase().includes(q) || (a.from_name || "").toLowerCase().includes(q))
      : accounts.slice();
    // Selected mailboxes float to the top (stable within each group) so the chosen
    // senders are always visible without scrolling.
    return base
      .map((a, i) => ({ a, i }))
      .sort((x, y) => {
        const sx = selected.has(x.a.id) ? 0 : 1;
        const sy = selected.has(y.a.id) ? 0 : 1;
        return sx - sy || x.i - y.i;
      })
      .map((o) => o.a);
  }, [accounts, search, selected]);

  const allVisibleChecked = filtered.length > 0 && filtered.every((a) => selected.has(a.id));

  function toggle(id: number) {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function toggleAll() {
    setSelected((prev) => {
      const n = new Set(prev);
      if (allVisibleChecked) { for (const a of filtered) n.delete(a.id); }
      else { for (const a of filtered) n.add(a.id); }
      return n;
    });
  }

  async function save() {
    // Send the EXACT desired set so the server can add the newly-selected AND
    // remove the deselected accounts — otherwise a deselected sender would stay.
    const desired = Array.from(selected);
    const toAdd = desired.filter((id) => !assignedIds.has(id));
    const toRemove = Array.from(assignedIds).filter((id) => !selected.has(id));
    const chosen = accounts.filter((a) => selected.has(a.id));
    if (toAdd.length === 0 && toRemove.length === 0) { onSaved(chosen); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, email_account_ids: desired }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Assign failed");
      setAssignedIds(new Set(desired));
      onSaved(chosen);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save mailboxes");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="m-6 bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>;

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-20 bg-white px-6 pt-5 pb-3 flex items-center gap-3 border-b border-slate-50">
        <h3 className="text-[15px] font-bold text-slate-900 whitespace-nowrap">Email List <span className="text-slate-400 font-semibold">({accounts.length})</span></h3>
        <div className="flex-1" />
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Email Account" className="w-full pl-8 pr-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        </div>
        <span className="text-[12px] font-semibold text-[#6800FF] bg-violet-50 px-2.5 py-1.5 rounded-lg">{selected.size} selected</span>
      </div>

      <div className="px-6">
        <table className="w-full text-[13px]">
          <thead className="sticky top-[58px] bg-[#F7F7FB] z-10">
            <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="px-3 py-2.5 w-10"><input type="checkbox" checked={allVisibleChecked} onChange={toggleAll} className="h-4 w-4 accent-[#6800FF]" /></th>
              <th className="px-3 py-2.5">Name &amp; Email</th>
              <th className="px-3 py-2.5 text-center">Warmup Reputation</th>
              <th className="px-3 py-2.5 text-center">Daily Limit</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-10 text-center text-slate-400">No mailboxes match your search.</td></tr>
            ) : filtered.map((a) => {
              const checked = selected.has(a.id);
              const rep = a.warmup_details?.warmup_reputation;
              return (
                <tr key={a.id} className="border-b border-slate-50 hover:bg-slate-50/60">
                  <td className="px-3 py-3"><input type="checkbox" checked={checked} onChange={() => toggle(a.id)} className="h-4 w-4 accent-[#6800FF]" /></td>
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{a.from_name || "—"}</div>
                    <div className="text-[12px] text-slate-500">{a.from_email || `#${a.id}`}</div>
                  </td>
                  <td className="px-3 py-3 text-center">
                    {rep ? <span className="inline-block text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">{rep}{/\d$/.test(String(rep)) ? " %" : ""}</span> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-600">{a.daily_sent_count ?? 0} / {a.message_per_day ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="sticky bottom-0 px-6 py-4 border-t border-slate-100 bg-white flex items-center justify-between gap-3 z-10">
        <span className="text-[12.5px] text-slate-500">{selected.size} mailbox{selected.size === 1 ? "" : "es"} selected</span>
        <button onClick={save} disabled={saving || selected.size === 0} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold rounded-xl">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          {saving ? "Saving…" : saveLabel}
        </button>
      </div>
    </div>
  );
}

function ScheduleSettings({ smartleadCampaignId, actorEmail, initial, onSaved }: { smartleadCampaignId: number; actorEmail: string; initial?: Record<string, unknown> | null; onSaved: (saved: Record<string, unknown>) => void }) {
  const seedDays = Array.isArray(initial?.days_of_the_week) ? (initial!.days_of_the_week as number[]) : [];
  const [loading, setLoading] = useState(!initial);
  const [timezone, setTimezone] = useState(String(initial?.timezone || "Asia/Kolkata"));
  const [days, setDays] = useState<Set<number>>(new Set(seedDays.length ? seedDays : [1, 2, 3, 4, 5]));
  const [fromHour, setFromHour] = useState(String(initial?.start_hour || "09:00"));
  const [toHour, setToHour] = useState(String(initial?.end_hour || "18:00"));
  const [everyMin, setEveryMin] = useState<number>(Number(initial?.min_time_btw_emails) || 20);
  const [startDate, setStartDate] = useState("");
  const [maxLeads, setMaxLeads] = useState<number>(Number(initial?.max_new_leads_per_day) || 100);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Always re-fetch the LIVE schedule (the `initial` prop is only an instant seed
    // from a possibly-stale snapshot) so reopening after a save never shows old values.
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/schedule?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled || !data?.schedule) return;
        const s = data.schedule;
        if (s.timezone) setTimezone(s.timezone);
        if (Array.isArray(s.days_of_the_week) && s.days_of_the_week.length) setDays(new Set(s.days_of_the_week));
        if (s.start_hour) setFromHour(String(s.start_hour));
        if (s.end_hour) setToHour(String(s.end_hour));
        if (s.min_time_btw_emails != null) setEveryMin(Number(s.min_time_btw_emails));
        if (s.max_new_leads_per_day != null) setMaxLeads(Number(s.max_new_leads_per_day));
        if (s.schedule_start_time) { const d = new Date(s.schedule_start_time); if (!Number.isNaN(d.getTime())) setStartDate(d.toISOString().slice(0, 10)); }
      } catch {}
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [smartleadCampaignId, actorEmail]);

  const triggersPerDay = useMemo(() => {
    const [fh, fm] = fromHour.split(":").map(Number);
    const [th, tm] = toHour.split(":").map(Number);
    const mins = (th * 60 + tm) - (fh * 60 + fm);
    if (!Number.isFinite(mins) || mins <= 0 || !everyMin) return 0;
    return Math.floor(mins / everyMin);
  }, [fromHour, toHour, everyMin]);

  function toggleDay(d: number) {
    setDays((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  }

  async function save() {
    setSaving(true);
    const savedObj: Record<string, unknown> = {
      timezone,
      days_of_the_week: Array.from(days).sort((a, b) => a - b),
      start_hour: fromHour,
      end_hour: toHour,
      min_time_btw_emails: everyMin,
      max_new_leads_per_day: maxLeads,
    };
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, schedule: { ...savedObj, ...(startDate ? { start_date: startDate } : {}) } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      onSaved(savedObj);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save schedule");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;

  return (
    <div className="flex flex-col">
      <div className="px-6 py-5 space-y-6">
        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-2">Timezone</label>
          <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={inputCls}>
            {COMMON_TZ.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-2.5">Send these days</label>
          <div className="flex items-center gap-4 flex-wrap">
            {WEEK.map((d) => (
              <label key={d.value} className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={days.has(d.value)} onChange={() => toggleDay(d.value)} className="h-4 w-4 accent-[#6800FF] rounded" />
                <span className="text-[13px] text-slate-700">{d.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-2.5">Time Period Between Sequences</label>
          <div className="grid grid-cols-3 gap-4 items-end">
            <div>
              <span className="block text-[12px] text-slate-500 mb-1">From</span>
              <div className="relative"><input type="time" value={fromHour} onChange={(e) => setFromHour(e.target.value)} className={inputCls} /><Clock size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" /></div>
            </div>
            <div>
              <span className="block text-[12px] text-slate-500 mb-1">To</span>
              <div className="relative"><input type="time" value={toHour} onChange={(e) => setToHour(e.target.value)} className={inputCls} /><Clock size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" /></div>
            </div>
            <div>
              <span className="block text-[12px] text-slate-500 mb-1">An email will be sent every:</span>
              <div className="relative"><input type="number" min={1} value={everyMin} onChange={(e) => setEveryMin(Math.max(1, Number(e.target.value) || 0))} className={`${inputCls} pr-20`} /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-slate-400">minutes</span></div>
            </div>
          </div>
          <p className="text-[12px] text-slate-400 mt-1.5">{triggersPerDay} triggers will be sent / day / sender account</p>
        </div>

        <div className="bg-[#F4F2FF] rounded-xl px-4 py-3 flex items-start gap-2">
          <Sparkles size={15} className="text-[#6800FF] mt-0.5 flex-shrink-0" />
          <p className="text-[12.5px] text-slate-600">Our AI introduces a 30 to 60-second variance trigger, adding a human touch to enhance deliverability.</p>
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-2">Campaign Start Date</label>
          <div className="relative max-w-xs"><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} /><Calendar size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" /></div>
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-2">Max Number Of New Leads Reached Per Day Per Campaign</label>
          <input type="number" min={1} value={maxLeads} onChange={(e) => setMaxLeads(Math.max(1, Number(e.target.value) || 0))} className={`${inputCls} max-w-xs`} />
        </div>
      </div>

      <div className="sticky bottom-0 px-6 py-4 border-t border-slate-100 bg-white flex justify-end z-10">
        <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 text-white text-sm font-semibold rounded-xl">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {saving ? "Saving…" : "Save & Close"}
        </button>
      </div>
    </div>
  );
}

function CampaignSettingsModal({ smartleadCampaignId, localCampaignId, name, setName, clientName, actorEmail, onClose, onSaved }: {
  smartleadCampaignId: number;
  localCampaignId?: string;
  name: string;
  setName: (s: string) => void;
  clientName: string;
  actorEmail: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"general" | "accounts">("general");
  const [stopOn, setStopOn] = useState<StopCondition>("REPLY");
  const [draftName, setDraftName] = useState(name);
  const [saving, setSaving] = useState(false);
  const [plainText, setPlainText] = useState(false);
  const [espMatch, setEspMatch] = useState(false);
  const [noTrackOpen, setNoTrackOpen] = useState(false);
  const [noTrackClick, setNoTrackClick] = useState(false);
  const [followUpPct, setFollowUpPct] = useState(100);
  const [addUnsub, setAddUnsub] = useState(false);
  const [unsubText, setUnsubText] = useState("");

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/settings?actor=${encodeURIComponent(actorEmail)}`);
        const d = await res.json();
        if (ignore || !res.ok || !d.settings) return;
        const s = d.settings;
        setStopOn(s.stop_lead_settings === "CLICK_ON_A_LINK" ? "CLICK" : s.stop_lead_settings === "OPEN_AN_EMAIL" ? "OPEN" : "REPLY");
        setPlainText(!!s.send_as_plain_text);
        setEspMatch(!!s.enable_ai_esp_matching);
        setNoTrackOpen(Array.isArray(s.track_settings) && s.track_settings.includes("DONT_TRACK_EMAIL_OPEN"));
        setNoTrackClick(Array.isArray(s.track_settings) && s.track_settings.includes("DONT_TRACK_LINK_CLICK"));
        setFollowUpPct(typeof s.follow_up_percentage === "number" ? s.follow_up_percentage : 100);
        setAddUnsub(!!s.add_unsubscribe_tag || !!(s.unsubscribe_text || "").trim());
        setUnsubText(s.unsubscribe_text || "");
      } catch { /* ignore */ }
    })();
    return () => { ignore = true; };
  }, [smartleadCampaignId, actorEmail]);

  async function saveGeneral() {
    setSaving(true);
    try {
      if (localCampaignId && draftName.trim() && draftName !== name) {
        await fetch(`/api/client-campaigns/${encodeURIComponent(localCampaignId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: draftName.trim() }),
        }).catch(() => undefined);
        setName(draftName.trim());
      }
      const track_settings: string[] = [];
      if (noTrackOpen) track_settings.push("DONT_TRACK_EMAIL_OPEN");
      if (noTrackClick) track_settings.push("DONT_TRACK_LINK_CLICK");
      const settings = {
        stop_lead_settings: stopOn === "CLICK" ? "CLICK_ON_A_LINK" : stopOn === "OPEN" ? "OPEN_AN_EMAIL" : "REPLY_TO_AN_EMAIL",
        track_settings,
        send_as_plain_text: plainText,
        enable_ai_esp_matching: espMatch,
        follow_up_percentage: followUpPct,
        add_unsubscribe_tag: addUnsub,
        unsubscribe_text: addUnsub ? unsubText : "",
      };
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, settings }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Failed to save settings"); return; }
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const TABS = [
    { key: "general" as const, label: "Campaign Settings" },
    { key: "accounts" as const, label: "Email Accounts" },
  ];

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} />
      <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] overflow-hidden flex flex-col">
        <header className="px-6 pt-5 pb-0 bg-[#F4F2FF] border-b border-slate-100">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Campaign Settings</h2>
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-white"><X size={18} /></button>
          </div>
          <nav className="flex items-center gap-6 mt-3">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)} className={`pb-2.5 text-[13.5px] font-semibold border-b-2 ${tab === t.key ? "text-[#6800FF] border-[#6800FF]" : "text-slate-500 border-transparent hover:text-slate-700"}`}>{t.label}</button>
            ))}
          </nav>
        </header>

        <div className="flex-1 overflow-y-auto">
          {tab === "general" && (
            <div className="px-6 py-6 space-y-7">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-2">Campaign Name</label>
                <input value={draftName} onChange={(e) => setDraftName(e.target.value)} className={inputCls} placeholder={defaultCampaignName(clientName)} />
              </div>
              <div className="border-t border-slate-100" />
              <div>
                <h3 className="text-[14px] font-bold text-slate-900 mb-3">Stop sending messages when your lead</h3>
                <div className="space-y-3">
                  {([["REPLY", "Replies to a message"], ["CLICK", "Clicks on a link"], ["OPEN", "Opens an email"]] as [StopCondition, string][]).map(([v, label]) => (
                    <label key={v} className="flex items-center gap-3 cursor-pointer">
                      <Radio checked={stopOn === v} onChange={() => setStopOn(v)} />
                      <span className="text-[13.5px] text-slate-700">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="border-t border-slate-100" />
              <div>
                <h3 className="text-[14px] font-bold text-slate-900 mb-1">Follow-up Priority</h3>
                <p className="text-[12.5px] text-slate-500 mb-3">How sending is split between new leads and follow-ups. {followUpPct}% follow-ups.</p>
                <input type="range" min={0} max={100} step={10} value={followUpPct} onChange={(e) => setFollowUpPct(Number(e.target.value))} className="w-full accent-[#6800FF]" />
                <div className="flex justify-between text-[11px] text-slate-400 mt-1"><span>New leads</span><span>Follow-ups</span></div>
              </div>
              <div className="border-t border-slate-100" />
              <div>
                <h3 className="text-[14px] font-bold text-slate-900 mb-3">Delivery Optimization</h3>
                <div className="space-y-2.5">
                  <SettingRow title="Plain Text Mode" sub="Send emails as plain text (no HTML)" checked={plainText} onChange={setPlainText} />
                  <SettingRow title="ESP Matching" sub="Match sender provider to the lead's provider — improves deliverability" checked={espMatch} onChange={setEspMatch} />
                  <SettingRow title="Don't track email opens" checked={noTrackOpen} onChange={setNoTrackOpen} />
                  <SettingRow title="Don't track link clicks" checked={noTrackClick} onChange={setNoTrackClick} />
                </div>
              </div>
              <div className="border-t border-slate-100" />
              <div>
                <h3 className="text-[14px] font-bold text-slate-900 mb-3">Unsubscribe</h3>
                <SettingRow title="Add an unsubscribe message to all emails" checked={addUnsub} onChange={setAddUnsub} />
                {addUnsub && (
                  <input value={unsubText} onChange={(e) => setUnsubText(e.target.value)} className={`${inputCls} mt-2.5`} placeholder="e.g. Reply STOP to unsubscribe" />
                )}
              </div>
            </div>
          )}
          {tab === "accounts" && (
            <EmailAccountsTable smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} saveLabel="Save & Close" onSaved={() => { onSaved(); onClose(); }} />
          )}
        </div>

        {tab === "general" && (
          <div className="px-6 py-4 border-t border-slate-100 flex justify-end">
            <button onClick={saveGeneral} disabled={saving} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 text-white text-sm font-semibold rounded-xl">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {saving ? "Saving…" : "Save & Close"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function Radio({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button type="button" onClick={onChange} className={`h-5 w-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${checked ? "border-[#6800FF]" : "border-slate-300"}`}>
      {checked && <span className="h-2.5 w-2.5 rounded-full bg-[#6800FF]" />}
    </button>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className={`relative h-6 w-11 rounded-full transition-colors flex-shrink-0 ${checked ? "bg-[#6800FF]" : "bg-slate-300"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function SettingRow({ title, sub, checked, onChange }: { title: string; sub?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 border border-slate-200 rounded-xl">
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-slate-800">{title}</p>
        {sub && <p className="text-[12px] text-slate-500 mt-0.5">{sub}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  );
}

function FinalReviewStep({ onBack, onDone, smartleadCampaignId, localCampaignId, actorEmail, name, seqSteps, importedLeads, isRunning, dirty }: { smartleadCampaignId: number; localCampaignId?: string; actorEmail: string; name: string; seqSteps: SeqStep[]; importedLeads: ReviewLead[]; isRunning?: boolean; dirty?: boolean; onBack: () => void; onDone: () => void }) {
  const [fetchedLeads, setFetchedLeads] = useState<ReviewLead[]>([]);
  const [loading, setLoading] = useState(importedLeads.length === 0);
  const [selectedEmail, setSelectedEmail] = useState<string>(importedLeads[0]?.email || "");
  const [stepIdx, setStepIdx] = useState(0);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [search, setSearch] = useState("");
  const [starting, setStarting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (importedLeads.length > 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/leads?actor=${encodeURIComponent(actorEmail)}&limit=100&offset=0`, { cache: "no-store" });
        const leadsData = await res.json();
        if (cancelled) return;
        const rows = Array.isArray(leadsData?.data) ? leadsData.data : [];
        const mappedLeads: ReviewLead[] = rows.map((r: Record<string, unknown>) => {
          const l = (r.lead as Record<string, unknown>) || r;
          return { email: String(l.email || ""), first_name: String(l.first_name || ""), last_name: String(l.last_name || ""), company_name: String(l.company_name || "") };
        }).filter((l: ReviewLead) => l.email);
        setFetchedLeads(mappedLeads);
        if (mappedLeads[0]) setSelectedEmail((cur) => cur || mappedLeads[0].email);
      } catch {}
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [smartleadCampaignId, actorEmail, importedLeads.length]);

  const leads = importedLeads.length > 0 ? importedLeads : fetchedLeads;
  const steps = seqSteps;
  const senderName = useSenderName(smartleadCampaignId, actorEmail);
  const lead = useMemo(() => leads.find((l) => l.email === selectedEmail) || leads[0] || null, [leads, selectedEmail]);
  const step = steps[stepIdx];
  const filteredLeads = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return leads;
    return leads.filter((l) => `${l.first_name} ${l.last_name} ${l.email} ${l.company_name}`.toLowerCase().includes(q));
  }, [leads, search]);

  async function sendTest() {
    if (!step) { alert("Write an email in the Sequences step first."); return; }
    const to = window.prompt("Send a test of this email to which address?", actorEmail || "");
    if (!to) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) { alert("That doesn't look like a valid email address."); return; }
    setSendingTest(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/test-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, to: to.trim(), subject: renderPreview(step.subject, lead, senderName), body: sanitizeEmailHtml(renderPreview(toBodyHtml(step.body), lead, senderName)) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send");
      alert(`Test email sent to ${to.trim()}.`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to send test email");
    } finally {
      setSendingTest(false);
    }
  }

  function runSpamTest() {
    if (!step) { alert("Write an email in the Sequences step first."); return; }
    const { score, issues } = spamCheck(fillMergeTags(step.subject, lead), fillMergeTags(step.body, lead));
    const verdict = score >= 85 ? "Looks good ✅" : score >= 65 ? "Some risk ⚠️" : "High spam risk ❌";
    alert(`Spam score: ${score}/100 — ${verdict}\n\n${issues.length ? issues.map((i) => "• " + i).join("\n") : "No common spam triggers found."}`);
  }

  async function doUpdate() {
    setConfirmOpen(false);
    setStarting(true);
    try {
      // Make sure the chosen name is saved before starting (so it doesn't revert to Untitled).
      if (localCampaignId && name.trim()) {
        await fetch(`/api/client-campaigns/${encodeURIComponent(localCampaignId)}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim() }),
        }).catch(() => undefined);
      }
      // Persist the latest sequence template even if the user edited it and jumped
      // straight here via the top nav (without clicking "Save & Next"). This is why
      // wait-times / edits could appear to "not save".
      if (seqSteps && seqSteps.length) {
        const cleanedSteps = seqSteps.map((s, i) => ({ step: i + 1, delayDays: i === 0 ? 0 : Math.max(0, s.delayDays || 0), subject: (s.subject || "").trim(), body: (s.body || "").trim() }));
        if (cleanedSteps.some((s) => s.subject || s.body)) {
          const seqRes = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/sequences`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: actorEmail, steps: cleanedSteps }),
          });
          if (!seqRes.ok) { const d = await seqRes.json().catch(() => ({})); throw new Error(d.error || "Failed to save the sequence"); }
        }
      }
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, status: "START" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isRunning ? "Failed to update" : "Failed to start"));
      setResult({ ok: true, message: isRunning
        ? "Your new template & schedule are saved and now apply to all remaining (unsent) emails."
        : "Emails will begin sending per your schedule." });
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : (isRunning ? "Failed to update campaign" : "Failed to start campaign") });
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      {isRunning && (
        <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-100 flex items-center gap-2 text-[12.5px] text-amber-800">
          <AlertTriangle size={14} className="flex-shrink-0" />
          <span>This campaign is <strong>live</strong>. Edits to the template &amp; schedule apply to all remaining (unsent) emails — already-sent emails are unaffected. Click <strong>Update Campaign</strong> to confirm and keep it running.</span>
        </div>
      )}
      <div className="flex-1 grid grid-cols-[320px_1fr] overflow-hidden">
        <div className="border-r border-slate-200 bg-white flex flex-col min-h-0">
          <div className="px-4 pt-4 pb-2">
            <h2 className="text-[15px] font-bold text-slate-900">Review Your Mail Individually</h2>
            <div className="relative mt-2.5">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, email id…" className="w-full pl-8 pr-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filteredLeads.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12.5px] text-slate-400">{loading ? "Loading leads…" : "No leads imported yet. Add leads in step 1."}</div>
            ) : filteredLeads.map((l) => {
              const on = l.email === selectedEmail;
              return (
                <button key={l.email} onClick={() => setSelectedEmail(l.email)} className={`w-full text-left px-4 py-3 border-l-2 border-b border-slate-50 ${on ? "border-l-[#6800FF] bg-violet-50/50" : "border-l-transparent hover:bg-slate-50"}`}>
                  <div className="text-[13.5px] font-semibold text-slate-900 truncate">{[l.first_name, l.last_name].filter(Boolean).join(" ") || l.email}</div>
                  <div className="text-[12px] text-slate-500 truncate">{l.email}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
              <button onClick={() => setDevice("desktop")} className={`p-1.5 rounded ${device === "desktop" ? "bg-[#6800FF] text-white" : "text-slate-500"}`}><Monitor size={15} /></button>
              <button onClick={() => setDevice("mobile")} className={`p-1.5 rounded ${device === "mobile" ? "bg-[#6800FF] text-white" : "text-slate-500"}`}><Smartphone size={15} /></button>
            </div>
            {steps.length > 0 && (
              <select value={stepIdx} onChange={(e) => setStepIdx(Number(e.target.value))} className="px-3 py-2 text-[13px] font-semibold border border-slate-200 rounded-lg bg-white">
                {steps.map((_, i) => <option key={i} value={i}>Email – {i + 1}</option>)}
              </select>
            )}
          </div>

          <div className={`mx-auto bg-white border border-slate-200 rounded-2xl overflow-hidden transition-all ${device === "mobile" ? "max-w-sm" : "max-w-3xl"}`}>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
              <span className="text-[12px] text-slate-400 w-16">Email:</span>
              <span className="text-[13px] text-slate-700">{lead?.email || "—"}</span>
            </div>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
              <span className="text-[12px] text-slate-400 w-16">Subject:</span>
              <span className="text-[14px] font-semibold text-slate-900">{step ? renderPreview(step.subject, lead, senderName) || "(no subject)" : "No sequence yet"}</span>
            </div>
            <div className="px-5 py-5 prose prose-sm max-w-none text-[13.5px] leading-[1.7] text-slate-700 [&_a]:text-[#6800FF] [&_p]:my-2 min-h-[200px]"
              dangerouslySetInnerHTML={{ __html: step ? (sanitizeEmailHtml(renderPreview(toBodyHtml(step.body), lead, senderName)) || "<p class='text-slate-400'>This email has no body yet — add one in the Sequences step.</p>") : "<p class='text-slate-400'>No sequence configured. Go back to the Sequences step to write your emails.</p>" }} />
          </div>
        </div>
      </div>

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={14} /> Back</GhostBtn>
        <button onClick={runSpamTest} className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-violet-50 hover:bg-violet-100 text-[#6800FF] text-sm font-semibold rounded-xl"><ShieldCheck size={14} /> Run Spam Test</button>
        <button onClick={sendTest} disabled={sendingTest} className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-violet-50 hover:bg-violet-100 disabled:opacity-50 text-[#6800FF] text-sm font-semibold rounded-xl">{sendingTest ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send Test Email</button>
        {isRunning && !dirty ? (
          <span className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-medium text-slate-400" title="Change the template, sender accounts or schedule to enable updating">
            <CheckCircle2 size={14} className="text-emerald-500" /> No changes to update
          </span>
        ) : (
          <button onClick={() => setConfirmOpen(true)} disabled={starting} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 text-white text-sm font-semibold rounded-xl">
            {starting ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />} {starting ? (isRunning ? "Updating…" : "Starting…") : (isRunning ? "Update Campaign" : "Start Campaign")}
          </button>
        )}
      </BottomBar>

      {confirmOpen && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/40" onClick={() => setConfirmOpen(false)} />
          <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 pt-6 pb-4 flex items-start gap-3">
              <span className="mt-0.5 inline-flex items-center justify-center w-10 h-10 rounded-full bg-violet-100 text-[#6800FF] flex-shrink-0"><Zap size={18} /></span>
              <div>
                <h2 className="text-[16px] font-bold text-slate-900">{isRunning ? "Update this campaign?" : "Start this campaign?"}</h2>
                <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
                  {isRunning
                    ? <><strong>{name}</strong> is live. Your new template &amp; schedule will apply to all remaining (unsent) emails — already-sent emails are unaffected.</>
                    : <>Start <strong>{name}</strong> now? Emails will begin sending per your schedule.</>}
                </p>
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button onClick={() => setConfirmOpen(false)} className="px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-200/60 rounded-lg">Cancel</button>
              <button onClick={() => void doUpdate()} className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"><Zap size={14} /> {isRunning ? "Update Campaign" : "Start Campaign"}</button>
            </div>
          </div>
        </>
      )}

      {result && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/40" onClick={() => { const ok = result.ok; setResult(null); if (ok) onDone(); }} />
          <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 pt-6 pb-4 flex items-start gap-3">
              <span className={`mt-0.5 inline-flex items-center justify-center w-10 h-10 rounded-full flex-shrink-0 ${result.ok ? "bg-emerald-100 text-emerald-600" : "bg-rose-100 text-rose-600"}`}>
                {result.ok ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
              </span>
              <div>
                <h2 className="text-[16px] font-bold text-slate-900">{result.ok ? (isRunning ? "Campaign updated" : "Campaign started") : "Something went wrong"}</h2>
                <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">{result.message}</p>
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              {result.ok ? (
                <button onClick={() => { setResult(null); onDone(); }} className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"><CheckCircle2 size={14} /> Done</button>
              ) : (
                <button onClick={() => setResult(null)} className="px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">Close</button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ExistingLeadsPanel({ projectId, actorEmail, onStage }: { projectId: string; actorEmail: string; onStage: (rows: LeadInput[]) => void }) {
  const [rows, setRows] = useState<StoredLeadRow[]>([]);
  const [columns, setColumns] = useState<Array<{ key: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [emailKey, setEmailKey] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/leads/list?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(data.error || "Failed to load leads"); return; }
        const r: StoredLeadRow[] = data.rows || [];
        const cols: Array<{ key: string; label: string }> = data.columns || [];
        setRows(r);
        setColumns(cols);
        const guess = cols.find((c) => /email/i.test(c.key) || /email/i.test(c.label));
        setEmailKey(guess?.key || (r[0]?.extras ? Object.keys(r[0].extras).find((k) => /email/i.test(k)) || "" : ""));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, actorEmail]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return rows;
    return rows.filter((r) => Object.values(r.extras || {}).some((v) => String(v).toLowerCase().includes(q)));
  }, [rows, search]);

  const dk = useMemo(() => {
    const find = (re: RegExp) => columns.find((c) => re.test(c.key) || re.test(c.label))?.key || "";
    return {
      first: find(/first.*name/i),
      last: find(/last.*name/i),
      full: find(/full.*name|^name$/i),
      company: find(/company|organization/i),
      title: find(/job_title|title|designation|position/i),
    };
  }, [columns]);

  function toggle(id: string) {
    setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function pickAllVisible() {
    setPicked((prev) => { const next = new Set(prev); for (const r of filtered) next.add(r.id); return next; });
  }

  function stage() {
    if (!emailKey) { alert("Pick which column holds the email address."); return; }
    const firstKey = columns.find((c) => /first.*name/i.test(c.key) || /first.*name/i.test(c.label))?.key;
    const lastKey = columns.find((c) => /last.*name/i.test(c.key) || /last.*name/i.test(c.label))?.key;
    const coKey = columns.find((c) => /company|organization/i.test(c.key) || /company|organization/i.test(c.label))?.key;
    const phoneKey = columns.find((c) => /phone/i.test(c.key))?.key;
    const titleKey = columns.find((c) => /job_title|title|designation|position/i.test(c.key) || /job title|title|designation|position/i.test(c.label))?.key;
    const siteKey = columns.find((c) => /website|^url$|domain/i.test(c.key) || /website|url/i.test(c.label))?.key;
    const out: LeadInput[] = [];
    for (const r of rows) {
      if (!picked.has(r.id)) continue;
      const email = String(r.extras?.[emailKey] || "").trim().toLowerCase();
      if (!isEmail(email)) continue;
      const title = titleKey ? r.extras?.[titleKey] : undefined;
      out.push({
        email,
        first_name: firstKey ? r.extras?.[firstKey] : undefined,
        last_name: lastKey ? r.extras?.[lastKey] : undefined,
        company_name: coKey ? r.extras?.[coKey] : undefined,
        phone_number: phoneKey ? r.extras?.[phoneKey] : undefined,
        website: siteKey ? r.extras?.[siteKey] : undefined,
        job_title: title,
        custom_fields: title ? { title } : undefined,
      });
    }
    if (out.length === 0) { alert("No valid emails in the selected rows."); return; }
    onStage(out);
    setPicked(new Set());
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-700"><AlertTriangle size={11} className="inline mr-1" /> {error}</div>;
  if (rows.length === 0) return <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No leads yet for this client. Use &ldquo;From a campaign&rdquo; instead, or add leads in the Leads tab.</div>;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search rows…" className="w-full pl-8 pr-3 py-2 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        </div>
        <select value={emailKey} onChange={(e) => setEmailKey(e.target.value)} className="px-2 py-2 text-[12px] border border-slate-200 rounded-lg bg-white">
          <option value="">Email column…</option>
          {columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <button onClick={pickAllVisible} className="px-3 py-2 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Select visible ({filtered.length})</button>
        <button onClick={stage} disabled={picked.size === 0} className="px-3 py-2 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg">Stage {picked.size > 0 ? `(${picked.size})` : ""}</button>
      </div>
      <div className="border border-slate-200 rounded-lg overflow-hidden">
        <div className="max-h-[280px] overflow-y-auto divide-y divide-slate-100">
          {filtered.slice(0, 500).map((r) => {
            const checked = picked.has(r.id);
            const ex = r.extras || {};
            const email = emailKey ? ex[emailKey] : Object.values(ex).find((v) => /^[^\s@]+@[^\s@]+/.test(String(v)));
            const name = [dk.first && ex[dk.first], dk.last && ex[dk.last]].filter(Boolean).join(" ") || (dk.full ? ex[dk.full] : "") || "";
            const company = dk.company ? ex[dk.company] : "";
            const title = dk.title ? ex[dk.title] : "";
            return (
              <label key={r.id} className={`flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50 ${checked ? "bg-violet-50/30" : ""}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(r.id)} className="h-3.5 w-3.5 accent-[#6800FF] shrink-0" />
                <div className="min-w-0 flex-1 grid grid-cols-[1.3fr_1.4fr_1fr] gap-3 items-center">
                  <span className="text-[12px] font-medium text-slate-800 truncate">{name || <span className="text-slate-400 font-normal">{String(email || "—")}</span>}</span>
                  <span className="text-[11.5px] text-slate-500 font-mono truncate">{String(email || "—")}</span>
                  <span className="text-[11.5px] text-slate-500 truncate inline-flex items-center gap-1">
                    {company && <span className="inline-flex items-center gap-1 truncate"><Building2 size={10} className="text-slate-300 shrink-0" />{company}</span>}
                    {title && <span className="inline-flex items-center gap-1 truncate text-slate-400"><Briefcase size={10} className="shrink-0" />{title}</span>}
                    {!company && !title && "—"}
                  </span>
                </div>
              </label>
            );
          })}
          {filtered.length > 500 && <div className="px-3 py-1.5 text-[11px] text-slate-400">…showing first 500. Use search to narrow down.</div>}
        </div>
      </div>
    </div>
  );
}

function PreviousCampaignPanel({ projectId, currentSmartleadCampaignId, actorEmail, onStage }: { projectId: string; currentSmartleadCampaignId: number; actorEmail: string; onStage: (rows: LeadInput[]) => void }) {
  const [campaigns, setCampaigns] = useState<LocalCampaignSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(data.error || "Failed to load campaigns"); return; }
        const list = (data.campaigns || []) as LocalCampaignSummary[];
        setCampaigns(list.filter((c) => c.smartleadCampaignId && c.smartleadCampaignId !== currentSmartleadCampaignId));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, currentSmartleadCampaignId]);

  const pullFrom = useCallback(async (slId: number) => {
    setPulling(slId);
    try {
      const all: LeadInput[] = [];
      let offset = 0;
      const PAGE = 100;
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`/api/smartlead/campaigns/${slId}/leads?actor=${encodeURIComponent(actorEmail)}&limit=${PAGE}&offset=${offset}`, { cache: "no-store" });
        const data = await res.json();
        const rows = data?.data || [];
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const row of rows) {
          const lead = row.lead || row;
          const email = String(lead.email || "").trim().toLowerCase();
          if (!isEmail(email)) continue;
          all.push({
            email,
            first_name: lead.first_name || undefined,
            last_name: lead.last_name || undefined,
            company_name: lead.company_name || undefined,
            phone_number: lead.phone_number || undefined,
            website: lead.website || undefined,
          });
        }
        if (rows.length < PAGE) break;
        offset += PAGE;
      }
      onStage(all);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to pull leads");
    } finally {
      setPulling(null);
    }
  }, [actorEmail, onStage]);

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-[12px] text-rose-700">{error}</div>;
  if (campaigns.length === 0) return <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No prior linked campaigns for this client.</div>;

  return (
    <div className="space-y-2">
      <p className="text-[11.5px] text-slate-500">Pull leads from another campaign for this client.</p>
      <ul className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
        {campaigns.map((c) => (
          <li key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-slate-900 truncate">{c.name}</p>
              <p className="text-[10.5px] text-slate-500">{c.month || "—"} {c.year || ""}</p>
            </div>
            <button onClick={() => c.smartleadCampaignId && pullFrom(c.smartleadCampaignId)} disabled={pulling != null} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-[#6800FF] bg-violet-50 hover:bg-violet-100 rounded-md disabled:opacity-50">
              {pulling === c.smartleadCampaignId ? <Loader2 size={11} className="animate-spin" /> : <ArrowRight size={11} />}
              {pulling === c.smartleadCampaignId ? "Pulling…" : "Stage all"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
