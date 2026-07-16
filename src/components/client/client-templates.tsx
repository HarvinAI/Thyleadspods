"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Plus, Search, X, Loader2, Pencil, Trash2, UploadCloud, Megaphone, FileUp, ClipboardEdit, RefreshCw, Save, ChevronRight, ChevronDown, LayoutGrid, List as ListIcon, Mail } from "lucide-react";
import { htmlToPlainPreview, parseEmailFile, templateBodyToHtml, htmlToReadableText, readableTextToHtml, type Temperature } from "@/lib/templates-helpers";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { templatesKey } from "@/lib/tab-endpoints";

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
function shelfOf(t: TemplateRow): string {
  if (t.tags && t.tags.length > 0) return titleCaseTag(t.tags[0]);
  return personaFromText(`${t.name} ${t.subject}`) || "General";
}
const isCatchAllShelf = (label: string) => /general|not linked|uncategor/i.test(label);

export default function ClientTemplates({ projectId, clientName, actorEmail }: { projectId: string; clientName: string; actorEmail: string }) {
  const { data, loading, error, refresh: fetchData } = useCachedFetch<TemplatesResponse>(
    actorEmail ? templatesKey(projectId, actorEmail) : null,
  );
  const templates = useMemo<TemplateRow[]>(() => data?.templates || [], [data]);
  const smartleadConfigured = !!data?.smartleadConfigured;
  const [syncError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [groupBy, setGroupBy] = useState<"category" | "campaign">("category");
  const [activeShelf, setActiveShelf] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<"all" | "manual" | "upload" | "smartlead-import">("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateRow | null>(null);

  const [smartleadCampaigns, setSmartleadCampaigns] = useState<SmartleadCampaignLite[]>([]);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (sourceFilter !== "all" && t.source !== sourceFilter) return false;
      if (tagFilter !== "all" && !(t.tags || []).map((x) => x.toLowerCase()).includes(tagFilter.toLowerCase())) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.description} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 500)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [templates, search, statusFilter, sourceFilter, tagFilter]);

  // Newest templates for the "Freshly Published" row.
  const freshly = useMemo(() => {
    const ts = (t: TemplateRow) => Date.parse(t.createdAt || t.updatedAt || "") || 0;
    return [...filtered].sort((a, b) => ts(b) - ts(a)).slice(0, 8);
  }, [filtered]);

  const personaOptions = useMemo(() => Array.from(new Set(templates.map((t) => shelfOf(t)))).sort(), [templates]);
  const tagOptions = useMemo(() => Array.from(new Set(templates.flatMap((t) => t.tags || []).map((x) => x.trim()).filter(Boolean))).sort(), [templates]);

  // Group the filtered templates into library "shelves".
  const shelves = useMemo<Array<[string, TemplateRow[]]>>(() => {
    const m = new Map<string, TemplateRow[]>();
    const add = (k: string, t: TemplateRow) => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); };
    for (const t of filtered) {
      if (groupBy === "campaign") {
        if (!t.linkedCampaigns || t.linkedCampaigns.length === 0) add("Not linked to a campaign", t);
        else for (const c of t.linkedCampaigns) add(c.name || `Campaign ${c.id}`, t);
      } else {
        add(shelfOf(t), t);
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
  }, [filtered, groupBy]);

  const visibleShelves = useMemo(() => activeShelf ? shelves.filter(([label]) => label === activeShelf) : shelves, [shelves, activeShelf]);

  async function deleteTemplate(t: TemplateRow) {
    if (!confirm(`Delete template "${t.name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/templates?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Delete failed"); return; }
    await fetchData();
  }

  const openEdit = (t: TemplateRow) => { setEditing(t); setEditorOpen(true); };
  const gridCls = "grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

  return (
    <div className="space-y-6">
      {/* ── Hero ── */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-r from-violet-50 via-white to-amber-50 px-6 py-9">
        <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 hidden xl:block opacity-70"><PaperMock tilt="-8deg" /></div>
        <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden xl:block opacity-70"><PaperMock tilt="8deg" /></div>
        <div className="relative max-w-3xl mx-auto text-center">
          <h1 className="text-[23px] font-extrabold text-slate-900">Welcome to the Template Library! 🎉</h1>
          <p className="text-[13px] text-slate-500 mt-2">Browse {clientName}&apos;s campaign email templates. Search by persona, tag, or content — or create a fresh one.</p>
          <div className="mt-6 flex items-center gap-1 bg-white border border-slate-200 rounded-2xl shadow-sm p-1.5 max-w-2xl mx-auto">
            <select value={activeShelf ?? "all"} onChange={(e) => { setGroupBy("category"); setActiveShelf(e.target.value === "all" ? null : e.target.value); }} className="shrink-0 text-[12.5px] font-medium text-slate-600 bg-transparent px-2.5 py-2 rounded-lg hover:bg-slate-50 focus:outline-none border-r border-slate-100 max-w-[120px]">
              <option value="all">Persona</option>
              {personaOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="shrink-0 text-[12.5px] font-medium text-slate-600 bg-transparent px-2.5 py-2 rounded-lg hover:bg-slate-50 focus:outline-none border-r border-slate-100 max-w-[110px]">
              <option value="all">Tag</option>
              {tagOptions.map((tg) => <option key={tg} value={tg}>{tg}</option>)}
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
          <FilterSelect value={sourceFilter} onChange={(v) => setSourceFilter(v as typeof sourceFilter)} options={[["all", "Creation Type"], ["manual", "Manually created"], ["upload", "Uploaded"], ["smartlead-import", "Imported"]]} />
          <FilterSelect value={statusFilter} onChange={(v) => setStatusFilter(v as typeof statusFilter)} options={[["all", "Status"], ["active", "Active"], ["paused", "Paused"], ["draft", "Draft"]]} />
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
            {(["category", "campaign"] as const).map((g) => (
              <button key={g} onClick={() => { setGroupBy(g); setActiveShelf(null); }} className={`px-3 py-1.5 text-[12px] font-semibold transition-colors ${groupBy === g ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>{g === "category" ? "By persona" : "By campaign"}</button>
            ))}
          </div>
          {activeShelf && <button onClick={() => setActiveShelf(null)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg">{activeShelf} <X size={12} /></button>}
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-0.5 border border-slate-200 rounded-lg p-0.5">
            <button onClick={() => setViewMode("grid")} title="Grid" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "grid" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><LayoutGrid size={14} /></button>
            <button onClick={() => setViewMode("list")} title="List" className={`w-8 h-8 rounded-md flex items-center justify-center ${viewMode === "list" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}><ListIcon size={14} /></button>
          </div>
          <button onClick={fetchData} disabled={loading} title="Refresh" className="w-9 h-9 border border-slate-200 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center disabled:opacity-60"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button>
          <button onClick={() => { setEditing(null); setEditorOpen(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"><Plus size={14} /> New Template</button>
        </div>
      </div>

      {/* ── Content ── */}
      {loading && templates.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-sm text-slate-400"><Loader2 size={14} className="animate-spin mr-2" /> Loading templates…</div>
      ) : error ? (
        <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-24 text-sm text-slate-400"><FileText size={30} className="text-slate-300 mx-auto mb-3" />{templates.length === 0 ? <>No templates yet for this client.<br /><span className="text-[11.5px]">Click <span className="font-semibold text-[#6800FF]">New Template</span> to paste, upload, or import one.</span></> : "No templates match your filters."}</div>
      ) : (
        <div className="space-y-8">
          {!activeShelf && freshly.length > 0 && (
            <section>
              <div className="flex items-center gap-1.5"><h3 className="text-[16px] font-bold text-slate-900">Freshly Published</h3><ChevronRight size={16} className="text-slate-400" /></div>
              <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">Your newest templates, hot off the press.</p>
              {viewMode === "grid"
                ? <div className={gridCls}>{freshly.map((t) => <TemplatePreviewCard key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} />)}</div>
                : <div className="space-y-2">{freshly.map((t) => <TemplateListRow key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} />)}</div>}
            </section>
          )}
          {visibleShelves.map(([label, items]) => (
            <section key={label}>
              <div className="flex items-center gap-1.5"><h3 className="text-[16px] font-bold text-slate-900">{label}</h3><ChevronRight size={16} className="text-slate-400" /><span className="text-[12px] font-semibold text-slate-400">{items.length}</span></div>
              <p className="text-[12.5px] text-slate-500 mb-3 mt-0.5">{groupBy === "campaign" ? "Templates used in this campaign." : `Templates for ${label} outreach.`}</p>
              {viewMode === "grid"
                ? <div className={gridCls}>{items.map((t) => <TemplatePreviewCard key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} />)}</div>
                : <div className="space-y-2">{items.map((t) => <TemplateListRow key={t.id} t={t} onEdit={() => openEdit(t)} onDelete={() => deleteTemplate(t)} />)}</div>}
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

function FilterSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <div className="relative">
      <select value={value} onChange={(e) => onChange(e.target.value)} className="appearance-none text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg pl-3 pr-8 py-1.5 hover:bg-slate-50 focus:outline-none focus:border-[#6800FF] cursor-pointer">
        {options.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
      </select>
      <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  );
}

function publishedLabel(iso: string | null): string {
  if (!iso) return "Draft";
  const d = new Date(iso);
  const t = d.getTime();
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return "Published today";
  if (days === 1) return "Published yesterday";
  if (days < 7) return `Published ${days} days ago`;
  return `Published ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

function TemplatePreviewCard({ t, onEdit, onDelete }: { t: TemplateRow; onEdit: () => void; onDelete: () => void }) {
  const preview = htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 300);
  const statusStyle = statusBadgeStyle(t.status);
  return (
    <div onClick={onEdit} className="group relative rounded-xl border border-slate-200 bg-slate-50/60 p-3 hover:shadow-md hover:border-[#6800FF]/30 hover:-translate-y-0.5 transition-all cursor-pointer">
      <div className="rounded-lg bg-white border border-slate-100 shadow-sm px-3.5 py-3 h-44 overflow-hidden">
        <p className="text-[11.5px] font-bold text-slate-800 line-clamp-2 leading-snug">{t.subject || "(no subject)"}</p>
        <div className="mt-2 h-px bg-slate-100" />
        <p className="mt-2 text-[9.5px] text-slate-400 leading-[1.7] line-clamp-6">{preview || "(empty body)"}</p>
      </div>
      <div className="mt-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-bold text-slate-900 truncate">{t.name}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{publishedLabel(t.createdAt)}</p>
        </div>
        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-opacity" onClick={(e) => e.stopPropagation()}>
          <button onClick={onEdit} title="Edit" className="w-7 h-7 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center"><Pencil size={13} /></button>
          <button onClick={onDelete} title="Delete" className="w-7 h-7 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center"><Trash2 size={13} /></button>
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded ${statusStyle.cls}`}>{statusStyle.dot}{t.status}</span>
        {t.linkedCampaigns.length > 0 && <span className="text-[9.5px] text-slate-400 inline-flex items-center gap-1"><Megaphone size={9} /> {t.linkedCampaigns.length}</span>}
        {(t.tags || []).slice(0, 2).map((tag) => <span key={tag} className="text-[9.5px] text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">{tag}</span>)}
      </div>
    </div>
  );
}

function TemplateListRow({ t, onEdit, onDelete }: { t: TemplateRow; onEdit: () => void; onDelete: () => void }) {
  const preview = htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 160);
  const statusStyle = statusBadgeStyle(t.status);
  return (
    <div onClick={onEdit} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-[#6800FF]/30 hover:shadow-sm cursor-pointer transition-all">
      <div className="w-10 h-12 rounded bg-slate-50 border border-slate-100 shrink-0 flex items-center justify-center"><Mail size={16} className="text-slate-300" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold text-slate-900 truncate">{t.name}</p>
        <p className="text-[11.5px] text-slate-500 truncate">{t.subject || preview || "(empty)"}</p>
      </div>
      {(t.tags || []).slice(0, 2).map((tag) => <span key={tag} className="hidden md:inline text-[10px] text-slate-500 bg-slate-100 rounded px-1.5 py-0.5 shrink-0">{tag}</span>)}
      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${statusStyle.cls}`}>{t.status}</span>
      <span className="text-[11px] text-slate-400 shrink-0 hidden sm:block">{publishedLabel(t.createdAt)}</span>
      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-opacity" onClick={(e) => e.stopPropagation()}>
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
  const [body, setBody] = useState(htmlToReadableText(editing?.body || ""));
  const [description, setDescription] = useState(editing?.description || "");
  const [tagsInput, setTagsInput] = useState((editing?.tags || []).join(", "));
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
      setBody(htmlToReadableText(parsed.body));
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
    if (step.email_body) setBody(htmlToReadableText(step.email_body));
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
        body: readableTextToHtml(body),
        description,
        tags,
        status,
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
                <div className="flex flex-col">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 mb-1">Write your email</span>
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={"Type your email normally.\n\nHi {{first_name}},\n\nUse {{variables}} for personalization, and { option A | option B } for spintax."}
                    className="flex-1 w-full px-3.5 py-3 text-[13.5px] leading-relaxed bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 resize-none"
                  />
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
                        <div className="tpl-email-preview [&_div]:min-h-[0.5em]" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(readableTextToHtml(body), previewMode === "readable" ? "chips" : "sample") }} />
                      </>
                    ) : (
                      <p className="text-[13px] text-slate-400 italic">Your email preview will appear here as you type.</p>
                    )}
                  </div>
                </div>
              </div>
              <p className="text-[10.5px] text-slate-400 mt-1.5">
                {previewMode === "readable"
                  ? "Type normally — line breaks become paragraphs on save. {{variables}} show as chips; { A | B } spintax is collapsed to its first option in the preview."
                  : "Right pane rendered with sample contact values. Actual sends use each lead's real data."}
              </p>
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
