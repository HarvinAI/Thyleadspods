"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PageLoader } from "@/components/page-loader";
import { Layers, Loader2, Search, Code2, Smartphone, Store, Briefcase, Globe, Filter, Check, Star, X, Plus } from "lucide-react";
import { useCachedFetch } from "@/lib/use-cached-fetch";

type WatchlistMeta = { id: string; name: string; count: number };

type Acct = { domain: string; company?: string; extras?: Record<string, string>; score?: number | null; leadCount?: number };
type Col = { key: string; label: string; type?: string; system?: boolean; sourceHeader?: string; custom?: boolean };
type Resp = { items?: Acct[]; columns?: Col[]; total?: number };

const norm = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function distinctValues(accounts: Acct[], colKey: string | undefined): string[] {
  if (!colKey) return [];
  const s = new Set<string>();
  for (const a of accounts) { const v = String(a.extras?.[colKey] ?? "").trim(); if (v) s.add(v); }
  return [...s].sort();
}

type Dim = { key: string; label: string; icon: typeof Layers; match: RegExp };
const DIMS: Dim[] = [
  { key: "category", label: "Category", icon: Layers, match: /^category$|new.?category|^cat$/i },
  { key: "subcategory", label: "Sub Category", icon: Layers, match: /sub.?category/i },
  { key: "tech", label: "Tech Stack", icon: Code2, match: /tech.?stack|technolog/i },
  { key: "app", label: "App Presence", icon: Smartphone, match: /app.?presence|^app$|app.?store|play.?store/i },
  { key: "stores", label: "Stores", icon: Store, match: /store|outlet/i },
  { key: "model", label: "Business Model", icon: Briefcase, match: /business.?model|^model$|b2b|b2c|gtm/i },
  { key: "region", label: "Region", icon: Globe, match: /geograph|region|country|location|market/i },
];

