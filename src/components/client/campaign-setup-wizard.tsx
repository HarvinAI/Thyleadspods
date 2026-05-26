"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { X, Loader2, Check, Mail, Users, Calendar, ArrowLeft, ArrowRight, Search, Upload, ClipboardPaste, Database, Layers, Zap, AlertTriangle } from "lucide-react";

type EmailAccount = {
  id: number;
  from_email?: string;
  from_name?: string;
  message_per_day?: number;
  warmup_details?: { warmup_reputation?: string; status?: string };
  daily_sent_count?: number;
  type?: string;
};

type LeadInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  website?: string;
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

type Step = 1 | 2 | 3;
type LeadSource = "existing" | "paste" | "upload" | "previous";

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

const COMMON_TZ = [
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "America/Chicago",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Dubai",
  "Australia/Sydney",
];

const inputCls = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]";

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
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
      first_name: obj["first name"] || obj.first_name || obj.firstname,
      last_name: obj["last name"] || obj.last_name || obj.lastname,
      company_name: obj["company name"] || obj.company || obj.company_name || obj.organization,
      phone_number: obj.phone || obj["phone number"] || obj.phone_number,
      website: obj.website || obj.url,
    });
  }
  return rows;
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

export default function CampaignSetupWizard({
  smartleadCampaignId,
  campaignName,
  projectId,
  actorEmail,
  onClose,
  onDone,
}: {
  smartleadCampaignId: number;
  campaignName: string;
  projectId: string;
  actorEmail: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [step, setStep] = useState<Step>(1);

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-hidden flex flex-col">
        <header className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#6800FF]">Finish setup</p>
            <h2 className="text-lg font-bold text-slate-900 truncate">{campaignName}</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">Smartlead #{smartleadCampaignId}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X size={18} />
          </button>
        </header>

        <StepHeader step={step} />

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 && (
            <MailboxesStep
              smartleadCampaignId={smartleadCampaignId}
              actorEmail={actorEmail}
              onNext={() => setStep(2)}
              onCancel={onClose}
            />
          )}
          {step === 2 && (
            <LeadsStep
              smartleadCampaignId={smartleadCampaignId}
              projectId={projectId}
              actorEmail={actorEmail}
              onBack={() => setStep(1)}
              onNext={() => setStep(3)}
            />
          )}
          {step === 3 && (
            <ScheduleStep
              smartleadCampaignId={smartleadCampaignId}
              actorEmail={actorEmail}
              onBack={() => setStep(2)}
              onDone={() => { onDone?.(); onClose(); }}
            />
          )}
        </div>
      </div>
    </>
  );
}

