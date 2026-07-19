"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { Search, Loader2, RefreshCw, FileText, ExternalLink, Megaphone, Flame, Snowflake, Thermometer, CircleDot, ArrowUpDown, ChevronDown, ChevronRight, Building2, UserSquare, UserRound, LayoutGrid, CalendarDays } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";
import { htmlToPlainPreview, type Temperature } from "@/lib/templates-helpers";

type Lifecycle = "running" | "past" | "managed";
type Status = "active" | "paused" | "draft";

type LibraryTemplate = {
  id: string;
  projectId: string;
  clientName: string;
  clientId: string;
  name: string;
  subject: string;
  body: string;
  description: string;
  tags: string[];
  status: Status;
  segment: string;
  persona: string;
  linkedCampaignIds: number[];
  linkedCampaigns: { id: number; name: string; status: string; sent: number; positive: number }[];
  stats: { sent: number; positive: number; replies: number; positiveRate: number; replyRate: number; campaignCount: number };
  temperature: Temperature;
  anyCampaignActive: boolean;
  lifecycle: Lifecycle;
  source: "manual" | "upload" | "smartlead-import";
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
};

const PERSONA_RULES: Array<{ label: string; re: RegExp }> = [
  { label: "CEO", re: /\bceo\b|chief executive/i },
  { label: "Founder", re: /\bfounders?\b|co-?founder/i },
  { label: "CTO / Engineering", re: /\bcto\b|chief technology|engineering|vp eng|head of eng|\bdevelopers?\b/i },
  { label: "CFO / Finance", re: /\bcfo\b|chief financial|\bfinance\b|controller/i },
  { label: "CMO / Marketing", re: /\bcmo\b|marketing|growth|demand gen|\bbrand\b/i },
  { label: "Sales / Revenue", re: /\bsales\b|revenue|\bcro\b|account exec|\bsdr\b|\bbdr\b/i },
  { label: "Product", re: /\bproduct\b|\bcpo\b|\bpm\b/i },
  { label: "HR / People", re: /\bhr\b|human resource|people ops|\btalent\b|recruit|\bchro\b/i },
  { label: "Leadership / C-Suite", re: /\bleadership|executive|c-?suite|\bvp\b|\bdirector\b|head of|\bmanager\b/i },
];
function titleCaseTag(s: string): string {
  return s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function personaOf(t: LibraryTemplate): string {
  const p = (t.persona || "").trim();
  if (p) return titleCaseTag(p);
  if (t.tags && t.tags.length > 0) return titleCaseTag(t.tags[0]);
  for (const r of PERSONA_RULES) if (r.re.test(`${t.name} ${t.subject}`)) return r.label;
  return "General";
}
function segmentOf(t: LibraryTemplate): string {
  const s = (t.segment || "").trim();
  return s ? titleCaseTag(s) : "Unassigned";
}
function authorLabel(email: string): string {
  const e = (email || "").trim();
  if (!e) return "Unknown";
  const local = e.split("@")[0] || e;
  return local.split(/[._-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function authorInitials(email: string): string {
  const parts = authorLabel(email).split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}
function exactDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
const AUTHOR_HUES = ["#6800FF", "#0ea5e9", "#f97316", "#10b981", "#e11d48", "#8b5cf6", "#f59e0b", "#0891b2"];
function authorHue(email: string): string {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) >>> 0;
  return AUTHOR_HUES[h % AUTHOR_HUES.length];
}

type LibraryResponse = {
  templates: LibraryTemplate[];
  clients: { id: string; clientName: string; count: number }[];
  smartleadConfigured: boolean;
  warming?: boolean;
  fetchedAt?: string | null;
};

type SortMode = "engagement" | "reply-rate" | "sent" | "recency";

export default function TemplateLibraryPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [lifecycleFilter, setLifecycleFilter] = useState<"all" | Lifecycle>("all");
  const [tempFilter, setTempFilter] = useState<"all" | Temperature>("all");
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [personaFilter, setPersonaFilter] = useState<string>("all");
  const [authorFilter, setAuthorFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("engagement");
  const [groupByClient, setGroupByClient] = useState(false);
  const [channel, setChannel] = useState<Channel>("email");

  const canAccess = !!user && ["admin", "superadmin"].includes(user.role);

  const fetchData = useCallback(async (manual?: boolean) => {
    if (!user?.email) return;
    if (manual) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/templates/library?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load library"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.email]);

  useEffect(() => { if (canAccess) void fetchData(); }, [fetchData, canAccess]);

  useEffect(() => {
    if (!data?.warming) return;
    const t = setTimeout(() => { void fetchData(); }, 4000);
    return () => clearTimeout(t);
  }, [data?.warming, data?.fetchedAt, fetchData]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.templates.filter((t) => {
      if (clientFilter !== "all" && t.projectId !== clientFilter) return false;
      if (lifecycleFilter !== "all" && t.lifecycle !== lifecycleFilter) return false;
      if (tempFilter !== "all" && t.temperature !== tempFilter) return false;
      if (segmentFilter !== "all" && segmentOf(t) !== segmentFilter) return false;
      if (personaFilter !== "all" && personaOf(t) !== personaFilter) return false;
      if (authorFilter !== "all" && (t.createdBy || "").toLowerCase() !== authorFilter.toLowerCase()) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.description} ${t.clientName} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 400)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, search, clientFilter, lifecycleFilter, tempFilter, segmentFilter, personaFilter, authorFilter]);

  const segmentOptions = useMemo(() => Array.from(new Set((data?.templates || []).map((t) => segmentOf(t)))).sort(), [data]);
  const personaOptions = useMemo(() => Array.from(new Set((data?.templates || []).map((t) => personaOf(t)))).sort(), [data]);
  const authorOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of data?.templates || []) { const e = (t.createdBy || "").toLowerCase(); if (e && !m.has(e)) m.set(e, authorLabel(e)); }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const sorted = useMemo(() => {
    const rows = [...filtered];
    if (sortMode === "engagement") {
      rows.sort((a, b) => {
        if (a.stats.sent === 0 && b.stats.sent === 0) return 0;
        if (a.stats.sent === 0) return 1;
        if (b.stats.sent === 0) return -1;
        return b.stats.positiveRate - a.stats.positiveRate || b.stats.sent - a.stats.sent;
      });
    } else if (sortMode === "reply-rate") {
      rows.sort((a, b) => b.stats.replyRate - a.stats.replyRate || b.stats.sent - a.stats.sent);
    } else if (sortMode === "sent") {
      rows.sort((a, b) => b.stats.sent - a.stats.sent);
    } else {
      rows.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    }
    return rows;
  }, [filtered, sortMode]);

  const grouped = useMemo(() => {
    if (!groupByClient) return null;
    const map = new Map<string, LibraryTemplate[]>();
    for (const t of sorted) {
      const arr = map.get(t.projectId) || [];
      arr.push(t);
      map.set(t.projectId, arr);
    }
    return Array.from(map.entries()).map(([projectId, items]) => ({
      projectId,
      clientName: items[0]?.clientName || projectId,
      items,
      bestRate: Math.max(0, ...items.filter((i) => i.stats.sent > 0).map((i) => i.stats.positiveRate)),
      totalSent: items.reduce((acc, i) => acc + i.stats.sent, 0),
      totalPositive: items.reduce((acc, i) => acc + i.stats.positive, 0),
    })).sort((a, b) => b.bestRate - a.bestRate || b.totalSent - a.totalSent);
  }, [sorted, groupByClient]);

  const totals = useMemo(() => ({
    templates: filtered.length,
    sent: filtered.reduce((a, t) => a + t.stats.sent, 0),
    positive: filtered.reduce((a, t) => a + t.stats.positive, 0),
    hot: filtered.filter((t) => t.temperature === "hot").length,
    running: filtered.filter((t) => t.lifecycle === "running").length,
  }), [filtered]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) {
    return (
      <div className="p-8">
        <p className="text-sm text-slate-600">You don&apos;t have access to the Template Library.</p>
      </div>
    );
  }

  if (channel === "linkedin") {
    return (
      <div className="h-full flex flex-col bg-[#F8F9FA]">
        <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Template Library</h1>
            <p className="text-xs text-slate-500 mt-0.5">LinkedIn message sequences via HeyReach</p>
          </div>
          <ChannelToggle value={channel} onChange={setChannel} />
        </header>
        <div className="flex-1 overflow-auto px-6 py-4">
          <HeyReachPanel section="templates" actorEmail={user?.email || ""} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Template Library</h1>
            <p className="text-xs text-slate-500 mt-0.5">Every template across every client — sorted by engagement.</p>
          </div>
          <div className="flex items-center gap-2">
            <ChannelToggle value={channel} onChange={setChannel} />
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span><b className="text-slate-800 tabular-nums">{totals.templates}</b> templates</span>
              <span className="text-slate-300">·</span>
              <span><b className="text-slate-800 tabular-nums">{totals.running}</b> running</span>
              <span className="text-slate-300">·</span>
              <span><b className="text-rose-700 tabular-nums">{totals.hot}</b> hot</span>
              <span className="text-slate-300">·</span>
              <span><b className="text-slate-800 tabular-nums">{totals.positive.toLocaleString()}</b>/{totals.sent.toLocaleString()} pos</span>
            </div>
            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-60"
            >
              <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 mt-4 flex-wrap">
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="px-3 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
          >
            <option value="all">All clients ({data?.clients.reduce((a, c) => a + c.count, 0) || 0})</option>
            {(data?.clients || []).map((c) => (
              <option key={c.id} value={c.id}>{c.clientName} ({c.count})</option>
            ))}
          </select>

          <LibFilterSelect value={segmentFilter} onChange={setSegmentFilter} icon="segment" options={[["all", "All segments"], ...segmentOptions.map((s) => [s, s] as [string, string])]} />
          <LibFilterSelect value={personaFilter} onChange={setPersonaFilter} icon="persona" options={[["all", "All personas"], ...personaOptions.map((p) => [p, p] as [string, string])]} />
          <LibFilterSelect value={authorFilter} onChange={setAuthorFilter} icon="author" options={[["all", "All authors"], ...authorOptions.map(([e, l]) => [e, l] as [string, string])]} />

          <div className="inline-flex items-center bg-slate-100 rounded-md p-0.5">
            {(["all", "running", "past", "managed"] as const).map((s) => {
              const active = lifecycleFilter === s;
              return (
                <button
                  key={s}
                  onClick={() => setLifecycleFilter(s)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center bg-slate-100 rounded-md p-0.5">
            {(["all", "hot", "mild", "cold"] as const).map((s) => {
              const active = tempFilter === s;
              return (
                <button
                  key={s}
                  onClick={() => setTempFilter(s)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 text-[11px] text-slate-500">
            <ArrowUpDown size={11} />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="px-2 py-1 text-[11.5px] bg-white border border-slate-200 rounded focus:outline-none focus:border-[#6800FF]"
            >
              <option value="engagement">Best engagement (positive rate)</option>
              <option value="reply-rate">Reply rate</option>
              <option value="sent">Most sent</option>
              <option value="recency">Last edited</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600 ml-auto cursor-pointer">
            <input type="checkbox" checked={groupByClient} onChange={(e) => setGroupByClient(e.target.checked)} className="accent-[#6800FF]" />
            Group by client
          </label>

          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates / clients…"
              className="w-64 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-6 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading library…
          </div>
        ) : error ? (
          <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : sorted.length === 0 ? (
          <div className="text-center py-20 text-sm text-slate-400">
            <FileText size={26} className="text-slate-300 mx-auto mb-2" />
            No templates match your filters.
          </div>
        ) : grouped ? (
          <div className="space-y-6">
            {grouped.map((g) => (
              <ClientGroup key={g.projectId} g={g} router={router} />
            ))}
          </div>
        ) : (
          <ul className="grid gap-3 grid-cols-1 xl:grid-cols-2">
            {sorted.map((t, idx) => (
              <TemplateCard key={t.id} t={t} rank={sortMode === "engagement" ? idx + 1 : null} onOpen={() => router.push(`/client/${t.projectId}`)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function LibFilterSelect({ value, onChange, options, icon }: { value: string; onChange: (v: string) => void; options: Array<[string, string]>; icon: "segment" | "persona" | "author" }) {
  const active = value !== "all";
  const LeadIcon = icon === "segment" ? LayoutGrid : icon === "persona" ? UserSquare : UserRound;
  return (
    <div className="relative">
      <LeadIcon size={12} className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[#6800FF]" : "text-slate-400"}`} />
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`appearance-none text-[12px] font-medium rounded-lg pl-7 pr-7 py-1.5 focus:outline-none cursor-pointer transition-colors ${active ? "text-[#6800FF] bg-[#f6f0ff] border border-[#6800FF]/30" : "text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 focus:border-[#6800FF]"}`}>
        {options.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
      </select>
      <ChevronDown size={12} className={`absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[#6800FF]" : "text-slate-400"}`} />
    </div>
  );
}

function ClientGroup({ g, router }: { g: { projectId: string; clientName: string; items: LibraryTemplate[]; bestRate: number; totalSent: number; totalPositive: number }; router: ReturnType<typeof useRouter> }) {
  const [open, setOpen] = useState(true);
  const aggRate = g.totalSent > 0 ? (g.totalPositive / g.totalSent) * 100 : 0;
  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:opacity-80 transition-opacity"
        >
          {open ? <ChevronDown size={14} className="text-slate-500 shrink-0" /> : <ChevronRight size={14} className="text-slate-500 shrink-0" />}
          <div className="w-8 h-8 rounded-md bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center shrink-0"><Building2 size={14} /></div>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-slate-900 truncate">{g.clientName}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{g.items.length} template{g.items.length === 1 ? "" : "s"} · {g.totalSent.toLocaleString()} sent · <span className="font-semibold text-slate-700">{g.totalPositive.toLocaleString()} positive ({aggRate.toFixed(2)}%)</span></p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => router.push(`/client/${g.projectId}`)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md shrink-0"
        >
          Open client <ExternalLink size={10} />
        </button>
      </div>
      {open && (
        <ul className="grid gap-3 grid-cols-1 xl:grid-cols-2 p-4">
          {g.items.map((t, idx) => (
            <TemplateCard key={t.id} t={t} rank={idx + 1} hideClient onOpen={() => router.push(`/client/${t.projectId}`)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TemplateCard({ t, rank, hideClient, onOpen }: { t: LibraryTemplate; rank: number | null; hideClient?: boolean; onOpen: () => void }) {
  const ts = tempStyle(t.temperature);
  const ls = lifecycleStyle(t.lifecycle);
  const preview = htmlToPlainPreview(t.body, 180);
  return (
    <li className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {!hideClient && (
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#6800FF] mb-1">{t.clientName}</p>
          )}
          <div className="flex items-center gap-1.5 flex-wrap">
            {rank !== null && (
              <span className={`inline-flex items-center justify-center w-5 h-5 rounded-md text-[10px] font-bold ${rank <= 3 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>#{rank}</span>
            )}
            <h3 className="text-[13.5px] font-semibold text-slate-900 truncate" title={t.name}>{t.name}</h3>
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${ls.cls}`}>
              {ls.icon}{t.lifecycle}
            </span>
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${ts.cls}`}>
              {ts.icon}{t.temperature}
            </span>
          </div>
          {t.subject && <p className="text-[12px] text-slate-700 mt-1 truncate font-medium" title={t.subject}>Subject: {t.subject}</p>}
          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
            <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5"><UserSquare size={9} />{personaOf(t)}</span>
            {segmentOf(t) !== "Unassigned" && <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5"><LayoutGrid size={9} />{segmentOf(t)}</span>}
          </div>
        </div>
      </div>

      {preview && <p className="text-[11.5px] text-slate-500 leading-relaxed line-clamp-2">{preview}</p>}

      <div className="grid grid-cols-4 gap-2 rounded-lg bg-slate-50/70 border border-slate-200 p-2.5">
        <Stat label="Sent" value={t.stats.sent} />
        <Stat label="Replied" value={t.stats.replies} sub={t.stats.sent > 0 ? `${t.stats.replyRate.toFixed(1)}%` : undefined} />
        <Stat label="Positive" value={t.stats.positive} sub={t.stats.sent > 0 ? `${t.stats.positiveRate.toFixed(2)}%` : undefined} tone="violet" />
        <Stat label="Campaigns" value={t.stats.campaignCount} />
      </div>

      {t.linkedCampaigns.length > 0 ? (
        <div className="border-t border-slate-100 pt-2">
          <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Used in</p>
          <ul className="space-y-1">
            {t.linkedCampaigns.slice(0, 2).map((c) => (
              <li key={c.id} className="flex items-center gap-1.5 text-[11px]">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-slate-300"}`} />
                <span className="text-slate-700 truncate flex-1 min-w-0" title={c.name}>{c.name}</span>
                <span className="text-slate-400 tabular-nums text-[10.5px] shrink-0">{c.positive}/{c.sent.toLocaleString()}</span>
              </li>
            ))}
            {t.linkedCampaigns.length > 2 && <li className="text-[10.5px] text-slate-400 pl-3">+{t.linkedCampaigns.length - 2} more</li>}
          </ul>
        </div>
      ) : (
        <p className="text-[10.5px] text-slate-400 italic border-t border-slate-100 pt-2 flex items-center gap-1"><Megaphone size={10} /> Not yet linked to any Smartlead campaign</p>
      )}

      <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0" title={t.createdBy || undefined}>
          <span className="w-5 h-5 rounded-full flex items-center justify-center text-[8.5px] font-bold text-white shrink-0" style={{ backgroundColor: authorHue(t.createdBy || "") }}>{authorInitials(t.createdBy || "")}</span>
          <span className="text-[10.5px] font-medium text-slate-500 truncate">{authorLabel(t.createdBy || "")}</span>
          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0"><CalendarDays size={10} />{exactDate(t.createdAt) || "—"}</span>
        </div>
        <button
          onClick={onOpen}
          className="text-[11px] font-semibold text-[#6800FF] hover:underline self-start shrink-0"
        >
          Open →
        </button>
      </div>
    </li>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "violet" }) {
  const accent = tone === "violet" ? "text-[#6800FF]" : "text-slate-900";
  return (
    <div>
      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-[15px] font-bold tabular-nums leading-tight mt-0.5 ${accent}`}>{value.toLocaleString()}</p>
      {sub && <p className="text-[10px] text-slate-500 tabular-nums">{sub}</p>}
    </div>
  );
}

function tempStyle(t: Temperature): { cls: string; icon: React.ReactElement } {
  if (t === "hot") return { cls: "bg-rose-50 text-rose-700 border-rose-200", icon: <Flame size={10} /> };
  if (t === "mild") return { cls: "bg-amber-50 text-amber-700 border-amber-200", icon: <Thermometer size={10} /> };
  if (t === "cold") return { cls: "bg-sky-50 text-sky-700 border-sky-200", icon: <Snowflake size={10} /> };
  return { cls: "bg-slate-100 text-slate-500 border-slate-200", icon: <CircleDot size={10} /> };
}

function lifecycleStyle(l: Lifecycle): { cls: string; icon: React.ReactElement } {
  if (l === "running") return { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> };
  if (l === "past") return { cls: "bg-slate-100 text-slate-600 border-slate-200", icon: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> };
  return { cls: "bg-violet-50 text-violet-700 border-violet-200", icon: <Megaphone size={9} /> };
}
