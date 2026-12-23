"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Building2, CalendarDays, Coins, Globe, Link2, Loader2, MapPin, PanelRightOpen, Quote, UserSearch, Users, X } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { cx } from "@/components/enterprise/head/kit";
import { Checkbox, LinkedInLink, ScorePill } from "@/components/enterprise/data-building/shared";
import { ENRICH_MENU } from "@/lib/enterprise/build-fields";
import { RevealSignalsCell } from "@/components/enterprise/reveal-signals";
import { RATING_META, RATING_ORDER, cardOf, n, peopleCountOf, scoreOf, useCompany, useRatings, usePeopleCounts, useValues, valueOf, wasAsked, type Picked, type Rating, type Row } from "@/components/enterprise/data-building/explore/api";

export function ScoreSelect({ actor, domain, name, size = 38 }: { actor: string; domain: string; name: string; size?: number }) {
  const ratings = useRatings(actor);
  const value = ratings.get(domain);
  const fit = scoreOf(domain);
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const meta = value ? RATING_META[value] : null;
  const toggle = () => {
    if (!open && btn.current) { const r = btn.current.getBoundingClientRect(); setPos({ left: Math.min(r.left, window.innerWidth - 292), top: r.bottom + 4 }); }
    setOpen((o) => !o);
  };
  const [failed, setFailed] = useState(false);
  const choose = (r: Rating | null) => {
    setOpen(false);
    void ratings.set(domain, name, r).then((ok) => { if (!ok) { setFailed(true); window.setTimeout(() => setFailed(false), 3000); } });
  };
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} aria-label={fit ? `Fit score ${fit.score} for ${name}` : `Score ${name}`}
        className="relative grid w-fit place-items-center rounded-full transition-shadow hover:ring-2 hover:ring-slate-200">
        {fit && fit.score > 0 ? <ScorePill n={fit.score} size={size} /> : <span className="grid place-items-center rounded-full border-[3px] border-slate-200 text-[12px] font-semibold text-slate-400" style={{ width: size, height: size }}>{fit ? 0 : "–"}</span>}
        {meta && <span className={cx("absolute -right-0.5 -top-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white", meta.dot)} title={`Your call: ${meta.label}`} />}
      </button>
      {failed && <span role="alert" className="ml-1.5 text-[11.5px] text-rose-600">Couldn&apos;t save</span>}
      {open && pos && createPortal(
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
          <div role="dialog" aria-label={`Score for ${name}`} className="fixed z-[71] w-[280px] rounded-lg border border-slate-200 bg-white shadow-xl" style={{ left: pos.left, top: pos.top }}>
            {fit ? (
              <div className="px-3 pt-3 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-slate-900 tabular-nums">Fit {fit.score}<span className="font-normal text-slate-400"> / 100</span></span>
                  <span className="ml-auto text-[11px] text-slate-400 capitalize">{fit.confidence} confidence</span>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-slate-600">{fit.reason}</p>
              </div>
            ) : <p className="px-3 py-2.5 border-b border-slate-100 text-[12px] text-slate-500">No fit score for this company yet.</p>}
            <p className="px-3 pt-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">Your call</p>
            <ul role="listbox" className="py-1">
              {RATING_ORDER.map((r) => (
                <li key={r}>
                  <button type="button" role="option" aria-selected={value === r} onClick={() => choose(r)}
                    className={cx("w-full flex items-center gap-2 px-3 h-8 text-left text-[12.5px] hover:bg-slate-50", value === r ? "font-semibold text-slate-900" : "text-slate-700")}>
                    <span className={cx("w-2 h-2 rounded-full", RATING_META[r].dot)} />{RATING_META[r].label}
                  </button>
                </li>
              ))}
              {value && <li className="border-t border-slate-100 mt-1 pt-1"><button type="button" onClick={() => choose(null)} className="w-full px-3 h-8 text-left text-[12.5px] text-slate-500 hover:bg-slate-50">Clear</button></li>}
            </ul>
          </div>
        </>, document.body)}
    </>
  );
}

function CardRow({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[18px_110px_minmax(0,1fr)] items-start gap-2 text-[12.5px]">
      <Icon size={14} className="mt-0.5 text-slate-400" />
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-900 break-words">{value}</span>
    </div>
  );
}