export default function LookalikeSection({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const router = useRouter();
  const key = actorEmail ? `/api/accounts/page?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&limit=5000&cursor=0&sort=final_score_desc` : null;
  const { data, loading } = useCachedFetch<Resp>(key);

  const accounts = useMemo<Acct[]>(() => data?.items || [], [data?.items]);
  const columns = useMemo<Col[]>(() => (data?.columns || []).filter((c) => !c.system && c.key !== "domain" && c.key !== "company"), [data?.columns]);

  const dimCol = useMemo(() => {
    const m: Record<string, string | undefined> = {};
    for (const d of DIMS) m[d.key] = columns.find((c) => d.match.test(c.key) || d.match.test(c.label))?.key;
    return m;
  }, [columns]);

  const [input, setInput] = useState("");
  const [seedDomain, setSeedDomain] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [similarBy, setSimilarBy] = useState<Set<string>>(new Set(["category"]));
  const [catFilter, setCatFilter] = useState("");
  const [subCatFilter, setSubCatFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [appFilter, setAppFilter] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [watchlistPickerOpen, setWatchlistPickerOpen] = useState(false);

  const byDomain = useMemo(() => {
    const m = new Map<string, Acct>();
    for (const a of accounts) m.set(norm(a.domain), a);
    return m;
  }, [accounts]);

  const seed = seedDomain ? byDomain.get(seedDomain) : undefined;

  const subcats = useMemo(() => distinctValues(accounts, dimCol.subcategory), [accounts, dimCol.subcategory]);
  const regions = useMemo(() => distinctValues(accounts, dimCol.region), [accounts, dimCol.region]);
  const models = useMemo(() => distinctValues(accounts, dimCol.model), [accounts, dimCol.model]);
  const apps = useMemo(() => distinctValues(accounts, dimCol.app), [accounts, dimCol.app]);
  const stores = useMemo(() => distinctValues(accounts, dimCol.stores), [accounts, dimCol.stores]);

  function runSearch() {
    const raw = input.trim();
    if (!raw) return;
    const d = norm(raw);
    // Resolve the seed by domain first, then fall back to matching the account
    // (company) name — exact, then starts-with, then contains.
    let s = byDomain.get(d);
    if (!s) {
      const q = raw.toLowerCase();
      const nameOf = (a: Acct) => (a.company || "").trim().toLowerCase();
      s = accounts.find((a) => nameOf(a) === q)
        || accounts.find((a) => nameOf(a).startsWith(q))
        || accounts.find((a) => nameOf(a).includes(q))
        || accounts.find((a) => norm(a.domain).includes(d));
    }
    const resolved = s ? norm(s.domain) : d;
    setSeedDomain(resolved);
    setSelected(new Set());
    setNotFound(!s);
    setCatFilter(s && dimCol.category ? String(s.extras?.[dimCol.category] ?? "").trim() : "");
    setSubCatFilter(""); setRegionFilter(""); setModelFilter(""); setAppFilter(""); setStoreFilter("");
  }

  const results = useMemo(() => {
    if (!seed) return [];
    const eq = (colKey: string | undefined, target: string) => (a: Acct) => {
      if (!colKey) return true;
      return String(a.extras?.[colKey] ?? "").trim().toLowerCase() === target.trim().toLowerCase();
    };
    const out = accounts.filter((a) => {
      if (norm(a.domain) === seedDomain) return false;
      for (const dim of similarBy) {
        const colKey = dimCol[dim];
        const seedVal = colKey ? String(seed.extras?.[colKey] ?? "").trim() : "";
        if (!colKey || !seedVal) continue;
        if (String(a.extras?.[colKey] ?? "").trim().toLowerCase() !== seedVal.toLowerCase()) return false;
      }
      if (catFilter && dimCol.category && !eq(dimCol.category, catFilter)(a)) return false;
      if (subCatFilter && dimCol.subcategory && !eq(dimCol.subcategory, subCatFilter)(a)) return false;
      if (regionFilter && dimCol.region && !eq(dimCol.region, regionFilter)(a)) return false;
      if (modelFilter && dimCol.model && !eq(dimCol.model, modelFilter)(a)) return false;
      if (appFilter && dimCol.app && !eq(dimCol.app, appFilter)(a)) return false;
      if (storeFilter && dimCol.stores && !eq(dimCol.stores, storeFilter)(a)) return false;
      return true;
    });
    out.sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
    return out;
  }, [seed, seedDomain, accounts, similarBy, dimCol, catFilter, subCatFilter, regionFilter, modelFilter, appFilter, storeFilter]);

  const seedName = seed ? (seed.company || titleCase(seedDomain.split(".")[0])) : titleCase(seedDomain.split(".")[0] || "");
  const seedCat = seed && dimCol.category ? String(seed.extras?.[dimCol.category] ?? "").trim() : "";
  const seedRegion = seed && dimCol.region ? String(seed.extras?.[dimCol.region] ?? "").trim() : "";

  const toggleDim = (k: string) => setSimilarBy((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); if (n.size === 0) n.add("category"); return n; });
  const allSel = results.length > 0 && results.every((a) => selected.has(a.domain));
  const toggleAll = () => setSelected(allSel ? new Set() : new Set(results.map((a) => a.domain)));
  const toggleOne = (d: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const openAccount = (domain: string) => router.push(`/client/${projectId}/accounts/${encodeURIComponent(norm(domain))}`);

  const inputCls = "w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[13px] text-slate-700 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10";
  const fieldLabel = "text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 block";

  return (
    <div className="space-y-5">
      {/* Says what this view is. Once a seed is entered the screen is just a list of
          accounts, which is indistinguishable from the Accounts tab without a label. */}
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-xl bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center shrink-0">
          <Layers size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[16px] font-bold text-slate-900">Look-a-like Accounts</h2>
          <p className="text-[11.5px] text-slate-500">Find accounts that resemble a seed domain across category, tech stack, business model and region.</p>
        </div>
      </div>

      {/* Search bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") runSearch(); }}
              placeholder="Enter account name or domain"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-[15px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
            />
          </div>
          <button onClick={runSearch} className="shrink-0 px-6 py-3 rounded-xl text-[14px] font-bold text-white bg-[#C94C1E] hover:bg-[#A93D18] shadow-sm">
            Find LookAlikes
          </button>
        </div>
      </div>

      {!seedDomain ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-20 px-6 text-center shadow-sm">
          <Layers size={40} className="mx-auto text-slate-300 mb-4" />
          <h3 className="text-[18px] font-bold text-slate-800">Discover Look-a-like Brands</h3>
          <p className="text-[13px] text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">Enter any brand domain above to find similar accounts based on category, sub-category, tech stack, business model, app presence, store count, or region.</p>
        </div>
      ) : loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm"><PageLoader label="Loading accounts" /></div>
      ) : notFound ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-20 px-6 text-center shadow-sm">
          <Search size={32} className="mx-auto text-slate-300 mb-3" />
          <h3 className="text-[15px] font-bold text-slate-800">{seedDomain} isn&apos;t in this project&apos;s accounts</h3>
          <p className="text-[13px] text-slate-500 mt-2 max-w-md mx-auto">Look-a-like ranks the accounts you already have. Add {seedDomain} to this project, or try a domain that exists in your accounts.</p>
        </div>
      ) : (
        <div className="grid grid-cols-[260px_1fr] gap-5 items-start">
          {/* Filters sidebar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[14px] font-bold text-slate-800 mb-4">Filters</p>
            {dimCol.category && (
              <div className="mb-4">
                <label className={fieldLabel}>Category</label>
                <input value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={inputCls} placeholder="Any category" />
              </div>
            )}
            {dimCol.subcategory && (
              <div className="mb-4">
                <label className={fieldLabel}>Sub Category</label>
                <select value={subCatFilter} onChange={(e) => setSubCatFilter(e.target.value)} className={inputCls}><option value="">All sub-categories</option>{subcats.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </div>
            )}
            {dimCol.region && (
              <div className="mb-4">
                <label className={fieldLabel}>Region</label>
                <select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} className={inputCls}><option value="">All Regions</option>{regions.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </div>
            )}
            {dimCol.model && (
              <div className="mb-4">
                <label className={fieldLabel}>Business Model</label>
                <select value={modelFilter} onChange={(e) => setModelFilter(e.target.value)} className={inputCls}><option value="">All Models</option>{models.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </div>
            )}
            {dimCol.app && (
              <div className="mb-4">
                <label className={fieldLabel}>App Presence</label>
                <select value={appFilter} onChange={(e) => setAppFilter(e.target.value)} className={inputCls}><option value="">All</option>{apps.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </div>
            )}
            {dimCol.stores && (
              <div className="mb-4">
                <label className={fieldLabel}>Offline Stores</label>
                <select value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)} className={inputCls}><option value="">All</option>{stores.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </div>
            )}
            <div className="mt-5 pt-4 border-t border-slate-100">
              <label className={fieldLabel}>Similar By</label>
              <div className="space-y-1">
                {DIMS.map((d) => {
                  const on = similarBy.has(d.key);
                  const disabled = !dimCol[d.key];
                  const Icon = d.icon;
                  return (
                    <button key={d.key} onClick={() => !disabled && toggleDim(d.key)} disabled={disabled} className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${on ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-600 hover:bg-slate-50"} ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}>
                      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-[#C94C1E] border-[#C94C1E]" : "border-slate-300"}`}>{on && <Check size={10} className="text-white" strokeWidth={3} />}</span>
                      <Icon size={13} /> {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Results */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-bold text-slate-900">Similar to {seedName}</h2>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{[seedCat, seedRegion].filter(Boolean).join(" · ") || "—"}</p>
              </div>
              <span className="text-[12px] text-slate-400 shrink-0">{results.length} results</span>
            </div>

            <div className="px-5 pb-3 flex items-center gap-2 flex-wrap border-b border-slate-100">
              <Filter size={14} className="text-slate-400" />
              {DIMS.map((d) => {
                const on = similarBy.has(d.key);
                const disabled = !dimCol[d.key];
                const Icon = d.icon;
                return (
                  <button key={d.key} onClick={() => !disabled && toggleDim(d.key)} disabled={disabled} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors border ${on ? "bg-[#C94C1E] text-white border-[#C94C1E]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"} ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}>
                    {on && <Check size={12} />} <Icon size={12} /> {d.label}
                  </button>
                );
              })}
            </div>

            <div className="px-5 py-2.5 border-b border-slate-100">
              <label className="inline-flex items-center gap-2.5 text-[12.5px] font-semibold text-slate-600 cursor-pointer">
                <input type="checkbox" checked={allSel} onChange={toggleAll} className="w-4 h-4 accent-[#C94C1E]" />
                Select all ({results.length})
              </label>
            </div>

            <div className="max-h-[calc(100vh-340px)] overflow-y-auto divide-y divide-slate-100">
              {results.length === 0 ? (
                <div className="py-16 text-center text-[13px] text-slate-400">No look-a-likes match these filters. Loosen the criteria or change &ldquo;Similar by&rdquo;.</div>
              ) : results.slice(0, 500).map((a) => {
                const sel = selected.has(a.domain);
                const cat = dimCol.category ? String(a.extras?.[dimCol.category] ?? "").trim() : "";
                const reg = dimCol.region ? String(a.extras?.[dimCol.region] ?? "").trim() : "";
                const name = a.company || titleCase(norm(a.domain).split(".")[0]);
                return (
                  <div key={a.domain} className={`flex items-center gap-3 px-5 py-3 ${sel ? "bg-[#FEF3EE]/40" : "hover:bg-slate-50"}`}>
                    <input type="checkbox" checked={sel} onChange={() => toggleOne(a.domain)} className="w-4 h-4 accent-[#C94C1E] shrink-0" />
                    <button onClick={() => openAccount(a.domain)} className="flex items-center gap-3 min-w-0 flex-1 text-left group">
                      <img src={`https://logo.clearbit.com/${norm(a.domain)}`} alt="" className="w-9 h-9 rounded-lg object-contain bg-slate-100 shrink-0" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-slate-800 truncate group-hover:text-[#C94C1E] group-hover:underline">{name}</span>
                          <span className="text-[12px] text-slate-400 truncate">{norm(a.domain)}</span>
                        </div>
                        <div className="text-[12px] text-slate-500 truncate mt-0.5">{[cat, reg].filter(Boolean).join(" · ") || "—"}</div>
                      </div>
                    </button>
                    {cat && <span className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#C94C1E] border border-[#C94C1E]/30 bg-[#FEF3EE] whitespace-nowrap">{cat}</span>}
                  </div>
                );
              })}
              {results.length > 500 && <div className="px-5 py-2 text-[11px] text-slate-400">Showing top 500 of {results.length}.</div>}
            </div>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <div className="sticky bottom-4 z-30">
          <div className="mx-auto max-w-fit bg-white border border-slate-200 rounded-xl shadow-2xl px-4 py-2.5 flex items-center gap-3 flex-wrap">
            <p className="text-[12px] font-semibold text-slate-700 inline-flex items-center gap-1.5"><Check size={12} className="text-emerald-600" /> {selected.size} account{selected.size === 1 ? "" : "s"} selected</p>
            <button onClick={() => setSelected(new Set())} className="text-[11.5px] font-semibold text-slate-500 hover:text-slate-700">Clear</button>
            <span className="w-px h-5 bg-slate-200" />
            <button onClick={() => setWatchlistPickerOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-amber-700 bg-white border border-amber-200 hover:bg-amber-50 rounded-lg">
              <Star size={12} /> Add to Watchlist
            </button>
          </div>
        </div>
      )}

      {watchlistPickerOpen && (
        <LookalikeWatchlistPicker
          actor={actorEmail}
          projectId={projectId}
          targetDomains={Array.from(selected)}
          onClose={() => setWatchlistPickerOpen(false)}
          onAdded={() => { setWatchlistPickerOpen(false); setSelected(new Set()); }}
        />
      )}
    </div>
  );
}

function LookalikeWatchlistPicker({ actor, projectId, targetDomains, onClose, onAdded }: {
  actor: string;
  projectId: string;
  targetDomains: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [lists, setLists] = useState<WatchlistMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/watchlists?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actor)}`);
      const j = await res.json();
      setLists(Array.isArray(j.watchlists) ? j.watchlists : []);
    } catch { /* noop */ } finally { setLoading(false); }
  }, [projectId, actor]);
  useEffect(() => { void load(); }, [load]);

  const addTo = async (watchlistId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/watchlists/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, watchlistId, domains: targetDomains, action: "add" }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { alert(j.error || "Failed to add to watchlist"); return; }
      onAdded();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  };

  const createAndAdd = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, name }) });
      const j = await res.json();
      if (!res.ok) { alert(j.error || "Failed to create watchlist"); return; }
      const res2 = await fetch("/api/watchlists/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, watchlistId: j.id, domains: targetDomains, action: "add" }) });
      if (!res2.ok) { const e2 = await res2.json().catch(() => ({})); alert(e2.error || "Created, but failed to add"); return; }
      onAdded();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900 inline-flex items-center gap-1.5"><Star size={15} className="text-amber-500" /> Add to Watchlist</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Shortlisting {targetDomains.length} account{targetDomains.length === 1 ? "" : "s"} to a shared watchlist.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center gap-2">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void createAndAdd(); }} placeholder="New watchlist name…" className="flex-1 px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10" />
            <button onClick={() => void createAndAdd()} disabled={!newName.trim() || busy} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-50">{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}Create</button>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Existing watchlists</p>
            {loading ? (
              <p className="text-[12px] text-slate-400 py-3 text-center">Loading…</p>
            ) : lists.length === 0 ? (
              <p className="text-[12px] text-slate-400 py-3 text-center">No watchlists yet — create one above.</p>
            ) : (
              <div className="space-y-1 max-h-[240px] overflow-y-auto">
                {lists.map((w) => (
                  <button key={w.id} onClick={() => void addTo(w.id)} disabled={busy} className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:border-[#C94C1E] hover:bg-[#FEF3EE]/40 text-left disabled:opacity-50">
                    <span className="inline-flex items-center gap-2 min-w-0"><Star size={12} className="text-amber-400 shrink-0" /><span className="text-[13px] font-semibold text-slate-800 truncate">{w.name}</span></span>
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">{w.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
