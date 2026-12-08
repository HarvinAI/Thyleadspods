"use client";

import { useCallback, useMemo, useState } from "react";
import { Globe, Loader2, Radar, RotateCcw } from "lucide-react";
import { techIconUrl, sortTechCategories, canonicalCategory } from "@/lib/techscan/tech-icons";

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

const RING_COLORS = ["#8B2E3A", "#3B82F6", "#8B5CF6", "#10B981", "#F59E0B", "#EC4899", "#6366F1", "#0EA5E9", "#F97316", "#14B8A6", "#A855F7", "#EF4444", "#64748B", "#84CC16", "#06B6D4"];

const NO_SPLIT = new Set(["nykaa", "myntra", "meesho", "zepto", "swiggy", "zomato", "flipkart", "snapdeal", "paytm", "razorpay", "phonepe", "groww", "cred", "pepperfry", "lenskart", "bewakoof", "ajio", "mamaearth", "mokobara", "caratlane", "shopclues", "oneplus", "realme", "urbancompany", "makemytrip", "policybazaar", "ixigo", "rapido", "dunzo", "bigbasket", "blinkit", "jiomart", "hotstar", "unacademy", "vedantu", "curefit", "wakefit", "atomberg", "portronics", "zebronics", "furlenco", "bluestone", "minimalist", "boldfit"]);
const SPLIT_SUFFIXES = new Set(["shop", "store", "mart", "hub", "club", "box", "lab", "labs", "studio", "house", "home", "world", "zone", "tech", "digital", "online", "global", "india", "express", "market", "fashion", "style", "wear", "clothing", "beauty", "skin", "care", "hair", "health", "wellness", "fitness", "food", "foods", "kitchen", "cafe", "coffee", "organic", "fresh", "farm", "baby", "kids", "pet", "life", "lifestyle", "living", "decor", "gold", "jewel", "auto", "car", "bike", "travel", "pay", "money", "capital", "bank", "learn", "academy", "game", "play", "sport", "media", "news", "basket", "cart", "bag", "kart", "shoes", "cosmetics", "goods", "garden", "tools", "works", "craft", "crafts", "bazaar", "direct", "brand", "brands", "point", "centre", "center", "space", "place", "lane", "street", "corner", "way", "base", "desk", "nest", "room", "yard", "land", "deals", "picks", "spot", "stop", "eats", "glow", "leaf", "root", "bloom", "berry", "mint", "luxe", "loom", "thread", "stitch", "print", "prints", "wrap", "pack", "packs"]);
const SPLIT_PREFIXES = new Set(["smart", "fast", "easy", "quick", "super", "big", "new", "first", "best", "top", "pro", "blue", "green", "red", "black", "white", "star", "sun", "urban", "city", "royal", "king", "queen", "daily", "fresh", "happy", "little", "tiny", "mini", "mega", "pure", "true", "real", "open", "free", "clean", "clear", "fine", "flat", "cool", "wild", "bold", "brave", "ever", "lucky", "golden", "silver", "country", "native", "modern", "classic", "vintage", "pocket", "simple"]);

