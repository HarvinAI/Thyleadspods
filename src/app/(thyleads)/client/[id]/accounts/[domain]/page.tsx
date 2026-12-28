"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, ChevronDown, Building2, Users, Megaphone, RefreshCw, UserSearch, Zap, Download, StickyNote, ExternalLink, Loader2, Trash2, Plus, MapPin, Calendar, Briefcase, ShieldCheck, Globe, Target, Radar, FileText, CheckCircle2, XCircle } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { NoteModal } from "@/components/notes/note-modal";

type LeadRef = { id: string; name: string; title: string };
type AccountLead = { id: string; name: string; email: string; title: string; status: string; campaigns: string[] };
type AccountCampaign = { id: string; name: string; status: string; leadCount: number };
type NewsItem = { title: string; url: string; source: string; snippet: string; publishedAt: string; category: string; score: number };
type Detail = {
  domain: string;
  company: string;
  tags: string[];
  addedOn: string | null;
  leadCount: number;
  profile: { industry: string; employees: string; location: string; founded: string; ownership: string; owner: string; enrichSource: string };
  scores: { final: number | null; fit: number | null; intent: number | null; whyNow: number | null; reach: number | null; band: string; isDemo: boolean };
  scoreReasons: Array<{ label: string; detail: string }>;
  leads: LeadRef[];
  accountLeads: AccountLead[];
  news: { items: NewsItem[]; fetchedAt: string | null };
  campaigns: AccountCampaign[];
  campaignsSyncing: boolean;
  notesCount: number;
  meetings?: AccountMeeting[];
};
type AccountMeeting = { meetingId: string; month: string; meetingDate: string; meetingTime: string; geo: string; salesRep: string; accountManager: string; meetingStatus: string; meetingLink: string; contactName: string; contactTitle: string; contactEmail: string; contactNumber: string };
type NoteRow = { id: string; body: string; author: string; createdAt: string | null };

const TABS = ["overview", "intelligence", "leads", "campaigns", "notes"] as const;
type Tab = typeof TABS[number];
const SOON_TABS = ["research", "activity"] as const;

const CATEGORY_LABEL: Record<string, string> = {
  funding: "Funding", hiring: "Hiring", layoff: "Layoffs", scaling: "Scaling",
  acquisition: "Acquisition", product: "Product", other: "Other",
};

const CATEGORY_CHIP: Record<string, string> = {
  funding: "bg-emerald-50 text-emerald-700", hiring: "bg-sky-50 text-sky-700",
  layoff: "bg-rose-50 text-rose-700", scaling: "bg-[#FAEFF1] text-[#561C24]",
  acquisition: "bg-amber-50 text-amber-700", product: "bg-[#FAEFF1] text-[#561C24]",
  other: "bg-slate-100 text-slate-600",
};

const MTG_STATUS: Record<string, { label: string; cls: string }> = {
  pipeline: { label: "Pipeline", cls: "bg-amber-50 text-amber-700" },
  scheduled: { label: "Scheduled", cls: "bg-sky-50 text-sky-700" },
  done: { label: "Meeting Happened", cls: "bg-emerald-50 text-emerald-700" },
  noShow: { label: "No Show", cls: "bg-rose-50 text-rose-700" },
  notInterested: { label: "Not Interested", cls: "bg-rose-50 text-rose-700" },
  disqualified: { label: "Disqualified", cls: "bg-zinc-100 text-zinc-700" },
  signupInitiated: { label: "Signup Initiated", cls: "bg-[#FAEFF1] text-[#561C24]" },
  signupCompleted: { label: "Signup Completed", cls: "bg-emerald-50 text-emerald-700" },
  firstTransactionDone: { label: "First Transaction", cls: "bg-emerald-50 text-emerald-700" },
};

function scoreColor(v: number | null): string {
  if (v == null) return "text-slate-400";
  if (v >= 80) return "text-emerald-600";
  if (v >= 60) return "text-sky-600";
  if (v >= 40) return "text-amber-600";
  return "text-rose-600";
}

function scoreBar(v: number | null): string {
  if (v == null) return "bg-slate-200";
  if (v >= 80) return "bg-emerald-500";
  if (v >= 60) return "bg-sky-500";
  if (v >= 40) return "bg-amber-500";
  return "bg-rose-500";
}

