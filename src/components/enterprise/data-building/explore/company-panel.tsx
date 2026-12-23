"use client";

import { useEffect, useState } from "react";
import { Building, ListPlus, Lock, Cpu, FileText, Loader2, RefreshCw, Link2, MapPin, Network, PanelLeftClose, PanelLeftOpen, Tags, Users, X, Gauge } from "lucide-react";
import { TableLoading } from "@/components/enterprise/table-loading";
import { PANE_HEIGHT } from "@/components/enterprise/data-building/dropdown";
import CompanyAvatar from "@/components/company-avatar";
import { Card, cx } from "@/components/enterprise/head/kit";
import { LinkedInLink } from "@/components/enterprise/data-building/shared";
import { WatchAdd } from "@/components/enterprise/data-building/watchlist-button";
import CompanyPeopleCard from "@/components/enterprise/data-building/explore/company-people-card";
import CompanyTable, { ScoreSelect } from "@/components/enterprise/data-building/explore/company-table";
import type { LookalikePick } from "@/components/enterprise/data-building/icp-form";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";
import { knownTechLogo } from "@/lib/techscan/tech-icons";
import { n, scoreOf, seedRatings, useCompany, useLookalikes, useSeedRatings, useSeedScores, scanTech, scannedTech, type Row, type TechItem } from "@/components/enterprise/data-building/explore/api";

const iconCls = "text-[#8B2E3A]";