function domainToName(domain: string): string {
  let base = (domain || "").replace(/^www\d*\./, "").split(".")[0] || "";
  if (!base) return "";
  const prefixMatch = /^(with|get|try|use|go|hey|the|my|our|join|meet|hello)(?=[a-z]{3,})/i.exec(base);
  if (prefixMatch && base.length > prefixMatch[1].length + 2) base = base.slice(prefixMatch[1].length);
  const l = base.toLowerCase();
  if (base.includes("-") || base.includes("_")) {
    return base.split(/[-_]/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  if (NO_SPLIT.has(l) || base.length <= 6) return base.charAt(0).toUpperCase() + base.slice(1);
  let bestSplit: [string, string] | null = null;
  let bestScore = 0;
  for (let i = 3; i < l.length - 2; i++) {
    const left = l.slice(0, i), right = l.slice(i);
    const rightIsSuffix = SPLIT_SUFFIXES.has(right);
    const leftIsPrefix = SPLIT_PREFIXES.has(left);
    if (!rightIsSuffix && !leftIsPrefix) continue;
    const score = (rightIsSuffix ? right.length * 3 : 0) + (leftIsPrefix ? left.length : 0);
    if (score > bestScore) { bestScore = score; bestSplit = [left, right]; }
  }
  if (bestSplit) return bestSplit.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function formatStores(band?: string, rawCount?: number): string {
  if (!band || band === "Online" || band === "Online Only" || band === "Unknown") return band || "Unknown";
  if (rawCount && rawCount > 0) return `${band} (${rawCount} stores)`;
  return band;
}

function TechCard({ tech }: { tech: Tech }) {
  const [failed, setFailed] = useState(false);
  const src = techIconUrl(tech.name);
  return (
    <div className="relative flex items-center gap-3 px-4 py-4 bg-white border-l-[3px] border-l-transparent hover:bg-slate-50 transition-colors">
      <div className="w-[36px] h-[36px] min-w-[36px] rounded-full flex items-center justify-center flex-shrink-0 bg-slate-50">
        {src && !failed && (
          <img src={src} alt="" className="w-[20px] h-[20px] object-contain rounded" onError={() => setFailed(true)} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold truncate text-slate-800">{tech.name}</div>
        <div className="text-[11px] text-slate-400 truncate">{tech.category}</div>
      </div>
    </div>
  );
}

function BrandFavicon({ domain, className }: { domain: string; className: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden || !domain) return null;
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`}
      alt=""
      className={className}
      onError={() => setHidden(true)}
    />
  );
}

export default function TechScanner({ actorEmail, initialDomain = "" }: { actorEmail: string; initialDomain?: string }) {
  const [scanInput, setScanInput] = useState(initialDomain);
  const [scanDomain, setScanDomain] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [scanError, setScanError] = useState("");
  const [activeCat, setActiveCat] = useState<string | null>(null);

  const runScan = useCallback(async (raw: string, refresh = false) => {
    const url = (raw || "").trim();
    if (!url) return;
    const clean = url.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    setScanning(true); setScanError(""); setActiveCat(null); setScanDomain(clean); setScanResult(null);
    try {
      const res = await fetch("/api/tech-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, actor: actorEmail, refresh }),
      });
      const json: ScanResponse = await res.json();
      if (!res.ok) { setScanError(json.error || "Scan failed"); return; }
      setScanResult(json);
      if (json.domain) setScanDomain(json.domain);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "Network error");
    } finally {
      setScanning(false);
    }
  }, [actorEmail]);

  const visibleTechs = useMemo(() => scanResult?.technologies || [], [scanResult]);
  const grouped = useMemo(() => {
    const acc: Record<string, Tech[]> = {};
    const display = new Map<string, string>();
    const seen = new Set<string>();
    for (const t of visibleTechs) {
      const raw = t.category || "Other";
      const key = raw.toLowerCase();
      let name = display.get(key);
      if (!name) { name = canonicalCategory(raw); display.set(key, name); }
      const dedupeKey = `${key}|${(t.name || "").toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      if (!acc[name]) acc[name] = [];
      acc[name].push(t);
    }
    return acc;
  }, [visibleTechs]);
  const categories = useMemo(() => sortTechCategories(grouped), [grouped]);
  const filteredCats = activeCat ? categories.filter((c) => c === activeCat) : categories;
  const allTechs = filteredCats.flatMap((cat) => grouped[cat].map((t) => ({ ...t, category: cat })));
  const totalTech = categories.reduce((n, c) => n + grouped[c].length, 0);
  const meta = scanResult?.companyMeta;

  const donutData = categories.map((cat, i) => ({ name: cat, count: grouped[cat].length, color: RING_COLORS[i % RING_COLORS.length] }));
  const circumference = 2 * Math.PI * 54;
  let donutOffset = 0;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <form onSubmit={(e) => { e.preventDefault(); void runScan(scanInput); }} className="flex items-center gap-3">
          <div className="flex-shrink-0 text-slate-400">
            <Globe size={18} />
          </div>
          <input
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Enter domain — e.g. mamaearth.in"
            className="flex-1 bg-transparent outline-none text-[14px] text-slate-900 placeholder:text-slate-400 min-w-0"
          />
          {scanResult && !scanning && (
            <button
              type="button"
              onClick={() => void runScan(scanDomain, true)}
              title="Ignore cached results and scan again"
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12.5px] font-semibold text-slate-500 border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              <RotateCcw size={14} /> Rescan
            </button>
          )}
          <button
            type="submit"
            disabled={!scanInput.trim() || scanning}
            className="flex-shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#7A2833] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {scanning ? <Loader2 size={15} className="animate-spin" /> : <Radar size={15} />}
            {scanning ? "Scanning..." : "Scan"}
          </button>
        </form>
      </div>

      {scanning && !scanResult && (
        <div className="flex flex-col items-center py-16">
          <div className="relative w-12 h-12 mb-4">
            <div className="absolute inset-0 rounded-full border-[2.5px] border-slate-200" />
            <div className="absolute inset-0 rounded-full border-[2.5px] border-transparent border-t-[#8B2E3A] animate-spin" />
          </div>
          <p className="text-[14px] font-semibold text-slate-700">Scanning {scanDomain}</p>
          <p className="text-[12px] text-slate-400 mt-1">Detecting technologies and company info...</p>
        </div>
      )}

      {scanError && !scanning && (
        <div className="text-center py-12">
          <p className="text-[14px] font-semibold text-slate-700 mb-1">Scan failed</p>
          <p className="text-[12px] text-slate-400 mb-4">{scanError}</p>
          <button onClick={() => void runScan(scanDomain || scanInput)} className="px-4 py-2 rounded-lg text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#7A2833] transition-colors">Retry</button>
        </div>
      )}

      {scanResult && !scanning && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="flex flex-col sm:flex-row">
              <div className="sm:w-[220px] flex-shrink-0 flex flex-col items-center justify-center py-6 px-4 bg-slate-50/50 border-b sm:border-b-0 sm:border-r border-slate-100">
                <div className="relative w-[130px] h-[130px]">
                  <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                    {totalTech === 0 && <circle cx="60" cy="60" r="54" fill="none" stroke="#e2e8f0" strokeWidth="10" />}
                    {donutData.map((seg) => {
                      const segLen = (seg.count / totalTech) * circumference;
                      const gap = 2;
                      const d = (
                        <circle
                          key={seg.name} cx="60" cy="60" r="54" fill="none" stroke={seg.color}
                          strokeWidth={activeCat && activeCat !== seg.name ? "6" : "10"}
                          strokeDasharray={`${Math.max(0, segLen - gap)} ${circumference - segLen + gap}`}
                          strokeDashoffset={-donutOffset} strokeLinecap="round"
                          className="transition-all duration-300 cursor-pointer"
                          style={{ opacity: activeCat && activeCat !== seg.name ? 0.2 : 1 }}
                          onClick={() => setActiveCat(activeCat === seg.name ? null : seg.name)}
                        />
                      );
                      donutOffset += segLen;
                      return d;
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[28px] font-black text-slate-800 tabular-nums leading-none">{totalTech}</span>
                    <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-widest mt-1">Techs</span>
                  </div>
                </div>
                <div className="mt-3 text-center">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{categories.length} categories</p>
                </div>
              </div>

              <div className="flex-1 p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <BrandFavicon domain={scanDomain} className="w-9 h-9 rounded-xl border border-slate-200/60" />
                    <div>
                      <h3 className="text-[16px] font-bold text-slate-800 leading-tight">{domainToName(scanDomain)}</h3>
                      <p className="text-[11px] text-slate-400">{scanDomain}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { setScanResult(null); setScanDomain(""); setScanInput(""); setScanError(""); setActiveCat(null); }}
                    className="text-[11px] font-medium text-slate-400 hover:text-[#8B2E3A] flex items-center gap-1 transition-colors"
                  >
                    <Radar size={12} /> New scan
                  </button>
                </div>

                {meta && (
                  <div className="flex flex-wrap gap-2 mb-4">
                    {[
                      meta.category, meta.subCategory,
                      meta.region,
                      meta.offlineStores !== "Online" && meta.offlineStores !== "Unknown" ? `${formatStores(meta.offlineStores, meta.storeRawCount)} stores` : null,
                      meta.businessModel, meta.appPresence !== "No App" ? meta.appPresence : null,
                      meta.monthlyVisitsFormatted ? `${meta.monthlyVisitsFormatted}/mo` : null,
                    ].filter(Boolean).map((v) => (
                      <span key={v as string} className="text-[13px] font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg border border-slate-200/60">{v}</span>
                    ))}
                  </div>
                )}

                {scanResult.blocked && (
                  <p className="text-[11.5px] text-amber-700 bg-amber-50 border border-amber-200/70 rounded-lg px-3 py-2 mb-4">
                    This site blocks automated requests, so the technology list may be incomplete. Company details are still accurate.
                  </p>
                )}

                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {donutData.slice(0, 8).map((seg) => (
                    <button
                      key={seg.name}
                      onClick={() => setActiveCat(activeCat === seg.name ? null : seg.name)}
                      className={`inline-flex items-center gap-1.5 text-[10px] transition-all ${activeCat === seg.name ? "font-bold text-slate-800" : "text-slate-500 hover:text-slate-700"}`}
                    >
                      <span className="w-[6px] h-[6px] rounded-full flex-shrink-0" style={{ backgroundColor: seg.color, opacity: activeCat && activeCat !== seg.name ? 0.3 : 1 }} />
                      {seg.name} <span className="opacity-50">{seg.count}</span>
                    </button>
                  ))}
                  {donutData.length > 8 && <span className="text-[10px] text-slate-400">+{donutData.length - 8} more</span>}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="text-[13px] font-bold text-slate-700">
                {activeCat || "All Technologies"} <span className="font-normal text-slate-400 ml-1">{allTechs.length}</span>
              </span>
              {activeCat && (
                <button onClick={() => setActiveCat(null)} className="text-[10px] font-medium text-slate-400 hover:text-[#8B2E3A] transition-colors">Clear filter</button>
              )}
            </div>

            {allTechs.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-[14px] text-slate-400">
                  No technologies detected — the site may block bots or require JavaScript to load.
                </p>
                <button
                  onClick={() => void runScan(scanDomain, true)}
                  className="mt-4 px-5 py-2.5 rounded-xl text-[13px] font-semibold text-[#8B2E3A] border border-[#8B2E3A]/30 hover:bg-[#8B2E3A]/5 transition-all"
                >
                  Retry scan
                </button>
              </div>
            ) : (
              <div className="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-[1px] bg-slate-100 rounded-b-xl overflow-hidden">
                {allTechs.map((tech, idx) => (
                  <TechCard key={`${tech.name}-${tech.category}-${idx}`} tech={tech} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
