"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { useRouter } from "next/navigation";
import { Search, Loader2, RefreshCw, FileText, Megaphone, ChevronRight, ChevronLeft, ChevronDown, Building2, UserSquare, UserRound, LayoutGrid, CalendarDays, Mail, List as ListIcon, X, TrendingUp } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { SkeletonCards } from "@/components/page-loader";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";
import { htmlToPlainPreview, templateBodyToHtml, type Temperature } from "@/lib/templates-helpers";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import SdrTemplates from "@/components/enterprise/sdr/templates/sdr-templates";
import HeadTemplates from "@/components/enterprise/head/templates/head-templates";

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

type LibraryResponse = {
  templates: LibraryTemplate[];
  clients: { id: string; clientName: string; count: number }[];
  smartleadConfigured: boolean;
  warming?: boolean;
  fetchedAt?: string | null;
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
const HIDDEN_LABEL = /smart\s*lead/i;
function scrubVendor(s: string): string {
  return (s || "").replace(/smart\s*lead/gi, "Campaign").replace(/\s{2,}/g, " ").trim();
}
function personaOf(t: LibraryTemplate): string {
  const p = (t.persona || "").trim();
  if (p && !HIDDEN_LABEL.test(p)) return titleCaseTag(p);
  const tag = (t.tags || []).map((x) => x.trim()).find((x) => x && !HIDDEN_LABEL.test(x));
  if (tag) return titleCaseTag(tag);
  for (const r of PERSONA_RULES) if (r.re.test(`${t.name} ${t.subject}`)) return r.label;
  return "General";
}
function segmentOf(t: LibraryTemplate): string {
  const s = (t.segment || "").trim();
  return s && !HIDDEN_LABEL.test(s) ? titleCaseTag(s) : "Unassigned";
}
function authorLabel(email: string): string {
  const e = (email || "").trim();
  if (!e) return "Unknown";
  if (HIDDEN_LABEL.test(e)) return "Auto Sync";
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
const AUTHOR_HUES = ["#8B2E3A", "#0ea5e9", "#f97316", "#10b981", "#e11d48", "#B65463", "#f59e0b", "#0891b2"];
function authorHue(email: string): string {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) >>> 0;
  return AUTHOR_HUES[h % AUTHOR_HUES.length];
}
const isCatchAllShelf = (label: string) => /general|unassigned|not linked|uncategor/i.test(label);
function statusBadgeStyle(s: Status): { cls: string; dot: React.ReactElement } {
  if (s === "active") return { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> };
  if (s === "paused") return { cls: "bg-amber-50 text-amber-700 border-amber-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> };
  return { cls: "bg-slate-100 text-slate-600 border-slate-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> };
}

function AgencyTemplateLibraryPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [personaFilter, setPersonaFilter] = useState<string>("all");
  const [authorFilter, setAuthorFilter] = useState<string>("all");
  const [groupBy, setGroupBy] = useState<"persona" | "segment" | "client">("persona");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [channel, setChannel] = useState<Channel>("email");
  const [activeShelf, setActiveShelf] = useState<string | null>(null);

  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "templates");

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
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (segmentFilter !== "all" && segmentOf(t) !== segmentFilter) return false;
      if (personaFilter !== "all" && personaOf(t) !== personaFilter) return false;
      if (authorFilter !== "all" && (t.createdBy || "").toLowerCase() !== authorFilter.toLowerCase()) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.description} ${t.clientName} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 400)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, search, clientFilter, statusFilter, segmentFilter, personaFilter, authorFilter]);

  const freshly = useMemo(() => {
    const ts = (t: LibraryTemplate) => Date.parse(t.createdAt || t.updatedAt || "") || 0;
    return [...filtered].sort((a, b) => ts(b) - ts(a)).slice(0, 8);
  }, [filtered]);

  const topPerformers = useMemo(() => {
    const withData = filtered.filter((t) => (t.stats?.sent || 0) > 0);
    const meaningful = withData.filter((t) => t.stats.sent >= 10);
    const pool = meaningful.length >= 4 ? meaningful : withData;
    return [...pool].sort((a, b) =>
      (b.stats.positiveRate - a.stats.positiveRate)
      || (b.stats.positive - a.stats.positive)
      || (b.stats.replyRate - a.stats.replyRate)
      || (b.stats.sent - a.stats.sent),
    ).slice(0, 8);
  }, [filtered]);

  const segmentOptions = useMemo(() => Array.from(new Set((data?.templates || []).map((t) => segmentOf(t)))).sort(), [data]);
  const personaOptions = useMemo(() => Array.from(new Set((data?.templates || []).map((t) => personaOf(t)))).sort(), [data]);
  const authorOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of data?.templates || []) { const e = (t.createdBy || "").toLowerCase(); if (e && !m.has(e)) m.set(e, authorLabel(e)); }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const shelves = useMemo<Array<[string, LibraryTemplate[]]>>(() => {
    const m = new Map<string, LibraryTemplate[]>();
    const add = (k: string, t: LibraryTemplate) => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); };
    for (const t of filtered) {
      if (groupBy === "client") add(t.clientName || t.projectId, t);
      else if (groupBy === "segment") add(segmentOf(t), t);
      else add(personaOf(t), t);
    }
    const entries = [...m.entries()];
    entries.sort((a, b) => {
      const aLast = isCatchAllShelf(a[0]) ? 1 : 0;
      const bLast = isCatchAllShelf(b[0]) ? 1 : 0;
      if (aLast !== bLast) return aLast - bLast;
      return b[1].length - a[1].length || a[0].localeCompare(b[0]);
    });
    return entries;
  }, [filtered, groupBy]);

  const activeFilters = clientFilter !== "all" || statusFilter !== "all" || segmentFilter !== "all" || personaFilter !== "all" || authorFilter !== "all";
  const isFiltering = !!search.trim() || activeFilters;
  const clearAll = () => { setSearch(""); setClientFilter("all"); setStatusFilter("all"); setSegmentFilter("all"); setPersonaFilter("all"); setAuthorFilter("all"); setActiveShelf(null); };
  const activeShelfItems = activeShelf ? (shelves.find(([l]) => l === activeShelf)?.[1] ?? []) : null;
  const groupIcon = (size: number) => groupBy === "client" ? <Building2 size={size} /> : groupBy === "segment" ? <LayoutGrid size={size} /> : <UserSquare size={size} />;
  const gridCls = "grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3";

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
      <div className="h-full flex flex-col bg-[#F8F8F7]">
        <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Template Library</h1>
            <p className="text-xs text-slate-500 mt-0.5">LinkedIn message sequences</p>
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
    <div className="h-full flex flex-col bg-[#F8F8F7]">
      <div className="flex-1 overflow-auto px-6 py-6">
        <div className="space-y-4 max-w-[1400px] mx-auto">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FAEFF1] to-[#F2D6DA] text-[#8B2E3A] flex items-center justify-center shrink-0 shadow-sm"><FileText size={20} /></span>
              <div className="min-w-0">
                <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Template Library</h1>
                <p className="text-[12.5px] text-slate-500 truncate">{(data?.templates || []).length} template{(data?.templates || []).length === 1 ? "" : "s"} across every client</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ChannelToggle value={channel} onChange={setChannel} />
              <div className="inline-flex items-center gap-0.5 border border-slate-200 rounded-lg p-0.5 bg-white">
                <button onClick={() => setViewMode("grid")} title="Grid" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "grid" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><LayoutGrid size={14} /></button>
                <button onClick={() => setViewMode("list")} title="List" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "list" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><ListIcon size={14} /></button>
              </div>
              <button onClick={() => fetchData(true)} disabled={refreshing} title="Refresh" className="w-9 h-9 border border-slate-200 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center disabled:opacity-60 bg-white"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /></button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap bg-white border border-slate-200 rounded-xl p-2 shadow-sm">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, subject, client, or content…" className="w-full pl-9 pr-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:bg-white" />
              {search && <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><X size={14} /></button>}
            </div>
            <FilterSelect value={segmentFilter} onChange={setSegmentFilter} icon="segment" options={[["all", "All segments"], ...segmentOptions.map((s) => [s, s] as [string, string])]} />
            <FilterSelect value={personaFilter} onChange={setPersonaFilter} icon="persona" options={[["all", "All personas"], ...personaOptions.map((p) => [p, p] as [string, string])]} />
            <FilterSelect value={authorFilter} onChange={setAuthorFilter} icon="author" options={[["all", "All authors"], ...authorOptions.map(([e, l]) => [e, l] as [string, string])]} />
            <FilterSelect value={statusFilter} onChange={(v) => setStatusFilter(v as typeof statusFilter)} options={[["all", "Any status"], ["active", "Active"], ["paused", "Paused"], ["draft", "Draft"]]} />
            {isFiltering && <button onClick={clearAll} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg">Clear <X size={12} /></button>}
          </div>

          {data?.warming && (
            <div className="flex items-center gap-2 text-[12px] text-slate-500"><Loader2 size={13} className="animate-spin" /> Warming engagement data — refreshing shortly…</div>
          )}

          {loading ? (
            <SkeletonCards count={8} />
          ) : error ? (
            <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
          ) : (data?.templates || []).length === 0 ? (
            <div className="text-center py-24 text-sm text-slate-400 bg-white border border-slate-200 rounded-xl"><FileText size={30} className="text-slate-300 mx-auto mb-3" />No templates yet.</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[224px_1fr] gap-5 items-start">
              <aside className="space-y-4 lg:sticky lg:top-4">
                <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
                  <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Group by</p>
                  <div className="grid grid-cols-3 gap-1">
                    {(["persona", "segment", "client"] as const).map((g) => (
                      <button key={g} onClick={() => { setGroupBy(g); setActiveShelf(null); }} className={`px-2 py-1.5 text-[11.5px] font-semibold rounded-lg capitalize transition-colors ${groupBy === g ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-slate-50 text-slate-600 hover:bg-slate-100"}`}>{g}</button>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
                  <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Categories</p>
                  <nav className="space-y-0.5 max-h-[42vh] overflow-y-auto">
                    <RailItem active={!activeShelf} icon={<LayoutGrid size={14} />} label="Overview" count={filtered.length} onClick={() => setActiveShelf(null)} />
                    {shelves.map(([label, items]) => (
                      <RailItem key={label} active={activeShelf === label} icon={groupIcon(14)} label={label} count={items.length} onClick={() => setActiveShelf(label)} />
                    ))}
                  </nav>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-sm">
                  <p className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5"><Building2 size={12} /> Clients</p>
                  <nav className="space-y-0.5 max-h-[30vh] overflow-y-auto">
                    <RailItem active={clientFilter === "all"} icon={<Building2 size={14} />} label="All clients" count={(data?.templates || []).length} onClick={() => setClientFilter("all")} />
                    {(data?.clients || []).map((c) => (
                      <RailItem key={c.id} active={clientFilter === c.id} icon={<Building2 size={14} />} label={c.clientName || c.id} count={c.count} onClick={() => setClientFilter(c.id)} />
                    ))}
                  </nav>
                </div>
              </aside>

              <div className="min-w-0 space-y-8">
                {filtered.length === 0 ? (
                  <div className="text-center py-24 text-sm text-slate-400 bg-white border border-slate-200 rounded-xl"><FileText size={30} className="text-slate-300 mx-auto mb-3" />No templates match your filters.
                    <div className="mt-3"><button onClick={clearAll} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Clear filters</button></div>
                  </div>
                ) : activeShelf ? (
                  <section>
                    <button onClick={() => setActiveShelf(null)} className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 hover:text-[#8B2E3A] mb-3"><ChevronLeft size={14} /> All categories</button>
                    <div className="flex items-center gap-2.5 mb-4">
                      <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FAEFF1] to-[#F2D6DA] text-[#8B2E3A] flex items-center justify-center shrink-0">{groupIcon(17)}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-[16px] font-bold text-slate-900 truncate">{activeShelf}</h3>
                          <span className="text-[11px] font-bold text-[#8B2E3A] bg-[#FAEFF1] rounded-full px-2 py-0.5 shrink-0">{activeShelfItems!.length}</span>
                        </div>
                        <p className="text-[12px] text-slate-500 mt-0.5">{groupBy === "client" ? `Templates for ${activeShelf}.` : groupBy === "segment" ? `Templates for the ${activeShelf} segment.` : `Templates for ${activeShelf} outreach.`}</p>
                      </div>
                    </div>
                    {viewMode === "grid"
                      ? <div className={gridCls}>{activeShelfItems!.map((t) => <TemplatePreviewCard key={t.id} t={t} hideClient={groupBy === "client"} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>
                      : <div className="space-y-2">{activeShelfItems!.map((t) => <TemplateListRow key={t.id} t={t} hideClient={groupBy === "client"} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>}
                  </section>
                ) : isFiltering ? (
                  <section>
                    <div className="flex items-center gap-2 mb-3">
                      <h3 className="text-[15px] font-bold text-slate-900">{filtered.length} result{filtered.length === 1 ? "" : "s"}</h3>
                      <button onClick={clearAll} className="text-[12px] font-semibold text-[#8B2E3A] hover:underline">Clear filters</button>
                    </div>
                    {viewMode === "grid"
                      ? <div className={gridCls}>{filtered.map((t) => <TemplatePreviewCard key={t.id} t={t} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>
                      : <div className="space-y-2">{filtered.map((t) => <TemplateListRow key={t.id} t={t} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>}
                  </section>
                ) : (
                  <>
                    {topPerformers.length > 0 && (
                      <section>
                        <div className="flex items-center gap-1.5"><TrendingUp size={16} className="text-emerald-600" /><h3 className="text-[16px] font-bold text-slate-900">Top Performing</h3></div>
                        <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">Best templates by positive-reply rate across all clients.</p>
                        <div className={gridCls}>{topPerformers.slice(0, 3).map((t, i) => <TopTemplateCard key={t.id} t={t} rank={i + 1} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>
                      </section>
                    )}
                    {freshly.length > 0 && (
                      <section>
                        <div className="flex items-center gap-1.5"><h3 className="text-[16px] font-bold text-slate-900">Freshly Published</h3></div>
                        <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">The newest templates across all clients.</p>
                        {viewMode === "grid"
                          ? <div className={gridCls}>{freshly.slice(0, 3).map((t) => <TemplatePreviewCard key={t.id} t={t} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>
                          : <div className="space-y-2">{freshly.slice(0, 4).map((t) => <TemplateListRow key={t.id} t={t} onOpen={() => router.push(`/client/${t.projectId}`)} />)}</div>}
                      </section>
                    )}
                    <section>
                      <div className="flex items-center gap-1.5 mb-3"><h3 className="text-[16px] font-bold text-slate-900">Browse by {groupBy}</h3><span className="text-[11px] font-bold text-slate-400">{shelves.length}</span></div>
                      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                        {shelves.map(([label, items]) => (
                          <CategoryTile key={label} label={label} items={items} icon={groupIcon(17)} onClick={() => setActiveShelf(label)} />
                        ))}
                      </div>
                    </section>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RailItem({ active, icon, label, count, onClick }: { active: boolean; icon: ReactNode; label: string; count?: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[12.5px] font-semibold rounded-lg transition-colors ${active ? "bg-[var(--select-soft)] text-[var(--select)]" : "text-slate-600 hover:bg-slate-100"}`}>
      <span className={active ? "text-[var(--select)]" : "text-slate-400"}>{icon}</span>
      <span className="truncate flex-1" title={label}>{label}</span>
      {typeof count === "number" && <span className={`text-[11px] tabular-nums shrink-0 ${active ? "text-[var(--select)]/70" : "text-slate-400"}`}>{count}</span>}
    </button>
  );
}

function CategoryTile({ label, items, icon, onClick }: { label: string; items: LibraryTemplate[]; icon: ReactNode; onClick: () => void }) {
  const peek = items.slice(0, 2).map((t) => t.name).filter(Boolean).join(" · ");
  return (
    <button onClick={onClick} className="group text-left bg-white border border-slate-200 rounded-xl p-3.5 hover:border-[#8B2E3A]/40 hover:shadow-md transition-all">
      <div className="flex items-center justify-between mb-2.5">
        <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FAEFF1] to-[#F2D6DA] text-[#8B2E3A] flex items-center justify-center shrink-0">{icon}</span>
        <span className="text-[11px] font-bold text-[#8B2E3A] bg-[#FAEFF1] rounded-full px-2 py-0.5">{items.length}</span>
      </div>
      <h4 className="text-[13.5px] font-bold text-slate-900 truncate" title={label}>{label}</h4>
      <p className="text-[11.5px] text-slate-400 truncate mt-0.5">{peek || "No templates"}</p>
      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#8B2E3A] mt-2.5 opacity-0 group-hover:opacity-100 transition-opacity">Browse <ChevronRight size={12} /></span>
    </button>
  );
}

function FilterSelect({ value, onChange, options, icon }: { value: string; onChange: (v: string) => void; options: Array<[string, string]>; icon?: "segment" | "persona" | "author" | "client" }) {
  const active = value !== "all";
  const LeadIcon = icon === "segment" ? LayoutGrid : icon === "persona" ? UserSquare : icon === "author" ? UserRound : icon === "client" ? Building2 : null;
  return (
    <div className="relative">
      {LeadIcon && <LeadIcon size={13} className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[var(--select)]" : "text-slate-400"}`} />}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`appearance-none text-[12.5px] font-semibold rounded-lg ${LeadIcon ? "pl-8" : "pl-3"} pr-8 py-1.5 focus:outline-none cursor-pointer transition-colors ${active ? "text-[var(--select)] bg-[var(--select-soft)] border border-[var(--select-border)]" : "text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 focus:border-[#8B2E3A]"}`}>
        {options.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
      </select>
      <ChevronDown size={13} className={`absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[var(--select)]" : "text-slate-400"}`} />
    </div>
  );
}

function TemplatePreviewCard({ t, hideClient, onOpen }: { t: LibraryTemplate; hideClient?: boolean; onOpen: () => void }) {
  const preview = scrubVendor(htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 300));
  const statusStyle = statusBadgeStyle(t.status);
  const persona = personaOf(t);
  const segment = segmentOf(t);
  return (
    <div onClick={onOpen} className="group relative rounded-2xl border border-slate-200 bg-white p-3 hover:shadow-lg hover:shadow-slate-200/60 hover:border-[#8B2E3A]/40 hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col">
      <div className="rounded-xl bg-gradient-to-b from-slate-50 to-white border border-slate-100 px-3.5 py-3 h-40 overflow-hidden relative">
        <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-[#8B2E3A] bg-[#FAEFF1] rounded px-1.5 py-0.5"><UserSquare size={9} />{persona}</span>
          {segment !== "Unassigned" && <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5"><LayoutGrid size={9} />{segment}</span>}
        </div>
        <p className="text-[11.5px] font-bold text-slate-800 line-clamp-2 leading-snug">{scrubVendor(t.subject) || "(no subject)"}</p>
        <div className="mt-2 h-px bg-slate-100" />
        <p className="mt-2 text-[9.5px] text-slate-400 leading-[1.7] line-clamp-4">{preview || "(empty body)"}</p>
      </div>
      <div className="mt-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          {!hideClient && <p className="text-[10px] font-bold uppercase tracking-wide text-[#8B2E3A] inline-flex items-center gap-1 mb-0.5"><Building2 size={9} />{t.clientName}</p>}
          <p className="text-[13.5px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
          <div className="flex items-center gap-1.5 mt-1">
            <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${statusStyle.cls}`}>{statusStyle.dot}{t.status}</span>
            {t.linkedCampaigns.length > 0 && <span className="text-[9.5px] text-slate-400 inline-flex items-center gap-1"><Megaphone size={9} /> {t.linkedCampaigns.length}</span>}
          </div>
        </div>
      </div>
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0" title={t.createdBy || undefined}>
          <span className="w-5 h-5 rounded-full flex items-center justify-center text-[8.5px] font-bold text-white shrink-0" style={{ backgroundColor: authorHue(t.createdBy || "") }}>{authorInitials(t.createdBy || "")}</span>
          <span className="text-[10.5px] font-medium text-slate-500 truncate">{authorLabel(t.createdBy || "")}</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0"><CalendarDays size={10} />{exactDate(t.createdAt) || "—"}</span>
      </div>
    </div>
  );
}

function fmtPct(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "0%";
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)}%`;
}

function TemplateMetric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "emerald" | "violet" | "slate" }) {
  const subCls = tone === "emerald" ? "text-emerald-600" : tone === "violet" ? "text-[#8B2E3A]" : "text-slate-400";
  return (
    <div>
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{value}</p>
      {sub !== undefined && <p className={`text-[10px] font-semibold ${subCls}`}>{sub}</p>}
    </div>
  );
}

function TopTemplateCard({ t, rank, onOpen }: { t: LibraryTemplate; rank: number; onOpen: () => void }) {
  const persona = personaOf(t);
  const segment = segmentOf(t);
  const s = t.stats;
  const fmt = (n: number) => (n || 0).toLocaleString();
  return (
    <div onClick={onOpen} className="group relative rounded-2xl border border-slate-200 bg-white p-3.5 hover:shadow-lg hover:shadow-slate-200/60 hover:border-[#8B2E3A]/40 hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-[#8B2E3A] bg-[#FAEFF1] rounded px-1.5 py-0.5"><UserSquare size={9} />{persona}</span>
          {segment !== "Unassigned" && <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5"><LayoutGrid size={9} />{segment}</span>}
        </div>
        <span className={`shrink-0 inline-flex items-center justify-center w-5 h-5 rounded-full text-white text-[10px] font-bold ${rank <= 3 ? "bg-gradient-to-br from-[#8B2E3A] to-[#B65463]" : "bg-slate-300"}`}>{rank}</span>
      </div>
      <p className="text-[13px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
      <p className="text-[11px] text-slate-500 truncate mt-0.5">{scrubVendor(t.subject) || "(no subject)"}</p>
      <p className="text-[10px] font-bold uppercase tracking-wide text-[#8B2E3A] inline-flex items-center gap-1 mt-1.5"><Building2 size={9} />{t.clientName}</p>
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
        <TemplateMetric label="Sent" value={fmt(s.sent)} />
        <TemplateMetric label="Replies" value={fmt(s.replies)} sub={fmtPct(s.replyRate)} tone="emerald" />
        <TemplateMetric label="Positive" value={fmt(s.positive)} sub={fmtPct(s.positiveRate)} tone="violet" />
      </div>
    </div>
  );
}

function TemplateListRow({ t, hideClient, onOpen }: { t: LibraryTemplate; hideClient?: boolean; onOpen: () => void }) {
  const preview = scrubVendor(htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 160));
  const statusStyle = statusBadgeStyle(t.status);
  const persona = personaOf(t);
  return (
    <div onClick={onOpen} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-[#8B2E3A]/40 hover:shadow-sm cursor-pointer transition-all">
      <div className="w-10 h-12 rounded-lg bg-gradient-to-b from-[#FAEFF1] to-white border border-slate-100 shrink-0 flex items-center justify-center"><Mail size={16} className="text-[#8B2E3A]/50" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
        <p className="text-[11.5px] text-slate-500 truncate">{scrubVendor(t.subject) || preview || "(empty)"}</p>
      </div>
      {!hideClient && <span className="hidden lg:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#8B2E3A] bg-[#FAEFF1] rounded px-1.5 py-0.5 shrink-0"><Building2 size={10} />{t.clientName}</span>}
      <span className="hidden lg:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5 shrink-0"><UserSquare size={10} />{persona}</span>
      <div className="hidden md:flex items-center gap-1.5 shrink-0 w-32" title={t.createdBy || undefined}>
        <span className="w-5 h-5 rounded-full flex items-center justify-center text-[8.5px] font-bold text-white shrink-0" style={{ backgroundColor: authorHue(t.createdBy || "") }}>{authorInitials(t.createdBy || "")}</span>
        <span className="text-[11px] font-medium text-slate-500 truncate">{authorLabel(t.createdBy || "")}</span>
      </div>
      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${statusStyle.cls}`}>{t.status}</span>
      <span className="text-[11px] text-slate-400 shrink-0 hidden sm:flex items-center gap-1 w-24 justify-end"><CalendarDays size={10} />{exactDate(t.createdAt) || "—"}</span>
    </div>
  );
}

export default function TemplateLibraryPage() {
  const { user } = useAuth();
  if (isSdrUser(user)) return <SdrTemplates />;
  return isHeadUser(user) ? <HeadTemplates /> : <AgencyTemplateLibraryPage />;
}
