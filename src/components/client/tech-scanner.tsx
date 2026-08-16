"use client";

import { useCallback, useMemo, useState } from "react";
import { Search, Loader2, Globe, AlertTriangle, Crosshair, RefreshCw } from "lucide-react";
import { PageLoader } from "@/components/page-loader";
import { techIconUrl } from "@/lib/techscan/tech-icons";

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

const CAT_COLORS = ["#C94C1E", "#E08A3C", "#8B5E34", "#5B8DEF", "#3FA796", "#A855F7", "#EC4899", "#0EA5E9", "#84CC16", "#F43F5E", "#6366F1", "#14B8A6"];

function brandNameOf(domain: string): string {
  const first = (domain || "").split(".")[0] || domain || "";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function storeChip(band?: string, raw?: number): string | null {
  if (!band || band === "Unknown") return null;
  if (band === "Online") return "Online only";
  return raw && raw > 0 ? `${raw} stores` : `${band} stores`;
}

function TechIcon({ name, size = 34 }: { name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const src = techIconUrl(name);
  return (
    <span
      className="rounded-full bg-white border border-slate-200/80 flex items-center justify-center overflow-hidden shrink-0"
      style={{ width: size, height: size }}
    >
      {src && !failed ? (
        <img src={src} alt="" width={size - 14} height={size - 14} className="object-contain" onError={() => setFailed(true)} />
      ) : (
        <span className="text-[10.5px] font-bold text-slate-400">{name.slice(0, 2).toUpperCase()}</span>
      )}
    </span>
  );
}

function SiteFavicon({ domain }: { domain: string }) {
  const [idx, setIdx] = useState(0);
  const sources = [
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
    `https://icon.horse/icon/${domain}`,
  ];
  if (!domain || idx >= sources.length) {
    return (
      <span className="w-[58px] h-[58px] rounded-2xl bg-[#FEF3EE] border border-[#FBBA93] flex items-center justify-center shrink-0">
        <span className="text-[18px] font-bold text-[#C94C1E]">{brandNameOf(domain).slice(0, 1) || "?"}</span>
      </span>
    );
  }
  return (
    <span className="w-[58px] h-[58px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
      <img src={sources[idx]} alt="" width={36} height={36} className="object-contain" onError={() => setIdx((i) => i + 1)} />
    </span>
  );
}

export default function TechScanner({ actorEmail, initialDomain = "" }: { actorEmail: string; initialDomain?: string }) {
  const [input, setInput] = useState(initialDomain);
  const [scanning, setScanning] = useState(false);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState("");
  const [activeCat, setActiveCat] = useState<string | null>(null);

  const run = useCallback(async (refresh: boolean) => {
    const url = input.trim();
    if (!url) return;
    setScanning(true); setError(""); setActiveCat(null); if (!refresh) setData(null);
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
  const techs = useMemo(() => data?.technologies || [], [data?.technologies]);

  const groups = useMemo(() => {
    const m = new Map<string, Tech[]>();
    for (const t of techs) {
      const c = t.category || "Other";
      if (!m.has(c)) m.set(c, []);
      m.get(c)!.push(t);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([name, list], i) => ({ name, list, color: CAT_COLORS[i % CAT_COLORS.length] }));
  }, [techs]);

  const chips = useMemo(() => {
    const loc = [meta.city, meta.state].filter(Boolean).join(", ");
    return [
      meta.category,
      meta.subCategory && meta.subCategory !== "General" ? meta.subCategory : null,
      meta.region ? (loc ? `${meta.region} · ${loc}` : meta.region) : null,
      storeChip(meta.offlineStores, meta.storeRawCount),
      meta.businessModel,
      meta.appPresence && meta.appPresence !== "No App" ? meta.appPresence : null,
      meta.monthlyVisitsFormatted ? `${meta.monthlyVisitsFormatted} MAU` : null,
    ].filter(Boolean) as string[];
  }, [meta]);

  const shownGroups = activeCat ? groups.filter((g) => g.name === activeCat) : groups;
  const shownTechs = shownGroups.flatMap((g) => g.list);

  const RING = 176, STROKE = 15;
  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = groups.length > 1 ? 5 : 0;
  let cursor = 0;
  const arcs = groups.map((g) => {
    const len = Math.max(1, (g.list.length / Math.max(1, techs.length)) * circumference - gap);
    const arc = { color: g.color, len, offset: cursor, name: g.name };
    cursor += len + gap;
    return arc;
  });

  const domain = data?.domain || (data?.url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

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
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-[300px_1fr]">
              <div className="flex flex-col items-center justify-center py-9 px-6 border-b md:border-b-0 md:border-r border-slate-200">
                <div className="relative" style={{ width: RING, height: RING }}>
                  <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} style={{ transform: "rotate(-90deg)" }}>
                    <circle cx={RING / 2} cy={RING / 2} r={radius} fill="none" stroke="#F1F5F9" strokeWidth={STROKE} />
                    {arcs.map((a) => (
                      <circle
                        key={a.name}
                        cx={RING / 2} cy={RING / 2} r={radius} fill="none"
                        stroke={a.color} strokeWidth={STROKE} strokeLinecap="butt"
                        strokeDasharray={`${a.len} ${Math.max(0, circumference - a.len)}`}
                        strokeDashoffset={-a.offset}
                        opacity={activeCat && activeCat !== a.name ? 0.2 : 1}
                        style={{ transition: "opacity .15s" }}
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[40px] font-bold text-slate-900 leading-none tracking-[-0.03em]">{data.count || 0}</span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400 mt-2">Techs</span>
                  </div>
                </div>
                <p className="mt-6 text-[10.5px] font-bold uppercase tracking-[0.22em] text-slate-400">
                  {groups.length} {groups.length === 1 ? "Category" : "Categories"}
                </p>
              </div>

              <div className="p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-4 min-w-0">
                    <SiteFavicon domain={domain} />
                    <div className="min-w-0">
                      <h3 className="text-[26px] font-bold tracking-[-0.025em] text-slate-900 leading-tight truncate">{brandNameOf(domain)}</h3>
                      <p className="text-[13px] text-slate-400 truncate">{domain}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { setData(null); setInput(""); setError(""); setActiveCat(null); }}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-500 hover:text-[#C94C1E] hover:bg-[#FEF3EE] rounded-lg transition-colors"
                  >
                    <Crosshair size={13} /> New scan
                  </button>
                </div>

                {chips.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-6">
                    {chips.map((c) => (
                      <span key={c} className="text-[12.5px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-lg">{c}</span>
                    ))}
                  </div>
                )}

                {groups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 mt-6 pt-5 border-t border-slate-100">
                    {groups.map((g) => (
                      <button
                        key={g.name}
                        onClick={() => setActiveCat(activeCat === g.name ? null : g.name)}
                        title={activeCat === g.name ? "Show all technologies" : `Show only ${g.name}`}
                        className={`inline-flex items-center gap-2 text-[12.5px] transition-opacity ${activeCat && activeCat !== g.name ? "opacity-35 hover:opacity-70" : ""}`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: g.color }} />
                        <span className="text-slate-600 font-medium">{g.name}</span>
                        <span className="text-slate-400">{g.list.length}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {data.blocked && (
            <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {data.message || "This site blocks automated requests, so the technology list may be incomplete. Company details above are still accurate."}
            </p>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[14px] font-bold text-slate-900">
                {activeCat || "All Technologies"} <span className="font-semibold text-slate-300 ml-1.5">{shownTechs.length}</span>
              </span>
              {activeCat && (
                <button onClick={() => setActiveCat(null)} className="text-[12px] font-semibold text-[#C94C1E] hover:underline">Show all</button>
              )}
            </div>
            {shownTechs.length === 0 ? (
              <p className="px-4 py-14 text-center text-[13px] text-slate-400">No technologies detected on this site.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-px bg-slate-100">
                {shownTechs.map((t, i) => (
                  <div key={`${t.name}-${i}`} className="flex items-center gap-3 px-5 py-4 bg-white hover:bg-slate-50/70 transition-colors">
                    <TechIcon name={t.name} />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-bold text-slate-900 truncate">{t.name}</span>
                      <span className="block text-[11.5px] text-slate-400 truncate">{t.category || "Other"}</span>
                    </span>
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