function StepHeader({ step }: { step: Step }) {
  const items = [
    { n: 1 as Step, label: "Mailboxes", icon: Mail },
    { n: 2 as Step, label: "Leads", icon: Users },
    { n: 3 as Step, label: "Schedule & Activate", icon: Calendar },
  ];
  return (
    <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/60 flex items-center gap-2">
      {items.map((it, idx) => {
        const active = step === it.n;
        const done = step > it.n;
        const Icon = it.icon;
        return (
          <div key={it.n} className="flex items-center gap-2">
            <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold ${
              active ? "bg-[#6800FF] text-white" : done ? "bg-emerald-100 text-emerald-700" : "bg-white border border-slate-200 text-slate-500"
            }`}>
              {done ? <Check size={11} /> : <Icon size={11} />}
              <span>{it.label}</span>
            </div>
            {idx < items.length - 1 && <ArrowRight size={11} className="text-slate-300" />}
          </div>
        );
      })}
    </div>
  );
}

function MailboxesStep({
  smartleadCampaignId,
  actorEmail,
  onNext,
  onCancel,
}: {
  smartleadCampaignId: number;
  actorEmail: string;
  onNext: () => void;
  onCancel: () => void;
}) {
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [assignedIds, setAssignedIds] = useState<Set<number>>(new Set());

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
        if (!allRes.ok) { setError(allData.error || "Failed to load mailboxes"); return; }
        const list: EmailAccount[] = (allData.accounts || []) as EmailAccount[];
        setAccounts(list);
        const already = new Set<number>((assignedData?.accounts || []).map((a: EmailAccount) => Number(a.id)).filter((n: number) => Number.isFinite(n)));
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
    if (!q) return accounts;
    return accounts.filter((a) => (a.from_email || "").toLowerCase().includes(q) || (a.from_name || "").toLowerCase().includes(q));
  }, [accounts, search]);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const a of filtered) next.add(a.id);
      return next;
    });
  }

  async function save() {
    const toAssign = Array.from(selected).filter((id) => !assignedIds.has(id));
    if (toAssign.length === 0) { onNext(); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/email-accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, email_account_ids: toAssign }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Assign failed");
      onNext();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to assign mailboxes");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="py-16 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading mailboxes…</div>;
  }
  if (error) {
    return <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-slate-700">Pick the mailboxes Smartlead should send from for this campaign.</p>
        <p className="text-[11.5px] text-slate-400 mt-0.5">{accounts.length} mailboxes connected · {selected.size} selected</p>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by email or name…" className="w-full pl-8 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]" />
        </div>
        <button onClick={selectAllVisible} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Select visible</button>
      </div>

      <div className="border border-slate-200 rounded-xl overflow-hidden">
        <div className="max-h-[40vh] overflow-y-auto divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400">No mailboxes match your search.</div>
          ) : filtered.map((a) => {
            const checked = selected.has(a.id);
            const wasAssigned = assignedIds.has(a.id);
            const rep = a.warmup_details?.warmup_reputation || "";
            return (
              <label key={a.id} className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-50/80 ${checked ? "bg-violet-50/30" : ""}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(a.id)} className="h-4 w-4 accent-[#6800FF]" />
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

      <div className="flex items-center justify-between pt-2">
        <button onClick={onCancel} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
        <div className="flex items-center gap-2">
          <button onClick={onNext} className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Skip for now</button>
          <button onClick={save} disabled={saving || selected.size === 0} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-lg">
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            {saving ? "Assigning…" : `Assign ${selected.size > 0 ? `(${selected.size})` : ""}`}
            {!saving && <ArrowRight size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
}

function LeadsStep({
  smartleadCampaignId,
  projectId,
  actorEmail,
  onBack,
  onNext,
}: {
  smartleadCampaignId: number;
  projectId: string;
  actorEmail: string;
  onBack: () => void;
  onNext: () => void;
}) {
  const [source, setSource] = useState<LeadSource>("existing");
  const [stagedLeads, setStagedLeads] = useState<LeadInput[]>([]);
  const [pushing, setPushing] = useState(false);
  const [result, setResult] = useState<string>("");

  const stagedCount = stagedLeads.length;

  async function pushLeads() {
    if (stagedCount === 0) { onNext(); return; }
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
          <p className="text-sm text-slate-700">Add leads to this campaign. Choose a source on the left.</p>
          <p className="text-[11.5px] text-slate-400 mt-0.5">
            {stagedCount > 0 ? <><strong className="text-slate-700">{stagedCount}</strong> leads staged · ready to push</> : "Nothing staged yet"}
            {result && <span className="ml-3 text-emerald-600 font-semibold">✓ {result}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setStagedLeads([])} disabled={stagedCount === 0 || pushing} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:text-slate-300 rounded-lg">Clear staged</button>
          <button onClick={pushLeads} disabled={stagedCount === 0 || pushing} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-500 text-white text-[12px] font-semibold rounded-lg">
            {pushing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
            {pushing ? "Pushing…" : `Push ${stagedCount} to Smartlead`}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[180px_1fr] gap-4">
        <nav className="space-y-1">
          {([
            { key: "existing" as LeadSource, label: "Client leads", icon: Database },
            { key: "paste" as LeadSource, label: "Paste emails", icon: ClipboardPaste },
            { key: "upload" as LeadSource, label: "Upload CSV", icon: Upload },
            { key: "previous" as LeadSource, label: "From campaign", icon: Layers },
          ]).map((t) => {
            const Icon = t.icon;
            const active = source === t.key;
            return (
              <button key={t.key} onClick={() => setSource(t.key)} className={`w-full flex items-center gap-2 px-3 py-2 text-[12.5px] rounded-lg transition-colors ${
                active ? "bg-[#6800FF] text-white font-semibold" : "text-slate-700 hover:bg-slate-100"
              }`}>
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </nav>

        <div className="min-h-[280px]">
          {source === "existing" && <ExistingLeadsPanel projectId={projectId} actorEmail={actorEmail} onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
          {source === "paste" && <PasteLeadsPanel onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
          {source === "upload" && <UploadCsvPanel onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
          {source === "previous" && <PreviousCampaignPanel projectId={projectId} currentSmartleadCampaignId={smartleadCampaignId} actorEmail={actorEmail} onStage={(rows) => setStagedLeads(dedupe([...stagedLeads, ...rows]))} />}
        </div>
      </div>

      {stagedCount > 0 && (
        <details className="bg-slate-50 border border-slate-200 rounded-lg">
          <summary className="cursor-pointer px-3 py-2 text-[11.5px] font-semibold text-slate-700">Preview staged leads ({stagedCount})</summary>
          <div className="max-h-[180px] overflow-y-auto px-3 py-2 text-[11.5px] font-mono text-slate-600">
            {stagedLeads.slice(0, 200).map((l) => <div key={l.email}>{l.email}{l.first_name ? ` — ${l.first_name} ${l.last_name || ""}` : ""}{l.company_name ? ` · ${l.company_name}` : ""}</div>)}
            {stagedLeads.length > 200 && <div className="text-slate-400 mt-1">…and {stagedLeads.length - 200} more</div>}
          </div>
        </details>
      )}

      <div className="flex items-center justify-between pt-2">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
          <ArrowLeft size={13} /> Back
        </button>
        <button onClick={onNext} className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-lg">
          Continue <ArrowRight size={13} />
        </button>
      </div>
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
    if (out.length === 0) { alert("No valid emails in the selected rows."); return; }
    onStage(out);
    setPicked(new Set());
  }

  if (loading) return <div className="py-12 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading client leads…</div>;
  if (error) return <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-700"><AlertTriangle size={11} className="inline mr-1" /> {error}</div>;
  if (rows.length === 0) return <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No leads yet for this client. Use Paste, Upload, or From-campaign instead.</div>;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search rows…" className="w-full pl-8 pr-3 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        </div>
        <select value={emailKey} onChange={(e) => setEmailKey(e.target.value)} className="px-2 py-1.5 text-[12px] border border-slate-200 rounded-lg bg-white">
          <option value="">Email column…</option>
          {columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <button onClick={pickAllVisible} className="px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Select visible ({filtered.length})</button>
        <button onClick={stage} disabled={picked.size === 0} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg">Stage {picked.size > 0 ? `(${picked.size})` : ""}</button>
      </div>
      <div className="border border-slate-200 rounded-lg overflow-hidden">
        <div className="max-h-[280px] overflow-y-auto divide-y divide-slate-100">
          {filtered.slice(0, 500).map((r) => {
            const checked = picked.has(r.id);
            const email = emailKey ? r.extras?.[emailKey] : Object.values(r.extras || {}).find((v) => /^[^\s@]+@[^\s@]+/.test(String(v)));
            return (
              <label key={r.id} className={`flex items-center gap-3 px-3 py-1.5 cursor-pointer hover:bg-slate-50 ${checked ? "bg-violet-50/30" : ""}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(r.id)} className="h-3.5 w-3.5 accent-[#6800FF]" />
                <span className="text-[12px] text-slate-700 truncate">{String(email || "—")}</span>
              </label>
            );
          })}
          {filtered.length > 500 && <div className="px-3 py-1.5 text-[11px] text-slate-400">…showing first 500. Use search to narrow down.</div>}
        </div>
      </div>
    </div>
  );
}

