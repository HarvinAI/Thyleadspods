"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Check, ChevronRight, Clock, Database, Loader2, Megaphone,
  Plus, Star, Trash2, Users, Calendar, Send, AlertTriangle, Sparkles, Play,
} from "lucide-react";
import { defaultCampaignName } from "@/lib/campaign-naming";
import {
  Stepper, BottomBar, PrimaryBtn, GhostBtn, SourceCard, WatchlistPicker, VerifiedPicker,
  SelectedLeads, ReviewRow, dedupeLeads, leadKey, reachableOn,
  type LeadInput, type WizStepDef,
} from "@/components/client/campaign-wizard-ui";
import { TemplatePickerModal, type TemplateRow, type TemplateFolder } from "@/components/client/campaign-setup-wizard";
import { htmlToReadableText } from "@/lib/templates-helpers";

/**
 * Building a LinkedIn campaign, in the same four steps and the same frame as building an
 * email one.
 *
 * The old LinkedIn wizard was a different product: five steps down a sidebar, a raw
 * <select> of HeyReach lead lists, no route to a watchlist, no template library, and a
 * review that was a bare list of strings. Everything an operator had learned building an
 * email campaign was worth nothing here. The steps, the lead sources, the pickers, the
 * template library and the review sheet are now literally the same components — only
 * what sits between them differs, because LinkedIn sends connection requests and InMail
 * rather than email.
 */

const CHANNEL = "linkedin" as const;

type LiStepKey = "leads" | "sequences" | "setup" | "review";
const LI_STEPS: WizStepDef<LiStepKey>[] = [
  { key: "leads", label: "Import Leads" },
  { key: "sequences", label: "Sequences" },
  { key: "setup", label: "Setup" },
  { key: "review", label: "Final Review" },
];

export type Sender = { id: number; name: string; email: string; isActive: boolean; authIsValid: boolean; activeCampaigns: number };
export type LeadList = { id: number; name: string; count: number };

export type StepType = "CONNECTION_REQUEST" | "MESSAGE" | "INMAIL" | "VIEW_PROFILE" | "FOLLOW";
export type LiStep = { type: StepType; message: string; subject: string; delayDays: number };

const STEP_LABELS: Record<StepType, string> = {
  CONNECTION_REQUEST: "Connection request",
  MESSAGE: "Message",
  INMAIL: "InMail",
  VIEW_PROFILE: "View profile",
  FOLLOW: "Follow",
};
const needsMessage = (t: StepType) => t === "MESSAGE" || t === "INMAIL" || t === "CONNECTION_REQUEST";

export type Schedule = {
  dailyStartTime: string; dailyEndTime: string; timeZoneId: string;
  enabledMonday: boolean; enabledTuesday: boolean; enabledWednesday: boolean; enabledThursday: boolean; enabledFriday: boolean; enabledSaturday: boolean; enabledSunday: boolean;
};
const WEEKDAYS: Array<{ key: keyof Schedule; label: string }> = [
  { key: "enabledMonday", label: "Mon" }, { key: "enabledTuesday", label: "Tue" }, { key: "enabledWednesday", label: "Wed" },
  { key: "enabledThursday", label: "Thu" }, { key: "enabledFriday", label: "Fri" }, { key: "enabledSaturday", label: "Sat" }, { key: "enabledSunday", label: "Sun" },
];
const COMMON_TZ = [
  "Asia/Kolkata", "UTC", "America/New_York", "America/Los_Angeles", "America/Chicago",
  "Europe/London", "Europe/Berlin", "Asia/Singapore", "Asia/Dubai", "Australia/Sydney",
];
export const DEFAULT_SCHEDULE: Schedule = {
  dailyStartTime: "09:00:00", dailyEndTime: "17:00:00", timeZoneId: "Asia/Kolkata",
  enabledMonday: true, enabledTuesday: true, enabledWednesday: true, enabledThursday: true, enabledFriday: true, enabledSaturday: false, enabledSunday: false,
};

const inputCls = "w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]";

function scheduleSummary(s: Schedule): string {
  const days = WEEKDAYS.filter((d) => s[d.key]).map((d) => d.label);
  return `${s.dailyStartTime.slice(0, 5)}–${s.dailyEndTime.slice(0, 5)} ${s.timeZoneId} · ${days.length ? days.join(", ") : "no days selected"}`;
}

