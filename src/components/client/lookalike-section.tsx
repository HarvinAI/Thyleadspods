"use client";

import { useMemo, useState } from "react";
import { Layers, Loader2, Search, Code2, Smartphone, Store, Briefcase, Globe, Filter, Check } from "lucide-react";
import { useCachedFetch } from "@/lib/use-cached-fetch";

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
  { key: "tech", label: "Tech Stack", icon: Code2, match: /tech.?stack|technolog/i },
  { key: "app", label: "App Presence", icon: Smartphone, match: /app.?presence|^app$|app.?store|play.?store/i },
  { key: "stores", label: "Stores", icon: Store, match: /store|outlet/i },
  { key: "model", label: "Business Model", icon: Briefcase, match: /business.?model|^model$|b2b|b2c|gtm/i },
  { key: "region", label: "Region", icon: Globe, match: /geograph|region|country|location|market/i },
];

export default function LookalikeSection({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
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
  const [regionFilter, setRegionFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [appFilter, setAppFilter] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const byDomain = useMemo(() => {
    const m = new Map<string, Acct>();
    for (const a of accounts) m.set(norm(a.domain), a);
    return m;
  }, [accounts]);

  const seed = seedDomain ? byDomain.get(seedDomain) : undefined;

  const regions = useMemo(() => distinctValues(accounts, dimCol.region), [accounts, dimCol.region]);
  const models = useMemo(() => distinctValues(accounts, dimCol.model), [accounts, dimCol.model]);
  const apps = useMemo(() => distinctValues(accounts, dimCol.app), [accounts, dimCol.app]);
  const stores = useMemo(() => distinctValues(accounts, dimCol.stores), [accounts, dimCol.stores]);

  function runSearch() {
    const d = norm(input);
    if (!d) return;
    setSeedDomain(d);
    setSelected(new Set());
    const s = byDomain.get(d);
    setNotFound(!s);
    const catKey = dimCol.category;
    setCatFilter(s && catKey ? String(s.extras?.[catKey] ?? "").trim() : "");
    setRegionFilter(""); setModelFilter(""); setAppFilter(""); setStoreFilter("");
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
      if (regionFilter && dimCol.region && !eq(dimCol.region, regionFilter)(a)) return false;
      if (modelFilter && dimCol.model && !eq(dimCol.model, modelFilter)(a)) return false;
      if (appFilter && dimCol.app && !eq(dimCol.app, appFilter)(a)) return false;
      if (storeFilter && dimCol.stores && !eq(dimCol.stores, storeFilter)(a)) return false;
      return true;
    });
    out.sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
    return out;
  }, [seed, seedDomain, accounts, similarBy, dimCol, catFilter, regionFilter, modelFilter, appFilter, storeFilter]);

  const seedName = seed ? (seed.company || titleCase(seedDomain.split(".")[0])) : titleCase(seedDomain.split(".")[0] || "");
  const seedCat = seed && dimCol.category ? String(seed.extras?.[dimCol.category] ?? "").trim() : "";
  const seedRegion = seed && dimCol.region ? String(seed.extras?.[dimCol.region] ?? "").trim() : "";

  const toggleDim = (k: string) => setSimilarBy((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); if (n.size === 0) n.add("category"); return n; });
  const allSel = results.length > 0 && results.every((a) => selected.has(a.domain));
  const toggleAll = () => setSelected(allSel ? new Set() : new Set(results.map((a) => a.domain)));
  const toggleOne = (d: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });

  const inputCls = "w-full bg-[#161616] border border-white/10 rounded-lg px-3 py-2 text-[13px] text-slate-200 focus:outline-none focus:border-orange-500/60";
  const fieldLabel = "text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 block";

  return (
    <div className="bg-[#0a0a0a] rounded-2xl p-5 min-h-[calc(100vh-170px)] text-slate-200 border border-white/10">
      {/* Search bar */}
      <div className="rounded-2xl border border-white/10 bg-[#111] p-4 mb-5">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") runSearch(); }}
              placeholder="Enter domain (e.g. nykaa.com)"
              className="w-full bg-[#181818] border border-white/10 rounded-xl px-4 py-3 text-[15px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-orange-500/60"
            />
          </div>
          <button onClick={runSearch} className="shrink-0 px-6 py-3 rounded-xl text-[14px] font-bold text-white bg-gradient-to-b from-orange-500 to-orange-700 hover:from-orange-500 hover:to-orange-600 shadow-lg shadow-orange-900/30">
            Find LookAlikes
          </button>
        </div>
      </div>

      {!seedDomain ? (
        <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] py-20 px-6 text-center">
          <Layers size={40} className="mx-auto text-slate-600 mb-4" />
          <h3 className="text-[18px] font-bold text-slate-200">Discover LookALike Brands</h3>
          <p className="text-[13px] text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">Enter any brand domain above to find similar accounts based on category, tech stack, business model, app presence, store count, or region.</p>
        </div>
      ) : loading ? (
        <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] py-20 text-center text-slate-500"><Loader2 size={16} className="animate-spin inline mr-2" /> Loading accounts…</div>
      ) : notFound ? (
        <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] py-20 px-6 text-center">
          <Search size={32} className="mx-auto text-slate-600 mb-3" />
          <h3 className="text-[15px] font-bold text-slate-200">{seedDomain} isn&apos;t in this project&apos;s accounts</h3>
          <p className="text-[13px] text-slate-500 mt-2 max-w-md mx-auto">Look-a-like ranks the accounts you already have. Add {seedDomain} to this project, or try a domain that exists in your accounts.</p>
        </div>
      ) : (
        <div className="grid grid-cols-[260px_1fr] gap-5 items-start">
          {/* Filters sidebar */}
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[14px] font-bold text-slate-200 mb-4">Filters</p>
            {dimCol.category && (
              <div className="mb-4">
                <label className={fieldLabel}>Category</label>
                <input value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={inputCls} placeholder="Any category" />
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
            <div className="mt-5 pt-4 border-t border-white/10">
              <label className={fieldLabel}>Similar By</label>
              <div className="space-y-1">
                {DIMS.map((d) => {
                  const on = similarBy.has(d.key);
                  const disabled = !dimCol[d.key];
                  const Icon = d.icon;
                  return (
                    <button key={d.key} onClick={() => !disabled && toggleDim(d.key)} disabled={disabled} className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${on ? "bg-orange-500/15 text-orange-400" : "text-slate-400 hover:bg-white/5"} ${disabled ? "opacity-30 cursor-not-allowed" : ""}`}>
                      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-orange-500 border-orange-500" : "border-white/20"}`}>{on && <Check size={10} className="text-white" strokeWidth={3} />}</span>
                      <Icon size={13} /> {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Results */}
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] overflow-hidden">
            <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-bold text-slate-100">Similar to {seedName}</h2>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{[seedCat, seedRegion].filter(Boolean).join(" · ") || "—"}</p>
              </div>
              <span className="text-[12px] text-slate-500 shrink-0">{results.length} of {results.length} results</span>
            </div>

            <div className="px-5 pb-3 flex items-center gap-2 flex-wrap border-b border-white/10">
              <Filter size={14} className="text-slate-500" />
              {DIMS.map((d) => {
                const on = similarBy.has(d.key);
                const disabled = !dimCol[d.key];
                const Icon = d.icon;
                return (
                  <button key={d.key} onClick={() => !disabled && toggleDim(d.key)} disabled={disabled} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${on ? "bg-orange-600 text-white" : "bg-[#181818] text-slate-300 hover:bg-[#222]"} ${disabled ? "opacity-30 cursor-not-allowed" : ""}`}>
                    {on && <Check size={12} />} <Icon size={12} /> {d.label}
                  </button>
                );
              })}
            </div>

            <div className="px-5 py-2.5 border-b border-white/10">
              <label className="inline-flex items-center gap-2.5 text-[12.5px] font-semibold text-slate-300 cursor-pointer">
                <input type="checkbox" checked={allSel} onChange={toggleAll} className="w-4 h-4 accent-orange-600" />
                Select all ({results.length})
              </label>
            </div>

            <div className="max-h-[calc(100vh-330px)] overflow-y-auto divide-y divide-white/5">
              {results.length === 0 ? (
                <div className="py-16 text-center text-[13px] text-slate-500">No look-a-likes match these filters. Loosen the criteria or change &ldquo;Similar by&rdquo;.</div>
              ) : results.slice(0, 500).map((a) => {
                const sel = selected.has(a.domain);
                const cat = dimCol.category ? String(a.extras?.[dimCol.category] ?? "").trim() : "";
                const reg = dimCol.region ? String(a.extras?.[dimCol.region] ?? "").trim() : "";
                const name = a.company || titleCase(norm(a.domain).split(".")[0]);
                return (
                  <label key={a.domain} className={`flex items-center gap-3 px-5 py-3 cursor-pointer hover:bg-white/[0.03] ${sel ? "bg-orange-500/5" : ""}`}>
                    <input type="checkbox" checked={sel} onChange={() => toggleOne(a.domain)} className="w-4 h-4 accent-orange-600 shrink-0" />
                    <img src={`https://logo.clearbit.com/${norm(a.domain)}`} alt="" className="w-9 h-9 rounded-lg object-contain bg-white/5 shrink-0" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`font-bold truncate ${sel ? "text-orange-400" : "text-slate-100"}`}>{name}</span>
                        <span className="text-[12px] text-slate-500 truncate">{norm(a.domain)}</span>
                      </div>
                      <div className="text-[12px] text-slate-500 truncate mt-0.5">{[cat, reg].filter(Boolean).join(" · ") || "—"}</div>
                    </div>
                    {cat && <span className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold text-orange-400 border border-orange-500/30 bg-orange-500/5 whitespace-nowrap">{cat}</span>}
                  </label>
                );
              })}
              {results.length > 500 && <div className="px-5 py-2 text-[11px] text-slate-500">Showing top 500 of {results.length}.</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
