"use client";

import { useMemo, useState } from "react";
import { Target, Building2, Loader2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import AccountsFiltersModal, { type AccountFilterGroup, isAccountGroupApplied } from "@/components/client/accounts-filters-modal";

type Acct = { domain: string; company?: string; extras?: Record<string, string>; score?: number | null; leadCount?: number };
type Col = { key: string; label: string; type?: string; system?: boolean; sourceHeader?: string; custom?: boolean };
type Resp = { items?: Acct[]; columns?: Col[]; total?: number };

function parseNum(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export default function LookalikeSection({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const key = actorEmail ? `/api/accounts/page?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&limit=5000&cursor=0&sort=final_score_desc` : null;
  const { data, loading, refreshing, refresh } = useCachedFetch<Resp>(key);

  const accounts = useMemo<Acct[]>(() => data?.items || [], [data?.items]);
  const columns = useMemo<Col[]>(() => (data?.columns || []).filter((c) => !c.system && c.key !== "domain" && c.key !== "company"), [data?.columns]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [num, setNum] = useState<Record<string, { min: string; max: string }>>({});

  const distinct = useMemo(() => {
    const m: Record<string, Map<string, number>> = {};
    for (const c of columns) if (c.type !== "number") m[c.key] = new Map();
    for (const a of accounts) {
      const ex = a.extras || {};
      for (const c of columns) {
        if (c.type === "number") continue;
        const v = String(ex[c.key] ?? "").trim();
        if (!v) continue;
        m[c.key].set(v, (m[c.key].get(v) || 0) + 1);
      }
    }
    return m;
  }, [columns, accounts]);

  const groups = useMemo<AccountFilterGroup[]>(() => columns.map((c) => {
    if (c.type === "number") {
      const range = num[c.key] || { min: "", max: "" };
      return {
        key: `num:${c.key}`, label: c.label, kind: "range", icon: "number",
        min: range.min, max: range.max,
        onRange: (p: { min?: string; max?: string }) => setNum((prev) => ({ ...prev, [c.key]: { min: range.min, max: range.max, ...p } })),
      } as AccountFilterGroup;
    }
    const opts = [...(distinct[c.key] || new Map<string, number>()).entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: `${value} (${count})` }));
    return {
      key: `sel:${c.key}`, label: c.label, kind: "select", icon: "text",
      options: opts, values: sel[c.key] || [],
      onToggle: (v: string) => setSel((prev) => { const cur = prev[c.key] || []; return { ...prev, [c.key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }; }),
      onClear: () => setSel((prev) => ({ ...prev, [c.key]: [] })),
    } as AccountFilterGroup;
  }), [columns, distinct, sel, num]);

  const activeCriteria = useMemo(() => {
    const out: Array<{ key: string; type: "sel" | "num"; values?: string[]; min?: string; max?: string }> = [];
    for (const c of columns) {
      if (c.type === "number") {
        const r = num[c.key];
        if (r && ((r.min && r.min.trim()) || (r.max && r.max.trim()))) out.push({ key: c.key, type: "num", min: r.min, max: r.max });
      } else {
        const v = sel[c.key];
        if (v && v.length) out.push({ key: c.key, type: "sel", values: v });
      }
    }
    return out;
  }, [columns, sel, num]);

  const ranked = useMemo(() => {
    if (activeCriteria.length === 0) return [];
    const scored = accounts.map((a) => {
      const ex = a.extras || {};
      let match = 0;
      for (const c of activeCriteria) {
        if (c.type === "sel") {
          if ((c.values || []).includes(String(ex[c.key] ?? "").trim())) match++;
        } else {
          const n = parseNum(ex[c.key]);
          if (n != null && (!c.min || !c.min.trim() || n >= Number(c.min)) && (!c.max || !c.max.trim() || n <= Number(c.max))) match++;
        }
      }
      return { a, match };
    }).filter((x) => x.match > 0);
    scored.sort((x, y) => y.match - x.match || (y.a.score ?? -1) - (x.a.score ?? -1));
    return scored;
  }, [accounts, activeCriteria]);

  const appliedCount = groups.filter(isAccountGroupApplied).length;
  const total = activeCriteria.length;

  const colKey = (re: RegExp) => columns.find((c) => re.test(c.key) || re.test(c.label))?.key;
  const catKey = colKey(/category/i);
  const geoKey = colKey(/geograph|country|region|location/i);
  const mauKey = colKey(/\bmau\b|monthly.?active/i);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Target size={18} className="text-[#6800FF]" />
            <h2 className="text-[18px] font-bold text-slate-900">Look-a-like Accounts</h2>
            {total > 0 && <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 rounded">{ranked.length.toLocaleString()} matches</span>}
          </div>
          <p className="text-[11.5px] text-slate-500 mt-0.5">Define an ideal profile, then surface the accounts that look most like it — ranked by how many criteria they match.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setFiltersOpen(true)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${appliedCount > 0 ? "border-[#6800FF] bg-violet-50 text-[#6800FF]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
            <SlidersHorizontal size={12} /> Define ICP{appliedCount > 0 ? ` (${appliedCount})` : ""}
          </button>
          <button onClick={refresh} disabled={refreshing} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading && accounts.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400"><Loader2 size={14} className="animate-spin mr-2" /> Loading accounts…</div>
        ) : total === 0 ? (
          <div className="text-center py-16 px-6">
            <Target size={26} className="text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-700">Define your ideal customer profile</p>
            <p className="text-[12.5px] text-slate-500 mt-1 max-w-md mx-auto">Pick the category, geography, size or other attributes of your best accounts. We&apos;ll rank every account in this project by how closely it matches.</p>
            <button onClick={() => setFiltersOpen(true)} className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">
              <SlidersHorizontal size={13} /> Define ICP
            </button>
          </div>
        ) : ranked.length === 0 ? (
          <div className="text-center py-16 text-sm text-slate-400">No accounts match this profile. Loosen the criteria.</div>
        ) : (
          <div className="max-h-[calc(100vh-260px)] overflow-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="sticky top-0 z-10 bg-white text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-4 py-2.5">Match</th>
                  {catKey && <th className="px-4 py-2.5">Category</th>}
                  {geoKey && <th className="px-4 py-2.5">Geography</th>}
                  {mauKey && <th className="px-4 py-2.5 text-right">MAU</th>}
                  <th className="px-4 py-2.5 text-right">Leads</th>
                  <th className="px-4 py-2.5 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ranked.slice(0, 500).map(({ a, match }) => {
                  const ex = a.extras || {};
                  const pct = total > 0 ? Math.round((match / total) * 100) : 0;
                  return (
                    <tr key={a.domain} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"><Building2 size={13} /></span>
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800 truncate block">{a.company || a.domain}</span>
                            <span className="text-[11px] text-slate-400 truncate block">{a.domain}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${pct >= 100 ? "bg-emerald-100 text-emerald-700" : pct >= 50 ? "bg-violet-100 text-[#6800FF]" : "bg-slate-100 text-slate-600"}`}>
                          {match}/{total} match
                        </span>
                      </td>
                      {catKey && <td className="px-4 py-2.5 text-slate-600 truncate max-w-[180px]">{ex[catKey] || "—"}</td>}
                      {geoKey && <td className="px-4 py-2.5 text-slate-600 truncate max-w-[160px]">{ex[geoKey] || "—"}</td>}
                      {mauKey && <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{ex[mauKey] || "—"}</td>}
                      <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{a.leadCount ?? 0}</td>
                      <td className="px-4 py-2.5 text-right text-slate-700 font-semibold tabular-nums">{a.score ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {ranked.length > 500 && <div className="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100">Showing top 500 of {ranked.length.toLocaleString()} matches.</div>}
          </div>
        )}
      </section>

      {filtersOpen && (
        <AccountsFiltersModal
          viewLabel="Look-a-like ICP"
          groups={groups}
          resultCount={ranked.length}
          onClearAll={() => { setSel({}); setNum({}); }}
          onClose={() => setFiltersOpen(false)}
        />
      )}
    </div>
  );
}
