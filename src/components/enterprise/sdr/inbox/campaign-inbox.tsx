"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowUpDown, Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, FileText, Filter,
  Inbox, ListFilter, Mail, MailOpen, MailQuestion, Plus, Search, Send, SlidersHorizontal, Star, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { cx } from "@/components/enterprise/head/kit";
import { SDR_CAMPAIGN_LABEL_DEFAULTS, labelColor } from "@/lib/enterprise/sdr-demo-inbox";
import { Initials, Popover, MenuItem, categoryTone, fmtListTime, prettyCategory, type ToastFn } from "./parts";
import { leadName, type FolderKey, type ListResponse, type SdrMessage, type SdrThread } from "./campaign-types";
import CampaignReader from "./campaign-reader";

const FOLDERS: Array<{ key: FolderKey; label: string; icon: LucideIcon }> = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "unread", label: "Unread replies", icon: MailOpen },
  { key: "drafts", label: "Agent drafts", icon: FileText },
  { key: "sent", label: "Sent", icon: Send },
  { key: "important", label: "Important", icon: Star },
  { key: "snoozed", label: "Snoozed", icon: Clock },
  { key: "reminders", label: "Reminders", icon: Bell },
  { key: "scheduled", label: "Scheduled", icon: CalendarClock },
  { key: "archived", label: "Archived", icon: Archive },
  { key: "untracked", label: "Untracked replies", icon: MailQuestion },
];

const PAGE = 50;
const LIST_CACHE = new Map<string, ListResponse>();
const LABEL_STORE = "sdr-inbox-custom-labels";

type Detail = { thread: Partial<SdrThread> & Record<string, unknown>; messages: SdrMessage[]; syncing?: boolean };

