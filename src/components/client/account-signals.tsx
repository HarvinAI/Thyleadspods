"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Save, Sliders, TrendingUp, DollarSign, Users, Rocket, Globe, TrendingDown, Star, ExternalLink, X } from "lucide-react";
import WatchlistAddModal from "@/components/client/watchlist-add-modal";

type SignalKey = "funding" | "hiring" | "bulkHiring" | "expansion" | "firing";
type WeightMeta = { key: SignalKey; label: string; default: number };
type SignalDetail = { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] };
type AccountRow = {
  domain: string;
  company?: string;
  signalScore?: number | null;
  signals?: Record<SignalKey, SignalDetail> | null;
};

const SIGNAL_META: Record<SignalKey, { label: string; Icon: typeof DollarSign; accent: string }> = {
  funding: { label: "Funding", Icon: DollarSign, accent: "#16a34a" },
  hiring: { label: "Hiring", Icon: Users, accent: "#0ea5e9" },
  bulkHiring: { label: "Bulk Hiring", Icon: Rocket, accent: "#C94C1E" },
  expansion: { label: "Expansion", Icon: Globe, accent: "#f59e0b" },
  firing: { label: "Layoffs", Icon: TrendingDown, accent: "#ef4444" },
};
const KEYS: SignalKey[] = ["funding", "hiring", "bulkHiring", "expansion", "firing"];

