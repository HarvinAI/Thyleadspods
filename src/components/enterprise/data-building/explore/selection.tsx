"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Gem, ListChecks, UserSearch, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Btn, Checkbox, EnrichCompanies } from "@/components/enterprise/data-building/shared";
import EnrichPeopleModal, { type PeopleRequest } from "@/components/enterprise/sdr/watchlists/enrich-people-modal";
import { FIT_BANDS, MAX_PEOPLE_SEARCH, bandOf, n, scoreOf, startPeopleSearch, type FitBand, type Picked, type Row } from "@/components/enterprise/data-building/explore/api";

type Scored = Picked & { score: number };

export function useSelection(key: string) {
  const [state, setState] = useState<{ key: string; map: Map<string, Picked> }>({ key, map: new Map() });
  const map = useMemo(() => (state.key === key ? state.map : new Map<string, Picked>()), [state, key]);
  const change = (list: Picked[], on: boolean) => setState((cur) => {
    const next = new Map(cur.key === key ? cur.map : []);
    for (const c of list) { if (!c.domain) continue; if (on) next.set(c.domain, { domain: c.domain, name: c.name || c.domain }); else next.delete(c.domain); }
    return { key, map: next };
  });
  return { map, change, clear: () => setState({ key, map: new Map() }) };
}

export function SelectShown({ rows, picked, onChange }: { rows: Row[]; picked: Map<string, Picked>; onChange: (list: Picked[], on: boolean) => void }) {
  const shown = rows.filter((r) => r.domain).map((r) => ({ domain: r.domain, name: r.name }));
  const all = shown.length > 0 && shown.every((r) => picked.has(r.domain));
  return <Checkbox label={all ? "Clear this page" : "Select this page"} checked={all} indeterminate={!all && picked.size > 0} onChange={() => onChange(shown, !all)} />;
}

export function FitSelect({ disabled, fits: ranked, total, rows, picked, onChange, onClear }: {
  disabled: boolean; fits: Scored[] | undefined; total: number; rows: Row[]; picked: Map<string, Picked>; onChange: (list: Picked[], on: boolean) => void; onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const shown = rows.filter((r) => r.domain).map((r) => ({ domain: r.domain, name: r.name }));
  const shownPicked = shown.filter((r) => picked.has(r.domain)).length;
  const allShown = shown.length > 0 && shownPicked === shown.length;
  const fits = useMemo<Scored[]>(() => ranked || rows.filter((r) => r.domain).map((r) => ({ domain: r.domain, name: r.name, score: scoreOf(r.domain)?.score || 0 })), [ranked, rows]);
  const groups = useMemo(() => {
    const out: Record<FitBand, Picked[]> = { high: [], medium: [], low: [] };
    for (const c of fits) out[bandOf(c.score)].push(c);
    return out;
  }, [fits]);
  const item = "w-full flex items-center gap-2.5 px-3 h-9 text-left text-[13px] text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-transparent";

  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 whitespace-nowrap hover:border-slate-300 disabled:opacity-50 disabled:hover:border-slate-200">
        <ListChecks size={15} className="text-slate-500" />Select by fit<ChevronDown size={14} className="text-slate-400" />
      </button>
      {open && !disabled && (
          <div role="dialog" aria-label="Select companies by fit" className="absolute right-0 top-11 z-30 w-[268px] rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
            <button type="button" className={item} onClick={() => onChange(shown, !allShown)}>
              <Mark on={allShown} part={!allShown && shownPicked > 0} />This page<span className="ml-auto text-[12px] tabular-nums text-slate-500">{n(shown.length)}</span>
            </button>
            <div className="my-1 border-t border-slate-100" />
            {FIT_BANDS.map((b) => {
              const list = groups[b.key];
              const have = list.filter((c) => picked.has(c.domain)).length;
              const all = list.length > 0 && have === list.length;
              return (
                <button key={b.key} type="button" className={item} disabled={!list.length} onClick={() => onChange(list, !all)}>
                  <Mark on={all} part={!all && have > 0} /><span className={cx("w-2 h-2 rounded-full", b.dot)} />{b.label}<span className="text-[11.5px] text-slate-400">{b.range}</span>
                  <span className="ml-auto text-[12px] tabular-nums text-slate-500">{n(list.length)}</span>
                </button>
              );
            })}
            {fits.length < total && <p className="px-3 pt-1.5 pb-2 text-[11.5px] leading-snug text-slate-500">From your {n(fits.length)} best matches out of {n(total)}.</p>}
            {picked.size > 0 && <><div className="my-1 border-t border-slate-100" /><button type="button" className={item} onClick={() => { onClear(); setOpen(false); }}>Clear selection<span className="ml-auto text-[12px] tabular-nums text-slate-500">{n(picked.size)}</span></button></>}
          </div>
      )}
    </div>
  );
}

