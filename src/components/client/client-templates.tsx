"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Plus, Search, X, Loader2, Pencil, Trash2, UploadCloud, Megaphone, FileUp, ClipboardEdit, RefreshCw, Save, ChevronRight, ChevronDown, LayoutGrid, List as ListIcon, Mail, UserSquare, UserRound, CalendarDays, Folder, FolderPlus, FolderOpen, Check, TrendingUp, Bold, Italic, Underline, List, ListOrdered, RemoveFormatting, Braces } from "lucide-react";
import { htmlToPlainPreview, parseEmailFile, templateBodyToHtml, readableTextToHtml, type Temperature } from "@/lib/templates-helpers";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { templatesKey } from "@/lib/tab-endpoints";
import { SkeletonCards } from "@/components/page-loader";

type TemplatesResponse = { templates: TemplateRow[]; smartleadConfigured: boolean };

type Status = "active" | "paused" | "draft";

type LinkedCampaign = { id: number; name: string; status: string; sent: number; positive: number };

type Lifecycle = "running" | "past" | "managed";

type TemplateRow = {
  id: string;
  name: string;
  subject: string;
  body: string;
  description: string;
  tags: string[];
  status: Status;
  segment: string;
  persona: string;
  linkedCampaignIds: number[];
  linkedCampaigns: LinkedCampaign[];
  stats: { sent: number; positive: number; replies: number; positiveRate: number; replyRate: number };
  temperature: Temperature;
  anyCampaignActive: boolean;
  lifecycle: Lifecycle;
  source: "manual" | "upload" | "smartlead-import";
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
  lastSeenInSmartleadAt: string | null;
};


type SmartleadCampaignLite = { id: number; name: string; status: string };

type Folder = {
  id: string;
  name: string;
  color: string;
  templateIds: string[];
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
};

