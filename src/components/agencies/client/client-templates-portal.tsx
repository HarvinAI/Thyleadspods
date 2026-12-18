"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Search, Loader2, RefreshCw, Flame, Snowflake, Thermometer, CircleDot, Megaphone, ExternalLink, X } from "lucide-react";
import { htmlToPlainPreview, templateBodyToHtml, type Temperature } from "@/lib/templates-helpers";

type Lifecycle = "running" | "past" | "managed";

type LinkedCampaign = { id: number; name: string; status: string; sent: number; positive: number };

type TemplateRow = {
  id: string;
  name: string;
  subject: string;
  body: string;
  tags: string[];
  status: "active" | "paused" | "draft";
  linkedCampaigns: LinkedCampaign[];
  stats: { sent: number; positive: number; replies: number; positiveRate: number; replyRate: number };
  temperature: Temperature;
  anyCampaignActive: boolean;
  lifecycle: Lifecycle;
};

export default function ClientTemplatesPortal({ projectId, clientName }: { projectId: string; clientName: string }) {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [tempFilter, setTempFilter] = useState<"all" | Temperature>("all");
  const [lifecycleFilter, setLifecycleFilter] = useState<"all" | Lifecycle>("all");
  const [viewing, setViewing] = useState<TemplateRow | null>(null);
  const [viewMode, setViewMode] = useState<"readable" | "example">("readable");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/templates?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load templates"); return; }
      setTemplates(json.templates || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (tempFilter !== "all" && t.temperature !== tempFilter) return false;
      if (lifecycleFilter !== "all" && t.lifecycle !== lifecycleFilter) return false;
      if (q) {
        const hay = `${t.name} ${t.subject} ${t.tags.join(" ")} ${htmlToPlainPreview(t.body, 500)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [templates, search, tempFilter, lifecycleFilter]);

  const counts = useMemo(() => ({
    total: templates.length,
    running: templates.filter((t) => t.lifecycle === "running").length,
    past: templates.filter((t) => t.lifecycle === "past").length,
    hot: templates.filter((t) => t.temperature === "hot").length,
    mild: templates.filter((t) => t.temperature === "mild").length,
    cold: templates.filter((t) => t.temperature === "cold").length,
  }), [templates]);

  return (
    <>
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-800">Templates</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {counts.total} templates · {counts.running} running · {counts.past} past · {counts.hot} hot for {clientName}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="w-44 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
            />
          </div>
          <button onClick={fetchData} disabled={loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Lifecycle</span>
        {(["all", "running", "past", "managed"] as const).map((s) => {
          const active = lifecycleFilter === s;
          const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
          return (
            <button
              key={s}
              onClick={() => setLifecycleFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {lbl}
            </button>
          );
        })}
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-3 mr-1">Temperature</span>
        {(["all", "hot", "mild", "cold"] as const).map((s) => {
          const active = tempFilter === s;
          const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
          return (
            <button
              key={s}
              onClick={() => setTempFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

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
            No templates match your filters.
          </div>
        ) : (
          <ul className="grid gap-3 grid-cols-1 lg:grid-cols-2">
            {filtered.map((t) => {
              const ts = tempStyle(t.temperature);
              const ls = lifeStyle(t.lifecycle);
              const preview = htmlToPlainPreview(templateBodyToHtml(t.body, "sample"), 220);
              return (
                <li key={t.id} onClick={() => { setViewMode("readable"); setViewing(t); }} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3 cursor-pointer hover:border-[#8B2E3A]/40 hover:shadow-sm transition-colors">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-[14px] font-semibold text-slate-900 truncate" title={t.name}>{t.name}</h3>
                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${ls.cls}`}>
                        {ls.icon}{t.lifecycle}
                      </span>
                    </div>
                    {t.subject && <p className="text-[12px] text-slate-700 mt-1 truncate font-medium">Subject: {t.subject}</p>}
                  </div>
                  {preview && <p className="text-[11.5px] text-slate-500 leading-relaxed line-clamp-3">{preview}</p>}
                  <span className="text-[10.5px] font-semibold text-[#8B2E3A]">Click to read full email →</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${ts.cls}`}>
                      {ts.icon}{t.temperature}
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
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Used in {t.linkedCampaigns.length} campaign{t.linkedCampaigns.length === 1 ? "" : "s"}</p>
                      <ul className="space-y-1">
                        {t.linkedCampaigns.slice(0, 3).map((c) => (
                          <li key={c.id} className="flex items-center gap-1.5 text-[11px]">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-slate-300"}`} />
                            <span className="text-slate-700 truncate flex-1 min-w-0" title={c.name}>{c.name}</span>
                            <span className="text-slate-400 tabular-nums text-[10.5px] shrink-0">{c.positive}/{c.sent.toLocaleString()}</span>
                            <ExternalLink size={9} className="text-slate-300 shrink-0" />
                          </li>
                        ))}
                        {t.linkedCampaigns.length > 3 && <li className="text-[10.5px] text-slate-400 pl-3">+{t.linkedCampaigns.length - 3} more</li>}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>

    {viewing && (
      <div className="fixed inset-0 z-50 bg-white flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-slate-900 truncate">{viewing.name}</h2>
            {viewing.subject && <p className="text-[12px] text-slate-500 mt-0.5 truncate">Subject: {viewing.subject}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 bg-slate-100 rounded-md p-0.5">
              <button onClick={() => setViewMode("readable")} className={`px-2.5 py-1 text-[11.5px] font-semibold rounded ${viewMode === "readable" ? "bg-white text-[var(--select)] shadow-sm" : "text-slate-500"}`}>Readable</button>
              <button onClick={() => setViewMode("example")} className={`px-2.5 py-1 text-[11.5px] font-semibold rounded ${viewMode === "example" ? "bg-white text-[var(--select)] shadow-sm" : "text-slate-500"}`}>Example contact</button>
            </div>
            <button onClick={() => setViewing(null)} className="p-2 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto w-full px-6 py-8">
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              {viewing.subject && (
                <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Subject</p>
                  <p className="text-[15px] font-semibold text-slate-900 mt-0.5" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(viewing.subject, viewMode === "readable" ? "chips" : "sample") }} />
                </div>
              )}
              <div className="px-6 py-6 text-[15px] leading-relaxed text-slate-800 [&_div]:min-h-[0.5em]" dangerouslySetInnerHTML={{ __html: templateBodyToHtml(viewing.body, viewMode === "readable" ? "chips" : "sample") }} />
            </div>
            {viewing.linkedCampaigns.length > 0 && (
              <div className="mt-5">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Used in {viewing.linkedCampaigns.length} campaign{viewing.linkedCampaigns.length === 1 ? "" : "s"}</p>
                <ul className="space-y-1.5">
                  {viewing.linkedCampaigns.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 text-[12.5px] text-slate-700">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-slate-300"}`} />
                      <span className="truncate flex-1">{c.name}</span>
                      <span className="text-slate-400 tabular-nums text-[11.5px]">{c.positive}/{c.sent.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-[11px] text-slate-400 mt-4">
              {viewMode === "readable" ? "Variables like {{first_name}} are filled with each recipient's real details when sent." : "Shown with sample values for an example contact."}
            </p>
          </div>
        </div>
      </div>
    )}
    </>
  );
}

function tempStyle(t: Temperature): { cls: string; icon: React.ReactElement } {
  if (t === "hot") return { cls: "bg-rose-50 text-rose-700 border-rose-200", icon: <Flame size={10} /> };
  if (t === "mild") return { cls: "bg-amber-50 text-amber-700 border-amber-200", icon: <Thermometer size={10} /> };
  if (t === "cold") return { cls: "bg-sky-50 text-sky-700 border-sky-200", icon: <Snowflake size={10} /> };
  return { cls: "bg-slate-100 text-slate-500 border-slate-200", icon: <CircleDot size={10} /> };
}

function lifeStyle(l: Lifecycle): { cls: string; icon: React.ReactElement } {
  if (l === "running") return { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> };
  if (l === "past") return { cls: "bg-slate-100 text-slate-600 border-slate-200", icon: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> };
  return { cls: "bg-[#FAEFF1] text-[#561C24] border-[#E7B2B9]", icon: <Megaphone size={9} /> };
}