function More({ open, hidden, onClick }: { open: boolean; hidden: number; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">{open ? "Show less" : `Show ${hidden} more`}</button>;
}

function TechLogo({ name }: { name: string }) {
  const [broken, setBroken] = useState(false);
  const src = knownTechLogo(name);
  if (!src || broken) return <span className="shrink-0 grid place-items-center w-8 h-8 rounded-lg bg-slate-100 text-[12px] font-bold text-slate-500">{name.slice(0, 1).toUpperCase()}</span>;
  return (
    <span className="theme-static shrink-0 grid place-items-center w-8 h-8 rounded-lg bg-white border border-slate-200">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={20} height={20} loading="lazy" onError={() => setBroken(true)} className="w-5 h-5 object-contain" />
    </span>
  );
}

function TechGrid({ items }: { items: Array<{ name: string; category: string }> }) {
  const [all, setAll] = useState(false);
  const max = 12;
  return (
    <>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-3 @min-[560px]/panel:grid-cols-3">
        {(all ? items : items.slice(0, max)).map((t) => (
          <li key={t.name} className="flex items-center gap-2.5 min-w-0">
            <TechLogo name={t.name} />
            <span className="min-w-0"><span className="block truncate text-[13px] font-medium text-slate-900" title={t.name}>{t.name}</span>{t.category && <span className="block truncate text-[11.5px] text-slate-500">{t.category}</span>}</span>
          </li>
        ))}
      </ul>
      {items.length > max && <div className="mt-3"><More open={all} hidden={items.length - max} onClick={() => setAll(!all)} /></div>}
    </>
  );
}

function TechCard({ actor, domain, known }: { actor: string; domain: string; known: TechItem[] }) {
  const [found, setFound] = useState<TechItem[] | null>(() => scannedTech(domain));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const items = [...new Map([...(found?.length ? found : known)].reverse().map((t) => [t.name.toLowerCase(), t])).values()].reverse();
  const scan = async () => {
    setBusy(true);
    setNote("");
    const r = await scanTech(actor, domain);
    setBusy(false);
    if ("error" in r) { setNote(r.error); return; }
    if (r.items.length) setFound(r.items);
    setNote(r.note || (r.items.length ? "" : "The scan found no technologies on this website."));
  };
  return (
    <Card title={`Technologies${items.length ? ` (${items.length})` : ""}`} icon={<Cpu size={17} className={iconCls} />} action={
      <button type="button" onClick={() => void scan()} disabled={busy} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{busy ? "Scanning" : items.length ? "Scan again" : "Scan technologies"}
      </button>
    }>
      {items.length > 0 ? <TechGrid items={items} /> : !note && <p className="text-[13px] text-slate-500">{busy ? `Scanning ${domain}. This takes about 10 seconds.` : "No technologies on record yet. Scan the website to find them."}</p>}
      {note && <p role="status" className={cx("text-[12.5px] text-slate-500", items.length > 0 && "mt-3")}>{note}</p>}
    </Card>
  );
}

function TagRow({ label, items, max = 10 }: { label: string; items: string[]; max?: number }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <p className="mb-2 text-[12.5px] text-slate-500">{label}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {(all ? items : items.slice(0, max)).map((t) => <span key={t} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[12.5px] text-slate-700">{t.charAt(0).toUpperCase() + t.slice(1)}</span>)}
        {items.length > max && <span className="pl-1"><More open={all} hidden={items.length - max} onClick={() => setAll(!all)} /></span>}
      </div>
    </div>
  );
}

function About({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > 420;
  const cut = text.slice(0, 380);
  const body = all || !long ? text : `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 300)).replace(/[\s.,;:]+$/, "")}…`;
  return (
    <>
      <p className="text-[13.5px] leading-relaxed text-slate-700 whitespace-pre-line break-words">{body}</p>
      {long && <button type="button" onClick={() => setAll(!all)} className="mt-1.5 text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">{all ? "Show less" : "Read more"}</button>}
    </>
  );
}

const fitLabel = (v: number) => (v >= 80 ? { t: "Strong fit", c: "text-emerald-700" } : v >= 60 ? { t: "Good fit", c: "text-amber-700" } : v >= 40 ? { t: "Partial fit", c: "text-rose-700" } : { t: "Weak fit", c: "text-rose-700" });

function uniqueTags(...groups: string[][]): string[][] {
  const seen = new Set<string>();
  return groups.map((g) => g.filter((t) => {
    const k = t.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  }));
}

function LookalikeList({ actor, rows, onOpen, scored }: { scored: boolean; actor: string; rows: Row[]; onOpen: (r: Row) => void }) {
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {rows.map((r) => (
        <li key={r.domain} className="flex items-center gap-2.5 pl-3 hover:bg-slate-50">
          {scored && <ScoreSelect actor={actor} domain={r.domain} name={r.name} size={32} />}
          <button type="button" onClick={() => onOpen(r)} className="min-w-0 flex-1 flex items-center gap-2.5 pr-3 py-2.5 text-left">
            <span className="theme-static shrink-0 grid place-items-center w-7 h-7 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={r.domain} company={r.name} size={20} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-slate-900">{r.name || r.domain}</span><span className="block truncate text-[11.5px] text-slate-400">{[r.industry, r.country].filter(Boolean).join(" · ")}</span></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function CompanyPanel({ scored = false, actor, domain, fallbackName, layout, icp, profileId, onClose, onOpenCompany, onBuildLookalike, building, locked, filtered, filtersHidden, onToggleFilters }: {
  scored?: boolean; actor: string; domain: string; fallbackName?: string; layout: "page" | "drawer"; icp?: unknown; profileId?: string; onClose?: () => void; filtersHidden?: boolean; onToggleFilters?: () => void;
  onOpenCompany: (r: Row) => void; onBuildLookalike?: (pick: LookalikePick) => void; building?: boolean; locked?: boolean; filtered?: boolean;
}) {
  const resp = useCompany(actor, domain);
  const like = useLookalikes(actor, domain);
  const c = resp && "company" in resp ? resp.company : null;
  const err = resp && "error" in resp ? resp.error : "";
  const likeDomains = like?.companies.map((r) => r.domain) || [];
  useEffect(() => { if (resp && "company" in resp) seedRatings(resp.rating ? { [resp.company.domain]: resp.rating } : {}, [resp.company.domain]); }, [resp]);
  useSeedRatings(actor, likeDomains);
  const [asked, setAsked] = useState(false);
  const score = scored || asked;
  const ready = useSeedScores(actor, score && c ? [c.domain] : [], icp, profileId);
  const likeScored = useSeedScores(actor, score ? likeDomains : [], icp, profileId);
  const ranked = like ? !score ? like.companies : [...like.companies].sort((a, b) => (scoreOf(b.domain)?.score ?? -1) - (scoreOf(a.domain)?.score ?? -1)) : [];
  const page = layout === "page";
  const build = () => {
    if (locked) { requestUpgrade("Look-alike lists aren't included on the free plan. Upgrade your plan to build a list of companies like this one."); return; }
    if (like?.pick) onBuildLookalike?.({ ...like.pick, name: like.pick.name || name });
  };
  const name = c?.name || fallbackName || domain;
  const about = (c ? c.about || c.siteDescription : "") || like?.knownFor || "";
  const hq = c ? [c.hq.city, c.hq.state, c.hq.country].filter(Boolean).join(", ") : "";
  const fit = c ? scoreOf(c.domain) : null;
  const employees = c ? (c.employees != null ? n(c.employees) : c.size) : "";
  const [categories, specialties, keywords] = uniqueTags(c?.categories || [], c?.specialties || [], c?.keywords || []);
  const tagsLeft = (c?.techItems.length || 0) > 4;
  const facts: Array<[string, string]> = c ? [
    ["Employees on LinkedIn", c.employees != null ? n(c.employees) : ""], ["Company size", c.size], ["Annual revenue", c.revenue], ["Founded", c.foundedYear ? String(c.foundedYear) : ""],
    ["Headquarters", hq], ["Region", c.hq.region], ["Company type", c.type], ["LinkedIn followers", c.followers != null ? n(c.followers) : ""], ["Parent company", c.parent ? c.parent.name || c.parent.domain : ""],
  ] : [];
  const cards = c ? {
    people: <CompanyPeopleCard key={`people:${c.domain}`} actor={actor} domain={c.domain} name={name} employees={c.employees != null ? String(c.employees) : c.size} />,
    about: about || like?.offerings?.length || like?.buyers?.length || like?.businessModel ? (
      <Card title="About" icon={<FileText size={17} className={iconCls} />}>
        {about && <About key={c.domain} text={about} />}
        {like && (like.offerings?.length || like.buyers?.length || like.businessModel) ? (
          <div className={cx("divide-y divide-slate-100", about && "mt-3 pt-3 border-t border-slate-100")}>
            <TagRow label="What they sell" items={like.offerings || []} />
            <TagRow label="Who they sell to" items={like.buyers || []} />
            {like.businessModel && <div className="py-3 last:pb-0"><p className="mb-1 text-[12.5px] text-slate-500">Business model</p><p className="text-[13.5px] text-slate-900">{like.businessModel}</p></div>}
          </div>
        ) : null}
      </Card>
    ) : null,
    facts: (
      <Card title="Company snapshot" icon={<Building size={17} className={iconCls} />}>
        <dl className="space-y-2.5 text-[13.5px]">
          {facts.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3">
              <dt className="text-slate-500">{k}</dt>
              <dd className={cx("break-words", v ? "font-medium text-slate-900" : "text-slate-400")}>{v || "Not available"}</dd>
            </div>
          ))}
        </dl>
      </Card>
    ),
    tech: <TechCard key={`tech:${c.domain}`} actor={actor} domain={c.domain} known={c.techItems} />,
    tags: categories.length || specialties.length || keywords.length ? (
      <Card title="Categories and keywords" icon={<Tags size={17} className={iconCls} />}>
        <div className="divide-y divide-slate-100">
          <TagRow label="Categories" items={categories} />
          <TagRow label="Specialties" items={specialties} />
          <TagRow label="Website keywords" items={keywords} />
        </div>
      </Card>
    ) : null,
  } : null;

  return (
    <div className={cx("@container/panel flex flex-col min-h-0", page ? cx("bg-white", PANE_HEIGHT) : "h-full")}>
      <header className={cx("flex items-start gap-4 border-b border-slate-200", page ? "px-6 py-5" : "px-5 py-4")}>
        {onToggleFilters && (
          <button type="button" onClick={onToggleFilters} aria-label={filtersHidden ? "Show filters" : "Hide filters"} title={filtersHidden ? "Show filters" : "Hide filters"}
            className="mt-2.5 grid place-items-center w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900">{filtersHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>
        )}
        <span className="theme-static shrink-0 grid place-items-center w-14 h-14 rounded-xl bg-white border border-slate-200"><CompanyAvatar domain={domain} company={name} size={44} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[20px] leading-tight font-bold text-slate-900 truncate" title={name}>{name}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-slate-600">
            <a href={`https://${domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-slate-900 hover:underline"><Link2 size={14} />{domain}</a>
            {c?.linkedinUrl && <LinkedInLink url={c.linkedinUrl} label={`${name} on LinkedIn`} size={15} />}
            {c?.industry && <span className="inline-flex items-center gap-1.5"><Building size={14} />{c.industry}</span>}
            {c?.hq.country && <span className="inline-flex items-center gap-1.5"><MapPin size={14} />{c.hq.country}</span>}
            {employees && <span className="inline-flex items-center gap-1.5"><Users size={14} />{employees} employees</span>}
          </div>
        </div>
        {c && <WatchAdd key={c.domain} actor={actor} companies={[{ domain: c.domain, name }]} name={name} icon={!page} />}
        {c && !(score && ready) && (
          <button type="button" onClick={() => setAsked(true)} disabled={score} title="Score this company against your Company Profile"
            className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-800 whitespace-nowrap hover:border-slate-300 disabled:opacity-60">
            {score ? <Loader2 size={14} className="animate-spin" /> : <Gauge size={15} />}{score ? "Scoring" : "Score company"}
          </button>
        )}
        {c && score && ready && (
          <div className="shrink-0 flex items-center gap-3">
            <div className="hidden @min-[600px]/panel:block w-[76px] text-right" title={fit?.reason}><p className={cx("text-[14px] leading-tight font-bold whitespace-nowrap", fit ? fitLabel(fit.score).c : "text-slate-400")}>{fit ? fitLabel(fit.score).t : "Scoring"}</p><p className="mt-0.5 text-[12px] text-slate-500">Fit score</p></div>
            <ScoreSelect actor={actor} domain={c.domain} name={name} size={52} />
          </div>
        )}
        {onClose && <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X size={16} /></button>}
      </header>

      <div className={cx("flex-1 overflow-y-auto space-y-4", page ? "px-6 py-5" : "px-5 py-4")}>
        {!resp && <TableLoading rows={6} label={`Looking ${domain} up in the Harvin database`} />}
        {err && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">{err}</p>}
        {c && cards && (
          <>
            {page ? (
              <div className="grid items-start gap-4 @min-[720px]/panel:grid-cols-2">
                <div className="@container/panel min-w-0 space-y-4">{cards.people}{cards.about}{tagsLeft && cards.tags}</div>
                <div className="@container/panel min-w-0 space-y-4">{cards.facts}{cards.tech}{!tagsLeft && cards.tags}</div>
              </div>
            ) : <>{cards.people}{cards.about}{cards.facts}{cards.tech}{cards.tags}</>}
          </>
        )}

        <Card title={`Look-alikes${like && like.total ? ` (${n(like.total)})` : ""}`} icon={<Network size={17} className={iconCls} />}
          action={onBuildLookalike && like?.pick && like.companies.length > 0 ? (
            <button type="button" onClick={build} disabled={building}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--primary)] text-white text-[12.5px] font-semibold whitespace-nowrap hover:opacity-90 disabled:opacity-60">
              {building ? <Loader2 size={13} className="animate-spin" /> : locked ? <Lock size={13} /> : <ListPlus size={14} />}{building ? "Starting your list" : "Build a look-alike list"}
            </button>
          ) : undefined}>
          {onBuildLookalike && like && like.companies.length > 0 && <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">{`A list uses ${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per company found.${filtered ? " Your filters apply to the list, not to this preview." : ""}`}</p>}
          {!like || !likeScored ? <TableLoading rows={4} label={`Finding companies like ${name}`} />
            : like.error ? <p className="text-[13px] text-slate-500">Look-alikes for {name} aren&apos;t available right now. Try again later.</p>
            : like.companies.length === 0 ? <p className="text-[13px] text-slate-500">No look-alikes found yet.</p>
            : page ? <div className="overflow-x-auto rounded-lg border border-slate-200"><CompanyTable scored={score} actor={actor} rows={ranked} onOpen={onOpenCompany} compact /></div>
            : <LookalikeList scored={score} actor={actor} rows={ranked} onOpen={onOpenCompany} />}
        </Card>
      </div>
    </div>
  );
}
