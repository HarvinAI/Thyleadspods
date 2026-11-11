"use client";

import { useState } from "react";
import { BookmarkPlus } from "lucide-react";
import AddToWatchlistModal from "@/components/enterprise/sdr/watchlists/add-to-watchlist-modal";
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
