"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useMemo, useState } from "react";
import { CheckCircle2, ListX, Gem, UserSearch, X } from "lucide-react";
import Link from "next/link";
import { cx } from "@/components/enterprise/head/kit";
import { Btn, EnrichCompanies } from "@/components/enterprise/data-building/shared";
import EnrichPeopleModal, { type PeopleRequest } from "@/components/enterprise/sdr/watchlists/enrich-people-modal";
import { FIT_BANDS, MAX_PEOPLE_SEARCH, bandOf, n, scoreOf, startPeopleSearch, type Picked, type Row } from "@/components/enterprise/data-building/explore/api";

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

export function SelectCompanies({ scored, disabled, fits: ranked, total, rows, picked, onChange, onClear }: {
  scored: boolean; disabled: boolean; fits: Scored[] | undefined; total: number; rows: Row[]; picked: Map<string, Picked>; onChange: (list: Picked[], on: boolean) => void; onClear: () => void;
}) {
  const shown = rows.filter((r) => r.domain).map((r) => ({ domain: r.domain, name: r.name }));
  const fits = useMemo<Scored[]>(() => ranked || rows.filter((r) => r.domain).map((r) => ({ domain: r.domain, name: r.name, score: scoreOf(r.domain)?.score || 0 })), [ranked, rows]);
  const groups = useMemo(() => (scored ? FIT_BANDS.map((b) => ({ key: b.key, label: b.label, hint: b.range, dot: b.dot, rows: fits.filter((c) => bandOf(c.score) === b.key) as Picked[] })) : []), [scored, fits]);
  return <SelectBox<Picked> noun="companies" rows={shown} total={total} max={fits.length} all={fits} groups={groups} disabled={disabled} isPicked={(c) => picked.has(c.domain)} count={picked.size}
    onPick={(list, replace) => { if (replace) onClear(); onChange(list, true); }} onClear={onClear} />;
}

export function SelectionBar({ actor, picked, onClear, onFindPeople, onRemove, removing }: { actor: string; picked: Map<string, Picked>; onClear: () => void; onFindPeople: () => void; onRemove?: () => void; removing?: boolean }) {
  const list = Array.from(picked.values());
  return (
    <div role="toolbar" aria-label="Selected companies" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50">
      <span className="text-[13px] text-slate-700"><strong className="font-semibold text-slate-900 tabular-nums">{n(list.length)}</strong> selected</span>
      <button type="button" onClick={onClear} className="text-[12.5px] font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline">Clear</button>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {onRemove && <Btn onClick={onRemove} busy={removing} icon={<ListX size={15} />} className="h-9 px-3.5 text-[13px]">Remove from list</Btn>}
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

export type NoteText = { id: string; text: string; kind: "people" | "details" | "saved" | "removed" | "watch" };

export function StartedNote({ note, onOpenList, onClose }: { note: NoteText; onOpenList: (id: string) => void; onClose: () => void }) {
  const Icon = note.kind === "people" ? UserSearch : note.kind === "saved" || note.kind === "removed" || note.kind === "watch" ? CheckCircle2 : Gem;
  return (
    <div role="status" className="flex items-center gap-3 px-4 py-2.5 border-t border-slate-200 text-[13px] text-slate-700">
      <Icon size={15} className={cx("shrink-0", note.kind === "saved" ? "text-emerald-600" : "text-slate-400")} />
      <span>{note.text}</span>
      {note.kind === "saved" && <button type="button" onClick={() => onOpenList(note.id)} className="font-semibold text-slate-900 underline underline-offset-2">View list</button>}
      {note.kind === "watch" && note.id && <Link href={`/watchlists/${encodeURIComponent(note.id)}`} className="font-semibold text-slate-900 underline underline-offset-2">View watchlist</Link>}
      <button type="button" onClick={onClose} aria-label="Dismiss" className="ml-auto text-slate-400 hover:text-slate-800"><X size={15} /></button>
    </div>
  );
}