export default function AccountSignals({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const [weights, setWeights] = useState<Record<SignalKey, number> | null>(null);
  const [meta, setMeta] = useState<WeightMeta[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"any" | SignalKey>("any");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [wlOpen, setWlOpen] = useState(false);
  const router = useRouter();

  const toggleSel = (domain: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(domain)) n.delete(domain); else n.add(domain); return n; });
  const openAccount = (domain: string) => router.push(`/client/${projectId}/accounts/${encodeURIComponent(domain)}`);
  const newsUrl = (company: string, evidence: string) => `https://news.google.com/search?q=${encodeURIComponent(`${company} ${evidence}`.trim().slice(0, 120))}`;

  const loadWeights = useCallback(async () => {
    const res = await fetch(`/api/accounts/signal-weights?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.ok) { setWeights(json.weights); setMeta(json.meta || []); }
  }, [projectId, actorEmail]);

  const loadAccounts = useCallback(async (signal: "any" | SignalKey) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/accounts/page?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&sort=signal_score_desc&signal=${signal}&limit=100`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setAccounts(json.items || []);
    } finally { setLoading(false); }
  }, [projectId, actorEmail]);

  useEffect(() => { void loadWeights(); }, [loadWeights]);
  useEffect(() => { void loadAccounts(filter); }, [loadAccounts, filter]);

  const setWeight = (k: SignalKey, v: number) => { setWeights((w) => (w ? { ...w, [k]: v } : w)); setDirty(true); };

  const save = async () => {
    if (!weights) return;
    setSaving(true); setMsg("");
    try {
      const res = await fetch(`/api/accounts/signal-weights`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, weights }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(json.error || "Save failed"); return; }
      setDirty(false);
      setMsg(`Saved — re-scored ${json.rescored} accounts (${json.withSignals} with signals)`);
      await loadAccounts(filter);
    } finally { setSaving(false); }
  };

  const refresh = async () => {
    setRefreshing(true); setMsg("");
    try {
      const res = await fetch(`/api/accounts/intelligence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, days: 30, force: false }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(json.error || "Refresh failed"); return; }
      setMsg(`Fetched news for ${json.refreshed ?? 0} accounts · ${json.withSignals ?? 0} now carry signals`);
      await loadAccounts(filter);
    } finally { setRefreshing(false); }
  };

  return (
    <div className="space-y-4">
      {/* Weights editor */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Sliders size={15} className="text-[#C94C1E]" /> Signal weights for this client</h3>
          <div className="flex items-center gap-2">
            <button onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-semibold text-slate-600 border border-slate-200 hover:bg-slate-50 disabled:opacity-60">
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Refresh signals
            </button>
            <button onClick={save} disabled={!dirty || saving} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save & re-rank
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mb-3">Higher weight = more important for ranking. Use a <span className="font-semibold">negative</span> value for Layoffs if a shrinking company is a worse fit (or positive if it&apos;s a trigger for you). Saving re-ranks instantly — no re-fetch.</p>
        {!weights ? (
          <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {KEYS.map((k) => {
              const m = SIGNAL_META[k];
              return (
                <div key={k} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center gap-1.5 mb-1.5 text-[12px] font-semibold text-slate-700"><m.Icon size={13} style={{ color: m.accent }} /> {m.label}</div>
                  <input
                    type="range" min={-30} max={50} step={5}
                    value={weights[k]}
                    onChange={(e) => setWeight(k, Number(e.target.value))}
                    className="w-full accent-[#C94C1E]"
                  />
                  <input
                    type="number" value={weights[k]}
                    onChange={(e) => setWeight(k, Number(e.target.value))}
                    className="mt-1 w-full text-center text-[13px] font-bold text-slate-900 border border-slate-200 rounded px-1 py-0.5"
                  />
                </div>
              );
            })}
          </div>
        )}
        {msg && <p className="mt-2 text-[11px] font-medium text-[#C94C1E]">{msg}</p>}
      </div>

      {/* Ranked accounts */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 gap-3 flex-wrap">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><TrendingUp size={15} className="text-[#C94C1E]" /> Accounts ranked by signal score</h3>
          <div className="flex items-center gap-2">
            {selected.size > 0 && (
              <div className="flex items-center gap-1.5">
                <button onClick={() => setWlOpen(true)} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100">
                  <Star size={12} /> Add {selected.size} to watchlist
                </button>
                <button onClick={() => setSelected(new Set())} className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100" title="Clear selection"><X size={13} /></button>
              </div>
            )}
            <div className="flex items-center gap-1">
              {(["any", ...KEYS] as const).map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={`px-2 py-1 rounded-md text-[11px] font-semibold ${filter === f ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-500 hover:bg-slate-100"}`}>
                  {f === "any" ? "All" : SIGNAL_META[f].label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="max-h-[520px] overflow-auto">
          {loading ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : accounts.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">No accounts with signals yet — click <span className="font-semibold">Refresh signals</span> to fetch company news.</div>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 bg-slate-50">
                <tr>
                  <th className="px-3 py-2 w-9">
                    <input type="checkbox" className="w-3.5 h-3.5 accent-[#C94C1E] align-middle" checked={accounts.length > 0 && accounts.every((a) => selected.has(a.domain))} onChange={(e) => setSelected(e.target.checked ? new Set(accounts.map((a) => a.domain)) : new Set())} title="Select all" />
                  </th>
                  <th className="text-left px-4 py-2 w-10">#</th>
                  <th className="text-left px-4 py-2">Account</th>
                  <th className="text-center px-4 py-2 w-20">Score</th>
                  <th className="text-left px-4 py-2">Signals</th>
                  <th className="text-left px-4 py-2">Latest evidence</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a, i) => {
                  const active = KEYS.filter((k) => a.signals?.[k]?.detected);
                  const topEvidence = active.map((k) => a.signals?.[k]?.evidence?.[0]).filter(Boolean)[0] || "";
                  const score = a.signalScore ?? 0;
                  const sel = selected.has(a.domain);
                  return (
                    <tr key={a.domain} className={`border-b border-slate-50 ${sel ? "bg-[#FEF3EE]/40" : "hover:bg-slate-50/60"}`}>
                      <td className="px-3 py-2"><input type="checkbox" className="w-3.5 h-3.5 accent-[#C94C1E] align-middle" checked={sel} onChange={() => toggleSel(a.domain)} /></td>
                      <td className="px-4 py-2 text-[11px] font-semibold text-slate-400 tabular-nums">{i + 1}</td>
                      <td className="px-4 py-2">
                        <button onClick={() => openAccount(a.domain)} className="text-left group">
                          <div className="font-semibold text-slate-900 truncate max-w-[200px] group-hover:text-[#C94C1E] group-hover:underline">{a.company || a.domain}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[200px]">{a.domain}</div>
                        </button>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className={`inline-flex items-center justify-center w-10 h-7 rounded-md text-[13px] font-bold ${score >= 70 ? "bg-emerald-50 text-emerald-700" : score >= 40 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`}>{score}</span>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-1">
                          {active.map((k) => {
                            const m = SIGNAL_META[k];
                            return <span key={k} className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border" style={{ color: m.accent, borderColor: `${m.accent}33`, background: `${m.accent}11` }}><m.Icon size={10} /> {m.label}</span>;
                          })}
                          {active.length === 0 && <span className="text-[11px] text-slate-300">—</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2 max-w-[280px]">
                        {topEvidence ? (
                          <a href={newsUrl(a.company || a.domain, topEvidence)} target="_blank" rel="noopener noreferrer" className="group inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#C94C1E] truncate max-w-[280px]" title={`${topEvidence} — open in news`}>
                            <span className="truncate">{topEvidence}</span>
                            <ExternalLink size={10} className="shrink-0 opacity-0 group-hover:opacity-70" />
                          </a>
                        ) : <span className="text-[11px] text-slate-300">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {wlOpen && selected.size > 0 && (
        <WatchlistAddModal
          domains={[...selected]}
          label={`${selected.size} account${selected.size === 1 ? "" : "s"} selected`}
          actor={actorEmail}
          projectId={projectId}
          onClose={() => setWlOpen(false)}
          onDone={() => { setSelected(new Set()); }}
        />
      )}
    </div>
  );
}
