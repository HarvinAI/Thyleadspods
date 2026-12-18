"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, Box, Building2, Check, ChevronRight, Code2, Crown, Factory, Landmark, Loader2, Megaphone, Monitor, Pencil, Plus, Search,
  ShieldCheck, ShoppingCart, TrendingUp, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { ALL_KNOWN_TITLES, ICP_CATEGORIES, normTitle, type Icp } from "@/lib/enterprise/sdr-watchlist-icp";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Stepper, icpKey, readError, readSession, selKey, useToast, writeSession } from "./ui";

const ICONS: Record<string, LucideIcon> = {
  founder: Crown, cto: Code2, cfo: Landmark, procurement: ShoppingCart, operations: Factory, sales: TrendingUp,
  marketing: Megaphone, it: Monitor, hr: Users, product: Box, quality: ShieldCheck,
};

type Meta = { id: string; name: string; count: number; icp: Icp | null };

export default function WatchlistIcp({ id }: { id: string }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState("");
  const [refs] = useState<string[]>(() => readSession<string[]>(selKey(id), []));
  const [categories, setCategories] = useState<string[]>([]);
  const [titles, setTitles] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const catsRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor)}&limit=1`, { cache: "no-store" });
        if (!r.ok) throw new Error(await readError(r, "Watchlist not found"));
        const j = await r.json();
        if (cancelled) return;
        const w = j.watchlist as Meta;
        setMeta(w);
        const saved = readSession<Icp | null>(icpKey(id), null) || w.icp;
        if (saved) { setCategories(saved.categories || []); setTitles(saved.titles || []); }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Watchlist not found");
      }
    })();
    return () => { cancelled = true; };
  }, [actor, id]);

  function toggleCategory(key: string) {
    const cat = ICP_CATEGORIES.find((c) => c.key === key);
    if (!cat) return;
    if (categories.includes(key)) {
      setCategories((c) => c.filter((k) => k !== key));
      const drop = new Set(cat.titles.map(normTitle));
      const keepFromOthers = new Set(ICP_CATEGORIES.filter((c) => c.key !== key && categories.includes(c.key)).flatMap((c) => c.titles.map(normTitle)));
      setTitles((t) => t.filter((x) => !drop.has(normTitle(x)) || keepFromOthers.has(normTitle(x))));
    } else {
      setCategories((c) => [...c, key]);
      setTitles((t) => { const have = new Set(t.map(normTitle)); return [...t, ...cat.titles.filter((x) => !have.has(normTitle(x)))]; });
    }
  }

  function addTitle(raw: string) {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!t) return;
    setTitles((list) => (list.some((x) => normTitle(x) === normTitle(t)) ? list : [...list, t]));
    setQ("");
  }
  const removeTitle = (t: string) => setTitles((list) => list.filter((x) => x !== t));

  const selectedNorm = useMemo(() => new Set(titles.map(normTitle)), [titles]);
  const suggested = useMemo(() => {
    const pool = categories.length > 0
      ? ICP_CATEGORIES.filter((c) => categories.includes(c.key)).flatMap((c) => [...c.suggested, ...c.titles])
      : ICP_CATEGORIES.flatMap((c) => c.titles.slice(0, 2));
    return Array.from(new Set(pool)).filter((t) => !selectedNorm.has(normTitle(t))).slice(0, 12);
  }, [categories, selectedNorm]);
  const matches = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [];
    return ALL_KNOWN_TITLES.filter((t) => t.toLowerCase().includes(n) && !selectedNorm.has(normTitle(t))).slice(0, 8);
  }, [q, selectedNorm]);

  const scopeCount = refs.length > 0 ? refs.length : meta?.count || 0;

  async function find() {
    if (titles.length === 0 && categories.length === 0) { toast(false, "Choose at least one category or job title."); return; }
    setSaving(true);
    const icp: Icp = { categories, titles, refs };
    writeSession(icpKey(id), icp);
    try {
      const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, icp }) });
      if (!r.ok) throw new Error(await readError(r, "Couldn't save the Target Profile. Try again."));
      router.push(`/watchlists/${encodeURIComponent(id)}?step=makers`);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't save the Target Profile. Try again.");
      setSaving(false);
    }
  }

  if (error) {
    return (
      <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
        <div className="bg-white rounded-2xl border border-slate-200 py-16 text-center">
          <p className="text-[15px] font-semibold text-slate-800">{error}</p>
          <Link href="/watchlists" className="inline-block mt-3 text-[13px] font-semibold text-[#8B2E3A] hover:underline">Back to watchlists</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
      <Stepper step={3} watchlistId={id} />
      <div className="grid gap-6 @min-[1060px]:grid-cols-[minmax(0,1fr)_400px] items-start">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Set up your decision-maker Target Profile</h1>
          <p className="text-[15px] text-slate-500 mt-1.5 mb-6">
            Choose the decision-maker roles to target across{" "}
            <span className="font-semibold text-slate-700">{meta ? `${meta.name}’s ${scopeCount} account${scopeCount === 1 ? "" : "s"}` : "this watchlist"}</span>
            . You&apos;ll see the matching contacts next.
          </p>

          <section ref={catsRef} className="bg-white rounded-2xl border border-slate-200/80 p-6 mb-5 scroll-mt-24">
            <h2 className="text-[16px] font-bold text-slate-900">1. Select decision-maker categories</h2>
            <p className="text-[13.5px] text-slate-500 mt-1 mb-4">Choose one or more categories to find relevant job titles.</p>
            <div className="flex flex-wrap gap-3">
              {ICP_CATEGORIES.map((c) => {
                const on = categories.includes(c.key);
                const Icon = ICONS[c.key] || Building2;
                return (
                  <button key={c.key} type="button" onClick={() => toggleCategory(c.key)} aria-pressed={on}
                    className={cx("inline-flex items-center gap-2.5 h-12 px-5 rounded-xl border text-[14px] transition-colors",
                      on ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50")}>
                    {on ? <Check size={16} strokeWidth={2.6} /> : <Icon size={16} className="text-slate-500" />}
                    {c.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[16px] font-bold text-slate-900">2. Select specific job titles</h2>
                <p className="text-[13.5px] text-slate-500 mt-1">Search and select relevant job titles. They&apos;ll be matched across your watchlist accounts.</p>
              </div>
              <div className="flex items-center gap-4 text-[13.5px]">
                <span className="text-slate-600">{titles.length} selected</span>
                {titles.length > 0 && <button type="button" onClick={() => setTitles([])} className="font-semibold text-[#8B2E3A] hover:underline">Clear all</button>}
              </div>
            </div>
            <div className="relative mt-4">
              <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white focus-within:border-[#8B2E3A]">
                <Search size={16} className="text-slate-400 shrink-0" />
                <input ref={searchRef} value={q} onChange={(e) => { setQ(e.target.value); setSuggestOpen(true); }} onFocus={() => setSuggestOpen(true)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTitle(matches[0] || q); } if (e.key === "Escape") setSuggestOpen(false); }}
                  placeholder="Search job titles, e.g. CTO, VP Engineering, Head of Product" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
              </label>
              {suggestOpen && q.trim() && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setSuggestOpen(false)} />
                  <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-y-auto">
                    {matches.map((t) => (
                      <button key={t} type="button" onClick={() => addTitle(t)} className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Plus size={14} className="text-slate-400" />{t}</button>
                    ))}
                    {!matches.some((t) => normTitle(t) === normTitle(q)) && !selectedNorm.has(normTitle(q)) && (
                      <button type="button" onClick={() => addTitle(q)} className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] font-semibold text-[#8B2E3A] hover:bg-[#FAEFF1]"><Plus size={14} />Add “{q.trim()}”</button>
                    )}
                  </div>
                </>
              )}
            </div>
            {titles.length > 0 && (
              <div className="mt-3 p-3 rounded-xl bg-[#FAEFF1]/60 flex flex-wrap gap-2.5">
                {titles.map((t) => (
                  <span key={t} className="inline-flex items-center gap-2 h-10 pl-4 pr-2 rounded-lg bg-white border border-[#FAD9C8] text-[14px] text-slate-800">
                    {t}
                    <button type="button" aria-label={`Remove ${t}`} onClick={() => removeTitle(t)} className="w-6 h-6 grid place-items-center rounded text-slate-500 hover:text-rose-600 hover:bg-rose-50"><X size={14} /></button>
                  </span>
                ))}
              </div>
            )}
            {suggested.length > 0 && (
              <div className="mt-5">
                <p className="text-[13.5px] text-slate-600 mb-2.5">Suggested titles</p>
                <div className="flex flex-wrap gap-2.5">
                  {suggested.map((t) => (
                    <button key={t} type="button" onClick={() => addTitle(t)} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white text-[14px] text-slate-700 hover:border-[#8B2E3A] hover:text-[#8B2E3A]">
                      <Plus size={15} />{t}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="bg-white rounded-2xl border border-slate-200/80 p-6 @min-[1060px]:sticky @min-[1060px]:top-4">
          <h2 className="text-[18px] font-bold text-slate-900">Target Profile summary</h2>
          <p className="text-[13.5px] text-slate-500 mt-1">This is what Harvin will look for across your watchlist accounts.</p>

          <div className="flex items-center justify-between mt-6 mb-3">
            <h3 className="text-[14.5px] font-semibold text-slate-900">Selected categories</h3>
            <button type="button" onClick={() => catsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50"><Pencil size={13} />Edit</button>
          </div>
          {categories.length === 0 ? <p className="text-[13px] text-slate-400">None selected</p> : (
            <div className="flex flex-wrap gap-2">
              {categories.map((k) => {
                const c = ICP_CATEGORIES.find((x) => x.key === k);
                return c ? <span key={k} className="inline-flex items-center gap-2 h-10 px-3.5 rounded-lg bg-[#FAEFF1] text-[14px] font-medium text-[#8B2E3A]"><Pencil size={13} />{c.label}</span> : null;
              })}
            </div>
          )}

          <div className="flex items-center justify-between mt-6 mb-3">
            <h3 className="text-[14.5px] font-semibold text-slate-900">Selected job titles ({titles.length})</h3>
            <button type="button" onClick={() => { searchRef.current?.focus(); searchRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50"><Pencil size={13} />Edit</button>
          </div>
          {titles.length === 0 ? <p className="text-[13px] text-slate-400">None selected</p> : (
            <ul className="space-y-1.5 max-h-72 overflow-y-auto">
              {titles.map((t) => <li key={t} className="flex items-center gap-3 text-[14px] text-slate-700"><span className="w-1.5 h-1.5 rounded-full bg-[#8B2E3A] shrink-0" /><span className="truncate">{t}</span></li>)}
            </ul>
          )}

          <div className="border-t border-slate-100 mt-6 pt-5">
            <h3 className="text-[14.5px] font-semibold text-slate-900 mb-3">Search scope</h3>
            <div className="flex items-center gap-3">
              <span className="w-12 h-12 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0"><Building2 size={22} /></span>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900">{scopeCount} account{scopeCount === 1 ? "" : "s"}</p>
                <p className="text-[13.5px] text-[#8B2E3A] truncate">{refs.length > 0 ? `Selected from ${meta?.name || "watchlist"}` : meta?.name || ""}</p>
              </div>
            </div>
            <Link href={`/watchlists/${encodeURIComponent(id)}`} className="inline-flex items-center gap-1.5 mt-4 text-[14px] font-medium text-slate-700 hover:text-[#8B2E3A]">View accounts<ChevronRight size={15} /></Link>
          </div>
        </aside>
      </div>

      <div className="flex justify-end mt-6">
        <button type="button" disabled={saving || !meta} onClick={() => void find()}
          className="inline-flex items-center gap-2 h-12 px-7 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm disabled:opacity-60">
          {saving && <Loader2 size={16} className="animate-spin" />}Find decision makers<ArrowRight size={17} />
        </button>
      </div>
      {toastNode}
    </div>
  );
}
