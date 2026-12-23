"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { BookmarkPlus, Check, Eye } from "lucide-react";
import AddToWatchlistModal, { type WatchCompany, type WatchPerson } from "@/components/enterprise/sdr/watchlists/add-to-watchlist-modal";
import { Btn } from "@/components/enterprise/data-building/shared";

export type WatchRow = { projectId: string; domain: string; name?: string };

export function watchRefs(rows: WatchRow[]): string[] {
  return Array.from(new Set(rows.filter((r) => r.projectId && r.domain).map((r) => `${r.projectId}|${r.domain}`)));
}

export default function WatchlistButton({ actor, rows, onDone, size = "sm", variant = "outline", label = "Add to watchlist", className }: {
  actor: string; rows: WatchRow[]; onDone: (text: string) => void; size?: "sm" | "md"; variant?: "outline" | "primary" | "soft"; label?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const refs = watchRefs(rows);
  const what = rows.length === 1 ? rows[0].name || rows[0].domain : `${rows.length.toLocaleString()} accounts`;
  return (
    <>
      <Btn size={size} variant={variant} className={className} disabled={refs.length === 0} onClick={() => setOpen(true)} icon={<BookmarkPlus size={size === "sm" ? 14 : 15} />}>{label}</Btn>
      {open && (
        <AddToWatchlistModal actor={actor} refs={refs} label={what} onClose={() => setOpen(false)}
          onDone={(text) => { setOpen(false); onDone(text); }} />
      )}
    </>
  );
}

export type { WatchCompany, WatchPerson };

export function WatchAdd({ actor, companies, people, name, icon = false, onDone }: {
  actor: string; companies?: WatchCompany[]; people?: WatchPerson[]; name?: string; icon?: boolean; onDone?: (text: string, id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState("");
  const count = (people || companies || []).length;
  const label = name || (count === 1 ? (people?.[0].name || companies?.[0].name || "") : `${count.toLocaleString("en-US")} ${people ? "people" : "companies"}`);
  const text = count === 0 ? "Create watchlist" : done && name ? "In watchlist" : "Add to watchlist";
  const Mark = done && name ? Check : Eye;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title={done || (icon ? `Add ${label} to a watchlist` : undefined)} aria-label={icon ? `Add ${label} to a watchlist` : text}
        className={icon ? "grid place-items-center w-8 h-8 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900"
          : "shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 whitespace-nowrap hover:border-slate-300"}>
        <Mark size={15} />{!icon && <span data-label>{text}</span>}
      </button>
      {open && createPortal(
        <AddToWatchlistModal actor={actor} companies={companies} people={people} label={label} onClose={() => setOpen(false)}
          onDone={(t, id) => { setOpen(false); setDone(t); onDone?.(t, id); }} />, document.body)}
    </>
  );
}
