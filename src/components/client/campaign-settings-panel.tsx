"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import RegionPicker from "@/components/client/region-picker";
import { offsetLabel, timezoneOptions } from "@/lib/send-regions";
import { X, Loader2, Mail, Layers, Calendar, Users, Power, Plus, Trash2, Check, Search, Play, Pause, Square, Zap, AlertTriangle, Database, ClipboardPaste, Upload, ArrowRight, RefreshCw, Eye, Code, ChevronLeft } from "lucide-react";

type EmailAccount = {
  id: number;
  from_email?: string;
  from_name?: string;
  message_per_day?: number;
  warmup_details?: { warmup_reputation?: string; status?: string };
  daily_sent_count?: number;
};

type SequenceStep = { step: number; delayDays: number; subject: string; body: string };

type SmartleadSequenceRaw = {
  id?: number;
  seq_number?: number;
  seq_delay_details?: { delay_in_days?: number; delayInDays?: number } | null;
  subject?: string;
  email_body?: string;
  sequence_variants?: Array<{ subject?: string; email_body?: string }>;
  seq_variants?: Array<{ subject?: string; email_body?: string }>;
};

type LeadInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
};

type StoredLeadRow = { id: string; extras?: Record<string, string> };

type Tab = "mailboxes" | "sequence" | "schedule" | "leads" | "status";

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];


const inputCls = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]";

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"' && inQuotes) { cur += '"'; i++; continue; }
    if (ch === '"') { inQuotes = !inQuotes; continue; }
    if (ch === "," && !inQuotes) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function parseCsvText(text: string): LeadInput[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const headerLine = lines[0];
  const looksLikeHeader = /email/i.test(headerLine) && headerLine.includes(",");
  if (!looksLikeHeader) {
    const out: LeadInput[] = [];
    for (const line of lines) {
      const e = line.split(",")[0].trim();
      if (isEmail(e)) out.push({ email: e.toLowerCase() });
    }
    return out;
  }
  const headers = splitCsvLine(headerLine).map((h) => h.toLowerCase().trim());
  const rows: LeadInput[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = (cells[idx] || "").trim(); });
    const email = (obj.email || obj["email address"] || "").toLowerCase();
    if (!isEmail(email)) continue;
    rows.push({
      email,
      first_name: obj["first name"] || obj.first_name,
      last_name: obj["last name"] || obj.last_name,
      company_name: obj["company name"] || obj.company || obj.company_name,
      phone_number: obj.phone || obj["phone number"],
    });
  }
  return rows;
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

export default function CampaignSettingsPanel({
  smartleadCampaignId,
  campaignName,
  projectId,
  actorEmail,
  onClose,
  onChanged,
}: {
  smartleadCampaignId: number;
  campaignName: string;
  projectId: string;
  actorEmail: string;
  onClose: () => void;
  onChanged?: (hint?: { status?: "planning" | "active" | "paused" | "completed" | "archived" }) => void;
}) {
  const [tab, setTab] = useState<Tab>("sequence");

  const tabs: Array<{ key: Tab; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
    { key: "sequence", label: "Email Sequence", icon: Layers },
    { key: "schedule", label: "Schedule & Timing", icon: Calendar },
    { key: "mailboxes", label: "Mailboxes", icon: Mail },
    { key: "leads", label: "Add Leads", icon: Users },
    { key: "status", label: "Status", icon: Power },
  ];

  return (
    <>
      <div className="fixed inset-0 z-50 bg-white flex flex-col">
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#8B2E3A] flex items-center gap-1.5">
              <button onClick={onClose} className="inline-flex items-center gap-1 text-slate-500 hover:text-[#8B2E3A] mr-1"><ChevronLeft size={13} /> Back</button>
              Campaign settings
            </p>
            <h2 className="text-lg font-bold text-slate-900 truncate">{campaignName}</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">Campaign #{smartleadCampaignId}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 min-h-0 grid grid-cols-[200px_1fr]">
          <nav className="border-r border-slate-100 bg-slate-50/60 px-3 py-4 space-y-0.5 overflow-y-auto">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-[12.5px] rounded-lg transition-colors text-left ${
                    active ? "bg-[var(--select-fill)] text-[var(--select-ink)] font-semibold shadow-sm" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon size={13} className="shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="overflow-y-auto px-6 py-5">
            {tab === "sequence" && <SequenceTab smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} onChanged={onChanged} />}
            {tab === "schedule" && <ScheduleTab smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} onChanged={onChanged} />}
            {tab === "mailboxes" && <MailboxesTab smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} onChanged={onChanged} />}
            {tab === "leads" && <LeadsTab smartleadCampaignId={smartleadCampaignId} projectId={projectId} actorEmail={actorEmail} onChanged={onChanged} />}
            {tab === "status" && <StatusTab smartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} onChanged={onChanged} />}
          </div>
        </div>
      </div>
    </>
  );
}