function Mark({ on, part }: { on: boolean; part: boolean }) {
  return (
    <span aria-hidden className={cx("grid place-items-center w-4 h-4 shrink-0 rounded-[4px] border text-[10px] font-bold", on || part ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "border-slate-300")}>{on ? "✓" : part ? "–" : ""}</span>
  );
}

export function SelectionBar({ actor, picked, onClear, onFindPeople }: { actor: string; picked: Map<string, Picked>; onClear: () => void; onFindPeople: () => void }) {
  const list = Array.from(picked.values());
  return (
    <div role="toolbar" aria-label="Selected companies" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50">
      <span className="text-[13px] text-slate-700"><strong className="font-semibold text-slate-900 tabular-nums">{n(list.length)}</strong> selected</span>
      <button type="button" onClick={onClear} className="text-[12.5px] font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline">Clear</button>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <EnrichCompanies actor={actor} companies={list} label="Find signals" title="Find signals for" className="h-9 px-3.5 text-[13px]" />
        <Btn variant="primary" onClick={onFindPeople} icon={<UserSearch size={15} />} className="h-9 px-3.5 text-[13px]">Find people</Btn>
      </div>
    </div>
  );
}

export function FindPeople({ actor, companies, onClose, onStarted }: { actor: string; companies: Picked[]; onClose: () => void; onStarted: (id: string, count: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (req: PeopleRequest) => {
    if (companies.length > MAX_PEOPLE_SEARCH) { setError(`Select up to ${n(MAX_PEOPLE_SEARCH)} companies at a time.`); return; }
    setBusy(true); setError("");
    const r = await startPeopleSearch(actor, companies, req);
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    onStarted(r.id, companies.length);
  };
  return <EnrichPeopleModal actor={actor} count={companies.length} selectedOnly companyName={companies.length === 1 ? companies[0].name : undefined} place="" error={error} busy={busy} onClose={onClose} onSubmit={(req) => void submit(req)} />;
}

export function StartedNote({ id, count, details, onClose }: { id: string; count: number; details?: string; onClose: () => void }) {
  return (
    <div role="status" className="flex items-center gap-3 px-4 py-2.5 border-t border-slate-200 text-[13px] text-slate-700">
      {details ? <Gem size={15} className="shrink-0 text-slate-400" /> : <UserSearch size={15} className="shrink-0 text-slate-400" />}
      <span>{details ? `Adding ${details} for ${n(count)} ${count === 1 ? "company" : "companies"}. Values show in the table as they're found.` : `Started finding people at ${n(count)} ${count === 1 ? "company" : "companies"}. The People column updates as they're found.`}</span>
      {!details && <Link href={`/data-building/lists?build=${encodeURIComponent(id)}`} className="font-semibold text-slate-900 underline underline-offset-2">Open the list</Link>}
      <button type="button" onClick={onClose} aria-label="Dismiss" className="ml-auto text-slate-400 hover:text-slate-800"><X size={15} /></button>
    </div>
  );
}