function HoverCard({ actor, row, anchor, onEnter, onLeave }: { actor: string; row: Row; anchor: DOMRect; onEnter: () => void; onLeave: () => void }) {
  const card = cardOf(row.domain);
  const resp = useCompany(actor, card ? "" : row.domain);
  const full = resp && "company" in resp ? resp.company : null;
  const c = card || (full ? { ...full, about: full.about || full.siteDescription } : null);
  const failed = !card && resp && "error" in resp;
  const width = 380;
  const left = Math.min(Math.max(12, anchor.left), window.innerWidth - width - 12);
  const roomBelow = window.innerHeight - anchor.bottom;
  const place = roomBelow < 440 && anchor.top > roomBelow
    ? { bottom: window.innerHeight - anchor.top + 8, maxHeight: anchor.top - 20 }
    : { top: anchor.bottom + 8, maxHeight: roomBelow - 20 };
  const tags = c ? Array.from(new Set([...(c.categories || []), ...(c.specialties || []), ...(c.keywords || [])])).filter((t) => t && t.length < 40).slice(0, 8) : [];
  const hq = c ? [c.hq.city, c.hq.state, c.hq.country].filter(Boolean).join(", ") : "";
  const size = c ? [c.employees != null ? `${n(c.employees)} employees on LinkedIn` : "", c.size ? `${c.size} band` : ""].filter(Boolean).join(" · ") : "";
  return createPortal(
    <div onMouseEnter={onEnter} onMouseLeave={onLeave} className="fixed z-[65] rounded-xl border border-slate-200 bg-white shadow-2xl p-4 space-y-3 overflow-y-auto" style={{ left, width, ...place }} role="tooltip">
      <div className="flex items-start gap-3">
        <span className="theme-static shrink-0 grid place-items-center w-11 h-11 rounded-lg bg-white border border-slate-200"><CompanyAvatar domain={row.domain} company={row.name} size={34} /></span>
        <div className="min-w-0">
          <p className="text-[14.5px] font-semibold text-slate-900 truncate">{c?.name || row.name}</p>
          <div className="mt-1 flex items-center gap-2 text-[12px] text-slate-400">
            {row.domain && <a href={`https://${row.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-slate-700"><Link2 size={13} />{row.domain}</a>}
            <LinkedInLink url={c?.linkedinUrl || row.linkedin} label={`${row.name} on LinkedIn`} size={14} />
          </div>
        </div>
      </div>
      {!c && !failed && (
        <div className="space-y-2" aria-label="Loading company details">
          <div className="skln h-3 w-full rounded" /><div className="skln h-3 w-11/12 rounded" /><div className="skln h-3 w-2/3 rounded" />
          <div className="flex gap-1.5 pt-1"><div className="skln h-5 w-16 rounded-md" /><div className="skln h-5 w-20 rounded-md" /><div className="skln h-5 w-14 rounded-md" /></div>
        </div>
      )}
      {failed && <p className="text-[12.5px] text-slate-500">We don&apos;t have more details for this company yet.</p>}
      {c?.about && <p className="flex gap-2 text-[12.5px] leading-relaxed text-slate-600"><Quote size={14} className="shrink-0 mt-0.5 text-slate-300" /><span className="line-clamp-4">{c.about}</span></p>}
      {tags.length > 0 && <div className="flex flex-wrap gap-1.5">{tags.map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-slate-100 text-[11.5px] text-slate-700">{t}</span>)}</div>}
      {c && (
        <div className="pt-3 border-t border-slate-100 space-y-1.5">
          <CardRow icon={Users} label="Size" value={size} />
          <CardRow icon={Coins} label="Annual revenue" value={c.revenue} />
          <CardRow icon={CalendarDays} label="Founded" value={c.foundedYear ? String(c.foundedYear) : ""} />
          <CardRow icon={MapPin} label="Headquarters" value={hq} />
          <CardRow icon={Building2} label="Industry" value={c.industry} />
          <CardRow icon={Globe} label="Company type" value={c.type} />
        </div>
      )}
    </div>, document.body);
}

function CompanyName({ actor, row, onOpen }: { actor: string; row: Row; onOpen: () => void }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | null>(null);
  const clear = () => { if (timer.current) { window.clearTimeout(timer.current); timer.current = null; } };
  const show = () => { clear(); timer.current = window.setTimeout(() => { if (ref.current) setRect(ref.current.getBoundingClientRect()); }, 280); };
  const hide = () => { clear(); timer.current = window.setTimeout(() => setRect(null), 160); };
  useEffect(() => clear, []);
  return (
    <>
      <div className="min-w-0 flex items-center gap-2.5 py-0.5">
        <button type="button" onClick={onOpen} tabIndex={-1} aria-hidden className="theme-static shrink-0 grid place-items-center w-8 h-8 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={row.domain} company={row.name || row.domain} size={24} /></button>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <button ref={ref} type="button" onClick={onOpen} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
              className="min-w-0 truncate text-left text-[13.5px] font-medium text-slate-900 hover:underline">{row.name || row.domain}</button>
            {row.linkedin && <span className="shrink-0"><LinkedInLink url={row.linkedin} label={`${row.name || row.domain} on LinkedIn`} size={14} /></span>}
          </div>
          {row.domain && <a href={`https://${row.domain}`} target="_blank" rel="noreferrer" className="block truncate text-[11.5px] text-slate-400 hover:text-slate-700 hover:underline">{row.domain}</a>}
        </div>
      </div>
      {rect && <HoverCard actor={actor} row={row} anchor={rect} onEnter={clear} onLeave={hide} />}
    </>
  );
}

const REGIONS = new Intl.DisplayNames(["en"], { type: "region" });
const countryLabel = (c: string) => {
  if (!/^[A-Z]{2}$/i.test(c)) return c;
  try { return REGIONS.of(c.toUpperCase()) || c; } catch { return c; }
};
const cityLabel = (c: string) => (c === c.toLowerCase() || c === c.toUpperCase() ? c.toLowerCase().replace(/(^|[\s\-(])(\p{L})/gu, (_, gap: string, l: string) => gap + l.toUpperCase()) : c);

function Place({ city, country }: { city?: string; country?: string }) {
  const where = country ? countryLabel(country) : "", town = city ? cityLabel(city) : "";
  return (
    <span className="block" title={[town, where].filter(Boolean).join(", ")}>
      <span className="block truncate">{where || town || "–"}</span>
      {where && town && <span className="block truncate text-[11px] text-slate-400">{town}</span>}
    </span>
  );
}

export type TableSelect = { picked: Map<string, Picked>; menu: React.ReactNode; onToggle: (r: Row) => void; onFindPeople: (c: Picked) => void; columns: string[]; onHide: (key: string) => void };

function PeopleCell({ row, onOpen, onFind }: { row: Row; onOpen: () => void; onFind: () => void }) {
  const p = peopleCountOf(row.domain);
  if (!p) return <span className="skln block h-4 w-10 rounded" aria-label="Loading people" />;
  if (p.count > 0) {
    return (
      <button type="button" onClick={onOpen} title={`See people at ${row.name || row.domain}`}
        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-slate-200 bg-white text-[12px] font-semibold tabular-nums text-slate-700 hover:border-slate-300 hover:text-slate-900">
        {p.running ? <Loader2 size={13} className="animate-spin text-slate-400" /> : <Users size={13} className="text-slate-400" />}{n(p.count)}
      </button>
    );
  }
  if (p.running) return <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-500"><Loader2 size={13} className="animate-spin" />Finding</span>;
  return (
    <button type="button" onClick={onFind} title={`Find people at ${row.name || row.domain}`}
      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 text-[12px] font-semibold text-slate-700 hover:border-slate-300 hover:text-slate-900"><UserSearch size={13} />Find</button>
  );
}

const COLUMN_LABEL = new Map(ENRICH_MENU.map((c) => [c.key, c.key === "mau" ? "Monthly visits" : c.label]));

function ValueCell({ domain, column }: { domain: string; column: string }) {
  const v = domain ? valueOf(domain, column) : null;
  if (!domain) return <>–</>;
  if (!v) return <span className="skln block h-4 w-14 rounded" aria-label="Loading" />;
  if (v.state === "finding") return <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-500"><Loader2 size={13} className="animate-spin" />Finding</span>;
  if (v.value) return <span className="flex items-center gap-1.5"><span className="block truncate" title={v.value}>{v.value}</span>{v.state === "estimated" && <span className="shrink-0 text-[11px] text-slate-400">est.</span>}</span>;
  return <span className="text-slate-400">{wasAsked(domain, column) ? "Not found" : "–"}</span>;
}

const pin = {
  head: "md:z-20",
  box: "md:left-0 w-[48px] min-w-[48px] max-w-[48px] pl-4 pr-0",
  score: "md:left-[48px] w-[84px] min-w-[84px] max-w-[84px]",
  company: "w-[290px] min-w-[290px] max-w-[290px] md:after:content-[''] md:after:absolute md:after:inset-y-0 md:after:right-0 md:after:w-px md:after:bg-slate-200",
};

export default function CompanyTable({ scored = true, actor, rows, onOpen, selected, select, empty, compact }: {
  scored?: boolean; actor: string; rows: Row[]; onOpen: (r: Row) => void; selected?: string;
  select?: TableSelect; empty?: React.ReactNode; compact?: boolean;
}) {
  usePeopleCounts(actor, select ? rows.map((r) => r.domain) : []);
  const columns = select?.columns || [];
  const company = cx(pin.company, scored ? "md:left-[132px]" : "md:left-[48px]");
  useValues(actor, rows.map((r) => r.domain), columns);
  const th = "sticky top-0 z-10 px-3 h-10 text-left text-[12px] font-medium text-slate-500 whitespace-nowrap bg-white shadow-[inset_0_-1px_0_var(--color-slate-200)]";
  const td = "px-3 py-2 text-[13px] text-slate-700 border-b border-slate-100 align-middle";
  if (!rows.length) return <>{empty}</>;
  return (
    <table style={columns.length ? { minWidth: (compact ? 1120 : 1340) + columns.length * 150 } : undefined} className={cx("w-full", select ? (compact ? "min-w-[1120px]" : "min-w-[1340px]") : compact ? "min-w-[640px]" : "min-w-[980px]")}>
      <thead>
        <tr>
          {select && <th className={cx(th, pin.box, pin.head)}>{select.menu}</th>}
          {scored && <th className={cx(th, "w-[80px]", select && cx(pin.score, pin.head))}>Score</th>}
          <th className={cx(th, select && cx(company, pin.head))}>Company</th>
          {select && <th className={cx(th, "w-[110px]")}>People</th>}
          {select && <th className={cx(th, "w-[140px]")}>Signals</th>}
          {columns.map((k) => (
            <th key={k} className={cx(th, "w-[150px] group/col")}>
              <span className="inline-flex items-center gap-1">{COLUMN_LABEL.get(k) || k}<button type="button" onClick={() => select?.onHide(k)} aria-label={`Hide ${COLUMN_LABEL.get(k) || k}`} title="Hide column" className="grid place-items-center w-5 h-5 rounded text-slate-400 opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100 hover:text-slate-900"><X size={12} /></button></span>
            </th>
          ))}
          <th className={th}>Industry</th>
          {select && <th className={cx(th, "w-[150px]")}>Company type</th>}
          <th className={cx(th, "w-[150px]")}>Company HQ</th>
          <th className={cx(th, "text-right w-[110px]")}>Employees</th>
          {!compact && <th className={cx(th, "w-[92px] text-right")}>Details</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const on = selected === r.domain;
          const isPicked = !!r.domain && !!select?.picked.has(r.domain);
          const held = cx("md:sticky md:z-[5]", on ? "bg-[var(--select-soft,#FCF6F7)]" : isPicked ? "bg-slate-50" : "bg-white group-hover:bg-slate-50");
          return (
            <tr key={r.domain || `${r.name}:${i}`} className={cx("group", on ? "bg-[var(--select-soft,#FCF6F7)]" : isPicked ? "bg-slate-50" : "hover:bg-slate-50")}>
              {select && <td className={cx(td, pin.box, held)}>{r.domain ? <Checkbox label={`Select ${r.name || r.domain}`} checked={isPicked} onChange={() => select.onToggle(r)} /> : null}</td>}
              {scored && <td className={cx(td, select && cx(pin.score, held))}>{r.domain ? <ScoreSelect actor={actor} domain={r.domain} name={r.name} /> : null}</td>}
              <td className={cx(td, select ? cx(company, held) : "max-w-[300px]")}><div className="min-w-0 max-w-full overflow-hidden"><CompanyName actor={actor} row={r} onOpen={() => onOpen(r)} /></div></td>
              {select && <td className={td}>{r.domain ? <PeopleCell row={r} onOpen={() => onOpen(r)} onFind={() => select.onFindPeople({ domain: r.domain, name: r.name })} /> : "–"}</td>}
              {select && <td className={cx(td, "whitespace-nowrap")}>{r.domain ? <RevealSignalsCell domain={r.domain} name={r.name || r.domain} /> : "–"}</td>}
              {columns.map((k) => <td key={k} className={cx(td, "max-w-[170px]")}><ValueCell domain={r.domain} column={k} /></td>)}
              <td className={cx(td, "max-w-[220px]")}><span className="block truncate" title={r.industry}>{r.industry || "–"}</span></td>
              {select && <td className={cx(td, "whitespace-nowrap")}>{r.type || "–"}</td>}
              <td className={cx(td, "max-w-[160px]")}><Place city={r.city} country={r.country} /></td>
              <td className={cx(td, "text-right tabular-nums")}>{n(r.employees)}{r.size ? <span className="block text-[11px] text-slate-400">{r.size}</span> : null}</td>
              {!compact && <td className={cx(td, "text-right")}>
                <button type="button" onClick={() => onOpen(r)} className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md border border-slate-200 text-[12px] font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900" aria-label={`Open ${r.name}`}>
                  <PanelRightOpen size={13} />Open
                </button>
              </td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