function PasteLeadsPanel({ onStage }: { onStage: (rows: LeadInput[]) => void }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => parseCsvText(text), [text]);
  return (
    <div className="space-y-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} className={`${inputCls} resize-none font-mono text-[12px]`}
        placeholder={"Paste one email per line, or a CSV with header row:\n\nemail,first name,last name,company name\nalice@acme.com,Alice,Lee,Acme\nbob@beta.io,Bob,Singh,Beta"} />
      <div className="flex items-center justify-between">
        <p className="text-[11.5px] text-slate-500">{parsed.length} valid leads detected</p>
        <button onClick={() => { onStage(parsed); setText(""); }} disabled={parsed.length === 0} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg">
          Stage {parsed.length > 0 ? `(${parsed.length})` : ""}
        </button>
      </div>
    </div>
  );
}

function UploadCsvPanel({ onStage }: { onStage: (rows: LeadInput[]) => void }) {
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
      if (rows.length === 0) setError("No valid email rows found in this file.");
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
        <p className="text-[10.5px] text-slate-400 mt-0.5">Expected header: email (required), first name, last name, company name</p>
        <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      </label>
      {error && <div className="bg-rose-50 border border-rose-200 rounded-lg p-2 text-[12px] text-rose-700">{error}</div>}
      {parsed.length > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-[11.5px] text-slate-500">{parsed.length} valid leads parsed from <code>{filename}</code></p>
          <button onClick={() => { onStage(parsed); setParsed([]); setFilename(""); }} className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">Stage ({parsed.length})</button>
        </div>
      )}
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

  if (loading) return <div className="py-12 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading prior campaigns…</div>;
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-[12px] text-rose-700">{error}</div>;
  if (campaigns.length === 0) return <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No prior Smartlead-linked campaigns for this client.</div>;

  return (
    <div className="space-y-2">
      <p className="text-[11.5px] text-slate-500">Pull leads from another linked campaign for this client.</p>
      <ul className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
        {campaigns.map((c) => (
          <li key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-slate-900 truncate">{c.name}</p>
              <p className="text-[10.5px] text-slate-500">{c.month || "—"} {c.year || ""} · Smartlead #{c.smartleadCampaignId}</p>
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

function ScheduleStep({
  smartleadCampaignId,
  actorEmail,
  onBack,
  onDone,
}: {
  smartleadCampaignId: number;
  actorEmail: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [timezone, setTimezone] = useState("UTC");
  const [days, setDays] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));
  const [startHour, setStartHour] = useState("09:00");
  const [endHour, setEndHour] = useState("17:00");
  const [minGap, setMinGap] = useState<number>(10);
  const [dailyCap, setDailyCap] = useState<number>(50);
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);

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

  async function saveSchedule(): Promise<boolean> {
    setSaving(true);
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
      setScheduleSaved(true);
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to save schedule");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function activate() {
    const ok = await saveSchedule();
    if (!ok) return;
    setActivating(true);
    try {
      const res = await fetch(`/api/smartlead/campaigns/${smartleadCampaignId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, status: "START" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Activate failed");
      onDone();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to activate");
    } finally {
      setActivating(false);
    }
  }

  if (loading) return <div className="py-12 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading schedule…</div>;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-slate-700">Configure when Smartlead is allowed to send for this campaign, then activate it.</p>
        {scheduleSaved && <p className="text-[11.5px] text-emerald-600 font-semibold mt-0.5">✓ Schedule saved</p>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Timezone">
          <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={inputCls}>
            {COMMON_TZ.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Daily cap (max new leads/day)">
          <input type="number" min={1} value={dailyCap} onChange={(e) => setDailyCap(Math.max(1, Number(e.target.value) || 0))} className={inputCls} />
        </Field>
        <Field label="Start hour (HH:MM)">
          <input type="time" value={startHour} onChange={(e) => setStartHour(e.target.value)} className={inputCls} />
        </Field>
        <Field label="End hour (HH:MM)">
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
                on ? "bg-[#6800FF] text-white border-[#6800FF]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}>{d.label}</button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
          <ArrowLeft size={13} /> Back
        </button>
        <div className="flex items-center gap-2">
          <button onClick={() => void saveSchedule()} disabled={saving || activating} className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-lg disabled:opacity-50">
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            {saving ? "Saving…" : "Save schedule"}
          </button>
          <button onClick={activate} disabled={saving || activating} className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg disabled:opacity-50">
            {activating ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
            {activating ? "Activating…" : "Save & Activate"}
          </button>
        </div>
      </div>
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
