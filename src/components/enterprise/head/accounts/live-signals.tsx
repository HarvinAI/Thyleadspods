"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, Building2, DollarSign, ExternalLink, MoreVertical, Radio, RefreshCw, TrendingDown,
  TrendingUp, Users, Bookmark, ArrowUpDown,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { PageLoader } from "@/components/page-loader";
import { Card, Donut, Page, SearchBox, SelectPill, Table, Td, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import {
  DEMO_NEWS_MIX, DEMO_RANKED, DEMO_SIGNAL_TILES, DEMO_TOP_NEWS, SIGNAL_CAT_COLOR,
  type RankedAccount, type SignalCat, type SignalNews,
} from "@/lib/enterprise/head-demo-accounts";

type IntelAccount = { domain: string; company: string; industry: string; geo: string; items: Array<{ title: string; url: string; source: string; publishedAt: string; category: string; score: number }> };

const CAT_OF: Record<string, SignalCat | undefined> = {
  funding: "Funding", hiring: "Hiring", scaling: "Scaling & Expansion", acquisition: "M&A", layoff: "Firing",
};
const CATS: SignalCat[] = ["Funding", "Hiring", "Scaling & Expansion", "M&A", "Firing"];
const WEIGHT: Record<SignalCat, number> = { Funding: 15, Hiring: 10, "Scaling & Expansion": 8, "M&A": 12, Firing: -10 };

const TILE_ICON: Record<SignalCat, typeof DollarSign> = { Funding: DollarSign, Hiring: Users, "Scaling & Expansion": TrendingUp, "M&A": Building2, Firing: TrendingDown };
const TILE_BG: Record<SignalCat, string> = {
  Funding: "bg-orange-50 text-orange-500", Hiring: "bg-blue-50 text-blue-600", "Scaling & Expansion": "bg-emerald-50 text-emerald-600",
  "M&A": "bg-violet-50 text-violet-600", Firing: "bg-rose-50 text-rose-500",
};
const CHIP: Record<SignalCat, string> = {
  Funding: "bg-orange-50 text-orange-600", Hiring: "bg-blue-50 text-blue-600", "Scaling & Expansion": "bg-emerald-50 text-emerald-600",
  "M&A": "bg-rose-50 text-rose-500", Firing: "bg-rose-50 text-rose-600",
};

function CatChip({ cat }: { cat: SignalCat }) {
  return <span className={cx("px-2 py-0.5 rounded-md text-[12px] font-medium", CHIP[cat])}>{cat === "Scaling & Expansion" ? "Scaling" : cat}</span>;
}

function fmt(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : iso;
}

type Model = {
  live: boolean;
  tiles: typeof DEMO_SIGNAL_TILES;
  news: SignalNews[];
  mix: typeof DEMO_NEWS_MIX;
  ranked: RankedAccount[];
  total: number;
};

const DEMO_MODEL: Model = { live: false, tiles: DEMO_SIGNAL_TILES, news: DEMO_TOP_NEWS, mix: DEMO_NEWS_MIX, ranked: DEMO_RANKED, total: 150 };

const EMPTY_MODEL: Model = {
  live: true,
  tiles: CATS.map((c) => ({ cat: c, score: 0, accounts: 0, news: 0, delta: 0 })),
  news: [],
  mix: CATS.map((c) => ({ cat: c, count: 0, pct: 0 })),
  ranked: [],
  total: 0,
};

function build(accounts: IntelAccount[]): Model | null {
  const withNews = accounts.filter((a) => a.items.length > 0);
  if (withNews.length === 0) return null;
  const news: SignalNews[] = [];
  const ranked: RankedAccount[] = [];
  const counts: Record<SignalCat, { accounts: Set<string>; news: number }> = Object.fromEntries(CATS.map((c) => [c, { accounts: new Set<string>(), news: 0 }])) as Record<SignalCat, { accounts: Set<string>; news: number }>;
  for (const a of withNews) {
    const cats = new Set<SignalCat>();
    let score = 0;
    for (const it of a.items) {
      const cat = CAT_OF[it.category];
      if (!cat) continue;
      cats.add(cat);
      counts[cat].news++;
      counts[cat].accounts.add(a.domain);
      score += WEIGHT[cat];
      news.push({ company: a.company, domain: a.domain, title: it.title, cats: [cat], intent: it.score >= 60 ? "High Intent" : "Medium Intent", source: it.source, date: fmt(it.publishedAt), score: Math.max(1, Math.round(it.score / 3)), url: it.url });
    }
    if (cats.size === 0) continue;
    const top = a.items[0];
    ranked.push({ name: a.company, domain: a.domain, score: Math.max(1, score), cats: Array.from(cats), evidence: top.title, source: top.source, date: fmt(top.publishedAt) });
  }
  news.sort((x, y) => new Date(y.date).getTime() - new Date(x.date).getTime());
  ranked.sort((x, y) => y.score - x.score);
  const totalNews = CATS.reduce((s, c) => s + counts[c].news, 0) || 1;
  return {
    live: true,
    tiles: CATS.map((c) => ({ cat: c, score: counts[c].news * WEIGHT[c] > 0 ? Math.min(99, counts[c].news * 2) : -counts[c].news, accounts: counts[c].accounts.size, news: counts[c].news, delta: 0 })),
    news,
    mix: CATS.map((c) => ({ cat: c, count: counts[c].news, pct: Math.round((counts[c].news / totalNews) * 100) })),
    ranked,
    total: ranked.length,
  };
}

export default function HeadLiveSignals() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const [model, setModel] = useState<Model>(demo ? DEMO_MODEL : EMPTY_MODEL);
  const [busy, setBusy] = useState(false);
  const [newsTab, setNewsTab] = useState<"All" | SignalCat>("All");
  const [geo, setGeo] = useState("All geographies");
  const [days, setDays] = useState("Last 30 days");
  const [q, setQ] = useState("");
  const [sig, setSig] = useState("All signals");
  const [ind, setInd] = useState("All industries");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState(false);
  const [loaded, setLoaded] = useState(false);

  async function load(refresh = false) {
    if (!user?.email) return;
    setBusy(true);
    try {
      const pr = await fetch(`/api/projects?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const pj = await pr.json().catch(() => ({}));
      const projects: Array<{ id: string }> = Array.isArray(pj.projects) ? pj.projects.slice(0, 20) : [];
      if (refresh) {
        await Promise.all(projects.map((p) => fetch("/api/accounts/intelligence", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user.email, projectId: p.id }),
        }).catch(() => null)));
      }
      const all = await Promise.all(projects.map(async (p) => {
        try {
          const r = await fetch(`/api/accounts/intelligence?actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(p.id)}`, { cache: "no-store" });
          if (!r.ok) return [] as IntelAccount[];
          const j = await r.json();
          return (Array.isArray(j.accounts) ? j.accounts : []) as IntelAccount[];
        } catch { return [] as IntelAccount[]; }
      }));
      setModel(build(all.flat()) || (demo ? DEMO_MODEL : EMPTY_MODEL));
    } finally {
      setBusy(false);
      setLoaded(true);
    }
  }

  useEffect(() => { void load(); }, [user?.email, demo]);

  const newsShown = useMemo(() => (newsTab === "All" ? model.news : model.news.filter((n) => n.cats.includes(newsTab))).slice(0, 5), [model.news, newsTab]);
  const mixTotal = model.mix.reduce((s, m) => s + m.count, 0);
  const rankedShown = useMemo(() => model.ranked.filter((r) => {
    if (q && !`${r.name} ${r.domain}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (sig !== "All signals" && !r.cats.includes(sig as SignalCat)) return false;
    return true;
  }), [model.ranked, q, sig]);

  if (!loaded) return <Page><PageLoader variant="cards" /></Page>;

  return (
    <Page>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="flex items-start gap-4">
          <span className="w-14 h-14 rounded-2xl bg-orange-50 text-[#8B2E3A] grid place-items-center"><Radio size={26} /></span>
          <div>
            <h1 className="text-[28px] font-bold text-slate-900 tracking-tight">Live signals</h1>
            <p className="text-[14px] text-slate-500 mt-1">Accounts scored on live funding, hiring, scaling, M&amp;A and layoff signals.</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <SelectPill value={geo} options={["All geographies", "India", "US", "EMEA", "APAC"]} onChange={setGeo} />
          <SelectPill value={days} options={["Last 7 days", "Last 30 days", "Last 90 days"]} onChange={setDays} />
          <button type="button" onClick={() => void load(true)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} /> Refresh news
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-5 gap-4 mb-5">
        {model.tiles.map((t) => {
          const Icon = TILE_ICON[t.cat];
          return (
            <div key={t.cat} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-4">
              <span className={cx("w-14 h-14 rounded-xl grid place-items-center shrink-0", TILE_BG[t.cat])}><Icon size={26} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[15px] font-semibold text-slate-800 truncate">{t.cat}</p>
                  <p className={cx("text-[24px] font-bold leading-none", t.score < 0 ? "text-rose-500" : t.cat === "Funding" ? "text-orange-500" : t.cat === "Hiring" ? "text-blue-600" : t.cat === "M&A" ? "text-violet-500" : "text-emerald-600")}>{t.score}</p>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[12.5px]">
                  <span className="text-slate-500">{t.accounts} accounts · {t.news} articles</span>
                  {t.delta !== 0 && <span className={cx("inline-flex items-center gap-0.5 font-semibold", t.delta >= 0 ? "text-emerald-600" : "text-rose-600")}>{t.delta >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(t.delta)}%</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.6fr_1fr] gap-4 mb-5">
        <Card title={<span>Top news <span className="font-normal text-slate-500">(last 30 days)</span></span>} action={<button type="button" className="text-[13px] font-semibold text-[#8B2E3A] inline-flex items-center gap-1">View all news <ArrowRight size={13} /></button>}>
          <div className="flex items-center gap-2 flex-wrap mb-3">
            {(["All", ...CATS] as const).map((c) => {
              const n = c === "All" ? model.news.length : model.news.filter((x) => x.cats.includes(c)).length;
              return (
                <button key={c} type="button" onClick={() => setNewsTab(c)}
                  className={cx("px-3.5 py-1.5 rounded-lg text-[13px] border", newsTab === c ? "border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)] font-semibold" : "border-slate-200 text-slate-600")}>
                  {c} ({n})
                </button>
              );
            })}
          </div>
          <ul className="divide-y divide-slate-100">
            {newsShown.length === 0 && <li className="py-6 text-center text-[13px] text-slate-500">No news in this category.</li>}
            {newsShown.map((n, i) => (
              <li key={i} className="flex items-start gap-4 py-3">
                <span className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 grid place-items-center font-semibold shrink-0">{n.company[0]}</span>
                <p className="w-48 shrink-0 text-[14px] font-semibold text-slate-800">{n.company}</p>
                <div className="flex-1 min-w-0">
                  <p className="text-[13.5px] text-slate-800">{n.title}</p>
                  <div className="flex items-center gap-2 mt-1.5 text-[12px] text-slate-500">
                    {n.cats.map((c) => <CatChip key={c} cat={c} />)}
                    <span className={cx("px-2 py-0.5 rounded-md font-medium", n.intent === "High Intent" ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600")}>{n.intent}</span>
                    <span>{n.source} · {n.date}</span>
                  </div>
                </div>
                <span className="text-[14px] font-semibold text-slate-800 w-8 text-right">{n.score}</span>
                {n.url ? <a href={n.url} target="_blank" rel="noreferrer"><ExternalLink size={16} className="text-slate-500" /></a> : <ExternalLink size={16} className="text-slate-500" />}
              </li>
            ))}
          </ul>
          <div className="text-center pt-3"><button type="button" className="text-[13.5px] font-semibold text-blue-600 inline-flex items-center gap-1">View all news <ArrowRight size={13} /></button></div>
        </Card>

        <div className="space-y-4">
          <Card title="News mix">
            <div className="flex items-center gap-6">
              <Donut size={190} thickness={30} center={mixTotal} sub="Total articles" segments={model.mix.filter((m) => m.count > 0).map((m) => ({ value: m.count, color: SIGNAL_CAT_COLOR[m.cat] }))} />
              <ul className="flex-1 space-y-2.5">
                {model.mix.map((m) => (
                  <li key={m.cat} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: SIGNAL_CAT_COLOR[m.cat] }} />
                    <span className="flex-1 text-slate-700">{m.cat}</span>
                    <span className="font-semibold text-slate-800 w-6 text-right">{m.count}</span>
                    <span className="text-slate-500 w-12 text-right">({m.pct}%)</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          <Card title="High-intent accounts" action={<button type="button" className="text-[13px] font-semibold text-[#8B2E3A] inline-flex items-center gap-1">View all <ArrowRight size={13} /></button>}>
            <ul className="space-y-3">
              {model.ranked.length === 0 && <li className="py-6 text-center text-[13px] text-slate-500">No high-intent accounts yet. They appear once your accounts have funding, hiring or expansion news.</li>}
              {model.ranked.slice(0, 5).map((r, i) => (
                <li key={r.domain} className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-full border border-slate-200 text-[12px] font-semibold text-slate-600 grid place-items-center shrink-0">{i + 1}</span>
                  <Logo domain={r.domain} name={r.name} size={30} rounded="rounded-lg" />
                  <div className="min-w-0 w-40 shrink-0"><p className="text-[13.5px] font-semibold text-slate-800 truncate">{r.name}</p><p className="text-[11.5px] text-slate-500 truncate">{r.domain}</p></div>
                  <div className="flex-1 flex flex-wrap gap-1.5">{r.cats.map((c) => <CatChip key={c} cat={c} />)}</div>
                  <span className="text-[14px] font-semibold text-slate-800">{r.score}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <h3 className="text-[15px] font-bold text-slate-900">Accounts ranked by signals <span className="font-normal text-slate-500">({model.total} accounts)</span></h3>
          <div className="flex items-center gap-2.5 flex-wrap">
            <SearchBox placeholder="Search accounts…" value={q} onChange={setQ} className="w-56" />
            <SelectPill value={sig} options={["All signals", ...CATS]} onChange={setSig} />
            <SelectPill value={ind} options={["All industries", "Logistics", "Health", "Technology", "Fintech"]} onChange={setInd} />
            <SelectPill value={geo} options={["All geographies", "India", "US", "EMEA", "APAC"]} onChange={setGeo} />
            <button type="button" onClick={() => setSaved(true)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">
              <Bookmark size={15} /> {saved ? `Added ${checked.size || rankedShown.length} to watchlist` : "Add to watchlist"}
            </button>
          </div>
        </div>
        <Table head={[
          <input key="c" type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={rankedShown.length > 0 && rankedShown.every((r) => checked.has(r.domain))}
            onChange={(e) => setChecked(e.target.checked ? new Set(rankedShown.map((r) => r.domain)) : new Set())} />,
          "Account", <span key="s" className="inline-flex items-center gap-1">Score <ArrowUpDown size={12} /></span>, "Signals", "Latest evidence", "Source", "Date", "Actions",
        ]}>
          {rankedShown.length === 0 && (
            <tr><td colSpan={8} className="px-3 py-12 text-center">
              <p className="text-[15px] font-semibold text-slate-800">{model.ranked.length ? "No accounts match these filters" : "No signals yet"}</p>
              {!model.ranked.length && <p className="mt-1 text-[13px] text-slate-500">Import accounts, then select Refresh news to score them on funding, hiring, scaling, M&amp;A and layoff news.</p>}
            </td></tr>
          )}
          {rankedShown.map((r) => (
            <tr key={r.domain}>
              <Td><input type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={checked.has(r.domain)}
                onChange={(e) => setChecked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.domain); else n.delete(r.domain); return n; })} /></Td>
              <Td><span className="flex items-center gap-3"><Logo domain={r.domain} name={r.name} size={30} rounded="rounded-lg" /><span><span className="block font-semibold text-slate-800">{r.name}</span><span className="block text-[12px] text-slate-500">{r.domain}</span></span></span></Td>
              <Td className="font-semibold text-slate-900">{r.score}</Td>
              <Td><span className="flex gap-1.5">{r.cats.map((c) => <CatChip key={c} cat={c} />)}</span></Td>
              <Td className="max-w-[460px] truncate">{r.amount && <span className="text-rose-500 font-semibold mr-1">{r.amount}</span>}{r.evidence}</Td>
              <Td>{r.source}</Td>
              <Td>{r.date}</Td>
              <Td>
                <span className="flex items-center gap-2">
                  <Link href={`/accounts/${encodeURIComponent(r.domain)}`} className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">View</Link>
                  <MoreVertical size={16} className="text-slate-500" />
                </span>
              </Td>
            </tr>
          ))}
        </Table>
      </section>
    </Page>
  );
}