// ── Step 1: leads ───────────────────────────────────────────────────────────

function ImportLeadsStep({ projectId, actorEmail, staged, setStaged, sourceByKey, setSourceByKey, importedCount, listName, pushing, pushError, onNext }: {
  projectId: string; actorEmail: string;
  staged: LeadInput[]; setStaged: (rows: LeadInput[]) => void;
  sourceByKey: Record<string, "verified" | "watchlist">;
  setSourceByKey: (fn: (prev: Record<string, "verified" | "watchlist">) => Record<string, "verified" | "watchlist">) => void;
  importedCount: number; listName: string; pushing: boolean; pushError: string;
  onNext: () => Promise<void>;
}) {
  const [source, setSource] = useState<"none" | "verified" | "watchlist">("none");
  const [pendingVerified, setPendingVerified] = useState<LeadInput[]>([]);

  const stagedKeys = useMemo(() => staged.map((l) => leadKey(l, CHANNEL)), [staged]);
  const stagedKeySet = useMemo(() => new Set(stagedKeys), [stagedKeys]);
  // A verified lead with no LinkedIn profile cannot be reached here, so it is counted
  // out rather than silently dropped by HeyReach after the fact.
  const reachable = useMemo(() => staged.filter((l) => reachableOn(l, CHANNEL)), [staged]);
  const unreachable = staged.length - reachable.length;

  const commitFrom = useCallback((src: "verified" | "watchlist", picked: LeadInput[]) => {
    const kept = staged.filter((l) => sourceByKey[leadKey(l, CHANNEL)] !== src);
    setStaged(dedupeLeads([...kept, ...picked], CHANNEL));
    setSourceByKey((prev) => {
      const next: Record<string, "verified" | "watchlist"> = {};
      for (const [k, s] of Object.entries(prev)) if (s !== src) next[k] = s;
      for (const l of picked) next[leadKey(l, CHANNEL)] = src;
      return next;
    });
    setSource("none");
  }, [staged, sourceByKey, setStaged, setSourceByKey]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 w-full px-8 py-6 space-y-5 overflow-y-auto">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Import your leads</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {reachable.length > 0
              ? <><strong className="text-slate-700">{reachable.length.toLocaleString()}</strong> lead{reachable.length === 1 ? "" : "s"} ready to add to <strong className="text-slate-700">{listName}</strong>{importedCount > 0 ? <> · {importedCount.toLocaleString()} already in the list</> : null}</>
              : importedCount > 0
                ? <><strong className="text-slate-700">{importedCount.toLocaleString()}</strong> lead{importedCount === 1 ? "" : "s"} already in this list — add more below</>
                : "Choose where to bring leads in from. LinkedIn reaches people by profile URL."}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl">
          <SourceCard
            icon={<Database size={18} />}
            title="Verified Database"
            desc="Browse every verified lead for this client and pick the ones with a LinkedIn profile."
            cta="Choose leads"
            onClick={() => { setPendingVerified(staged.filter((l) => sourceByKey[leadKey(l, CHANNEL)] === "verified")); setSource("verified"); }}
          />
          <SourceCard
            icon={<Star size={18} />}
            title="Watchlist"
            desc="Start from an account shortlist and pick the decision-makers on those accounts."
            cta="Choose a watchlist"
            onClick={() => setSource("watchlist")}
          />
        </div>

        {unreachable > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800 max-w-3xl">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span><strong>{unreachable.toLocaleString()}</strong> selected lead{unreachable === 1 ? " has" : "s have"} no LinkedIn profile URL and will be skipped. LinkedIn outreach can only reach a profile.</span>
          </div>
        )}

        <SelectedLeads
          leads={staged}
          channel={CHANNEL}
          sourceByKey={sourceByKey}
          onRemove={(k) => {
            setStaged(staged.filter((l) => leadKey(l, CHANNEL) !== k));
            setSourceByKey((prev) => { const n = { ...prev }; delete n[k]; return n; });
          }}
          onClear={() => { setStaged([]); setSourceByKey(() => ({})); }}
        />

        {pushError && <p className="text-[12.5px] text-rose-600">{pushError}</p>}
      </div>

      {source === "verified" && (
        <VerifiedPicker
          projectId={projectId}
          actorEmail={actorEmail}
          channel={CHANNEL}
          selectedKeys={stagedKeys}
          pending={pendingVerified}
          onPending={setPendingVerified}
          onCancel={() => setSource("none")}
          onAdd={() => commitFrom("verified", pendingVerified)}
        />
      )}

      {source === "watchlist" && (
        <WatchlistPicker
          projectId={projectId}
          actorEmail={actorEmail}
          channel={CHANNEL}
          alreadyStaged={stagedKeySet}
          onCancel={() => setSource("none")}
          onAdd={(leads) => commitFrom("watchlist", leads)}
        />
      )}

      <BottomBar>
        <PrimaryBtn onClick={() => void onNext()} disabled={pushing}>
          {pushing ? <Loader2 size={14} className="animate-spin" /> : null}
          {pushing ? "Importing…" : reachable.length > 0 ? `Import ${reachable.length.toLocaleString()} & Next` : "Save & Next"} {!pushing && <ChevronRight size={15} />}
        </PrimaryBtn>
      </BottomBar>
    </div>
  );
}