function sanitizeEmailHtml(html: string): string {
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed\b[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/\son\w+\s*=\s*[^\s>]+/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightTokens(html: string): string {
  return html.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, '<span class="inline-block bg-[#8B2E3A]/10 text-[#8B2E3A] px-1 rounded font-semibold">{{$1}}</span>');
}

function renderEmailBody(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return '<span class="text-slate-400 italic">(empty body)</span>';
  const hasHtml = /<\/?[a-z][^>]*>/i.test(trimmed);
  const safe = hasHtml ? sanitizeEmailHtml(trimmed) : escapeHtml(trimmed).replace(/\n/g, "<br/>");
  return highlightTokens(safe);
}

function renderSubject(raw: string): string {
  const t = (raw || "").trim();
  if (!t) return '<span class="text-slate-400 italic">(empty — replies in same thread)</span>';
  return highlightTokens(escapeHtml(t));
}

function SequenceTab({ smartleadCampaignId, actorEmail, onChanged }: { smartleadCampaignId: number; actorEmail: string; onChanged?: () => void }) {
  const [steps, setSteps] = useState<SequenceStep[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState(false);
  const [viewMode, setViewMode] = useState<"preview" | "source">("preview");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/sequences?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(data.error || "Failed to load sequence"); setLoading(false); return; }
        const raw: SmartleadSequenceRaw[] = Array.isArray(data.sequences) ? data.sequences : [];
        const mapped: SequenceStep[] = raw.map((s, i) => {
          const variant = s.sequence_variants?.[0] || s.seq_variants?.[0];
          return {
            step: s.seq_number || i + 1,
            delayDays: s.seq_delay_details?.delay_in_days ?? s.seq_delay_details?.delayInDays ?? 0,
            subject: (variant?.subject ?? s.subject ?? "").trim(),
            body: (variant?.email_body ?? s.email_body ?? "").trim(),
          };
        }).sort((a, b) => a.step - b.step);
        setSteps(mapped.length > 0 ? mapped : [{ step: 1, delayDays: 0, subject: "", body: "" }]);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [smartleadCampaignId, actorEmail]);

  function update(i: number, patch: Partial<SequenceStep>) {
    setSteps((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }
  function addStep() {
    setSteps((prev) => [...prev, { step: prev.length + 1, delayDays: 2, subject: "", body: "" }]);
  }
  function removeStep(i: number) {
    setSteps((prev) => prev.filter((_, idx) => idx !== i).map((s, idx) => ({ ...s, step: idx + 1 })));
  }

  async function save() {
    const cleaned = steps
      .map((s, i) => ({ ...s, step: i + 1 }))
      .filter((s) => s.subject.trim() || s.body.trim());
    if (cleaned.length === 0) { alert("Add at least one step with a subject or body."); return; }
    setSaving(true);
    setSavedAt(false);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/sequences`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, steps: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setSavedAt(true);
      onChanged?.();
      setTimeout(() => setSavedAt(false), 2500);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save sequence");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 text-sm text-rose-700">{error}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Email sequence</h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">{steps.length} step{steps.length === 1 ? "" : "s"} · saves replace the current live sequence.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-[11px] font-semibold" role="tablist" aria-label="Body view mode">
            <button
              type="button"
              onClick={() => setViewMode("preview")}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 ${viewMode === "preview" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-white text-slate-600 hover:bg-slate-50"}`}
              title="See how the recipient will read the email"
            >
              <Eye size={11} /> Client view
            </button>
            <button
              type="button"
              onClick={() => setViewMode("source")}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 border-l border-slate-200 ${viewMode === "source" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-white text-slate-600 hover:bg-slate-50"}`}
              title="Edit raw HTML"
            >
              <Code size={11} /> HTML source
            </button>
          </div>
          <button type="button" onClick={addStep} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] rounded-lg">
            <Plus size={12} /> Add step
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {steps.map((s, i) => (
          <div key={i} className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[12px] font-bold text-slate-700">Step {i + 1}</p>
              {steps.length > 1 && (
                <button type="button" onClick={() => removeStep(i)} className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-white" title="Remove step">
                  <Trash2 size={12} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[100px_1fr] gap-2 mb-2 items-start">
              <div>
                <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">Delay (days)</label>
                <input type="number" min={0} value={s.delayDays} onChange={(e) => update(i, { delayDays: Math.max(0, Number(e.target.value) || 0) })} className={inputCls} disabled={i === 0} />
                {i === 0 && <p className="text-[9.5px] text-slate-400 mt-0.5">First step sends immediately.</p>}
              </div>
              <div>
                <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">Subject</label>
                <input value={s.subject} onChange={(e) => update(i, { subject: e.target.value })} className={inputCls} placeholder={i === 0 ? "Subject line" : "Subject (or empty to reply in same thread)"} />
              </div>
            </div>
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">Body</label>
              {viewMode === "preview" ? (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60">
                    <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">Subject</p>
                    <p
                      className="text-[13px] font-semibold text-slate-900 mt-0.5"
                      dangerouslySetInnerHTML={{ __html: renderSubject(s.subject) }}
                    />
                  </div>
                  <div
                    className="px-4 py-4 text-[13px] text-slate-700 leading-relaxed max-h-[420px] overflow-y-auto break-words"
                    style={{ wordBreak: "break-word" }}
                    dangerouslySetInnerHTML={{ __html: renderEmailBody(s.body) }}
                  />
                  <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/60 text-[10px] text-slate-500">
                    This is how the recipient will read the email. Tokens like <span className="bg-[#8B2E3A]/10 text-[#8B2E3A] px-1 rounded font-semibold">{`{{first_name}}`}</span> are replaced with each lead&apos;s data at send time.
                  </div>
                </div>
              ) : (
                <textarea value={s.body} onChange={(e) => update(i, { body: e.target.value })} rows={6} className={`${inputCls} resize-y font-mono text-[12px]`} placeholder="Email body… use {{first_name}}, {{company_name}}, etc." />
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        {savedAt && <span className="text-[11.5px] text-emerald-600 font-semibold">✓ Saved</span>}
        <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-lg">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          {saving ? "Saving…" : "Save sequence"}
        </button>
      </div>
    </div>
  );
}

function ScheduleTab({ smartleadCampaignId, actorEmail, onChanged }: { smartleadCampaignId: number; actorEmail: string; onChanged?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const [timezone, setTimezone] = useState("UTC");
  const [days, setDays] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));
  const [startHour, setStartHour] = useState("09:00");
  const [endHour, setEndHour] = useState("17:00");
  const [minGap, setMinGap] = useState<number>(10);
  const [dailyCap, setDailyCap] = useState<number>(50);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/schedule?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled || !data?.schedule) return;
        const s = data.schedule;
        if (s.timezone) setTimezone(s.timezone);
        if (Array.isArray(s.days_of_the_week) && s.days_of_the_week.length) setDays(new Set(s.days_of_the_week));
        if (s.start_hour) setStartHour(String(s.start_hour));
        if (s.end_hour) setEndHour(String(s.end_hour));
        if (s.min_time_btw_emails != null) setMinGap(Number(s.min_time_btw_emails));
        if (s.max_new_leads_per_day != null) setDailyCap(Number(s.max_new_leads_per_day));
      } catch {}
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [smartleadCampaignId, actorEmail]);

  function toggleDay(d: number) {
    setDays((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  }

  async function save() {
    setSaving(true);
    setSavedAt(false);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail,
          schedule: {
            timezone,
            days_of_the_week: Array.from(days).sort((a, b) => a - b),
            start_hour: startHour,
            end_hour: endHour,
            min_time_btw_emails: minGap,
            max_new_leads_per_day: dailyCap,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setSavedAt(true);
      onChanged?.();
      setTimeout(() => setSavedAt(false), 2500);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save schedule");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Schedule & timing</h3>
        <p className="text-[11.5px] text-slate-500 mt-0.5">Control when the campaign is allowed to send and how many leads enter per day.</p>
      </div>

      <RegionPicker timezone={timezone} start={startHour} end={endHour}
        onPick={(r) => { setTimezone(r.tz); setStartHour(r.start); setEndHour(r.end); }} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Timezone">
          <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={inputCls}>
            {timezoneOptions(timezone).map((t) => <option key={t} value={t}>{t} ({offsetLabel(t)})</option>)}
          </select>
        </Field>
        <Field label="Daily cap (new leads/day)">
          <input type="number" min={1} value={dailyCap} onChange={(e) => setDailyCap(Math.max(1, Number(e.target.value) || 0))} className={inputCls} />
        </Field>
        <Field label="Start hour">
          <input type="time" value={startHour} onChange={(e) => setStartHour(e.target.value)} className={inputCls} />
        </Field>
        <Field label="End hour">
          <input type="time" value={endHour} onChange={(e) => setEndHour(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Min gap between emails (minutes)">
          <input type="number" min={1} value={minGap} onChange={(e) => setMinGap(Math.max(1, Number(e.target.value) || 0))} className={inputCls} />
        </Field>
      </div>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Sending days</p>
        <div className="flex items-center gap-1.5 flex-wrap">
          {DAYS.map((d) => {
            const on = days.has(d.value);
            return (
              <button key={d.value} type="button" onClick={() => toggleDay(d.value)} className={`px-3 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${
                on ? "bg-[var(--select-fill)] text-[var(--select-ink)] border-[var(--select-border)]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}>{d.label}</button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        {savedAt && <span className="text-[11.5px] text-emerald-600 font-semibold">✓ Saved</span>}
        <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 text-white text-sm font-semibold rounded-lg">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          {saving ? "Saving…" : "Save schedule"}
        </button>
      </div>
    </div>
  );
}

function MailboxesTab({ smartleadCampaignId, actorEmail, onChanged }: { smartleadCampaignId: number; actorEmail: string; onChanged?: () => void }) {
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [assigned, setAssigned] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState(false);

  const reload = useMemo(() => async () => {
    setLoading(true);
    setError("");
    try {
      const [allRes, assignedRes] = await Promise.all([
        fetch(`/api/smartlead/email-accounts?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
        fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
      ]);
      const allData = await allRes.json();
      const assignedData = await assignedRes.json();
      if (!allRes.ok) { setError(allData.error || "Failed to load mailboxes"); return; }
      const list: EmailAccount[] = allData.accounts || [];
      setAccounts(list);
      const already = new Set<number>((assignedData?.accounts || []).map((a: EmailAccount) => Number(a.id)).filter((n: number) => Number.isFinite(n)));
      setAssigned(already);
      setSelected(new Set(already));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [smartleadCampaignId, actorEmail]);

  useEffect(() => { void reload(); }, [reload]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return accounts;
    return accounts.filter((a) => (a.from_email || "").toLowerCase().includes(q) || (a.from_name || "").toLowerCase().includes(q));
  }, [accounts, search]);

  function toggle(id: number) {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function selectAllVisible() {
    setSelected((prev) => { const n = new Set(prev); for (const a of filtered) n.add(a.id); return n; });
  }

  async function save() {
    const toAssign = Array.from(selected).filter((id) => !assigned.has(id));
    if (toAssign.length === 0) { alert("No new mailboxes to assign."); return; }
    setSaving(true);
    setSavedAt(false);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, email_account_ids: toAssign }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Assign failed");
      setSavedAt(true);
      onChanged?.();
      setTimeout(() => setSavedAt(false), 2500);
      await reload();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to assign mailboxes");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 text-sm text-rose-700">{error}</div>;

  const totalDaily = Array.from(selected).reduce((sum, id) => sum + (accounts.find((a) => a.id === id)?.message_per_day || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Mailboxes</h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            {assigned.size} assigned · {selected.size} selected · {accounts.length} available
            {totalDaily > 0 && <span className="ml-2 text-slate-700 font-semibold">~{totalDaily.toLocaleString()}/day combined capacity</span>}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="w-full pl-8 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20" />
        </div>
        <button onClick={selectAllVisible} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Select visible</button>
      </div>

      <div className="border border-slate-200 rounded-xl overflow-hidden">
        <div className="max-h-[44vh] overflow-y-auto divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400">No mailboxes match.</div>
          ) : filtered.map((a) => {
            const checked = selected.has(a.id);
            const wasAssigned = assigned.has(a.id);
            const rep = a.warmup_details?.warmup_reputation || "";
            return (
              <label key={a.id} className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-50/80 ${checked ? "bg-[var(--select-soft)]" : ""}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(a.id)} className="h-4 w-4 accent-[var(--select)]" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-slate-900 truncate">{a.from_email || `#${a.id}`}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {a.from_name || "—"}
                    {a.message_per_day != null && <span className="ml-2">· {a.message_per_day}/day</span>}
                    {a.daily_sent_count != null && <span className="ml-2">· sent today {a.daily_sent_count}</span>}
                  </p>
                </div>
                {rep && <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Warmup {rep}</span>}
                {wasAssigned && <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">Assigned</span>}
              </label>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        {savedAt && <span className="text-[11.5px] text-emerald-600 font-semibold">✓ Saved</span>}
        <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 text-white text-sm font-semibold rounded-lg">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          {saving ? "Assigning…" : "Assign selected"}
        </button>
      </div>
    </div>
  );
}

function LeadsTab({ smartleadCampaignId, projectId, actorEmail, onChanged }: { smartleadCampaignId: number; projectId: string; actorEmail: string; onChanged?: () => void }) {
  const [source, setSource] = useState<"existing" | "paste" | "upload">("paste");
  const [stagedLeads, setStagedLeads] = useState<LeadInput[]>([]);
  const [pushing, setPushing] = useState(false);
  const [result, setResult] = useState("");

  async function push() {
    if (stagedLeads.length === 0) return;
    setPushing(true);
    setResult("");
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, leads: stagedLeads }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Push failed");
      const r = data.result || {};
      const added = r.upload_count ?? r.total_leads ?? data.submitted ?? 0;
      const dupes = r.already_added_to_campaign ?? r.duplicate_count ?? 0;
      const invalid = r.invalid_email_count ?? 0;
      setResult(`Added ${added} · ${dupes} duplicates · ${invalid} invalid`);
      setStagedLeads([]);
      onChanged?.();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to push leads");
    } finally {
      setPushing(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Add leads</h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            {stagedLeads.length > 0 ? <><strong className="text-slate-700">{stagedLeads.length}</strong> staged</> : "Pick a source on the left to stage leads."}
            {result && <span className="ml-3 text-emerald-600 font-semibold">✓ {result}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setStagedLeads([])} disabled={stagedLeads.length === 0} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:text-slate-300 rounded-lg">Clear staged</button>
          <button onClick={push} disabled={stagedLeads.length === 0 || pushing} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-[12px] font-semibold rounded-lg">
            {pushing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
            {pushing ? "Pushing…" : `Push ${stagedLeads.length} to Campaign`}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[160px_1fr] gap-4">
        <nav className="space-y-1">
          {([
            { key: "existing" as const, label: "Client leads", icon: Database },
            { key: "paste" as const, label: "Paste emails", icon: ClipboardPaste },
            { key: "upload" as const, label: "Upload CSV", icon: Upload },
          ]).map((t) => {
            const Icon = t.icon;
            const active = source === t.key;
            return (
              <button key={t.key} onClick={() => setSource(t.key)} className={`w-full flex items-center gap-2 px-3 py-2 text-[12.5px] rounded-lg transition-colors ${
                active ? "bg-[var(--select-fill)] text-[var(--select-ink)] font-semibold" : "text-slate-700 hover:bg-slate-100"
              }`}>
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </nav>

        <div>
          {source === "existing" && <ExistingPanel projectId={projectId} actorEmail={actorEmail} onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
          {source === "paste" && <PastePanel onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
          {source === "upload" && <UploadPanel onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
        </div>
      </div>

      {stagedLeads.length > 0 && (
        <details className="bg-slate-50 border border-slate-200 rounded-lg">
          <summary className="cursor-pointer px-3 py-2 text-[11.5px] font-semibold text-slate-700">Preview staged leads ({stagedLeads.length})</summary>
          <div className="max-h-[180px] overflow-y-auto px-3 py-2 text-[11.5px] font-mono text-slate-600">
            {stagedLeads.slice(0, 200).map((l) => <div key={l.email}>{l.email}{l.first_name ? ` — ${l.first_name} ${l.last_name || ""}` : ""}{l.company_name ? ` · ${l.company_name}` : ""}</div>)}
            {stagedLeads.length > 200 && <div className="text-slate-400 mt-1">…and {stagedLeads.length - 200} more</div>}
          </div>
        </details>
      )}
    </div>
  );
}

function ExistingPanel({ projectId, actorEmail, onStage }: { projectId: string; actorEmail: string; onStage: (rows: LeadInput[]) => void }) {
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

  function toggle(id: string) {
    setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function pickAllVisible() {
    setPicked((prev) => { const next = new Set(prev); for (const r of filtered) next.add(r.id); return next; });
  }
  function stage() {
    if (!emailKey) { alert("Pick the column that holds email addresses."); return; }
    const firstKey = columns.find((c) => /first.*name/i.test(c.key) || /first.*name/i.test(c.label))?.key;
    const lastKey = columns.find((c) => /last.*name/i.test(c.key) || /last.*name/i.test(c.label))?.key;
    const coKey = columns.find((c) => /company|organization/i.test(c.key) || /company|organization/i.test(c.label))?.key;
    const phoneKey = columns.find((c) => /phone/i.test(c.key))?.key;
    const out: LeadInput[] = [];
    for (const r of rows) {
      if (!picked.has(r.id)) continue;
      const email = String(r.extras?.[emailKey] || "").trim().toLowerCase();
      if (!isEmail(email)) continue;
      out.push({
        email,
        first_name: firstKey ? r.extras?.[firstKey] : undefined,
        last_name: lastKey ? r.extras?.[lastKey] : undefined,
        company_name: coKey ? r.extras?.[coKey] : undefined,
        phone_number: phoneKey ? r.extras?.[phoneKey] : undefined,
      });
    }
    if (out.length === 0) { alert("No valid emails in selection."); return; }
    onStage(out);
    setPicked(new Set());
  }

  if (loading) return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  if (error) return <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-700"><AlertTriangle size={11} className="inline mr-1" /> {error}</div>;
  if (rows.length === 0) return <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No leads stored for this client. Use Paste or Upload instead.</div>;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search rows…" className="w-full pl-8 pr-3 py-1.5 text-[12.5px] border border-slate-200 rounded-lg" />
        </div>
        <select value={emailKey} onChange={(e) => setEmailKey(e.target.value)} className="px-2 py-1.5 text-[12px] border border-slate-200 rounded-lg bg-white">
          <option value="">Email column…</option>
          {columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <button onClick={pickAllVisible} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Select visible ({filtered.length})</button>
        <button onClick={stage} disabled={picked.size === 0} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg">Stage {picked.size > 0 ? `(${picked.size})` : ""}</button>
      </div>
      <div className="border border-slate-200 rounded-lg overflow-hidden">
        <div className="max-h-[260px] overflow-y-auto divide-y divide-slate-100">
          {filtered.slice(0, 500).map((r) => {
            const checked = picked.has(r.id);
            const email = emailKey ? r.extras?.[emailKey] : Object.values(r.extras || {}).find((v) => /^[^\s@]+@[^\s@]+/.test(String(v)));
            return (
              <label key={r.id} className={`flex items-center gap-3 px-3 py-1.5 cursor-pointer hover:bg-slate-50 ${checked ? "bg-[var(--select-soft)]" : ""}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(r.id)} className="h-3.5 w-3.5 accent-[var(--select)]" />
                <span className="text-[12px] text-slate-700 truncate">{String(email || "—")}</span>
              </label>
            );
          })}
          {filtered.length > 500 && <div className="px-3 py-1.5 text-[11px] text-slate-400">…showing first 500.</div>}
        </div>
      </div>
    </div>
  );
}

function PastePanel({ onStage }: { onStage: (rows: LeadInput[]) => void }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => parseCsvText(text), [text]);
  return (
    <div className="space-y-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className={`${inputCls} resize-none font-mono text-[12px]`}
        placeholder={"Paste one email per line, or CSV with header:\n\nemail,first name,last name,company name\nalice@acme.com,Alice,Lee,Acme"} />
      <div className="flex items-center justify-between">
        <p className="text-[11.5px] text-slate-500">{parsed.length} valid leads detected</p>
        <button onClick={() => { onStage(parsed); setText(""); }} disabled={parsed.length === 0} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg">
          Stage {parsed.length > 0 ? `(${parsed.length})` : ""}
        </button>
      </div>
    </div>
  );
}

function UploadPanel({ onStage }: { onStage: (rows: LeadInput[]) => void }) {
  const [parsed, setParsed] = useState<LeadInput[]>([]);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");

  function onFile(file: File) {
    setError("");
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const rows = parseCsvText(text);
      if (rows.length === 0) setError("No valid email rows found.");
      setParsed(rows);
    };
    reader.onerror = () => setError("Failed to read file.");
    reader.readAsText(file);
  }

  return (
    <div className="space-y-3">
      <label className="block border-2 border-dashed border-slate-200 rounded-xl px-6 py-10 text-center cursor-pointer hover:bg-slate-50 transition-colors">
        <Upload size={20} className="mx-auto text-slate-400 mb-2" />
        <p className="text-[12px] text-slate-600 font-semibold">{filename || "Click to choose a CSV file"}</p>
        <p className="text-[10.5px] text-slate-400 mt-0.5">Expected: email, first name, last name, company name</p>
        <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      </label>
      {error && <div className="bg-rose-50 border border-rose-200 rounded-lg p-2 text-[12px] text-rose-700">{error}</div>}
      {parsed.length > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-[11.5px] text-slate-500">{parsed.length} valid leads from <code>{filename}</code></p>
          <button onClick={() => { onStage(parsed); setParsed([]); setFilename(""); }} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg">Stage ({parsed.length})</button>
        </div>
      )}
    </div>
  );
}

type StatusKind = "active" | "paused" | "stopped" | "completed" | "draft" | "unknown";

function classifyStatus(raw: string): StatusKind {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return "unknown";
  if (s === "active" || s === "started" || s === "start" || s === "running" || s === "in_progress") return "active";
  if (s === "paused" || s === "pause") return "paused";
  if (s === "stopped" || s === "stop") return "stopped";
  if (s === "completed" || s === "complete" || s === "finished") return "completed";
  if (s === "draft" || s === "drafted") return "draft";
  return "unknown";
}

function statusLabel(kind: StatusKind): string {
  if (kind === "active") return "Active";
  if (kind === "paused") return "Paused";
  if (kind === "stopped") return "Stopped";
  if (kind === "completed") return "Completed";
  if (kind === "draft") return "Draft";
  return "Unknown";
}

function StatusTab({ smartleadCampaignId, actorEmail, onChanged }: { smartleadCampaignId: number; actorEmail: string; onChanged?: (hint?: { status?: "planning" | "active" | "paused" | "completed" | "archived" }) => void }) {
  const [busy, setBusy] = useState<"START" | "PAUSED" | "STOPPED" | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<string>("");
  const [fetching, setFetching] = useState(true);
  const [fetchError, setFetchError] = useState<string>("");

  const loadStatus = useCallback(async (forceFresh = false): Promise<string> => {
    setFetching(true);
    setFetchError("");
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/status?actor=${encodeURIComponent(actorEmail)}${forceFresh ? "&fresh=1" : ""}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load status");
      const local = String(data.localStatus || "");
      const display =
        local === "active" ? "ACTIVE" :
        local === "paused" ? "PAUSED" :
        local === "archived" ? "STOPPED" :
        local === "completed" ? "COMPLETED" :
        local === "planning" ? "DRAFTED" :
        String(data.status || "");
      setLiveStatus(display);
      setUpdatedAt(data.updatedAt || null);
      return local;
    } catch (e) {
      setFetchError(e instanceof Error ? e.message : "Failed to load status");
      return "";
    } finally {
      setFetching(false);
    }
  }, [smartleadCampaignId, actorEmail]);

  useEffect(() => { void loadStatus(false); }, [loadStatus]);

  async function setStatus(status: "START" | "PAUSED" | "STOPPED") {
    if (status === "STOPPED" && !confirm("Stopping a campaign cannot be undone for in-flight sends. Continue?")) return;
    const before = classifyStatus(liveStatus);
    setBusy(status);
    setLastAction("");
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      const localStatus = String(data.localStatus || "");
      const after: StatusKind =
        localStatus === "active" ? "active" :
        localStatus === "paused" ? "paused" :
        localStatus === "archived" ? "stopped" :
        localStatus === "completed" ? "completed" :
        localStatus === "planning" ? "draft" :
        status === "START" ? "active" : status === "PAUSED" ? "paused" : "stopped";
      const liveLabel = after === "active" ? "ACTIVE" : after === "paused" ? "PAUSED" : after === "stopped" ? "STOPPED" : after === "completed" ? "COMPLETED" : after === "draft" ? "DRAFTED" : (data.status || status);
      setLiveStatus(liveLabel);
      if (data.updatedAt !== undefined) setUpdatedAt(data.updatedAt || null);
      setLastAction(`${statusLabel(before)} → ${statusLabel(after)}`);
      const localStatusForParent: "planning" | "active" | "paused" | "completed" | "archived" =
        after === "active" ? "active" :
        after === "paused" ? "paused" :
        after === "stopped" ? "archived" :
        after === "completed" ? "completed" :
        after === "draft" ? "planning" :
        status === "START" ? "active" : status === "PAUSED" ? "paused" : "archived";
      onChanged?.({ status: localStatusForParent });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  const kind = classifyStatus(liveStatus);
  const statusBadgeClasses =
    kind === "active" ? "bg-emerald-100 text-emerald-800 border-emerald-200" :
    kind === "paused" ? "bg-amber-100 text-amber-800 border-amber-200" :
    kind === "stopped" ? "bg-rose-100 text-rose-800 border-rose-200" :
    kind === "completed" ? "bg-slate-200 text-slate-700 border-slate-300" :
    kind === "draft" ? "bg-[#F2D6DA] text-[var(--select)] border-[#E7B2B9]" :
    "bg-slate-100 text-slate-600 border-slate-200";
  const StatusIcon = kind === "active" ? Play : kind === "paused" ? Pause : kind === "stopped" ? Square : Power;
  const isActive = kind === "active";
  const isPaused = kind === "paused";
  const isStopped = kind === "stopped";
  const isCompleted = kind === "completed";

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Campaign status</h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">Start, pause, or stop sending. The change is applied immediately.</p>
        </div>
        <button onClick={async () => {
          const local = await loadStatus(true);
          const typed = (["planning","active","paused","completed","archived"] as const).find((x) => x === local);
          if (typed) onChanged?.({ status: typed });
        }} disabled={fetching || busy != null} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded disabled:opacity-50">
          <RefreshCw size={11} className={fetching ? "animate-spin" : ""} /> Sync
        </button>
      </div>

      <div className={`flex items-center justify-between gap-3 px-4 py-3 border rounded-xl ${statusBadgeClasses}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          {fetching ? <Loader2 size={16} className="animate-spin opacity-70" /> : <StatusIcon size={16} />}
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider opacity-70">Current status</p>
            <p className="text-[15px] font-bold leading-tight">{fetching && !liveStatus ? "Loading…" : statusLabel(kind)}{liveStatus && kind === "unknown" ? ` (${liveStatus})` : ""}</p>
          </div>
        </div>
        {updatedAt && (
          <div className="text-right shrink-0">
            <p className="text-[9.5px] font-bold uppercase tracking-wider opacity-70">Updated</p>
            <p className="text-[11px] font-semibold tabular-nums">{new Date(updatedAt).toLocaleString()}</p>
          </div>
        )}
      </div>

      {fetchError && (
        <div className="bg-rose-50 border border-rose-200 rounded p-2.5 text-[11.5px] text-rose-700">{fetchError}</div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button onClick={() => setStatus("START")} disabled={busy != null || isActive || isCompleted} className={`flex flex-col items-center gap-2 p-5 border rounded-xl transition-colors disabled:cursor-not-allowed ${isActive ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-300" : "bg-white border-emerald-200 hover:bg-emerald-50 disabled:opacity-40"}`}>
          {busy === "START" ? <Loader2 size={18} className="animate-spin text-emerald-600" /> : <Play size={18} className="text-emerald-600" />}
          <p className="text-[13px] font-bold text-emerald-700">{isActive ? "Active" : "Start"}</p>
          <p className="text-[10.5px] text-slate-500 text-center">{isActive ? "Campaign is sending now" : isCompleted ? "Already completed" : "Begin or resume sending"}</p>
        </button>
        <button onClick={() => setStatus("PAUSED")} disabled={busy != null || isPaused || isStopped || isCompleted} className={`flex flex-col items-center gap-2 p-5 border rounded-xl transition-colors disabled:cursor-not-allowed ${isPaused ? "bg-amber-50 border-amber-300 ring-2 ring-amber-300" : "bg-white border-amber-200 hover:bg-amber-50 disabled:opacity-40"}`}>
          {busy === "PAUSED" ? <Loader2 size={18} className="animate-spin text-amber-600" /> : <Pause size={18} className="text-amber-600" />}
          <p className="text-[13px] font-bold text-amber-700">{isPaused ? "Paused" : "Pause"}</p>
          <p className="text-[10.5px] text-slate-500 text-center">{isPaused ? "Sending is on hold" : "Hold sending; can be resumed"}</p>
        </button>
        <button onClick={() => setStatus("STOPPED")} disabled={busy != null || isStopped || isCompleted} className={`flex flex-col items-center gap-2 p-5 border rounded-xl transition-colors disabled:cursor-not-allowed ${isStopped ? "bg-rose-50 border-rose-300 ring-2 ring-rose-300" : "bg-white border-rose-200 hover:bg-rose-50 disabled:opacity-40"}`}>
          {busy === "STOPPED" ? <Loader2 size={18} className="animate-spin text-rose-600" /> : <Square size={18} className="text-rose-600" />}
          <p className="text-[13px] font-bold text-rose-700">{isStopped ? "Stopped" : "Stop"}</p>
          <p className="text-[10.5px] text-slate-500 text-center">{isStopped ? "Campaign is fully stopped" : "End sending; cannot resume"}</p>
        </button>
      </div>

      {lastAction && (
        <div className="bg-[#8B2E3A]/10 border border-[#8B2E3A]/20 rounded-lg p-3 text-[12px] text-[#8B2E3A] inline-flex items-center gap-1.5 font-semibold">
          <ArrowRight size={11} /> Status changed: {lastAction}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">{label}</label>
      {children}
    </div>
  );
}
