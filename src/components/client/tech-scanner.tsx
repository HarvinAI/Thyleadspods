"use client";

import { useCallback, useMemo, useState } from "react";
import { Search, Loader2, Globe, Layers, MapPin, Store, Users, AlertTriangle, RefreshCw, Smartphone, Briefcase } from "lucide-react";
import { PageLoader } from "@/components/page-loader";

type Tech = { name: string; category?: string; color?: string };
type Meta = {
  category?: string; subCategory?: string; region?: string;
  state?: string | null; city?: string | null;
  offlineStores?: string; storeRawCount?: number;
  storeConfidence?: { score: number; tier: string; source: string; flags: string[] } | null;
  businessModel?: string | null; appPresence?: string | null;
  monthlyVisits?: number; monthlyVisitsFormatted?: string;
};
type ScanResponse = {
  url?: string; domain?: string; technologies?: Tech[]; count?: number;
  companyMeta?: Meta; blocked?: boolean; message?: string; error?: string;
};

const CONF_TONE: Record<string, string> = {
  high: "bg-emerald-50 text-emerald-700 border-emerald-200",
  medium: "bg-amber-50 text-amber-700 border-amber-200",
  low: "bg-rose-50 text-rose-700 border-rose-200",
};

function Stat({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        <span className="text-slate-400">{icon}</span> {label}
      </div>
      <div className="text-[17px] font-bold text-slate-900 mt-1.5 break-words">{value}</div>
      {sub && <div className={`text-[11px] mt-1 inline-block ${tone || "text-slate-400"}`}>{sub}</div>}
    </div>
  );
}

export default function TechScanner({ actorEmail, initialDomain = "" }: { actorEmail: string; initialDomain?: string }) {
  const [input, setInput] = useState(initialDomain);
  const [scanning, setScanning] = useState(false);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState("");

  const run = useCallback(async (refresh: boolean) => {
    const url = input.trim();
    if (!url) return;
    setScanning(true); setError(""); if (!refresh) setData(null);
    try {
      const res = await fetch("/api/tech-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, actor: actorEmail, refresh }),
      });
      const json: ScanResponse = await res.json();
      if (!res.ok) { setError(json.error || "Scan failed"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setScanning(false);
    }
  }, [input, actorEmail]);

  const meta = data?.companyMeta || {};
  const grouped = useMemo(() => {
    const m = new Map<string, Tech[]>();
    for (const t of data?.technologies || []) {
      const c = t.category || "Other";
      if (!m.has(c)) m.set(c, []);
      m.get(c)!.push(t);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [data?.technologies]);

  const storeSub = meta.storeConfidence
    ? `${meta.storeConfidence.tier} confidence · ${String(meta.storeConfidence.source || "").replace(/_/g, " ")}`
    : meta.storeRawCount ? `${meta.storeRawCount} found` : undefined;

  return (
    <div className="space-y-4">
      <section>
        <div className="flex items-center gap-2">
          <Search size={18} className="text-[#C94C1E]" />
          <h2 className="text-[18px] font-bold text-slate-900">Tech Scanner</h2>
        </div>
        <p className="text-[11.5px] text-slate-500 mt-0.5">
          Scan any website for its technology stack, category, region, store footprint and monthly traffic.
        </p>
      </section>

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[260px]">
            <Globe size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !scanning) void run(false); }}
              placeholder="Enter a website — e.g. nykaa.com"
              className="w-full pl-9 pr-3 py-2.5 text-[13.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
            />
          </div>
          <button
            onClick={() => void run(false)}
            disabled={scanning || !input.trim()}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg"
          >
            {scanning ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} {scanning ? "Scanning…" : "Scan"}
          </button>
          {data && !scanning && (
            <button
              onClick={() => void run(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              title="Ignore cached results and scan again"
            >
              <RefreshCw size={13} /> Rescan
            </button>
          )}
        </div>
        {error && <p className="mt-3 text-[12.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
      </div>

      {scanning && !data && <PageLoader label="Scanning website" />}

      {data && (
        <>
          {data.blocked && (
            <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 inline-flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {data.message || "This site blocks automated requests, so the technology list may be incomplete. Company details below are still accurate."}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            <Stat icon={<Layers size={13} />} label="Category" value={meta.category || "Unknown"} sub={meta.subCategory} />
            <Stat
              icon={<MapPin size={13} />}
              label="Region"
              value={meta.region || "Unknown"}
              sub={[meta.city, meta.state].filter(Boolean).join(", ") || undefined}
            />
            <Stat
              icon={<Store size={13} />}
              label="Store Count"
              value={meta.offlineStores || "Unknown"}
              sub={storeSub}
              tone={meta.storeConfidence ? `text-[11px] border rounded px-1.5 py-0.5 ${CONF_TONE[meta.storeConfidence.tier] || CONF_TONE.low}` : undefined}
            />
            <Stat
              icon={<Users size={13} />}
              label="MAU"
              value={meta.monthlyVisitsFormatted || (meta.monthlyVisits ? String(meta.monthlyVisits) : "—")}
              sub={meta.monthlyVisits ? "monthly visits (estimated)" : "no traffic data"}
            />
            <Stat
              icon={<Briefcase size={13} />}
              label="Business Model"
              value={meta.businessModel || "—"}
              sub={meta.appPresence ? `App: ${meta.appPresence}` : undefined}
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-bold text-slate-900">Technology Stack</h3>
                <span className="text-[11px] font-bold text-white bg-[#C94C1E] px-2 py-0.5 rounded-full">{data.count || 0}</span>
              </div>
              <span className="text-[11.5px] text-slate-400 inline-flex items-center gap-1.5">
                <Smartphone size={12} /> {data.domain || data.url}
              </span>
            </div>
            {(data.technologies || []).length === 0 ? (
              <p className="px-4 py-10 text-center text-[13px] text-slate-400">No technologies detected on this site.</p>
            ) : (
              <div className="p-4 space-y-4">
                {grouped.map(([cat, list]) => (
                  <div key={cat}>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">{cat} <span className="text-slate-300">({list.length})</span></p>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((t, i) => (
                        <span
                          key={t.name + i}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-semibold border"
                          style={{ color: t.color || "#334155", borderColor: `${t.color || "#cbd5e1"}44`, background: `${t.color || "#f1f5f9"}14` }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: t.color || "#94a3b8" }} />
                          {t.name}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
