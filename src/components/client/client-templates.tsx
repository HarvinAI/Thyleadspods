"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Plus, Search, X, Loader2, Pencil, Trash2, UploadCloud, Megaphone, FileUp, ClipboardEdit, Flame, Snowflake, Thermometer, CircleDot, ExternalLink, RefreshCw, Save } from "lucide-react";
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

type SyncSummary = { created: number; updated: number; total: number; campaigns: number } | null;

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
  const [syncSummary] = useState<SyncSummary>(null);
  const [syncError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [tempFilter, setTempFilter] = useState<"all" | Temperature>("all");
  const [lifecycleFilter, setLifecycleFilter] = useState<"all" | Lifecycle>("all");
  const [groupBy, setGroupBy] = useState<"category" | "campaign">("category");
  const [activeShelf, setActiveShelf] = useState<string | null>(null);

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
      if (tempFilter !== "all" && t.temperature !== tempFilter) return false;
      if (lifecycleFilter !== "all" && t.lifecycle !== lifecycleFilter) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.description} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 500)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [templates, search, statusFilter, tempFilter, lifecycleFilter]);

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

  const counts = useMemo(() => ({
    total: templates.length,
    active: templates.filter((t) => t.status === "active").length,
    paused: templates.filter((t) => t.status === "paused").length,
    draft: templates.filter((t) => t.status === "draft").length,
    hot: templates.filter((t) => t.temperature === "hot").length,
    mild: templates.filter((t) => t.temperature === "mild").length,
    cold: templates.filter((t) => t.temperature === "cold").length,
    running: templates.filter((t) => t.lifecycle === "running").length,
    past: templates.filter((t) => t.lifecycle === "past").length,
    managed: templates.filter((t) => t.lifecycle === "managed").length,
  }), [templates]);

  async function deleteTemplate(t: TemplateRow) {
    if (!confirm(`Delete template "${t.name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/templates?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Delete failed"); return; }
    await fetchData();
  }

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-800">Template Library</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {counts.total} templates on {shelves.length} shelf{shelves.length === 1 ? "" : "s"} · organized by {groupBy === "campaign" ? "campaign" : "persona"} for {clientName}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="w-44 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <button onClick={fetchData} disabled={loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={() => { setEditing(null); setEditorOpen(true); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg transition-colors"
          >
            <Plus size={12} /> New Template
          </button>
        </div>
      </div>

      {syncSummary && syncSummary.campaigns > 0 && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-violet-50 border border-violet-200 text-[11.5px] text-violet-900 flex items-center gap-1.5">
          <Megaphone size={12} className="shrink-0" />
          Synced <span className="font-semibold">{syncSummary.total}</span> unique templates from <span className="font-semibold">{syncSummary.campaigns}</span> campaign{syncSummary.campaigns === 1 ? "" : "s"}
          {(syncSummary.created > 0 || syncSummary.updated > 0) && (
            <span className="text-violet-700">· {syncSummary.created} new, {syncSummary.updated} updated</span>
          )}
        </div>
      )}
      {syncError && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900">
          Sync error: {syncError}
        </div>
      )}

      <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Lifecycle</span>
        {(["all", "running", "past", "managed"] as const).map((s) => {
          const active = lifecycleFilter === s;
          const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
          const count = s === "all" ? counts.total : counts[s];
          return (
            <button
              key={s}
              onClick={() => setLifecycleFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${active ? "bg-[#6800FF] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              <span>{lbl}</span>
              <span className={`tabular-nums text-[10px] ${active ? "text-white/80" : "text-slate-400"}`}>{count}</span>
            </button>
          );
        })}
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-3 mr-1">Status</span>
        {(["all", "active", "paused", "draft"] as const).map((s) => {
          const active = statusFilter === s;
          const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
          const count = s === "all" ? counts.total : counts[s];
          return (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${active ? "bg-[#6800FF] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              <span>{lbl}</span>
              <span className={`tabular-nums text-[10px] ${active ? "text-white/80" : "text-slate-400"}`}>{count}</span>
            </button>
          );
        })}
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-3 mr-1">Temperature</span>
        {(["all", "hot", "mild", "cold"] as const).map((s) => {
          const active = tempFilter === s;
          const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
          const count = s === "all" ? counts.total : counts[s as "hot" | "mild" | "cold"];
          return (
            <button
              key={s}
              onClick={() => setTempFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${active ? "bg-[#6800FF] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              <span>{lbl}</span>
              <span className={`tabular-nums text-[10px] ${active ? "text-white/80" : "text-slate-400"}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {filtered.length > 0 && (
        <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Library</span>
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden mr-2">
            {(["category", "campaign"] as const).map((g) => (
              <button key={g} onClick={() => { setGroupBy(g); setActiveShelf(null); }} className={`px-2.5 py-1 text-[11px] font-semibold transition-colors ${groupBy === g ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>
                {g === "category" ? "By persona" : "By campaign"}
              </button>
            ))}
          </div>
          <button onClick={() => setActiveShelf(null)} className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${activeShelf === null ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            All shelves <span className={`tabular-nums text-[10px] ${activeShelf === null ? "text-white/70" : "text-slate-400"}`}>{shelves.length}</span>
          </button>
          {shelves.map(([label, items]) => (
            <button key={label} onClick={() => setActiveShelf(activeShelf === label ? null : label)} className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${activeShelf === label ? "bg-[#6800FF] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
              <span className="truncate max-w-[160px]">{label}</span>
              <span className={`tabular-nums text-[10px] ${activeShelf === label ? "text-white/80" : "text-slate-400"}`}>{items.length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="min-h-[calc(100vh-260px)] max-h-[calc(100vh-200px)] overflow-auto p-4">
        {loading && templates.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading templates…
          </div>
        ) : error ? (
          <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-sm text-slate-400">
            <FileText size={28} className="text-slate-300 mx-auto mb-2" />
            {templates.length === 0 ? (
              <>
                No templates yet for this client.<br />
                <span className="text-[11px] text-slate-400">Click <span className="font-semibold text-[#6800FF]">New Template</span> to paste one, upload an .html/.eml file, or import from a campaign sequence.</span>
              </>
            ) : (
              "No templates match your filters."
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {visibleShelves.map(([label, items]) => (
              <div key={label}>
                <div className="flex items-center gap-2.5 mb-3">
                  <h3 className="text-[13.5px] font-bold text-slate-900 shrink-0">{label}</h3>
                  <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5 shrink-0">{items.length} template{items.length === 1 ? "" : "s"}</span>
                  <span className="flex-1 h-px bg-slate-200" />
                </div>
                <ul className="grid gap-3 grid-cols-1 lg:grid-cols-2">
                  {items.map((t) => (
                    <TemplateCard key={t.id} t={t} onEdit={() => { setEditing(t); setEditorOpen(true); }} onDelete={() => deleteTemplate(t)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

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
    </section>
  );
}

function TemplateCard({ t, onEdit, onDelete }: { t: TemplateRow; onEdit: () => void; onDelete: () => void }) {
  const tempStyle = temperatureStyle(t.temperature);
  const statusStyle = statusBadgeStyle(t.status);
  const lifecycleSty = lifecycleStyle(t.lifecycle);
  const preview = htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 220) || (t.subject ? "" : "(empty body)");
  const isFromSmartlead = t.source === "smartlead-import";

  return (
    <li className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="text-[14px] font-semibold text-slate-900 truncate" title={t.name}>{t.name}</h3>
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${lifecycleSty.cls}`} title={lifecycleSty.hint}>
              {lifecycleSty.icon}
              {t.lifecycle}
            </span>
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${statusStyle.cls}`}>
              {statusStyle.dot}
              {t.status}
            </span>
            {isFromSmartlead && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-violet-700" title="Discovered from a campaign sequence">
                <Megaphone size={9} /> from Campaign
              </span>
            )}
          </div>
          {t.subject && <p className="text-[12px] text-slate-700 mt-1 truncate font-medium" title={t.subject}>Subject: {t.subject}</p>}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button onClick={onEdit} className="p-1.5 rounded text-slate-400 hover:text-[#6800FF] hover:bg-slate-100" title="Edit">
            <Pencil size={13} />
          </button>
          <button onClick={onDelete} className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Delete">
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {preview && (
        <p className="text-[11.5px] text-slate-500 leading-relaxed line-clamp-3">{preview}</p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <span className={`inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${tempStyle.cls}`}>
          {tempStyle.icon}
          {t.temperature}
        </span>
        {t.stats.sent > 0 ? (
          <span className="text-[10.5px] text-slate-500 tabular-nums">
            <span className="font-semibold text-slate-700">{t.stats.positive}</span>/{t.stats.sent.toLocaleString()} positive <span className="text-slate-400">· {t.stats.positiveRate.toFixed(2)}%</span>
          </span>
        ) : (
          <span className="text-[10.5px] text-slate-400 italic">No campaign data yet</span>
        )}
      </div>

      {t.linkedCampaigns.length > 0 && (
        <div className="border-t border-slate-100 pt-2.5">
          <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Linked campaigns ({t.linkedCampaigns.length})</p>
          <ul className="space-y-1">
            {t.linkedCampaigns.slice(0, 3).map((c) => (
              <li key={c.id} className="flex items-center gap-1.5 text-[11px]">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-slate-300"}`} />
                <a
                  href={`https://app.smartlead.ai/app/email-campaign/${c.id}/analytics`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-700 hover:text-[#6800FF] hover:underline truncate flex-1 min-w-0"
                  title={c.name}
                >
                  {c.name}
                </a>
                <span className="text-slate-400 tabular-nums text-[10.5px] shrink-0">{c.positive}/{c.sent.toLocaleString()}</span>
                <ExternalLink size={9} className="text-slate-300 shrink-0" />
              </li>
            ))}
            {t.linkedCampaigns.length > 3 && (
              <li className="text-[10.5px] text-slate-400 pl-3">+{t.linkedCampaigns.length - 3} more</li>
            )}
          </ul>
        </div>
      )}

      {t.tags.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap">
          {t.tags.map((tag) => (
            <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{tag}</span>
          ))}
        </div>
      )}
    </li>
  );
}

function temperatureStyle(t: Temperature): { cls: string; icon: React.ReactElement } {
  if (t === "hot") return { cls: "bg-rose-50 text-rose-700 border-rose-200", icon: <Flame size={10} /> };
  if (t === "mild") return { cls: "bg-amber-50 text-amber-700 border-amber-200", icon: <Thermometer size={10} /> };
  if (t === "cold") return { cls: "bg-sky-50 text-sky-700 border-sky-200", icon: <Snowflake size={10} /> };
  return { cls: "bg-slate-100 text-slate-500 border-slate-200", icon: <CircleDot size={10} /> };
}

function statusBadgeStyle(s: Status): { cls: string; dot: React.ReactElement } {
  if (s === "active") return { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> };
  if (s === "paused") return { cls: "bg-amber-50 text-amber-700 border-amber-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> };
  return { cls: "bg-slate-100 text-slate-600 border-slate-200", dot: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> };
}

function lifecycleStyle(l: Lifecycle): { cls: string; icon: React.ReactElement; hint: string } {
  if (l === "running") return {
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />,
    hint: "At least one linked campaign is currently active",
  };
  if (l === "past") return {
    cls: "bg-slate-100 text-slate-600 border-slate-200",
    icon: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />,
    hint: "Was used in campaigns that are now paused or completed",
  };
  return {
    cls: "bg-violet-50 text-violet-700 border-violet-200",
    icon: <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />,
    hint: "Managed template — not yet linked to a campaign",
  };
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