// ── Step 2: sequence ────────────────────────────────────────────────────────

function SequencesStep({ projectId, actorEmail, steps, setSteps, onBack, onNext }: {
  projectId: string; actorEmail: string;
  steps: LiStep[]; setSteps: (fn: (prev: LiStep[]) => LiStep[]) => void;
  onBack: () => void; onNext: () => void;
}) {
  const [active, setActive] = useState(0);
  const [tplOpen, setTplOpen] = useState(false);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [tplFolders, setTplFolders] = useState<TemplateFolder[]>([]);
  const [tplLoading, setTplLoading] = useState(false);
  const [tplLoaded, setTplLoaded] = useState(false);

  const cur = steps[Math.min(active, steps.length - 1)];

  // The same library the email wizard writes from — a message that works is worth
  // reusing whichever channel it goes out on.
  async function loadTemplates() {
    if (tplLoaded) return;
    setTplLoading(true);
    try {
      const [tRes, fRes] = await Promise.all([
        fetch(`/api/templates?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`),
        fetch(`/api/templates/folders?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" }).catch(() => null),
      ]);
      const data = await tRes.json();
      const list = Array.isArray(data.templates) ? data.templates : [];
      setTemplates(list.map((t: Partial<TemplateRow> & { id?: string }) => ({
        id: String(t.id || ""),
        name: t.name || "Untitled",
        subject: t.subject || "",
        body: t.body || "",
        status: t.status || "",
        temperature: t.temperature || "",
        persona: t.persona || "",
        segment: t.segment || "",
        tags: Array.isArray(t.tags) ? t.tags : [],
        stats: t.stats || {},
        linkedCampaigns: Array.isArray(t.linkedCampaigns) ? t.linkedCampaigns : [],
        updatedAt: t.updatedAt || "",
      })));
      if (fRes && fRes.ok) {
        const fj = await fRes.json();
        if (Array.isArray(fj.folders)) {
          setTplFolders(fj.folders.map((f: { id?: string; name?: string; color?: string; templateIds?: string[] }) => ({
            id: String(f.id || ""), name: f.name || "Untitled folder", color: f.color || "",
            templateIds: Array.isArray(f.templateIds) ? f.templateIds.map(String) : [],
          })));
        }
      }
      setTplLoaded(true);
    } catch { /* picker opens empty rather than blocking the step */ } finally { setTplLoading(false); }
  }

  const patch = (i: number, p: Partial<LiStep>) => setSteps((prev) => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mb-4 flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Build your sequence</h1>
            <p className="text-[13px] text-slate-500 mt-0.5">Connection requests, messages and InMail, in the order they go out. Delays are counted from the previous step.</p>
          </div>
          <button
            onClick={() => setSteps((p) => [...p, { type: "MESSAGE", message: "", subject: "", delayDays: 1 }])}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#FDDECB] rounded-xl"
          >
            <Plus size={14} /> Add step
          </button>
        </div>

        <div className="grid grid-cols-[200px_1fr] gap-5 items-start">
          <div className="space-y-1.5">
            {steps.map((s, i) => (
              <button
                key={i}
                onClick={() => setActive(i)}
                className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${i === active ? "border-[#C94C1E] bg-[#FEF3EE]/60" : "border-slate-200 bg-white hover:bg-slate-50"}`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${i === active ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-500"}`}>{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-semibold text-slate-800 truncate">{STEP_LABELS[s.type]}</span>
                    <span className="block text-[10.5px] text-slate-400">{s.delayDays === 0 ? "immediately" : `after ${s.delayDays} day${s.delayDays === 1 ? "" : "s"}`}</span>
                  </span>
                  {steps.length > 1 && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); setSteps((p) => p.filter((_, j) => j !== i)); setActive(0); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setSteps((p) => p.filter((_, j) => j !== i)); setActive(0); } }}
                      className="p-1 rounded text-slate-300 hover:text-rose-600 shrink-0"
                    ><Trash2 size={12} /></span>
                  )}
                </div>
              </button>
            ))}
          </div>

          {cur && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Step type</label>
                  <select
                    value={cur.type}
                    onChange={(e) => patch(active, { type: e.target.value as StepType })}
                    className="text-[12.5px] font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
                  >
                    {(Object.keys(STEP_LABELS) as StepType[]).map((t) => <option key={t} value={t}>{STEP_LABELS[t]}</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-1.5 text-[12px] text-slate-500">
                  <Clock size={13} /> wait
                  <input
                    type="number" min={0} max={100} value={cur.delayDays}
                    onChange={(e) => patch(active, { delayDays: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-16 px-2 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg text-center"
                  />
                  days
                </div>
                {needsMessage(cur.type) && (
                  <button
                    onClick={() => { void loadTemplates(); setTplOpen(true); }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#FDDECB] rounded-lg"
                  >
                    <Sparkles size={13} /> Use a template
                  </button>
                )}
              </div>

              {cur.type === "INMAIL" && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">InMail subject</label>
                  <input value={cur.subject} onChange={(e) => patch(active, { subject: e.target.value })} className={inputCls} placeholder="Subject line" />
                </div>
              )}

              {needsMessage(cur.type) ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Message
                    {cur.type === "CONNECTION_REQUEST" && <span className="font-normal normal-case text-slate-400"> — optional note, 300 characters max</span>}
                  </label>
                  <textarea
                    value={cur.message}
                    onChange={(e) => patch(active, { message: e.target.value })}
                    rows={10}
                    maxLength={cur.type === "CONNECTION_REQUEST" ? 300 : undefined}
                    placeholder="Write the message. Use {{firstName}}, {{companyName}} to personalise."
                    className="w-full px-3.5 py-3 text-[13.5px] leading-relaxed border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E] resize-y"
                  />
                  <p className="text-[11px] text-slate-400 mt-1.5">{cur.message.length} characters{cur.type === "CONNECTION_REQUEST" ? " / 300" : ""}</p>
                </div>
              ) : (
                <p className="text-[12.5px] text-slate-500 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                  {STEP_LABELS[cur.type]} is an action, not a message — nothing to write for this step.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {tplOpen && (
        <TemplatePickerModal
          templates={templates}
          folders={tplFolders}
          loading={tplLoading}
          onPick={(t) => {
            // LinkedIn messages are plain text; the library stores HTML bodies, so the
            // template is flattened to what someone would actually type in the box.
            patch(active, { message: htmlToReadableText(t.body || ""), subject: t.subject || "" });
            setTplOpen(false);
          }}
          onClose={() => setTplOpen(false)}
        />
      )}

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={15} /> Back</GhostBtn>
        <PrimaryBtn onClick={onNext}>Save &amp; Next <ChevronRight size={15} /></PrimaryBtn>
      </BottomBar>
    </div>
  );
}

// ── Step 3: setup ───────────────────────────────────────────────────────────

function SetupRow({ done, title, subtitle, action, onClick }: { done: boolean; title: string; subtitle: string; action: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 hover:border-[#C94C1E] transition-colors text-left">
      <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-400"}`}>
        {done ? <Check size={15} /> : <Clock size={14} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold text-slate-900">{title}</span>
        <span className="block text-[12px] text-slate-500 mt-0.5 truncate">{subtitle}</span>
      </span>
      <span className="text-[12.5px] font-semibold text-[#C94C1E] shrink-0">{action}</span>
    </button>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[82vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} className="px-3 py-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-700">Close</button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </>
  );
}

function SetupStep({ name, setName, clientName, senders, accountIds, setAccountIds, schedule, setSchedule, sendersLoading, onBack, onNext }: {
  name: string; setName: (s: string) => void; clientName: string;
  senders: Sender[]; accountIds: Set<number>; setAccountIds: (fn: (prev: Set<number>) => Set<number>) => void;
  schedule: Schedule; setSchedule: (fn: (prev: Schedule) => Schedule) => void;
  sendersLoading: boolean; onBack: () => void; onNext: () => void;
}) {
  const [modal, setModal] = useState<null | "senders" | "schedule">(null);
  const senderNames = senders.filter((s) => accountIds.has(s.id)).map((s) => s.name);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mb-4">
          <h1 className="text-lg font-bold text-slate-900">Set up the campaign</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">Who it sends from, and when.</p>
        </div>

        <div className="space-y-3 max-w-3xl">
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Campaign name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder={defaultCampaignName(clientName)} />
          </div>

          <SetupRow
            done={accountIds.size > 0}
            title="Sender accounts"
            subtitle={sendersLoading ? "Loading connected LinkedIn accounts…" : accountIds.size > 0 ? senderNames.join(", ") : "Pick the LinkedIn profiles this campaign sends from"}
            action={accountIds.size > 0 ? "Change" : "Select"}
            onClick={() => setModal("senders")}
          />

          <SetupRow
            done
            title="Schedule"
            subtitle={scheduleSummary(schedule)}
            action="Edit"
            onClick={() => setModal("schedule")}
          />
        </div>
      </div>

      {modal === "senders" && (
        <Modal title="Sender accounts" onClose={() => setModal(null)}>
          {sendersLoading ? (
            <p className="text-[12.5px] text-slate-400">Loading…</p>
          ) : senders.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">No connected LinkedIn accounts found. Connect one in the LinkedIn sending platform first.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {senders.map((s) => {
                const on = accountIds.has(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => setAccountIds((p) => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left border transition-colors ${on ? "border-[#C94C1E] bg-[#FEF3EE]/60" : "border-slate-200 hover:bg-slate-50"}`}
                  >
                    <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-transparent"}`}><Check size={12} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-800 truncate">{s.name}</span>
                      <span className="block text-[11px] text-slate-400 truncate">{s.authIsValid ? "Connected" : "Auth invalid"}{s.activeCampaigns ? ` · ${s.activeCampaigns} active` : ""}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Modal>
      )}

      {modal === "schedule" && (
        <Modal title="Schedule settings" onClose={() => setModal(null)}>
          <div className="space-y-5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Sending window</label>
              <div className="flex items-center gap-2 flex-wrap">
                <input type="time" value={schedule.dailyStartTime.slice(0, 5)} onChange={(e) => setSchedule((s) => ({ ...s, dailyStartTime: `${e.target.value}:00` }))} className="px-3 py-2 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E]" />
                <span className="text-[12.5px] text-slate-400">to</span>
                <input type="time" value={schedule.dailyEndTime.slice(0, 5)} onChange={(e) => setSchedule((s) => ({ ...s, dailyEndTime: `${e.target.value}:00` }))} className="px-3 py-2 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E]" />
                <select value={schedule.timeZoneId} onChange={(e) => setSchedule((s) => ({ ...s, timeZoneId: e.target.value }))} className="px-3 py-2 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E]">
                  {(COMMON_TZ.includes(schedule.timeZoneId) ? COMMON_TZ : [schedule.timeZoneId, ...COMMON_TZ]).map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Active days</label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {WEEKDAYS.map((d) => {
                  const on = schedule[d.key] as boolean;
                  return (
                    <button key={String(d.key)} onClick={() => setSchedule((s) => ({ ...s, [d.key]: !s[d.key] }))} className={`px-3 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${on ? "border-[#C94C1E] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={15} /> Back</GhostBtn>
        <PrimaryBtn onClick={onNext}>Save &amp; Next <ChevronRight size={15} /></PrimaryBtn>
      </BottomBar>
    </div>
  );
}

// ── Step 4: review ──────────────────────────────────────────────────────────

function FinalReviewStep({ name, senders, accountIds, listName, listCount, steps, schedule, launch, setLaunch, saving, error, onBack, onSubmit }: {
  name: string; senders: Sender[]; accountIds: Set<number>;
  listName: string; listCount: number; steps: LiStep[]; schedule: Schedule;
  launch: boolean; setLaunch: (v: boolean) => void;
  saving: boolean; error: string; onBack: () => void; onSubmit: () => void;
}) {
  const senderNames = senders.filter((s) => accountIds.has(s.id)).map((s) => s.name);
  const written = steps.filter((s) => !needsMessage(s.type) || s.message.trim());
  const blockers: string[] = [];
  if (!name.trim()) blockers.push("The campaign has no name.");
  if (accountIds.size === 0) blockers.push("No sender account is selected.");
  if (listCount === 0) blockers.push("The lead list is empty — nothing will send.");
  if (written.length === 0) blockers.push("No sequence step has any content.");
  if (!WEEKDAYS.some((d) => schedule[d.key])) blockers.push("No sending days are enabled.");

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mb-4">
          <h1 className="text-lg font-bold text-slate-900">Final review</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">Everything this campaign will do, before it does it.</p>
        </div>

        <div className="max-w-3xl space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 space-y-3">
            <ReviewRow label="Campaign" value={name || "—"} />
            <ReviewRow label="Channel" value={<span className="inline-flex items-center gap-1.5"><Users size={13} className="text-[#C94C1E]" /> LinkedIn</span>} />
            <ReviewRow label="Senders" value={senderNames.length ? senderNames.join(", ") : "—"} warn={senderNames.length ? "" : "Pick at least one sender"} />
            <ReviewRow
              label="Leads"
              value={`${listCount.toLocaleString()} in ${listName}`}
              warn={listCount === 0 ? "Empty — the campaign will not send until it has leads" : ""}
            />
            <ReviewRow label="Sequence" value={`${steps.length} step${steps.length === 1 ? "" : "s"}: ${steps.map((s) => STEP_LABELS[s.type]).join(" → ")}`} />
            <ReviewRow label="Schedule" value={scheduleSummary(schedule)} />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
              <Send size={14} className="text-[#C94C1E]" />
              <h3 className="text-[13.5px] font-bold text-slate-900">Sequence</h3>
            </div>
            <ul className="divide-y divide-slate-100">
              {steps.map((s, i) => (
                <li key={i} className="px-5 py-3">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold flex items-center justify-center">{i + 1}</span>
                    <span className="text-[12.5px] font-semibold text-slate-800">{STEP_LABELS[s.type]}</span>
                    <span className="text-[11px] text-slate-400 inline-flex items-center gap-1"><Calendar size={11} /> {s.delayDays === 0 ? "immediately" : `after ${s.delayDays} day${s.delayDays === 1 ? "" : "s"}`}</span>
                  </div>
                  {needsMessage(s.type) && (
                    <p className="text-[12px] text-slate-600 line-clamp-3 whitespace-pre-wrap">{s.message.trim() || <span className="text-amber-600">No content yet</span>}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {blockers.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
              <p className="text-[12.5px] font-bold text-amber-800 flex items-center gap-1.5"><AlertTriangle size={14} /> Before this can run</p>
              <ul className="mt-1.5 space-y-1 text-[12.5px] text-amber-800 list-disc list-inside">
                {blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          )}

          <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 cursor-pointer">
            <input type="checkbox" checked={launch} onChange={(e) => setLaunch(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#C94C1E]" />
            <span>
              <span className="block text-[13.5px] font-semibold text-slate-900">Launch as soon as it is created</span>
              <span className="block text-[12px] text-slate-500 mt-0.5">Leave this off to save it as a draft and start it yourself later.</span>
            </span>
          </label>

          {error && <p className="text-[12.5px] text-rose-600">{error}</p>}
        </div>
      </div>

      <BottomBar>
        <GhostBtn onClick={onBack}><ArrowLeft size={15} /> Back</GhostBtn>
        <PrimaryBtn onClick={onSubmit} disabled={saving || blockers.length > 0}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : launch ? <Play size={14} /> : <Check size={14} />}
          {saving ? "Creating…" : launch ? "Create & launch" : "Create campaign"}
        </PrimaryBtn>
      </BottomBar>
    </div>
  );
}

// ── The wizard ──────────────────────────────────────────────────────────────

export default function LinkedInCampaignWizard({ projectId, clientName, actorEmail, senders, lists, resourcesLoading, onReloadResources, onClose, onCreated }: {
  projectId: string;
  clientName: string;
  actorEmail: string;
  senders: Sender[];
  lists: LeadList[];
  resourcesLoading: boolean;
  onReloadResources: () => Promise<void>;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [step, setStep] = useState<LiStepKey>("leads");
  const [done, setDone] = useState<Set<LiStepKey>>(new Set());
  const [name, setName] = useState(() => defaultCampaignName(clientName));
  const [accountIds, setAccountIds] = useState<Set<number>>(new Set());
  const [listId, setListId] = useState<number | null>(null);
  const [staged, setStaged] = useState<LeadInput[]>([]);
  const [sourceByKey, setSourceByKey] = useState<Record<string, "verified" | "watchlist">>({});
  const [steps, setSteps] = useState<LiStep[]>([
    { type: "CONNECTION_REQUEST", message: "", subject: "", delayDays: 0 },
    { type: "MESSAGE", message: "", subject: "", delayDays: 1 },
  ]);
  const [schedule, setSchedule] = useState<Schedule>(DEFAULT_SCHEDULE);
  const [launch, setLaunch] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushError, setPushError] = useState("");
  const [importedCount, setImportedCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const stepIndex = LI_STEPS.findIndex((s) => s.key === step);
  const selectedList = lists.find((l) => l.id === listId) || null;
  const listName = selectedList?.name || name.trim() || defaultCampaignName(clientName);
  const listCount = (selectedList?.count ?? 0) + importedCount;

  const goTo = useCallback((k: LiStepKey) => {
    setDone((prev) => { const n = new Set(prev); n.add(step); return n; });
    setStep(k);
  }, [step]);
  const goNext = useCallback(() => {
    const next = LI_STEPS[Math.min(LI_STEPS.length - 1, stepIndex + 1)];
    goTo(next.key);
  }, [stepIndex, goTo]);
  const goBack = useCallback(() => setStep(LI_STEPS[Math.max(0, stepIndex - 1)].key), [stepIndex]);

  // The lead list is an implementation detail of the sending platform, not a decision
  // the operator should have to make — it is created on demand, named after the campaign.
  const ensureList = useCallback(async (): Promise<number | null> => {
    if (listId) return listId;
    const r = await fetch("/api/heyreach/campaigns", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, action: "createList", name: name.trim() || defaultCampaignName(clientName) }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't create the lead list");
    const id = Number(j?.list?.id);
    if (!Number.isFinite(id)) throw new Error("The sending platform did not return a lead list id");
    setListId(id);
    await onReloadResources();
    return id;
  }, [listId, actorEmail, name, clientName, onReloadResources]);

  const pushLeadsAndNext = useCallback(async () => {
    const reachable = staged.filter((l) => reachableOn(l, CHANNEL));
    setPushError("");
    if (reachable.length === 0) { goNext(); return; }
    setPushing(true);
    try {
      const id = await ensureList();
      const profileUrls = reachable
        .map((l) => `${[l.first_name, l.last_name].filter(Boolean).join(" ")}, ${(l.linkedin_url || "").trim()}`)
        .join("\n");
      const r = await fetch("/api/heyreach/campaigns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, action: "addLeads", listId: id, profileUrls }),
      });
      const j = await r.json();
      if (!r.ok) { setPushError(j.error || "Failed to add leads"); return; }
      const added = j.addedLeadsCount ?? 0, updated = j.updatedLeadsCount ?? 0;
      const invalid = j.invalidCount ?? 0, noName = j.noNameCount ?? 0;
      if (added === 0 && updated === 0) {
        const skips = [invalid ? `${invalid} invalid URL` : "", noName ? `${noName} missing a name` : ""].filter(Boolean).join(", ");
        setPushError(`No leads were added${skips ? ` — skipped ${skips}` : ""}. Check the selected leads have valid LinkedIn profile URLs.`);
        return;
      }
      setImportedCount((n) => n + added + updated);
      setStaged([]);
      setSourceByKey({});
      await onReloadResources();
      goNext();
    } catch (e) {
      setPushError(e instanceof Error ? e.message : "Failed to add leads");
    } finally { setPushing(false); }
  }, [staged, ensureList, actorEmail, onReloadResources, goNext]);

  async function submit() {
    setSaving(true); setError("");
    try {
      const id = listId ?? (await ensureList());
      const cleanSteps = steps.filter((s) => !needsMessage(s.type) || s.type === "CONNECTION_REQUEST" || s.message.trim());
      const r = await fetch("/api/heyreach/campaigns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail, action: "create", projectId,
          name: name.trim() || defaultCampaignName(clientName),
          linkedInAccountIds: Array.from(accountIds),
          linkedInUserListId: Number(id),
          steps: cleanSteps.map((s) => ({ type: s.type, message: s.message, subject: s.subject, delayDays: s.delayDays })),
          schedule, launch,
        }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Failed to create campaign"); return; }
      if (launch && j.launched === false && j.launchError) { setError(`Campaign created but not launched: ${j.launchError}`); return; }
      onCreated();
    } catch { setError("Failed to create campaign"); } finally { setSaving(false); }
  }

  useEffect(() => { if (!senders.length) return; setAccountIds((p) => (p.size ? p : new Set())); }, [senders]);

  return (
    <div className="fixed inset-0 z-50 bg-[#F8F9FA] flex flex-col">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center gap-4">
        <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" title="Back to campaigns"><ArrowLeft size={18} /></button>
        <div className="h-9 w-9 rounded-xl bg-[#C94C1E] flex items-center justify-center flex-shrink-0"><Megaphone size={16} className="text-white" /></div>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-[300px] max-w-[36vw] px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
          placeholder={defaultCampaignName(clientName)}
        />
        <div className="flex-1 flex items-center justify-center">
          <Stepper steps={LI_STEPS} step={step} done={done} onJump={(k) => setStep(k)} />
        </div>
        <div className="w-[300px] max-w-[36vw] flex items-center justify-end">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#C94C1E] bg-[#C94C1E]/10 px-2.5 py-1 rounded-lg">
            <Users size={12} /> LinkedIn
          </span>
        </div>
      </header>

      <div className="flex-1 overflow-hidden">
        {step === "leads" && (
          <ImportLeadsStep
            projectId={projectId}
            actorEmail={actorEmail}
            staged={staged}
            setStaged={setStaged}
            sourceByKey={sourceByKey}
            setSourceByKey={setSourceByKey}
            importedCount={importedCount}
            listName={listName}
            pushing={pushing}
            pushError={pushError}
            onNext={pushLeadsAndNext}
          />
        )}
        {step === "sequences" && (
          <SequencesStep
            projectId={projectId}
            actorEmail={actorEmail}
            steps={steps}
            setSteps={setSteps}
            onBack={goBack}
            onNext={goNext}
          />
        )}
        {step === "setup" && (
          <SetupStep
            name={name}
            setName={setName}
            clientName={clientName}
            senders={senders}
            accountIds={accountIds}
            setAccountIds={setAccountIds}
            schedule={schedule}
            setSchedule={setSchedule}
            sendersLoading={resourcesLoading}
            onBack={goBack}
            onNext={goNext}
          />
        )}
        {step === "review" && (
          <FinalReviewStep
            name={name}
            senders={senders}
            accountIds={accountIds}
            listName={listName}
            listCount={listCount}
            steps={steps}
            schedule={schedule}
            launch={launch}
            setLaunch={setLaunch}
            saving={saving}
            error={error}
            onBack={goBack}
            onSubmit={() => void submit()}
          />
        )}
      </div>
    </div>
  );
}