function bandFor(v: number | null): string {
  if (v == null) return "Unscored";
  if (v >= 80) return "High Priority";
  if (v >= 60) return "Good Fit";
  if (v >= 40) return "Needs Attention";
  return "Low Priority";
}

function ScoreGauge({ value }: { value: number | null }) {
  const v = value ?? 0;
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, v));
  const dash = (pct / 100) * c;
  const stroke = v == null ? "#cbd5e1" : v >= 80 ? "#059669" : v >= 60 ? "#0284c7" : v >= 40 ? "#d97706" : "#e11d48";
  return (
    <div className="relative w-[64px] h-[64px] shrink-0">
      <svg width="64" height="64" className="-rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="#eef2f6" strokeWidth="7" />
        <circle cx="32" cy="32" r={r} fill="none" stroke={stroke} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${dash} ${c}`} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className={`text-[16px] font-bold ${scoreColor(value)}`}>{value == null ? "—" : Math.round(v)}</span>
      </div>
    </div>
  );
}

function FinalScoreCard({ value, band }: { value: number | null; band: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Final Score</p>
      <div className="flex items-center justify-between mt-1.5">
        <span className={`text-[26px] font-bold leading-none ${scoreColor(value)}`}>{value == null ? "—" : Math.round(value)}<span className="text-[12px] font-medium text-slate-400">/100</span></span>
        <ScoreGauge value={value} />
      </div>
      <span className={`inline-flex mt-2 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${value != null && value >= 60 ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{band || bandFor(value)}</span>
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | null }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-lg bg-slate-50 text-slate-400 flex items-center justify-center shrink-0">{icon}</span>
        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{label}</p>
      </div>
      <p className={`text-[22px] font-bold mt-2 leading-none ${scoreColor(value)}`}>{value == null ? "—" : Math.round(value)}<span className="text-[11px] font-medium text-slate-400">/100</span></p>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full rounded-full ${scoreBar(value)}`} style={{ width: `${value == null ? 0 : Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

function Chip({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-slate-500">
      {icon}{children}
    </span>
  );
}

function CompanyLogo({ domain, size = 48 }: { domain: string; size?: number }) {
  const [step, setStep] = useState(0);
  if (!domain || step >= 2) {
    return (
      <div style={{ width: size, height: size }} className="rounded-xl bg-gradient-to-br from-[#8B2E3A] to-[#8B2E3A] text-white flex items-center justify-center shrink-0">
        <Building2 size={Math.round(size * 0.46)} />
      </div>
    );
  }
  const src = step === 0
    ? `https://logo.clearbit.com/${domain}`
    : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={domain}
      width={size}
      height={size}
      onError={() => setStep((s) => s + 1)}
      style={{ width: size, height: size }}
      className="rounded-xl border border-slate-200 bg-white object-contain shrink-0"
    />
  );
}

function EmptyState({ title, hint, icon }: { title: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="text-center py-8 px-4 text-slate-400">
      {icon && <div className="flex justify-center mb-2 text-slate-300">{icon}</div>}
      <p className="text-[13px] font-medium text-slate-500">{title}</p>
      {hint && <p className="text-[11.5px] mt-1 max-w-xs mx-auto">{hint}</p>}
    </div>
  );
}

function Card({ title, icon, action, children, className, bodyClassName }: { title: string; icon?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <div className={`bg-white border border-slate-200 rounded-xl p-4 ${className || ""}`}>
      <div className="flex items-center justify-between mb-3 gap-2 shrink-0">
        <h3 className="text-[13px] font-semibold text-slate-800 flex items-center gap-1.5">{icon}{title}</h3>
        {action}
      </div>
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

function ViewAll({ onClick, label = "View all" }: { onClick: () => void; label?: string }) {
  return <button onClick={onClick} className="text-[11.5px] font-semibold text-[#8B2E3A] hover:underline whitespace-nowrap">{label} →</button>;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function ageOf(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ms = Date.now() - d.getTime();
  const days = Math.floor(ms / 86400000);
  if (days < 1) return "today";
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

function SignalsTable({ items }: { items: NewsItem[] }) {
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((it, i) => {
        const conf = Math.max(0, Math.min(100, Math.round(it.score || 0)));
        return (
          <li key={i} className="py-2.5 first:pt-0">
            <a href={it.url} target="_blank" rel="noreferrer" className="group block">
              <div className="flex items-start gap-2">
                <p className="flex-1 text-[12.5px] font-semibold text-slate-800 group-hover:text-[#8B2E3A] leading-snug line-clamp-2">{it.title}</p>
                <span className="text-[10.5px] text-slate-400 whitespace-nowrap shrink-0 mt-0.5">{ageOf(it.publishedAt)}</span>
              </div>
              {it.snippet && <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{it.snippet}</p>}
              <div className="flex items-center gap-2 mt-1.5">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${CATEGORY_CHIP[it.category] || CATEGORY_CHIP.other}`}>{CATEGORY_LABEL[it.category] || it.category || "Other"}</span>
                {it.source && <span className="text-[10.5px] text-slate-400 truncate">{it.source}</span>}
                <span className="ml-auto flex items-center gap-1.5 shrink-0">
                  <div className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${scoreBar(conf)}`} style={{ width: `${conf}%` }} /></div>
                  <span className="text-[10.5px] text-slate-500 tabular-nums w-7 text-right">{conf}%</span>
                </span>
              </div>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export default function AccountDetailPage({ params }: { params: Promise<{ id: string; domain: string }> }) {
  const { id, domain: rawDomain } = use(params);
  const searchParams = useSearchParams();
  // ?db=1&name=… (from a meeting with no account in this project): the API builds the page from the Harvin database.
  const dbQuery = searchParams.get("db") === "1" ? `&db=1&name=${encodeURIComponent(searchParams.get("name") || "")}` : "";
  const domain = decodeURIComponent(rawDomain);
  const router = useRouter();
  const { user } = useAuth();
  const actor = user?.email || "";
  const isClient = user?.role === "client";

  const [tab, setTab] = useState<Tab>("overview");
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) setActionsOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const detailKey = actor ? `/api/accounts/detail?actor=${encodeURIComponent(actor)}&projectId=${encodeURIComponent(id)}&domain=${encodeURIComponent(domain)}${dbQuery}` : null;
  const { data, loading, error, refresh } = useCachedFetch<Detail>(detailKey);

  const notesKey = actor ? `/api/accounts/notes?actor=${encodeURIComponent(actor)}&projectId=${encodeURIComponent(id)}&domain=${encodeURIComponent(domain)}` : null;
  const { data: notesData, mutate: mutateNotes } = useCachedFetch<{ notes: NoteRow[] }>(notesKey);
  const notes = useMemo(() => notesData?.notes || [], [notesData]);

  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [refreshingIntel, setRefreshingIntel] = useState(false);

  const addNote = useCallback(async () => {
    const body = noteText.trim();
    if (!body || !actor) return;
    setSavingNote(true);
    try {
      const res = await fetch("/api/accounts/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId: id, domain, body }),
      });
      const json = await res.json();
      if (res.ok && json.note) {
        mutateNotes((prev) => ({ notes: [json.note, ...(prev?.notes || [])] }));
        setNoteOpen(false);
        setNoteText("");
      }
    } finally {
      setSavingNote(false);
    }
  }, [noteText, actor, id, domain, mutateNotes]);

  const deleteNote = useCallback(async (noteId: string) => {
    mutateNotes((prev) => ({ notes: (prev?.notes || []).filter((n) => n.id !== noteId) }));
    await fetch(`/api/accounts/notes?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(noteId)}`, { method: "DELETE" }).catch(() => {});
  }, [actor, mutateNotes]);

  const refreshIntel = useCallback(async () => {
    if (!actor) return;
    setActionsOpen(false);
    setRefreshingIntel(true);
    try {
      await fetch("/api/accounts/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId: id, domains: [domain] }),
      }).catch(() => {});
      await refresh();
    } finally {
      setRefreshingIntel(false);
    }
  }, [actor, id, domain, refresh]);

  const exportReport = useCallback(() => {
    if (!data) return;
    setActionsOpen(false);
    const lines = [
      ["Account", data.company],
      ["Domain", data.domain],
      ["Industry", data.profile.industry],
      ["Employees", data.profile.employees],
      ["Location", data.profile.location],
      ["Final Score", data.scores.final == null ? "" : String(data.scores.final)],
      ["Leads", String(data.leadCount)],
    ];
    const csv = lines.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${data.domain}-report.csv`; a.click();
    URL.revokeObjectURL(url);
  }, [data]);

  const goToCampaign = useCallback(() => router.push(`/client/${id}?tab=accounts`), [router, id]);

  const leadsByRole = useMemo(() => {
    const groups = new Map<string, AccountLead[]>();
    for (const l of data?.accountLeads || []) {
      const key = (l.title || "Other").trim() || "Other";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(l);
    }
    return Array.from(groups.entries());
  }, [data?.accountLeads]);

  const newsByCategory = useMemo(() => {
    const groups = new Map<string, NewsItem[]>();
    for (const it of data?.news.items || []) {
      const key = it.category || "other";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
    return Array.from(groups.entries());
  }, [data?.news.items]);

  const topSignals = useMemo(() => [...(data?.news.items || [])].sort((a, b) => (b.score || 0) - (a.score || 0)), [data?.news.items]);

  useEffect(() => {
    if (!data?.campaignsSyncing) return;
    const t = setTimeout(() => { void refresh(); }, 5000);
    return () => clearTimeout(t);
  }, [data?.campaignsSyncing, data, refresh]);

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#F8F8F7] p-6" role="status" aria-live="polite">
        <div className="max-w-[1200px] mx-auto space-y-4">
          <div className="flex items-center gap-3">
            <div className="skln w-14 h-14 rounded-2xl" />
            <div className="space-y-2"><div className="skln h-5 w-64 rounded" /><div className="skln h-3 w-40 rounded" /></div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skln h-20 rounded-2xl" />)}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 skln h-72 rounded-2xl" />
            <div className="skln h-72 rounded-2xl" />
          </div>
          <span className="sr-only">Loading account…</span>
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F8F8F7] flex flex-col items-center justify-center gap-3">
        <p className="text-sm text-rose-600">{error || "Account not found"}</p>
        <button onClick={() => router.push(`/client/${id}?tab=accounts`)} className="text-[13px] font-semibold text-[#8B2E3A]">← Back to Accounts</button>
      </div>
    );
  }

  const p = data.profile;
  const tabCount: Partial<Record<Tab, number>> = { leads: data.accountLeads.length, campaigns: data.campaigns.length, intelligence: data.news.items.length, notes: data.notesCount };
  const isActive = data.scores.final != null && data.scores.final >= 60;
  const accountRep = data.meetings?.find((m) => m.salesRep?.trim())?.salesRep || "";
  const accountAm = data.meetings?.find((m) => m.accountManager?.trim())?.accountManager || "";
  const ownerVal = p.owner || accountRep || accountAm || "Unassigned";
  const lastEnrichedVal = data.news.fetchedAt ? fmtDate(data.news.fetchedAt) : (data.addedOn ? fmtDate(data.addedOn) : "Not yet enriched");
  const enrichSourceVal = p.enrichSource || (data.news.items.length > 0 ? "Web Intelligence" : "Google Sheet");

  return (
    <div className="min-h-screen bg-[#F8F8F7]">
      <div className="max-w-[1320px] mx-auto px-6 py-5">
        <div className="flex items-center gap-1.5 text-[12px] text-slate-400 mb-4">
          <button onClick={() => router.push(`/client/${id}?tab=accounts`)} className="hover:text-slate-600">Accounts</button>
          <ChevronRight size={12} />
          <span>Account Details</span>
          <ChevronRight size={12} />
          <span className="text-slate-600 font-medium">{data.company}</span>
        </div>

        <div className="flex items-start justify-between gap-4 mb-5 flex-wrap">
          <div className="flex items-start gap-3.5 min-w-0">
            <CompanyLogo domain={data.domain} size={48} />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-[22px] font-bold text-slate-900 leading-tight">{data.company}</h1>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold ${isActive ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{isActive ? "Active" : data.scores.band}</span>
              </div>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-1.5">
                <Chip icon={<Globe size={11} />}><a href={`https://${data.domain}`} target="_blank" rel="noreferrer" className="hover:text-[#8B2E3A]">{data.domain}</a></Chip>
                <Chip icon={<Briefcase size={11} />}>{p.industry}</Chip>
                <Chip icon={<Users size={11} />}>{p.employees && `${p.employees} Employees`}</Chip>
                <Chip icon={<MapPin size={11} />}>{p.location}</Chip>
                <Chip icon={<Calendar size={11} />}>{p.founded && `Founded ${p.founded}`}</Chip>
                <Chip icon={<ShieldCheck size={11} />}>{p.ownership}</Chip>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => router.push(`/client/${id}?tab=accounts`)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50">
              <ArrowLeft size={13} /> Back to Accounts
            </button>
            <div className="relative" ref={actionsRef}>
              <button onClick={() => setActionsOpen((o) => !o)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50">
                Actions <ChevronDown size={13} />
              </button>
              {actionsOpen && (
                <div className="absolute right-0 mt-1 w-48 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-20">
                  <button onClick={refreshIntel} disabled={refreshingIntel} className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] text-slate-700 hover:bg-slate-50 disabled:opacity-60"><RefreshCw size={13} className={`text-slate-400 ${refreshingIntel ? "animate-spin" : ""}`} /> Refresh Intelligence</button>
                  <button onClick={exportReport} className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] text-slate-700 hover:bg-slate-50"><Download size={13} className="text-slate-400" /> Export Account Report</button>
                  <button onClick={() => { setActionsOpen(false); setTab("notes"); setNoteOpen(true); }} className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] text-slate-700 hover:bg-slate-50"><StickyNote size={13} className="text-slate-400" /> Add Note</button>
                </div>
              )}
            </div>
            <button onClick={goToCampaign} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#8B2E3A] rounded-lg hover:bg-[#70232E]">
              <Plus size={13} /> Add to Campaign
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-slate-200 mb-5 overflow-x-auto">
          {TABS.filter((t) => !(isClient && t === "notes")).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`relative px-3.5 py-2.5 text-[13px] font-medium capitalize whitespace-nowrap transition-colors ${tab === t ? "text-[var(--select)]" : "text-slate-500 hover:text-slate-800"}`}>
              {t}{typeof tabCount[t] === "number" && tabCount[t]! > 0 && <span className="ml-1 text-[10px] text-slate-400">({tabCount[t]})</span>}
              {tab === t && <span className="absolute left-0 right-0 -bottom-px h-0.5 bg-[#8B2E3A] rounded-full" />}
            </button>
          ))}
          {SOON_TABS.map((t) => (
            <span key={t} className="px-3.5 py-2.5 text-[13px] font-medium capitalize text-slate-300 cursor-not-allowed" title="Coming soon">{t}</span>
          ))}
        </div>

        {tab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-5">
            <div className="space-y-5 min-w-0">
              <div className="grid grid-cols-2 gap-3">
                <FinalScoreCard value={data.scores.final} band={data.scores.band} />
                <StatCard icon={<Target size={15} />} label="Fit Score" value={data.scores.fit} />
              </div>

              <div className="grid grid-cols-1 gap-4">
                <Card title="Why this account scored high" icon={<Radar size={14} className="text-[#8B2E3A]" />}>
                  {data.scoreReasons.length > 0 ? (
                    <ul className="space-y-2.5">
                      {data.scoreReasons.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 size={15} className="text-emerald-500 mt-0.5 shrink-0" />
                          <span className="text-[12.5px] text-slate-700"><span className="font-semibold">{r.label}</span>{r.detail && <span className="text-slate-500"> · {r.detail}</span>}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <EmptyState title="Score breakdown not available" hint="Add Fit/Intent columns to your accounts sheet for a full breakdown." />}
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="relative min-h-[280px]">
                  <Card title="Top Signals" icon={<Radar size={14} className="text-[#8B2E3A]" />} className="absolute inset-0 flex flex-col" bodyClassName="flex-1 min-h-0 overflow-y-auto pr-1 -mr-1" action={data.news.items.length > 0 ? <ViewAll label="View all signals" onClick={() => setTab("intelligence")} /> : undefined}>
                    {topSignals.length > 0 ? <SignalsTable items={topSignals} /> : <EmptyState title="No signals yet" hint="Refresh intelligence to pull the latest signals." />}
                  </Card>
                </div>

                <Card title="Best Fit Personas" icon={<Users size={14} className="text-[#8B2E3A]" />} action={data.accountLeads.length > 0 ? <ViewAll label="View all leads" onClick={() => setTab("leads")} /> : undefined}>
                  {data.accountLeads.length > 0 ? (
                    <ul className="space-y-2.5">
                      {data.accountLeads.slice(0, 5).map((l) => (
                        <li key={l.id} className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-[11px] font-semibold shrink-0">{(l.name || "?").slice(0, 2).toUpperCase()}</div>
                          <div className="min-w-0"><p className="text-[13px] font-medium text-slate-800 truncate">{l.name}</p><p className="text-[11.5px] text-slate-500 truncate">{l.title || "—"}</p></div>
                        </li>
                      ))}
                    </ul>
                  ) : <EmptyState title="No personas yet" hint="Map leads to this account by domain to populate personas." />}
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card title="Recent Campaigns & Outreach Performance" icon={<Megaphone size={14} className="text-[#8B2E3A]" />} action={data.campaigns.length > 0 ? <ViewAll label="View all campaigns" onClick={() => setTab("campaigns")} /> : undefined}>
                  {data.campaigns.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[12.5px]">
                        <thead><tr className="text-[10.5px] font-bold uppercase tracking-wide text-slate-400 text-left"><th className="font-bold pb-2 pr-3">Campaign</th><th className="font-bold pb-2 pr-3">Status</th><th className="font-bold pb-2 text-right">Reply Rate</th></tr></thead>
                        <tbody>
                          {data.campaigns.slice(0, 5).map((c) => (
                            <tr key={c.id} className="border-t border-slate-100">
                              <td className="py-2.5 pr-3 font-medium text-slate-800">{c.name}</td>
                              <td className="py-2.5 pr-3"><span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${c.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{c.status}</span></td>
                              <td className="py-2.5 text-right text-slate-400">—</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="text-[10.5px] text-slate-400 mt-2">Outreach metrics (sent, replies, meetings) aren&apos;t tracked for this account yet.</p>
                    </div>
                  ) : <EmptyState title="No campaigns for this account yet" hint="This account's leads haven't been added to any campaign." />}
                </Card>

                <Card title="Learning from this Account" icon={<FileText size={14} className="text-[#8B2E3A]" />}>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-emerald-50/60 border border-emerald-100 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 flex items-center gap-1.5 mb-2"><CheckCircle2 size={12} /> What&apos;s working</p>
                      <p className="text-[11.5px] text-slate-400">Not enough outreach data yet.</p>
                    </div>
                    <div className="rounded-lg bg-rose-50/60 border border-rose-100 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700 flex items-center gap-1.5 mb-2"><XCircle size={12} /> What&apos;s not working</p>
                      <p className="text-[11.5px] text-slate-400">Not enough outreach data yet.</p>
                    </div>
                  </div>
                </Card>
              </div>
            </div>

            <div className="space-y-5">
              <Card title="Account Snapshot">
                <dl className="space-y-2.5 text-[12.5px]">
                  {([["Account Owner", ownerVal], ["Added On", fmtDate(data.addedOn)], ["Account Status", isActive ? "Active" : data.scores.band], ["Last Enriched", lastEnrichedVal], ["Enrichment Source", enrichSourceVal]] as [string, string][]).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">{k}</dt>
                      <dd className="text-slate-700 font-medium text-right truncate">{v || "—"}</dd>
                    </div>
                  ))}
                </dl>
              </Card>

              <Card title={`Meeting Details${(data.meetings?.length ?? 0) > 0 ? ` (${data.meetings!.length})` : ""}`}>
                {(data.meetings && data.meetings.length > 0) ? (
                  <div className="space-y-3">
                    {data.meetings.map((m, i) => {
                      const st = MTG_STATUS[m.meetingStatus] || { label: m.meetingStatus || "—", cls: "bg-slate-100 text-slate-600" };
                      return (
                        <div key={m.meetingId || `${m.meetingDate}-${i}`} className="rounded-lg border border-slate-200 p-3">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[12.5px] font-semibold text-slate-900">{m.meetingDate || "—"}{m.meetingTime ? ` · ${m.meetingTime}` : ""}</span>
                            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${st.cls}`}>{st.label}</span>
                          </div>
                          <dl className="space-y-1.5 text-[12px]">
                            {([["Source / Geo", m.geo], ["Harvin Rep", m.salesRep], ["Account Manager", m.accountManager], ["Contact", m.contactName], ["Title", m.contactTitle], ["Number", m.contactNumber]] as [string, string][]).map(([k, v]) => (
                              <div key={k} className="flex items-start justify-between gap-2">
                                <dt className="text-slate-400 shrink-0">{k}</dt>
                                <dd className="text-slate-700 font-medium text-right truncate">{v || "—"}</dd>
                              </div>
                            ))}
                            <div className="flex items-start justify-between gap-2">
                              <dt className="text-slate-400 shrink-0">Email</dt>
                              <dd className="text-right truncate">{m.contactEmail ? <a href={`mailto:${m.contactEmail}`} className="text-[#8B2E3A] hover:underline">{m.contactEmail}</a> : <span className="text-slate-700 font-medium">—</span>}</dd>
                            </div>
                          </dl>
                          {m.meetingLink && (
                            <a href={m.meetingLink} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] rounded-lg"><ExternalLink size={11} /> Join meeting</a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : <EmptyState title="No meetings for this account yet" />}
              </Card>

              <Card title="Quick Actions">
                <div className="space-y-1">
                  {!isClient && (
                    <button onClick={refreshIntel} disabled={refreshingIntel} className="w-full flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-60">
                      <RefreshCw size={13} className={`text-slate-400 ${refreshingIntel ? "animate-spin" : ""}`} /> Refresh Intelligence
                    </button>
                  )}
                  <button onClick={() => setTab("leads")} className="w-full flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-slate-700 rounded-lg hover:bg-slate-50"><UserSearch size={13} className="text-slate-400" /> Find More Leads</button>
                  {!isClient && (
                    <button onClick={goToCampaign} className="w-full flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-slate-700 rounded-lg hover:bg-slate-50"><Zap size={13} className="text-slate-400" /> Add to Campaign</button>
                  )}
                  <button onClick={exportReport} className="w-full flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-slate-700 rounded-lg hover:bg-slate-50"><Download size={13} className="text-slate-400" /> Export Account Report</button>
                  {!isClient && (
                    <button onClick={() => { setTab("notes"); setNoteOpen(true); }} className="w-full flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-slate-700 rounded-lg hover:bg-slate-50"><StickyNote size={13} className="text-slate-400" /> Add Note</button>
                  )}
                </div>
              </Card>

              {!isClient && (
              <Card title={`Notes (${data.notesCount})`} action={data.notesCount > 0 ? <ViewAll onClick={() => setTab("notes")} /> : undefined}>
                {notes.length > 0 ? (
                  <ul className="space-y-2.5">
                    {notes.slice(0, 3).map((n) => (
                      <li key={n.id} className="text-[12px] text-slate-600 border-l-2 border-amber-300 pl-2.5">
                        <p className="line-clamp-2">{n.body}</p>
                        <p className="text-[10.5px] text-slate-400 mt-0.5">{n.author}{n.createdAt ? ` · ${fmtDate(n.createdAt)}` : ""}</p>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState title="No notes yet" />}
              </Card>
              )}
            </div>
          </div>
        )}

        {tab === "intelligence" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[12px] text-slate-500">{data.news.fetchedAt ? `Last refreshed ${fmtDate(data.news.fetchedAt)}` : "Not yet enriched"}</p>
              <button onClick={refreshIntel} disabled={refreshingIntel} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60"><RefreshCw size={12} className={refreshingIntel ? "animate-spin" : ""} /> Refresh</button>
            </div>
            {newsByCategory.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {newsByCategory.map(([cat, items]) => (
                  <Card key={cat} title={CATEGORY_LABEL[cat] || cat}>
                    <ul className="space-y-2.5">
                      {items.map((it, i) => (
                        <li key={i}>
                          <a href={it.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-slate-800 hover:text-[#8B2E3A] flex items-start gap-1">{it.title} <ExternalLink size={11} className="mt-0.5 shrink-0 text-slate-400" /></a>
                          {it.snippet && <p className="text-[11.5px] text-slate-500 mt-0.5 line-clamp-2">{it.snippet}</p>}
                          <p className="text-[10.5px] text-slate-400 mt-0.5">{it.source}{it.publishedAt ? ` · ${fmtDate(it.publishedAt)}` : ""}</p>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            ) : <div className="bg-white border border-slate-200 rounded-xl"><EmptyState title="No intelligence yet" hint="Click Refresh to pull the latest signals and news for this account." /></div>}
          </div>
        )}

        {tab === "leads" && (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            {data.accountLeads.length > 0 ? (
              <div className="space-y-4">
                {leadsByRole.map(([role, leads]) => (
                  <div key={role}>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">{role}</p>
                    <ul className="divide-y divide-slate-100">
                      {leads.map((l) => (
                        <li key={l.id} className="flex items-center gap-3 py-2.5">
                          <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-[11px] font-semibold shrink-0">{(l.name || "?").slice(0, 2).toUpperCase()}</div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium text-slate-800 truncate">{l.name}</p>
                            <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
                              {l.title && <span className="truncate">{l.title}</span>}
                              {l.title && l.email && <span className="text-slate-300">·</span>}
                              {l.email && <a href={`mailto:${l.email}`} className="text-[#8B2E3A] hover:underline truncate">{l.email}</a>}
                            </div>
                          </div>
                          {l.campaigns.length > 0 && (
                            <div className="hidden sm:flex flex-wrap gap-1 justify-end max-w-[45%]">
                              {l.campaigns.map((c) => (
                                <span key={c} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FAEFF1] text-[#8B2E3A] text-[10.5px] font-medium truncate max-w-[160px]" title={c}>
                                  <Megaphone size={9} /> {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : data.campaignsSyncing ? (
              <EmptyState icon={<Loader2 size={22} className="animate-spin text-[#8B2E3A]" />} title="Building lead list…" hint="Pulling this account's leads and their campaigns from the lead source. This page updates automatically." />
            ) : <EmptyState title="No leads linked to this account" hint="Leads are matched to accounts by domain. Map your leads sheet to populate this." />}
          </div>
        )}

        {tab === "campaigns" && (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            {data.campaigns.length > 0 ? (
              <>
                <p className="text-[12px] text-slate-500 mb-3">Campaigns that {data.company}&apos;s leads have run in.</p>
                <ul className="divide-y divide-slate-100">
                  {data.campaigns.map((c) => {
                    const running = /active|start|running/.test(c.status);
                    return (
                      <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-800 min-w-0">
                          <Megaphone size={13} className="text-slate-400 shrink-0" /> <span className="truncate">{c.name}</span>
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {c.leadCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-500"><Users size={11} className="text-slate-400" />{c.leadCount}</span>
                          )}
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold capitalize ${running ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${running ? "bg-emerald-500" : "bg-slate-400"}`} />
                            {running ? "Running" : (c.status || "Ran")}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : data.campaignsSyncing ? (
              <EmptyState icon={<Loader2 size={22} className="animate-spin text-[#8B2E3A]" />} title="Finding campaigns…" hint="Pulling the campaigns this account's leads have run in. This page updates automatically." />
            ) : <EmptyState title="No campaigns for this account yet" hint="This account's leads haven't been added to any campaign." />}
          </div>
        )}

        {tab === "notes" && !isClient && (
          <div className="max-w-2xl">
            <div className="flex justify-end mb-4">
              <button
                onClick={() => setNoteOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12.5px] font-semibold text-white bg-[var(--primary)] hover:brightness-90 rounded-lg transition"
              >
                <Plus size={13} /> Add note
              </button>
            </div>
            {noteOpen && (
              <NoteModal
                title="Account note"
                subtitle={<>Notes on <span className="font-semibold text-slate-700">{data.company || domain}</span> — what you learned, and what happens next.</>}
                value={noteText}
                onChange={setNoteText}
                onClose={() => setNoteOpen(false)}
                onSave={() => { void addNote(); }}
                saving={savingNote}
                canSave={!!noteText.trim()}
                disabledHint="Write something first"
                placeholder="e.g. Spoke to their VP Eng — they re-platform in Q1 and want to revisit after that."
              />
            )}
            {notes.length > 0 ? (
              <ul className="space-y-2.5">
                {notes.map((n) => (
                  <li key={n.id} className="bg-white border border-slate-200 rounded-xl p-3.5 group">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-[13px] text-slate-700 whitespace-pre-wrap">{n.body}</p>
                      <button onClick={() => deleteNote(n.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-rose-500 shrink-0"><Trash2 size={13} /></button>
                    </div>
                    <p className="text-[10.5px] text-slate-400 mt-1.5">{n.author}{n.createdAt ? ` · ${fmtDate(n.createdAt)}` : ""}</p>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="No notes yet" hint="Add the first note above." />}
          </div>
        )}
      </div>
    </div>
  );
}