function readStoredLabels(): string[] {
  try {
    const raw = window.localStorage.getItem(LABEL_STORE);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export default function CampaignInbox({ toast, registerSync }: { toast: ToastFn; registerSync: (fn: () => Promise<void>) => void }) {
  const { user } = useAuth();
  const demoCompany = isDemoCompanyUser(user);
  const actor = user?.email || "";
  const [folder, setFolder] = useState<FolderKey>("inbox");
  const [cats, setCats] = useState<string[]>([]);
  const [campaign, setCampaign] = useState("all");
  const [label, setLabel] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [oldest, setOldest] = useState(false);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [viewsOpen, setViewsOpen] = useState(true);
  const [viewsAsc, setViewsAsc] = useState(true);
  const [campaignsOpen, setCampaignsOpen] = useState(true);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [folderMenu, setFolderMenu] = useState(false);
  const [customLabels, setCustomLabels] = useState<string[]>([]);
  const [newLabel, setNewLabel] = useState<string | null>(null);
  const selectedRef = useRef("");
  const autoPicked = useRef(false);

  useEffect(() => { setCustomLabels(readStoredLabels()); }, []);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setOffset(0); setChecked(new Set()); }, [folder, cats, campaign, label, q, oldest]);

  const listKey = `${folder}|${cats.join(",")}|${campaign}|${label}|${q}|${oldest ? 1 : 0}|${offset}`;

  const fetchList = useCallback(async (silent?: boolean) => {
    if (!actor) return;
    const cached = LIST_CACHE.get(listKey);
    if (cached) setData(cached);
    if (!cached && !silent) setLoading(true);
    try {
      const p = new URLSearchParams({ actor, folder, campaign, sort: oldest ? "oldest" : "newest", offset: String(offset), limit: String(PAGE) });
      if (cats.length) p.set("category", cats.join(","));
      if (label) p.set("label", label);
      if (q) p.set("q", q);
      const r = await fetch(`/api/sdr/inbox?${p.toString()}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (!cached) setError(j.error || "Couldn't load your inbox"); return; }
      LIST_CACHE.set(listKey, j as ListResponse);
      setData(j as ListResponse);
      setError("");
    } catch {
      if (!cached) setError("Network error. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, listKey, folder, campaign, oldest, offset, cats, label, q]);

  useEffect(() => { void fetchList(); }, [fetchList]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void fetchList(true); }, 30_000);
    return () => clearInterval(t);
  }, [fetchList]);

  const doSync = useCallback(async () => {
    if (!actor) return;
    const r = await fetch("/api/sdr/inbox/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || "Couldn't start the sync. Try again.", "err"); return; }
    LIST_CACHE.clear();
    await fetchList(true);
    toast(j.queued ? `Syncing ${j.queued} recent conversation${j.queued === 1 ? "" : "s"}. New replies will appear shortly.` : "Your inbox is up to date");
    if (j.queued) setTimeout(() => { LIST_CACHE.clear(); void fetchList(true); }, 6000);
  }, [actor, fetchList, toast]);

  useEffect(() => { registerSync(doSync); }, [registerSync, doSync]);

  const patch = useCallback((key: string, fields: Partial<SdrThread>) => {
    setData((prev) => prev ? { ...prev, threads: prev.threads.map((t) => t.threadKey === key ? { ...t, ...fields } : t) } : prev);
    setDetail((prev) => prev && selectedRef.current === key ? { ...prev, thread: { ...prev.thread, ...fields } } : prev);
  }, []);

  const act = useCallback(async (t: Pick<SdrThread, "leadId" | "campaignId">, body: Record<string, unknown>) => {
    const r = await fetch(`/api/sdr/inbox/thread/${t.leadId}/${t.campaignId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, actor }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
    LIST_CACHE.clear();
    return j as Record<string, unknown>;
  }, [actor]);

  const open = useCallback(async (t: SdrThread) => {
    setSelected(t.threadKey);
    selectedRef.current = t.threadKey;
    setDetail(null);
    setDetailLoading(true);
    try {
      const r = await fetch(`/api/sdr/inbox/thread/${t.leadId}/${t.campaignId}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (selectedRef.current !== t.threadKey) return;
      if (!r.ok) { toast(j.error || "Couldn't open this conversation", "err"); return; }
      setDetail(j as Detail);
      if ((j as Detail).syncing) {
        setTimeout(async () => {
          if (selectedRef.current !== t.threadKey) return;
          const again = await fetch(`/api/sdr/inbox/thread/${t.leadId}/${t.campaignId}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" }).then((x) => x.ok ? x.json() : null).catch(() => null);
          if (again && selectedRef.current === t.threadKey) setDetail(again as Detail);
        }, 3500);
      }
    } finally {
      if (selectedRef.current === t.threadKey) setDetailLoading(false);
    }
    if (t.unread) {
      patch(t.threadKey, { unread: false });
      act(t, { action: "mark-read" }).catch(() => patch(t.threadKey, { unread: true }));
    }
  }, [actor, act, patch, toast]);

  useEffect(() => {
    if (!data || autoPicked.current) return;
    if (data.threads.length) { autoPicked.current = true; void open(data.threads[0]); }
  }, [data, open]);

  const threads = useMemo(() => data?.threads ?? [], [data]);
  const current = useMemo(() => {
    const fromList = threads.find((t) => t.threadKey === selected) || null;
    if (!fromList && !detail) return null;
    return fromList;
  }, [threads, selected, detail]);

  const labelCatalog = useMemo(() => {
    const names = new Map<string, { name: string; color: string; count: number }>();
    if (demoCompany) for (const l of SDR_CAMPAIGN_LABEL_DEFAULTS) names.set(l.name.toLowerCase(), { ...l, count: 0 });
    for (const n of customLabels) if (!names.has(n.toLowerCase())) names.set(n.toLowerCase(), { name: n, color: labelColor(n, SDR_CAMPAIGN_LABEL_DEFAULTS), count: 0 });
    for (const f of data?.facets.labels ?? []) {
      const k = f.name.toLowerCase();
      const prev = names.get(k);
      names.set(k, { name: prev?.name || f.name, color: prev?.color || labelColor(f.name, SDR_CAMPAIGN_LABEL_DEFAULTS), count: f.count });
    }
    return Array.from(names.values());
  }, [customLabels, data?.facets.labels, demoCompany]);

  function addLabel(name: string) {
    const n = name.trim().slice(0, 32);
    if (!n) return;
    if (labelCatalog.some((l) => l.name.toLowerCase() === n.toLowerCase())) { toast(`"${n}" already exists`, "warn"); return; }
    const next = [...customLabels, n];
    setCustomLabels(next);
    try { window.localStorage.setItem(LABEL_STORE, JSON.stringify(next)); } catch {}
    toast(`Label "${n}" created. Apply it from any conversation.`);
  }

  async function toggleStar(t: SdrThread) {
    const next = !t.starred;
    patch(t.threadKey, { starred: next });
    try { await act(t, { action: "toggle-star", starred: next }); }
    catch (e) { patch(t.threadKey, { starred: !next }); toast(e instanceof Error ? e.message : "Couldn't update the conversation. Try again.", "err"); }
  }

  const removeFromList = useCallback((key: string) => {
    setData((prev) => prev ? { ...prev, threads: prev.threads.filter((t) => t.threadKey !== key), total: Math.max(0, prev.total - 1) } : prev);
    if (selectedRef.current === key) { setSelected(""); selectedRef.current = ""; setDetail(null); }
  }, []);

  async function bulk(kind: "read" | "archive" | "star") {
    const rows = threads.filter((t) => checked.has(t.threadKey));
    if (!rows.length) return;
    const results = await Promise.allSettled(rows.map((t) => {
      if (kind === "read") { patch(t.threadKey, { unread: false }); return act(t, { action: "mark-read" }); }
      if (kind === "star") { patch(t.threadKey, { starred: true }); return act(t, { action: "toggle-star", starred: true }); }
      return act(t, { action: "toggle-archive", archived: true }).then((x) => { if (folder !== "archived") removeFromList(t.threadKey); return x; });
    }));
    const failed = results.filter((r) => r.status === "rejected").length;
    setChecked(new Set());
    toast(failed ? `${rows.length - failed} updated, ${failed} couldn't be updated` : `${rows.length} conversation${rows.length === 1 ? "" : "s"} ${kind === "read" ? "marked read" : kind === "star" ? "starred" : "archived"}`, failed ? "warn" : "ok");
    void fetchList(true);
  }

  const counts = data?.folderCounts;
  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE, total);
  const activeFilters = cats.length + (campaign !== "all" ? 1 : 0) + (label ? 1 : 0);
  const folderLabel = FOLDERS.find((f) => f.key === folder)?.label || "Inbox";
  const campaignName = (id: string) => data?.facets.campaigns.find((c) => String(c.id) === id)?.name || "Campaign";

  const folderPane = (
    <aside className="hidden @min-[900px]:flex flex-col w-[214px] @min-[1250px]:w-[244px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div>
          <p className="px-2 mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">For me</p>
          <div className="space-y-0.5">
            {FOLDERS.map((f) => {
              const on = folder === f.key;
              const n = counts?.[f.key] ?? 0;
              const Icon = f.icon;
              return (
                <button key={f.key} type="button" onClick={() => setFolder(f.key)}
                  className={cx("w-full flex items-center justify-between gap-2 px-2.5 py-[7px] rounded-lg text-[13.5px] transition-colors",
                    on ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                  <span className="flex items-center gap-2.5 min-w-0"><Icon size={15} className={on ? "text-[var(--select)] shrink-0" : "text-slate-400 shrink-0"} /><span className="truncate">{f.label}</span></span>
                  {n > 0 && <span className={cx("text-[11.5px] tabular-nums", on ? "text-[var(--select)]" : "text-slate-400")}>{n}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <button type="button" onClick={() => setViewsOpen((v) => !v)} className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600">
              {viewsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />} Views
              {cats.length > 0 && <span className="ml-1 px-1.5 rounded-full bg-[#8B2E3A] text-white text-[9px]">{cats.length}</span>}
            </button>
            <div className="flex items-center gap-2">
              {cats.length > 0 && <button type="button" onClick={() => setCats([])} className="text-[10.5px] font-semibold text-slate-400 hover:text-rose-600">Clear</button>}
              <button type="button" onClick={() => setViewsAsc((v) => !v)} className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-slate-400 hover:text-slate-600" title="Sort views">
                <ArrowUpDown size={11} /> {viewsAsc ? "A–Z" : "Z–A"}
              </button>
            </div>
          </div>
          {viewsOpen && (
            <div className="space-y-0.5">
              {(data?.facets.categories ?? []).length === 0 && <p className="px-2.5 py-1 text-[12px] text-slate-400">No views yet</p>}
              {[...(data?.facets.categories ?? [])].sort((a, b) => viewsAsc ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key)).map((c) => {
                const on = cats.includes(c.key);
                return (
                  <button key={c.key} type="button" onClick={() => setCats((p) => on ? p.filter((x) => x !== c.key) : [...p, c.key])}
                    className={cx("w-full flex items-center justify-between gap-2 px-2.5 py-[7px] rounded-lg text-[13.5px]",
                      on ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                    <span className="flex items-center gap-2.5 min-w-0"><Filter size={13} className={on ? "text-[var(--select)] shrink-0" : "text-slate-400 shrink-0"} /><span className="truncate">{c.key}</span></span>
                    <span className={cx("text-[11.5px] tabular-nums", on ? "text-[var(--select)]" : "text-slate-400")}>{c.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <button type="button" onClick={() => setCampaignsOpen((v) => !v)} className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600">
              {campaignsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />} Campaigns
            </button>
            {campaign !== "all" && <button type="button" onClick={() => setCampaign("all")} className="text-[10.5px] font-semibold text-slate-400 hover:text-rose-600">Clear</button>}
          </div>
          {campaignsOpen && (
            <div className="space-y-0.5">
              <button type="button" onClick={() => setCampaign("all")}
                className={cx("w-full flex items-center justify-between gap-2 px-2.5 py-[7px] rounded-lg text-[13px]",
                  campaign === "all" ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                <span>All campaigns</span>
                <span className="text-[11.5px] tabular-nums">{(data?.facets.campaigns ?? []).reduce((n, c) => n + c.count, 0) || ""}</span>
              </button>
              {(data?.facets.campaigns ?? []).map((c) => {
                const on = campaign === String(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => setCampaign(on ? "all" : String(c.id))} title={c.name}
                    className={cx("w-full flex items-center justify-between gap-2 px-2.5 py-[7px] rounded-lg text-[13px]",
                      on ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                    <span className="truncate">{c.name}</span>
                    <span className={cx("text-[11.5px] tabular-nums shrink-0", on ? "text-[var(--select)]" : "text-slate-400")}>{c.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[12.5px] font-medium text-slate-400">Custom labels</span>
            <button type="button" onClick={() => setNewLabel(newLabel === null ? "" : null)} className="text-slate-400 hover:text-slate-700" title="Create label" aria-label="Create label"><Plus size={14} /></button>
          </div>
          {newLabel !== null && (
            <form onSubmit={(e) => { e.preventDefault(); addLabel(newLabel); setNewLabel(null); }} className="flex items-center gap-1 px-1.5 mb-1.5">
              <input autoFocus value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label name"
                onKeyDown={(e) => { if (e.key === "Escape") setNewLabel(null); }}
                className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-slate-200 text-[12.5px] focus:outline-none focus:border-[#8B2E3A]" />
              <button type="submit" className="h-8 w-8 grid place-items-center rounded-lg bg-[#8B2E3A] text-white" aria-label="Save label"><Check size={14} /></button>
            </form>
          )}
          <div className="space-y-0.5">
            {labelCatalog.map((l) => {
              const on = label === l.name;
              return (
                <button key={l.name} type="button" onClick={() => setLabel(on ? "" : l.name)}
                  className={cx("w-full flex items-center justify-between gap-2 px-2.5 py-[6px] rounded-lg text-[13.5px]", on ? "bg-slate-100 text-slate-900 font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                  <span className="flex items-center gap-2.5 min-w-0"><span className="w-4 h-2.5 rounded-[3px] shrink-0" style={{ background: l.color }} /><span className="truncate">{l.name}</span></span>
                  {l.count > 0 && <span className="text-[11.5px] text-slate-400 tabular-nums">{l.count}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );

  const listPane = (
    <section className="flex flex-col w-[300px] @min-[1100px]:w-[340px] @min-[1250px]:w-[380px] @min-[1500px]:w-[420px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
      <div className="px-3.5 pt-3.5 pb-2 flex items-center gap-2">
        <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 focus-within:border-[#8B2E3A]/60">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search conversations..."
            className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          {search && <button type="button" onClick={() => setSearch("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={14} /></button>}
        </label>
        <div className="relative">
          <button type="button" onClick={() => setFilterOpen((v) => !v)} title="Filter conversations"
            className={cx("relative w-11 h-11 grid place-items-center rounded-xl border text-slate-500 hover:bg-slate-50", activeFilters ? "border-[#8B2E3A]/50 text-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-200")}>
            <SlidersHorizontal size={16} />
            {activeFilters > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#8B2E3A] text-white text-[10px] font-bold grid place-items-center">{activeFilters}</span>}
          </button>
          <Popover open={filterOpen} onClose={() => setFilterOpen(false)} align="right" className="w-72 max-h-[70vh] overflow-y-auto">
            <div className="px-3 pt-1 pb-2 flex items-center justify-between">
              <span className="text-[12px] font-bold uppercase tracking-wider text-slate-400">Filters</span>
              {activeFilters > 0 && <button type="button" onClick={() => { setCats([]); setCampaign("all"); setLabel(""); }} className="text-[12px] font-semibold text-[#8B2E3A]">Clear all</button>}
            </div>
            <p className="px-3 pt-1 text-[11.5px] font-semibold text-slate-500">Folder</p>
            {FOLDERS.map((f) => <MenuItem key={f.key} icon={f.icon} label={f.label} active={folder === f.key} onClick={() => setFolder(f.key)} />)}
            <p className="px-3 pt-2 text-[11.5px] font-semibold text-slate-500">Category</p>
            {(data?.facets.categories ?? []).map((c) => (
              <MenuItem key={c.key} label={c.key} hint={c.count} active={cats.includes(c.key)} onClick={() => setCats((p) => p.includes(c.key) ? p.filter((x) => x !== c.key) : [...p, c.key])} />
            ))}
            <p className="px-3 pt-2 text-[11.5px] font-semibold text-slate-500">Campaign</p>
            <MenuItem label="All campaigns" active={campaign === "all"} onClick={() => setCampaign("all")} />
            {(data?.facets.campaigns ?? []).map((c) => <MenuItem key={c.id} label={c.name} hint={c.count} active={campaign === String(c.id)} onClick={() => setCampaign(String(c.id))} />)}
            <p className="px-3 pt-2 text-[11.5px] font-semibold text-slate-500">Label</p>
            {labelCatalog.map((l) => <MenuItem key={l.name} label={l.name} active={label === l.name} onClick={() => setLabel(label === l.name ? "" : l.name)} />)}
          </Popover>
        </div>
      </div>

      <div className="px-3.5 pb-2.5 flex items-center justify-between gap-2 min-h-[40px]">
        {checked.size > 0 ? (
          <div className="flex items-center gap-1 text-[12.5px]">
            <span className="font-semibold text-slate-700 mr-1">{checked.size} selected</span>
            <button type="button" onClick={() => void bulk("read")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><MailOpen size={13} /> Read</button>
            <button type="button" onClick={() => void bulk("star")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><Star size={13} /> Star</button>
            <button type="button" onClick={() => void bulk("archive")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><Archive size={13} /> Archive</button>
            <button type="button" onClick={() => setChecked(new Set())} className="p-1 rounded-md text-slate-400 hover:bg-slate-100" aria-label="Clear selection"><X size={13} /></button>
          </div>
        ) : (
          <div className="flex items-center gap-1 min-w-0">
            <div className="relative @min-[900px]:hidden">
              <button type="button" onClick={() => setFolderMenu((v) => !v)} className="inline-flex items-center gap-1 h-8 px-2 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700">
                <ListFilter size={13} /> {folderLabel} <ChevronDown size={12} />
              </button>
              <Popover open={folderMenu} onClose={() => setFolderMenu(false)} className="w-56">
                {FOLDERS.map((f) => <MenuItem key={f.key} icon={f.icon} label={f.label} hint={counts?.[f.key] || undefined} active={folder === f.key} onClick={() => { setFolder(f.key); setFolderMenu(false); }} />)}
              </Popover>
            </div>
            <span className="text-[13px] text-slate-500 tabular-nums truncate">{from}-{to} of {total.toLocaleString()} conversations</span>
            {total > PAGE && (
              <span className="flex items-center ml-1">
                <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className="p-1 rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Previous page"><ChevronLeft size={15} /></button>
                <button type="button" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} className="p-1 rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Next page"><ChevronRight size={15} /></button>
              </span>
            )}
          </div>
        )}
        <div className="relative shrink-0">
          <button type="button" onClick={() => setSortOpen((v) => !v)} className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-800 hover:bg-slate-50">
            {oldest ? "Oldest first" : "Newest first"} <ChevronDown size={14} className="text-slate-500" />
          </button>
          <Popover open={sortOpen} onClose={() => setSortOpen(false)} align="right" className="w-44">
            <MenuItem label="Newest first" active={!oldest} onClick={() => { setOldest(false); setSortOpen(false); }} />
            <MenuItem label="Oldest first" active={oldest} onClick={() => { setOldest(true); setSortOpen(false); }} />
          </Popover>
        </div>
      </div>

      {(activeFilters > 0) && (
        <div className="px-3.5 pb-2 flex flex-wrap gap-1.5">
          {cats.map((c) => <Chip key={c} label={c} onClear={() => setCats((p) => p.filter((x) => x !== c))} />)}
          {campaign !== "all" && <Chip label={campaignName(campaign)} onClear={() => setCampaign("all")} />}
          {label && <Chip label={`Label: ${label}`} onClear={() => setLabel("")} />}
        </div>
      )}

      <ul className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-1">
        {loading && threads.length === 0 ? (
          Array.from({ length: 7 }).map((_, i) => (
            <li key={i} className="px-3 py-3.5 flex gap-3">
              <div className="skln w-11 h-11 rounded-full shrink-0" />
              <div className="flex-1 space-y-2"><div className="skln h-3 w-1/2 rounded" /><div className="skln h-3 w-3/4 rounded" /><div className="skln h-2.5 w-full rounded" /></div>
            </li>
          ))
        ) : error ? (
          <li className="m-2 p-3 rounded-xl bg-amber-50 text-amber-800 text-[13px]">{error}</li>
        ) : threads.length === 0 ? (
          <li className="py-16 px-6 text-center">
            <Mail size={26} className="mx-auto text-slate-300 mb-2" />
            <p className="text-[13.5px] font-semibold text-slate-600">{q || activeFilters ? "No matching conversations" : `No conversations in ${folderLabel}`}</p>
            <p className="text-[12.5px] text-slate-400 mt-1">{q || activeFilters ? "Try a different search or clear your filters." : "Replies to your campaigns appear here as they arrive."}</p>
          </li>
        ) : threads.map((t) => {
          const on = selected === t.threadKey;
          const name = leadName(t);
          const first = t.labels[0];
          return (
            <li key={t.threadKey}>
              <div role="button" tabIndex={0} onClick={() => void open(t)} onKeyDown={(e) => { if (e.key === "Enter") void open(t); }}
                className={cx("group flex gap-3 px-3 py-3.5 rounded-xl cursor-pointer transition-colors", on ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")}>
                <input type="checkbox" checked={checked.has(t.threadKey)} aria-label={`Select ${name}`}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => setChecked((p) => { const n = new Set(p); if (n.has(t.threadKey)) n.delete(t.threadKey); else n.add(t.threadKey); return n; })}
                  className="mt-3 w-4 h-4 accent-[var(--select)] shrink-0" />
                <Initials name={name} size={44} gold={on} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className={cx("text-[14.5px] truncate", t.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>{name}</p>
                    {first && (
                      <span className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-bold text-white" style={{ background: labelColor(first, SDR_CAMPAIGN_LABEL_DEFAULTS) }}>{first}</span>
                    )}
                    <span className="ml-auto text-[12px] text-slate-500 shrink-0 tabular-nums">{fmtListTime(t.lastReplyAt)}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={cx("text-[13.5px] truncate", t.unread ? "font-semibold text-slate-900" : "font-medium text-slate-800")}>{t.lastReplySubject || "(no subject)"}</p>
                      <p className="text-[12.5px] text-slate-500 truncate">{t.lastReplyPreview || t.leadCompany || t.leadEmail}</p>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 shrink-0">
                      {t.unread && <span className="w-2 h-2 rounded-full bg-[#E5602A]" aria-label="Unread" />}
                      <button type="button" onClick={(e) => { e.stopPropagation(); void toggleStar(t); }} aria-label={t.starred ? "Unstar" : "Star"}>
                        <Star size={17} className={t.starred ? "fill-[#F28C28] text-[#F28C28]" : "text-slate-400 hover:text-slate-600"} />
                      </button>
                    </div>
                  </div>
                  {t.category && (
                    <span className={cx("inline-block mt-1.5 px-2 py-0.5 rounded-md border text-[11.5px] font-semibold", categoryTone(t.category))}>{prettyCategory(t.category)}</span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="flex-1 min-h-0 flex gap-3">
      {folderPane}
      {listPane}
      <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 min-h-0 flex flex-col overflow-hidden">
        {!selected || (!current && !detail) ? (
          <div className="flex-1 grid place-items-center text-center px-6">
            <div>
              <Mail size={30} className="mx-auto text-slate-300 mb-2" />
              <p className="text-[14px] font-semibold text-slate-600">Select a conversation</p>
              <p className="text-[12.5px] text-slate-400 mt-1">Choose a conversation to read and reply.</p>
            </div>
          </div>
        ) : (
          <CampaignReader
            key={selected}
            thread={mergeThread(current, detail?.thread || null)}
            messages={detail?.messages || []}
            loading={detailLoading}
            me={data?.me || { name: user?.name || "", email: actor }}
            members={data?.members || []}
            categories={data?.availableCategories || []}
            templates={data?.templates || []}
            labels={labelCatalog}
            toast={toast}
            act={act}
            patch={patch}
            onRemoved={(key) => { if (folder !== "archived") removeFromList(key); void fetchList(true); }}
            onRefresh={async () => {
              const t = current;
              if (!t) return;
              const r = await fetch(`/api/sdr/inbox/thread/${t.leadId}/${t.campaignId}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
              const j = await r.json().catch(() => ({}));
              if (!r.ok) throw new Error(j.error || "Couldn't refresh the conversation. Try again.");
              setDetail(j as Detail);
            }}
            onMessages={(messages) => setDetail((p) => p ? { ...p, messages } : p)}
          />
        )}
      </section>
    </div>
  );
}

function mergeThread(cur: SdrThread | null, raw: Record<string, unknown> | null): SdrThread {
  const r = raw || {};
  const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
  const base: SdrThread = {
    threadKey: s("threadKey"), leadId: Number(r.leadId) || 0, campaignId: Number(r.campaignId) || 0, campaignName: s("campaignName"),
    leadFirstName: s("leadFirstName"), leadLastName: s("leadLastName"), leadEmail: s("leadEmail"), leadCompany: s("leadCompany"),
    leadTitle: s("leadTitle"), leadPhone: s("leadPhone"), category: s("category"), replyCount: Number(r.replyCount) || 0,
    lastReplyAt: s("lastReplyAt") || null, lastReplyPreview: s("lastReplyPreview"), lastReplySubject: s("lastReplySubject"),
    unread: !r.locallyReadAt, starred: r.starred === true, archived: !!r.archivedAt, assignedTo: s("assignedTo"),
    labels: Array.isArray(r.labels) ? (r.labels as unknown[]).map(String) : [], snoozedUntil: s("snoozedUntil") || null,
    reminderAt: s("reminderAt") || null, note: s("sdrNote"),
  };
  if (!cur) return base;
  return {
    ...cur,
    leadPhone: cur.leadPhone || base.leadPhone,
    leadTitle: cur.leadTitle || base.leadTitle,
    leadCompany: cur.leadCompany || base.leadCompany,
    campaignName: cur.campaignName || base.campaignName,
    reminderAt: cur.reminderAt ?? base.reminderAt,
  };
}

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-[#FAEFF1] border border-[#E7B2B9] text-[11.5px] font-semibold text-[#70232E] max-w-[200px]">
      <span className="truncate">{label}</span>
      <button type="button" onClick={onClear} className="p-0.5 rounded hover:bg-white/70" aria-label={`Remove ${label}`}><X size={11} /></button>
    </span>
  );
}