// Persona/category rules — derive a "shelf" from the template's tags or name so
// the library groups templates the way a bookshelf groups books (e.g. CEO).
const CATEGORY_RULES: Array<{ label: string; re: RegExp }> = [
  { label: "CEO", re: /\bceo\b|chief executive/i },
  { label: "Founder", re: /\bfounders?\b|co-?founder/i },
  { label: "CTO / Engineering", re: /\bcto\b|chief technology|engineering|vp eng|head of eng|\bdevelopers?\b/i },
  { label: "CFO / Finance", re: /\bcfo\b|chief financial|\bfinance\b|controller|\baccounts?\b/i },
  { label: "CMO / Marketing", re: /\bcmo\b|marketing|growth|demand gen|\bbrand\b/i },
  { label: "Sales / Revenue", re: /\bsales\b|revenue|\bcro\b|account exec|\bae\b|\bsdr\b|\bbdr\b|business development/i },
  { label: "Product", re: /\bproduct\b|\bcpo\b|\bpm\b/i },
  { label: "HR / People", re: /\bhr\b|human resource|people ops|\btalent\b|recruit|\bchro\b/i },
  { label: "Operations", re: /\boperations?\b|\bcoo\b|\bops\b|supply chain/i },
  { label: "IT / Security", re: /\bciso\b|\bcio\b|\bit\b|security|infosec/i },
  { label: "Leadership / C-Suite", re: /\bleadership|executive|c-?suite|\bvp\b|\bdirector\b|head of|\bmanager\b/i },
];
function titleCaseTag(s: string): string {
  return s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function personaFromText(text: string): string | null {
  for (const r of CATEGORY_RULES) if (r.re.test(text)) return r.label;
  return null;
}
const HIDDEN_LABEL = /smart\s*lead/i;
function scrubVendor(s: string): string {
  return (s || "").replace(/smart\s*lead/gi, "Campaign").replace(/\s{2,}/g, " ").trim();
}
function firstMeaningfulTag(tags: string[] | undefined): string | null {
  const tag = (tags || []).map((x) => x.trim()).find((x) => x && !HIDDEN_LABEL.test(x));
  return tag || null;
}
function shelfOf(t: TemplateRow): string {
  const tag = firstMeaningfulTag(t.tags);
  if (tag) return titleCaseTag(tag);
  return personaFromText(`${t.name} ${t.subject}`) || "General";
}
const isCatchAllShelf = (label: string) => /general|not linked|uncategor|unassigned|unfiled/i.test(label);

// Explicit persona/segment fields take priority; otherwise fall back to the
// heuristic shelf so older templates still slot somewhere sensible.
function personaOf(t: TemplateRow): string {
  const p = (t.persona || "").trim();
  if (p && !HIDDEN_LABEL.test(p)) return titleCaseTag(p);
  return shelfOf(t);
}
function segmentOf(t: TemplateRow): string {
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
  const label = authorLabel(email);
  const parts = label.split(/\s+/).filter(Boolean);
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

export default function ClientTemplates({ projectId, clientName, actorEmail }: { projectId: string; clientName: string; actorEmail: string }) {
  const { data, loading, error, refresh: fetchData } = useCachedFetch<TemplatesResponse>(
    actorEmail ? templatesKey(projectId, actorEmail) : null,
  );
  const templates = useMemo<TemplateRow[]>(() => data?.templates || [], [data]);
  const smartleadConfigured = !!data?.smartleadConfigured;
  const [syncError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [groupBy, setGroupBy] = useState<"persona" | "segment" | "campaign" | "folder">("persona");
  const [activeShelf, setActiveShelf] = useState<string | null>(null);
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [personaFilter, setPersonaFilter] = useState<string>("all");
  const [authorFilter, setAuthorFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateRow | null>(null);

  const [smartleadCampaigns, setSmartleadCampaigns] = useState<SmartleadCampaignLite[]>([]);

  // ── Personal folders (created by the current user, per client) ──
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderFilter, setFolderFilter] = useState<string>("all"); // "all" | "unfiled" | folderId
  const [folderModal, setFolderModal] = useState<{ open: boolean; templateId: string | null }>({ open: false, templateId: null });

  const loadFolders = useCallback(async () => {
    if (!actorEmail) return;
    try {
      const res = await fetch(`/api/templates/folders?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok && Array.isArray(json.folders)) setFolders(json.folders);
    } catch {}
  }, [actorEmail, projectId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!actorEmail) return;
      try {
        const res = await fetch(`/api/templates/folders?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const json = await res.json();
        if (!cancelled && res.ok && Array.isArray(json.folders)) setFolders(json.folders);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [actorEmail, projectId]);

  const deleteFolder = useCallback(async (id: string) => {
    if (!confirm("Delete this folder? The templates inside stay in your library.")) return;
    await fetch(`/api/templates/folders?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setFolderFilter((cur) => (cur === id ? "all" : cur));
    await loadFolders();
  }, [actorEmail, projectId, loadFolders]);

  const toggleTemplateInFolder = useCallback(async (folderId: string, templateId: string, add: boolean) => {
    // Optimistic update so the checkmark flips instantly.
    setFolders((prev) => prev.map((f) => f.id !== folderId ? f : {
      ...f,
      templateIds: add ? Array.from(new Set([...f.templateIds, templateId])) : f.templateIds.filter((x) => x !== templateId),
    }));
    await fetch("/api/templates/folders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, projectId, id: folderId, [add ? "addTemplateId" : "removeTemplateId"]: templateId }),
    }).catch(() => {});
    await loadFolders();
  }, [actorEmail, projectId, loadFolders]);

  // Create a folder from the modal. Returns an error string (shown inline) or null.
  const submitNewFolder = useCallback(async (name: string, templateId: string | null): Promise<string | null> => {
    const res = await fetch("/api/templates/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, projectId, name }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return json.error || "Could not create folder";
    await loadFolders();
    if (templateId && json.folder?.id) await toggleTemplateInFolder(json.folder.id, templateId, true);
    return null;
  }, [actorEmail, projectId, loadFolders, toggleTemplateInFolder]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/portal/smartlead?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && Array.isArray(json.campaigns)) {
          setSmartleadCampaigns(json.campaigns.map((c: { campaign_id: number; name?: string; status?: string }) => ({
            id: c.campaign_id, name: c.name || `Campaign ${c.campaign_id}`, status: c.status || "unknown",
          })));
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [projectId]);

  // templateId → folders that contain it (for grouping & the folder picker).
  const folderOf = useMemo(() => {
    const m = new Map<string, Folder[]>();
    for (const f of folders) for (const tid of f.templateIds) {
      if (!m.has(tid)) m.set(tid, []);
      m.get(tid)!.push(f);
    }
    return m;
  }, [folders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeFolder = folderFilter !== "all" && folderFilter !== "unfiled"
      ? folders.find((f) => f.id === folderFilter) : null;
    return templates.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (segmentFilter !== "all" && segmentOf(t) !== segmentFilter) return false;
      if (personaFilter !== "all" && personaOf(t) !== personaFilter) return false;
      if (authorFilter !== "all" && (t.createdBy || "").toLowerCase() !== authorFilter.toLowerCase()) return false;
      if (folderFilter === "unfiled" && folderOf.has(t.id)) return false;
      if (activeFolder && !activeFolder.templateIds.includes(t.id)) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.description} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 500)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [templates, search, statusFilter, segmentFilter, personaFilter, authorFilter, folderFilter, folders, folderOf]);

  // Newest templates for the "Freshly Published" row.
  const freshly = useMemo(() => {
    const ts = (t: TemplateRow) => Date.parse(t.createdAt || t.updatedAt || "") || 0;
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

  const personaOptions = useMemo(() => Array.from(new Set(templates.map((t) => personaOf(t)))).sort(), [templates]);
  const segmentOptions = useMemo(() => Array.from(new Set(templates.map((t) => segmentOf(t)))).sort(), [templates]);
  const authorOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of templates) { const e = (t.createdBy || "").toLowerCase(); if (e && !m.has(e)) m.set(e, authorLabel(e)); }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [templates]);

  // Group the filtered templates into library "shelves".
  const shelves = useMemo<Array<[string, TemplateRow[]]>>(() => {
    const m = new Map<string, TemplateRow[]>();
    const add = (k: string, t: TemplateRow) => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); };
    for (const t of filtered) {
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
    const entries = [...m.entries()];
    entries.sort((a, b) => {
      const aLast = isCatchAllShelf(a[0]) ? 1 : 0;
      const bLast = isCatchAllShelf(b[0]) ? 1 : 0;
      if (aLast !== bLast) return aLast - bLast;
      return b[1].length - a[1].length || a[0].localeCompare(b[0]);
    });
    return entries;
  }, [filtered, groupBy, folderOf]);

  const visibleShelves = useMemo(() => activeShelf ? shelves.filter(([label]) => label === activeShelf) : shelves, [shelves, activeShelf]);

  async function deleteTemplate(t: TemplateRow) {
    if (!confirm(`Delete template "${t.name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/templates?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Delete failed"); return; }
    await fetchData();
  }

  const openEdit = (t: TemplateRow) => { setEditing(t); setEditorOpen(true); };
  const gridCls = "grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
  const folderProps = { folders, onToggleFolder: toggleTemplateInFolder, onCreateFolderWith: (templateId: string) => setFolderModal({ open: true, templateId }) };

  return (
    <div className="space-y-6">
      {/* ── Hero ── */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-[#f5f0ff] via-white to-[#fff4ec] px-6 py-9">
        <div className="pointer-events-none absolute inset-0 opacity-[0.55]" style={{ backgroundImage: "radial-gradient(circle at 18% 20%, rgba(104,0,255,0.10), transparent 45%), radial-gradient(circle at 85% 80%, rgba(249,115,22,0.10), transparent 45%)" }} />
        <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 hidden xl:block opacity-70"><PaperMock tilt="-8deg" /></div>
        <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden xl:block opacity-70"><PaperMock tilt="8deg" /></div>
        <div className="relative max-w-3xl mx-auto text-center">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6800FF] bg-white/70 border border-[#6800FF]/15 rounded-full px-3 py-1 mb-3"><FileText size={12} /> Template Library</span>
          <h1 className="text-[25px] font-extrabold text-slate-900 tracking-tight">Every email, organized by who it&apos;s for.</h1>
          <p className="text-[13px] text-slate-500 mt-2">Browse {clientName}&apos;s templates by segment, persona, or author — or write a fresh one.</p>
          <div className="mt-6 flex items-center gap-1 bg-white border border-slate-200 rounded-2xl shadow-sm p-1.5 max-w-2xl mx-auto">
            <select value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)} className="shrink-0 text-[12.5px] font-medium text-slate-600 bg-transparent px-2.5 py-2 rounded-lg hover:bg-slate-50 focus:outline-none border-r border-slate-100 max-w-[130px]">
              <option value="all">All segments</option>
              {segmentOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={personaFilter} onChange={(e) => setPersonaFilter(e.target.value)} className="shrink-0 text-[12.5px] font-medium text-slate-600 bg-transparent px-2.5 py-2 rounded-lg hover:bg-slate-50 focus:outline-none border-r border-slate-100 max-w-[130px]">
              <option value="all">All personas</option>
              {personaOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, subject, or content" className="flex-1 min-w-0 px-3 py-2 text-[13px] bg-transparent focus:outline-none" />
            <button className="shrink-0 w-10 h-10 rounded-xl bg-[#f97316] hover:bg-[#ea6a0c] text-white flex items-center justify-center transition-colors"><Search size={17} /></button>
          </div>
        </div>
      </div>

      {syncError && <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900">Sync error: {syncError}</div>}

      {/* ── Filter row ── */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <FilterSelect value={segmentFilter} onChange={setSegmentFilter} icon="segment" options={[["all", "All segments"], ...segmentOptions.map((s) => [s, s] as [string, string])]} />
          <FilterSelect value={personaFilter} onChange={setPersonaFilter} icon="persona" options={[["all", "All personas"], ...personaOptions.map((p) => [p, p] as [string, string])]} />
          <FilterSelect value={authorFilter} onChange={setAuthorFilter} icon="author" options={[["all", "All authors"], ...authorOptions.map(([e, l]) => [e, l] as [string, string])]} />
          <FilterSelect value={statusFilter} onChange={(v) => setStatusFilter(v as typeof statusFilter)} options={[["all", "Any status"], ["active", "Active"], ["paused", "Paused"], ["draft", "Draft"]]} />
          {(segmentFilter !== "all" || personaFilter !== "all" || authorFilter !== "all" || statusFilter !== "all") && (
            <button onClick={() => { setSegmentFilter("all"); setPersonaFilter("all"); setAuthorFilter("all"); setStatusFilter("all"); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg">Clear <X size={12} /></button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
            {(["persona", "segment", "campaign", "folder"] as const).map((g) => (
              <button key={g} onClick={() => { setGroupBy(g); setActiveShelf(null); }} className={`px-2.5 py-1.5 text-[12px] font-semibold transition-colors capitalize ${groupBy === g ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>{g}</button>
            ))}
          </div>
          <div className="inline-flex items-center gap-0.5 border border-slate-200 rounded-lg p-0.5">
            <button onClick={() => setViewMode("grid")} title="Grid" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "grid" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><LayoutGrid size={14} /></button>
            <button onClick={() => setViewMode("list")} title="List" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "list" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><ListIcon size={14} /></button>
          </div>
          <button onClick={fetchData} disabled={loading} title="Refresh" className="w-9 h-9 border border-slate-200 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center disabled:opacity-60"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button>
          <button onClick={() => { setEditing(null); setEditorOpen(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"><Plus size={14} /> New Template</button>
        </div>
      </div>

      {/* ── Active filter chips ── */}
      {(segmentFilter !== "all" || personaFilter !== "all" || authorFilter !== "all") && (
        <div className="flex items-center gap-1.5 flex-wrap -mt-3">
          {segmentFilter !== "all" && <FilterChip label={`Segment: ${segmentFilter}`} onClear={() => setSegmentFilter("all")} />}
          {personaFilter !== "all" && <FilterChip label={`Persona: ${personaFilter}`} onClear={() => setPersonaFilter("all")} />}
          {authorFilter !== "all" && <FilterChip label={`Author: ${authorLabel(authorFilter)}`} onClear={() => setAuthorFilter("all")} />}
        </div>
      )}

      {/* ── My Folders ── */}
      <div className="flex items-center gap-2 flex-wrap -mt-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-0.5"><FolderOpen size={13} /> My Folders</span>
        <FolderTab active={folderFilter === "all"} label="All templates" count={templates.length} onClick={() => setFolderFilter("all")} />
        {folders.map((f) => (
          <FolderTab
            key={f.id}
            active={folderFilter === f.id}
            label={f.name}
            count={f.templateIds.length}
            onClick={() => setFolderFilter(f.id)}
            onDelete={() => deleteFolder(f.id)}
          />
        ))}
        <FolderTab active={folderFilter === "unfiled"} label="Unfiled" muted onClick={() => setFolderFilter("unfiled")} />
        <button onClick={() => setFolderModal({ open: true, templateId: null })} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#6800FF] bg-[#f6f0ff] border border-[#6800FF]/25 hover:bg-[#efe6ff] hover:border-[#6800FF]/40 rounded-lg transition-colors">
          <FolderPlus size={13} /> New folder
        </button>
      </div>

      {/* ── Content ── */}
      {loading && templates.length === 0 ? (
        <SkeletonCards count={8} />
      ) : error ? (
        <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-24 text-sm text-slate-400"><FileText size={30} className="text-slate-300 mx-auto mb-3" />{templates.length === 0 ? <>No templates yet for this client.<br /><span className="text-[11.5px]">Click <span className="font-semibold text-[#6800FF]">New Template</span> to paste, upload, or import one.</span></> : "No templates match your filters."}</div>
      ) : (
        <div className="space-y-8">
          {!activeShelf && topPerformers.length > 0 && (
            <section>
              <div className="flex items-center gap-1.5"><TrendingUp size={16} className="text-emerald-600" /><h3 className="text-[16px] font-bold text-slate-900">Top Performing</h3></div>
              <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">Best templates by positive-reply rate — sent, replies, and positives with rates.</p>
              <div className={gridCls}>{topPerformers.map((t, i) => <TopTemplateCard key={t.id} t={t} rank={i + 1} onEdit={() => openEdit(t)} />)}</div>
            </section>
          )}
          {!activeShelf && freshly.length > 0 && (
            <section>
              <div className="flex items-center gap-1.5"><h3 className="text-[16px] font-bold text-slate-900">Freshly Published</h3><ChevronRight size={16} className="text-slate-400" /></div>
              <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">Your newest templates, hot off the press.</p>
              {viewMode === "grid"
                ? <div className={gridCls}>{freshly.map((t) => <TemplatePreviewCard key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} {...folderProps} />)}</div>
                : <div className="space-y-2">{freshly.map((t) => <TemplateListRow key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} {...folderProps} />)}</div>}
            </section>
          )}
          {visibleShelves.map(([label, items]) => (
            <section key={label}>
              <div className="flex items-center gap-2.5 mb-3">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#f0e6ff] to-[#e8dcff] text-[#6800FF] flex items-center justify-center shrink-0">
                  {groupBy === "folder" ? <Folder size={17} /> : groupBy === "campaign" ? <Megaphone size={17} /> : groupBy === "segment" ? <LayoutGrid size={17} /> : <FileText size={17} />}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-bold text-slate-900 truncate">{label}</h3>
                    <span className="text-[11px] font-bold text-[#6800FF] bg-[#f0e6ff] rounded-full px-2 py-0.5 shrink-0">{items.length}</span>
                  </div>
                  <p className="text-[12px] text-slate-500 mt-0.5">{groupBy === "folder" ? (label === "Unfiled" ? "Templates not in any of your folders." : `Templates you saved in ${label}.`) : groupBy === "campaign" ? "Templates used in this campaign." : groupBy === "segment" ? `Templates for the ${label} segment.` : `Templates for ${label} outreach.`}</p>
                </div>
              </div>
              {viewMode === "grid"
                ? <div className={gridCls}>{items.map((t) => <TemplatePreviewCard key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} {...folderProps} />)}</div>
                : <div className="space-y-2">{items.map((t) => <TemplateListRow key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} {...folderProps} />)}</div>}
            </section>
          ))}
        </div>
      )}

      {editorOpen && (
        <TemplateEditor
          projectId={projectId}
          actorEmail={actorEmail}
          editing={editing}
          smartleadCampaigns={smartleadCampaigns}
          smartleadConfigured={smartleadConfigured}
          onClose={() => setEditorOpen(false)}
          onSaved={async () => { setEditorOpen(false); await fetchData(); }}
        />
      )}

      {folderModal.open && (
        <FolderNameModal
          onClose={() => setFolderModal({ open: false, templateId: null })}
          onSubmit={(name) => submitNewFolder(name, folderModal.templateId)}
        />
      )}
    </div>
  );
}

function FolderNameModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  async function submit() {
    const n = name.trim();
    if (!n) { setErr("Please enter a folder name"); return; }
    setSaving(true); setErr("");
    const error = await onSubmit(n);
    setSaving(false);
    if (error) { setErr(error); return; }
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 pt-5 pb-4">
          <div className="flex items-center gap-2.5 mb-3.5">
            <span className="w-9 h-9 rounded-xl bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center shrink-0"><FolderPlus size={17} /></span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-slate-900">New folder</h3>
              <p className="text-[12px] text-slate-500">Organize your templates your way.</p>
            </div>
          </div>
          <input
            ref={inputRef}
            value={name}
            onChange={(e) => { setName(e.target.value); if (err) setErr(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } if (e.key === "Escape") onClose(); }}
            placeholder="e.g. Q3 Outbound, Favorites…"
            maxLength={60}
            className="w-full px-3.5 py-2.5 text-[13.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
          />
          {err && <p className="mt-2 text-[12px] text-rose-600">{err}</p>}
        </div>
        <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
          <button onClick={submit} disabled={saving || !name.trim()} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <FolderPlus size={14} />} Create folder
          </button>
        </div>
      </div>
    </div>
  );
}

function PaperMock({ tilt }: { tilt: string }) {
  return (
    <div className="w-40 h-52 rounded-lg bg-white border border-slate-200 shadow-sm p-3.5" style={{ transform: `rotate(${tilt})` }}>
      <p className="text-[10px] font-semibold text-slate-300">Email</p>
      <div className="mt-2.5 space-y-1.5">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="h-1.5 rounded bg-slate-100" style={{ width: `${55 + ((i * 17) % 42)}%` }} />)}</div>
    </div>
  );
}

function FilterSelect({ value, onChange, options, icon }: { value: string; onChange: (v: string) => void; options: Array<[string, string]>; icon?: "segment" | "persona" | "author" }) {
  const active = value !== "all";
  const LeadIcon = icon === "segment" ? LayoutGrid : icon === "persona" ? UserSquare : icon === "author" ? UserRound : null;
  return (
    <div className="relative">
      {LeadIcon && <LeadIcon size={13} className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[#6800FF]" : "text-slate-400"}`} />}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`appearance-none text-[12.5px] font-semibold rounded-lg ${LeadIcon ? "pl-8" : "pl-3"} pr-8 py-1.5 focus:outline-none cursor-pointer transition-colors ${active ? "text-[#6800FF] bg-[#f6f0ff] border border-[#6800FF]/30" : "text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 focus:border-[#6800FF]"}`}>
        {options.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
      </select>
      <ChevronDown size={13} className={`absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[#6800FF]" : "text-slate-400"}`} />
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#6800FF] bg-[#f0e6ff] border border-[#6800FF]/20 rounded-full pl-2.5 pr-1.5 py-1">
      {label}
      <button onClick={onClear} className="w-4 h-4 rounded-full hover:bg-[#6800FF]/15 flex items-center justify-center"><X size={11} /></button>
    </span>
  );
}

function FolderTab({ active, label, count, muted, onClick, onDelete }: { active: boolean; label: string; count?: number; muted?: boolean; onClick: () => void; onDelete?: () => void }) {
  return (
    <span className={`group/tab inline-flex items-center gap-1.5 rounded-lg border pl-2.5 pr-1.5 py-1.5 text-[12px] font-semibold transition-colors ${
      active ? "border-[#6800FF] bg-[#f0e6ff] text-[#6800FF]"
      : muted ? "border-slate-200 bg-white text-slate-400 hover:bg-slate-50"
      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
    }`}>
      <button onClick={onClick} className="inline-flex items-center gap-1.5">
        <Folder size={12} className={active ? "text-[#6800FF]" : "text-slate-400"} />
        <span className="truncate max-w-[160px]" title={label}>{label}</span>
        {typeof count === "number" && <span className={`text-[10.5px] ${active ? "text-[#6800FF]/70" : "text-slate-400"}`}>{count}</span>}
      </button>
      {onDelete && (
        <button onClick={(e) => { e.stopPropagation(); onDelete(); }} title="Delete folder" className="w-4 h-4 rounded-full text-slate-300 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center opacity-0 group-hover/tab:opacity-100 transition-opacity">
          <X size={11} />
        </button>
      )}
    </span>
  );
}

function FolderPicker({ template, folders, onToggle, onCreate }: {
  template: TemplateRow;
  folders: Folder[];
  onToggle: (folderId: string, add: boolean) => void;
  onCreate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const memberIds = useMemo(() => new Set(folders.filter((f) => f.templateIds.includes(template.id)).map((f) => f.id)), [folders, template.id]);
  const inAny = memberIds.size > 0;
  const templateName = scrubVendor(template.name) || scrubVendor(template.subject) || "Untitled template";
  const MENU_W = 240;

  const place = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const m = 8, gap = 6;
    const left = Math.round(Math.min(Math.max(m, r.left), window.innerWidth - MENU_W - m));
    const spaceBelow = window.innerHeight - r.bottom - m;
    const openUp = spaceBelow < 220 && r.top - m > spaceBelow;
    setPos({
      left,
      top: openUp ? undefined : Math.round(r.bottom + gap),
      bottom: openUp ? Math.round(window.innerHeight - r.top + gap) : undefined,
      maxH: Math.round((openUp ? r.top - m : spaceBelow) - gap),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => { window.removeEventListener("scroll", onMove, true); window.removeEventListener("resize", onMove); };
  }, [open, place]);

  return (
    <>
      <button
        ref={btnRef}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        title={`Save “${templateName}” to a folder`}
        className={`w-7 h-7 rounded-md flex items-center justify-center ${inAny ? "text-[#6800FF] hover:bg-[#f0e6ff]" : "text-slate-400 hover:bg-slate-100 hover:text-[#6800FF]"}`}
      >
        <FolderPlus size={13} />
      </button>
      {open && pos && createPortal(
        <div className="fixed inset-0 z-[70]" onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
          <div className="fixed bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 flex flex-col" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: MENU_W, maxHeight: pos.maxH }} onClick={(e) => e.stopPropagation()}>
            <div className="px-2 pt-1 pb-2 mb-1 border-b border-slate-100 shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Save to folder</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <FileText size={12} className="text-[#6800FF] shrink-0" />
                <p className="text-[12px] font-semibold text-slate-800 truncate" title={templateName}>{templateName}</p>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {folders.length === 0 && <p className="px-2 py-2 text-[11.5px] text-slate-400">No folders yet — create one below.</p>}
              {folders.map((f) => {
                const on = memberIds.has(f.id);
                return (
                  <button key={f.id} onClick={() => onToggle(f.id, !on)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-slate-50 text-left">
                    <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${on ? "bg-[#6800FF] border-[#6800FF]" : "border-slate-300"}`}>{on && <Check size={9} className="text-white" />}</span>
                    <Folder size={12} className="text-slate-400 shrink-0" />
                    <span className="text-[12px] text-slate-700 truncate flex-1">{f.name}</span>
                  </button>
                );
              })}
            </div>
            <button onClick={() => { setOpen(false); onCreate(); }} className="w-full flex items-center gap-1.5 px-2 py-1.5 mt-1 border-t border-slate-100 text-[12px] font-semibold text-[#6800FF] hover:bg-[#f6f0ff] rounded-md shrink-0">
              <FolderPlus size={12} /> New folder…
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

type FolderCardProps = {
  folders: Folder[];
  onToggleFolder: (folderId: string, templateId: string, add: boolean) => void;
  onCreateFolderWith: (templateId: string) => void;
};

function TemplatePreviewCard({ t, onEdit, onDelete, folders, onToggleFolder, onCreateFolderWith }: { t: TemplateRow; onEdit: () => void; onDelete: () => void } & FolderCardProps) {
  const preview = scrubVendor(htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 300));
  const statusStyle = statusBadgeStyle(t.status);
  const persona = personaOf(t);
  const segment = segmentOf(t);
  return (
    <div onClick={onEdit} className="group relative rounded-2xl border border-slate-200 bg-white p-3 hover:shadow-lg hover:shadow-slate-200/60 hover:border-[#6800FF]/40 hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col">
      <div className="rounded-xl bg-gradient-to-b from-slate-50 to-white border border-slate-100 px-3.5 py-3 h-40 overflow-hidden relative">
        <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5"><UserSquare size={9} />{persona}</span>
          {segment !== "Unassigned" && <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5"><LayoutGrid size={9} />{segment}</span>}
        </div>
        <p className="text-[11.5px] font-bold text-slate-800 line-clamp-2 leading-snug">{scrubVendor(t.subject) || "(no subject)"}</p>
        <div className="mt-2 h-px bg-slate-100" />
        <p className="mt-2 text-[9.5px] text-slate-400 leading-[1.7] line-clamp-4">{preview || "(empty body)"}</p>
      </div>
      <div className="mt-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
          <div className="flex items-center gap-1.5 mt-1">
            <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${statusStyle.cls}`}>{statusStyle.dot}{t.status}</span>
            {t.linkedCampaigns.length > 0 && <span className="text-[9.5px] text-slate-400 inline-flex items-center gap-1"><Megaphone size={9} /> {t.linkedCampaigns.length}</span>}
          </div>
        </div>
        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-opacity" onClick={(e) => e.stopPropagation()}>
          <FolderPicker template={t} folders={folders} onToggle={(fid, add) => onToggleFolder(fid, t.id, add)} onCreate={() => onCreateFolderWith(t.id)} />
          <button onClick={onEdit} title="Edit" className="w-7 h-7 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center"><Pencil size={13} /></button>
          <button onClick={onDelete} title="Delete" className="w-7 h-7 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center"><Trash2 size={13} /></button>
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
  const subCls = tone === "emerald" ? "text-emerald-600" : tone === "violet" ? "text-[#6800FF]" : "text-slate-400";
  return (
    <div>
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{value}</p>
      {sub !== undefined && <p className={`text-[10px] font-semibold ${subCls}`}>{sub}</p>}
    </div>
  );
}

function TopTemplateCard({ t, rank, onEdit }: { t: TemplateRow; rank: number; onEdit: () => void }) {
  const persona = personaOf(t);
  const segment = segmentOf(t);
  const s = t.stats;
  const fmt = (n: number) => (n || 0).toLocaleString();
  return (
    <div onClick={onEdit} className="group relative rounded-2xl border border-slate-200 bg-white p-3.5 hover:shadow-lg hover:shadow-slate-200/60 hover:border-[#6800FF]/40 hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5"><UserSquare size={9} />{persona}</span>
          {segment !== "Unassigned" && <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-sky-700 bg-sky-50 rounded px-1.5 py-0.5"><LayoutGrid size={9} />{segment}</span>}
        </div>
        <span className={`shrink-0 inline-flex items-center justify-center w-5 h-5 rounded-full text-white text-[10px] font-bold ${rank <= 3 ? "bg-gradient-to-br from-[#6800FF] to-[#8b3bff]" : "bg-slate-300"}`}>{rank}</span>
      </div>
      <p className="text-[13px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
      <p className="text-[11px] text-slate-500 truncate mt-0.5">{scrubVendor(t.subject) || "(no subject)"}</p>
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
        <TemplateMetric label="Sent" value={fmt(s.sent)} />
        <TemplateMetric label="Replies" value={fmt(s.replies)} sub={fmtPct(s.replyRate)} tone="emerald" />
        <TemplateMetric label="Positive" value={fmt(s.positive)} sub={fmtPct(s.positiveRate)} tone="violet" />
      </div>
    </div>
  );
}

function TemplateListRow({ t, onEdit, onDelete, folders, onToggleFolder, onCreateFolderWith }: { t: TemplateRow; onEdit: () => void; onDelete: () => void } & FolderCardProps) {
  const preview = scrubVendor(htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 160));
  const statusStyle = statusBadgeStyle(t.status);
  const persona = personaOf(t);
  return (
    <div onClick={onEdit} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-[#6800FF]/40 hover:shadow-sm cursor-pointer transition-all">
      <div className="w-10 h-12 rounded-lg bg-gradient-to-b from-[#f6f0ff] to-white border border-slate-100 shrink-0 flex items-center justify-center"><Mail size={16} className="text-[#6800FF]/50" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold text-slate-900 truncate">{scrubVendor(t.name)}</p>
        <p className="text-[11.5px] text-slate-500 truncate">{scrubVendor(t.subject) || preview || "(empty)"}</p>
      </div>
      <span className="hidden lg:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5 shrink-0"><UserSquare size={10} />{persona}</span>
      <div className="hidden md:flex items-center gap-1.5 shrink-0 w-32" title={t.createdBy || undefined}>
        <span className="w-5 h-5 rounded-full flex items-center justify-center text-[8.5px] font-bold text-white shrink-0" style={{ backgroundColor: authorHue(t.createdBy || "") }}>{authorInitials(t.createdBy || "")}</span>
        <span className="text-[11px] font-medium text-slate-500 truncate">{authorLabel(t.createdBy || "")}</span>
      </div>
      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${statusStyle.cls}`}>{t.status}</span>
      <span className="text-[11px] text-slate-400 shrink-0 hidden sm:flex items-center gap-1 w-24 justify-end"><CalendarDays size={10} />{exactDate(t.createdAt) || "—"}</span>
      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-opacity" onClick={(e) => e.stopPropagation()}>
        <FolderPicker template={t} folders={folders} onToggle={(fid, add) => onToggleFolder(fid, t.id, add)} onCreate={() => onCreateFolderWith(t.id)} />
        <button onClick={onEdit} title="Edit" className="w-7 h-7 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center"><Pencil size={13} /></button>
        <button onClick={onDelete} title="Delete" className="w-7 h-7 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center"><Trash2 size={13} /></button>
      </div>
    </div>
  );
}


function statusBadgeStyle(s: Status): { cls: string; dot: React.ReactElement } {
  if (s === "active") return { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> };
  if (s === "paused") return { cls: "bg-amber-50 text-amber-700 border-amber-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> };
  return { cls: "bg-slate-100 text-slate-600 border-slate-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> };
}

const TEMPLATE_VARIABLES: Array<{ token: string; label: string }> = [
  { token: "{{first_name}}", label: "First name" },
  { token: "{{last_name}}", label: "Last name" },
  { token: "{{full_name}}", label: "Full name" },
  { token: "{{email}}", label: "Email" },
  { token: "{{company_name}}", label: "Company name" },
  { token: "{{job_title}}", label: "Job title" },
  { token: "{{phone}}", label: "Phone" },
  { token: "{{website}}", label: "Website" },
  { token: "{{linkedin_url}}", label: "LinkedIn URL" },
  { token: "{{city}}", label: "City" },
  { token: "{{country}}", label: "Country" },
  { token: "{{industry}}", label: "Industry" },
  { token: "%sender-name%", label: "Your name (sender)" },
  { token: "{{sl_time_of_day}}", label: "Time of day" },
];

const SIZE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "Small", value: "2" },
  { label: "Normal", value: "3" },
  { label: "Large", value: "5" },
  { label: "X-Large", value: "6" },
];

function TplToolBtn({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      // keep the editor selection while clicking the toolbar
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-[#6800FF] transition-colors"
    >
      {children}
    </button>
  );
}

function RichBody({ valueHtml, syncKey, onChange }: { valueHtml: string; syncKey: number; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [varsOpen, setVarsOpen] = useState(false);

  // Uncontrolled editor: seed the DOM on mount and only when the body is set
  // programmatically (import/upload bumps syncKey) — never on every keystroke,
  // which would reset the caret.
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== valueHtml) ref.current.innerHTML = valueHtml || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  const sync = () => onChange(ref.current?.innerHTML || "");
  const exec = (cmd: string, val?: string) => { ref.current?.focus(); document.execCommand(cmd, false, val); sync(); };
  const insertText = (text: string) => {
    ref.current?.focus();
    document.execCommand("insertText", false, text);
    sync();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:border-[#6800FF] focus-within:ring-2 focus-within:ring-[#6800FF]/10">
      <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-slate-100 bg-slate-50/60 flex-wrap">
        <TplToolBtn onClick={() => exec("bold")} title="Bold"><Bold size={15} /></TplToolBtn>
        <TplToolBtn onClick={() => exec("italic")} title="Italic"><Italic size={15} /></TplToolBtn>
        <TplToolBtn onClick={() => exec("underline")} title="Underline"><Underline size={15} /></TplToolBtn>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <select
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => { if (e.target.value) { exec("fontSize", e.target.value); e.target.value = ""; } }}
          defaultValue=""
          title="Text size"
          className="h-7 text-[11.5px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-1.5 focus:outline-none focus:border-[#6800FF] cursor-pointer"
        >
          <option value="" disabled>Size</option>
          {SIZE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <TplToolBtn onClick={() => exec("insertUnorderedList")} title="Bullet list"><List size={15} /></TplToolBtn>
        <TplToolBtn onClick={() => exec("insertOrderedList")} title="Numbered list"><ListOrdered size={15} /></TplToolBtn>
        <TplToolBtn onClick={() => exec("removeFormat")} title="Clear formatting"><RemoveFormatting size={15} /></TplToolBtn>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setVarsOpen((v) => !v)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11.5px] font-semibold text-[#6800FF] hover:bg-[#f0e6ff] transition-colors"
            title="Insert a personalization variable"
          >
            <Braces size={13} /> Variables <ChevronDown size={12} />
          </button>
          {varsOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setVarsOpen(false)} />
              <div className="absolute z-20 mt-1 left-0 w-56 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { insertText(v.token); setVarsOpen(false); }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <span className="text-[12px] text-slate-700">{v.label}</span>
                    <span className="text-[10.5px] font-mono text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5 shrink-0">{v.token}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={sync}
        data-placeholder="Hi {{first_name}}, — write your email and use the toolbar to format it."
        className="reply-editor tpl-body-editor flex-1 min-h-[260px] overflow-y-auto px-3.5 py-3 text-[13.5px] leading-relaxed text-slate-800 focus:outline-none"
      />
    </div>
  );
}

function TemplateEditor({ projectId, actorEmail, editing, smartleadCampaigns, smartleadConfigured, onClose, onSaved }: {
  projectId: string;
  actorEmail: string;
  editing: TemplateRow | null;
  smartleadCampaigns: SmartleadCampaignLite[];
  smartleadConfigured: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const isEdit = !!editing;
  const [mode, setMode] = useState<"paste" | "upload" | "smartlead">("paste");
  const [name, setName] = useState(editing?.name || "");
  const [subject, setSubject] = useState(editing?.subject || "");
  const [body, setBody] = useState(editing?.body || "");
  const [bodySync, setBodySync] = useState(0);
  const [description, setDescription] = useState(editing?.description || "");
  const [tagsInput, setTagsInput] = useState((editing?.tags || []).filter((x) => !HIDDEN_LABEL.test(x)).join(", "));
  const [segment, setSegment] = useState(editing?.segment || "");
  const [persona, setPersona] = useState(editing?.persona || "");
  const [status, setStatus] = useState<Status>(editing?.status || "draft");
  const [linkedIds, setLinkedIds] = useState<number[]>(editing?.linkedCampaignIds || []);
  const [previewMode, setPreviewMode] = useState<"readable" | "example">("readable");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [smartleadPickerCampaign, setSmartleadPickerCampaign] = useState<number | null>(null);
  const [smartleadSequences, setSmartleadSequences] = useState<Array<{ seq_number?: number; subject?: string; email_body?: string }>>([]);
  const [smartleadLoading, setSmartleadLoading] = useState(false);

  async function handleFile(file: File) {
    setErr("");
    try {
      const text = await file.text();
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const parsed = parseEmailFile(text, ext);
      if (!name) setName(file.name.replace(/\.[^.]+$/, ""));
      if (parsed.subject && !subject) setSubject(parsed.subject);
      setBody(/<[a-z][\s\S]*>/i.test(parsed.body) ? parsed.body : readableTextToHtml(parsed.body));
      setBodySync((v) => v + 1);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to read file");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  useEffect(() => {
    if (mode !== "smartlead" || !smartleadPickerCampaign) return;
    let cancelled = false;
    (async () => {
      setSmartleadLoading(true);
      try {
        const res = await fetch(`/api/smartlead/campaign/${smartleadPickerCampaign}?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) setSmartleadSequences(json.sequences || []);
      } catch {}
      finally { if (!cancelled) setSmartleadLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [mode, smartleadPickerCampaign, actorEmail]);

  function importSmartleadStep(step: { seq_number?: number; subject?: string; email_body?: string }) {
    if (!name) {
      const camp = smartleadCampaigns.find((c) => c.id === smartleadPickerCampaign);
      setName(`${camp?.name || "Campaign"} · Step ${step.seq_number ?? 1}`);
    }
    if (step.subject) setSubject(step.subject);
    if (step.email_body) { setBody(step.email_body); setBodySync((v) => v + 1); }
    if (smartleadPickerCampaign && !linkedIds.includes(smartleadPickerCampaign)) {
      setLinkedIds([...linkedIds, smartleadPickerCampaign]);
    }
    setMode("paste");
  }

  async function save() {
    if (!name.trim()) { setErr("Name is required"); return; }
    setSaving(true); setErr("");
    try {
      const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
      const payload = {
        actor: actorEmail,
        projectId,
        id: editing?.id,
        name: name.trim(),
        subject,
        body,
        description,
        tags,
        status,
        segment: segment.trim(),
        persona: persona.trim(),
        linkedCampaignIds: linkedIds,
        source: isEdit ? undefined : (mode === "upload" ? "upload" : mode === "smartlead" ? "smartlead-import" : "manual"),
      };
      const res = await fetch("/api/templates", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) { setErr(json.error || "Save failed"); return; }
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col">
      <div className="bg-white w-full flex-1 min-h-0 overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center"><FileText size={17} /></span>
            <div>
              <h2 className="text-[16px] font-bold text-slate-900">{isEdit ? "Edit template" : "New template"}</h2>
              <p className="text-[12px] text-slate-500">{isEdit ? "Update the template details" : "Paste, upload, or import from a campaign"}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
        </div>

        {!isEdit && (
          <div className="px-5 py-2 border-b border-slate-200 bg-slate-50/50 flex items-center gap-1">
            {([
              { key: "paste" as const, label: "Paste", icon: ClipboardEdit },
              { key: "upload" as const, label: "Upload file", icon: FileUp },
              { key: "smartlead" as const, label: "Import from Campaigns", icon: Megaphone, disabled: !smartleadConfigured },
            ]).map((m) => {
              const active = mode === m.key;
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  onClick={() => !m.disabled && setMode(m.key)}
                  disabled={m.disabled}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${active ? "bg-white text-[#6800FF] shadow-sm border border-slate-200" : "text-slate-600 hover:bg-white"}`}
                  title={m.disabled ? "Campaign import not configured" : undefined}
                >
                  <Icon size={11} /> {m.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 max-w-6xl mx-auto w-full">
          {!isEdit && mode === "upload" && (
            <div className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center">
              <UploadCloud size={28} className="text-slate-400 mx-auto mb-2" />
              <p className="text-[12.5px] font-semibold text-slate-700">Drop or pick an .html, .txt, or .eml file</p>
              <p className="text-[11px] text-slate-500 mt-1">We&apos;ll extract the subject and body. You can still edit everything below.</p>
              <button
                onClick={() => fileRef.current?.click()}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
              >
                <UploadCloud size={12} /> Pick file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".html,.htm,.txt,.eml"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); }}
              />
            </div>
          )}

          {!isEdit && mode === "smartlead" && (
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pick a campaign</label>
                <select
                  value={smartleadPickerCampaign ?? ""}
                  onChange={(e) => setSmartleadPickerCampaign(e.target.value ? Number(e.target.value) : null)}
                  className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
                >
                  <option value="">— Select a campaign —</option>
                  {smartleadCampaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} · {c.status}</option>
                  ))}
                </select>
              </div>
              {smartleadPickerCampaign && (
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pick a sequence step</label>
                  {smartleadLoading ? (
                    <p className="mt-2 text-[12px] text-slate-500"><Loader2 size={11} className="inline animate-spin mr-1" /> Loading sequences…</p>
                  ) : smartleadSequences.length === 0 ? (
                    <p className="mt-2 text-[12px] text-slate-400 italic">No sequence steps for this campaign.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 max-h-64 overflow-y-auto">
                      {smartleadSequences.map((s, idx) => (
                        <li key={idx}>
                          <button
                            onClick={() => importSmartleadStep(s)}
                            className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-[#6800FF] hover:bg-[#f0e6ff]/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#6800FF] text-white text-[10px] font-bold">{s.seq_number ?? idx + 1}</span>
                              <p className="text-[12.5px] font-semibold text-slate-800 truncate">{s.subject || "(no subject)"}</p>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{htmlToPlainPreview(s.email_body || "", 160)}</p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Name <span className="text-rose-500">*</span></label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. ICP Founder · v3"
                className="mt-1 w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Subject</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject line"
                className="mt-1 w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
            </div>
            <div className="col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Body</label>
                <div className="inline-flex items-center gap-1 bg-slate-100 rounded-md p-0.5">
                  <button type="button" onClick={() => setPreviewMode("readable")} className={`px-2 py-0.5 text-[10.5px] font-semibold rounded ${previewMode === "readable" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500"}`}>Readable</button>
                  <button type="button" onClick={() => setPreviewMode("example")} className={`px-2 py-0.5 text-[10.5px] font-semibold rounded ${previewMode === "example" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500"}`}>Example contact</button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 items-stretch" style={{ minHeight: "440px" }}>
                <div className="flex flex-col min-h-0">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 mb-1">Write your email</span>
                  <RichBody valueHtml={body} syncKey={bodySync} onChange={setBody} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 mb-1">{previewMode === "readable" ? "Preview" : "Preview · example contact"}</span>
                  <div className="flex-1 rounded-lg border border-slate-200 bg-white p-5 overflow-y-auto text-[14px] leading-relaxed text-slate-800">
                    {(subject || body) ? (
                      <>
                        {subject && (
                          <div className="pb-3 mb-4 border-b border-slate-100 text-[13px] text-slate-500">
                            Subject: <span className="text-slate-900 font-semibold" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(subject, previewMode === "readable" ? "chips" : "sample") }} />
                          </div>
                        )}
                        <div className="tpl-email-preview [&_div]:min-h-[0.5em]" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(body, previewMode === "readable" ? "chips" : "sample") }} />
                      </>
                    ) : (
                      <p className="text-[13px] text-slate-400 italic">Your email preview will appear here as you type.</p>
                    )}
                  </div>
                </div>
              </div>
              <p className="text-[10.5px] text-slate-400 mt-1.5">
                {previewMode === "readable"
                  ? "Use the toolbar for bold, size, and bullets. Insert {{variables}} from the Variables menu; { A | B } spintax collapses to its first option in the preview."
                  : "Right pane rendered with sample contact values. Actual sends use each lead's real data."}
              </p>
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Segment <span className="text-slate-400 font-normal normal-case">(who it targets)</span></label>
              <input
                value={segment}
                onChange={(e) => setSegment(e.target.value)}
                placeholder="e.g. Enterprise SaaS"
                className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Persona <span className="text-slate-400 font-normal normal-case">(the role)</span></label>
              <input
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                placeholder="e.g. CEO, VP Sales"
                className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as Status)}
                className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
              >
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tags <span className="text-slate-400 font-normal normal-case">(comma-separated)</span></label>
              <input
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="e.g. founder, icp-a"
                className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Description <span className="text-slate-400 font-normal normal-case">(optional)</span></label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is this template for?"
                className="mt-1 w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Linked campaigns <span className="text-slate-400 font-normal normal-case">(used for hot/mild/cold)</span></label>
              {smartleadCampaigns.length === 0 ? (
                <p className="mt-1 text-[11px] text-slate-400 italic">No campaigns linked to this client yet.</p>
              ) : (
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  {smartleadCampaigns.map((c) => {
                    const on = linkedIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => setLinkedIds(on ? linkedIds.filter((x) => x !== c.id) : [...linkedIds, c.id])}
                        className={`text-left px-2.5 py-1.5 rounded-md border text-[11.5px] flex items-center gap-2 transition-colors ${on ? "border-[#6800FF] bg-[#f0e6ff] text-[#6800FF]" : "border-slate-200 hover:bg-slate-50 text-slate-700"}`}
                      >
                        <span className={`w-3 h-3 rounded border-2 shrink-0 flex items-center justify-center ${on ? "border-[#6800FF] bg-[#6800FF]" : "border-slate-300 bg-white"}`}>
                          {on && <span className="text-white text-[8px] font-bold">✓</span>}
                        </span>
                        <span className="truncate flex-1" title={c.name}>{c.name}</span>
                        <span className="text-[9.5px] text-slate-400 shrink-0">{c.status}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {err && <div className="text-[12px] px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{err}</div>}
        </div>

        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/50 shrink-0">
          <div className="max-w-6xl mx-auto w-full flex items-center justify-end gap-2">
            <button onClick={onClose} className="px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {isEdit ? "Save changes" : "Create template"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
