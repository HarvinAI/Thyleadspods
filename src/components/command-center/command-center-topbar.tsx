"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, Loader2, LogOut, RefreshCw, Search, Settings, X } from "lucide-react";
import NotificationBell from "@/components/notification-bell";
import { useAuth } from "@/lib/auth-context";
import { RANGE_PRESETS, rangeLabel, type DateRange, type RangePreset } from "@/lib/command-center";

/**
 * The bar the whole screen hangs from: find anything, then say over what window.
 *
 * Both controls are the page's, not a panel's — the range chosen here is the range every
 * number below is counted in, and the search reaches across all four collections a head
 * of sales actually looks things up in.
 */

type Hit = { id: string; group: string; title: string; sub: string; href: string };

function GlobalSearch() {
  const { user } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || !user?.email) { setHits([]); setBusy(false); return; }
    setBusy(true);
    // Typing is faster than the database; without this every keystroke queries four
    // collections and the answers arrive out of order.
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/command-center/search?actor=${encodeURIComponent(user.email)}&q=${encodeURIComponent(term)}`,
          { cache: "no-store" },
        );
        const data = await res.json();
        setHits(Array.isArray(data.hits) ? data.hits : []);
        setCursor(0);
      } catch {
        setHits([]);
      } finally {
        setBusy(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, user?.email]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDocClick); document.removeEventListener("keydown", onKey); };
  }, []);

  const grouped = useMemo(() => {
    const m = new Map<string, Hit[]>();
    for (const h of hits) m.set(h.group, [...(m.get(h.group) || []), h]);
    return Array.from(m.entries());
  }, [hits]);

  function go(hit: Hit | undefined) {
    if (!hit) return;
    setOpen(false);
    setQ("");
    router.push(hit.href);
  }

  return (
    <div ref={boxRef} className="relative flex-1 max-w-[720px]">
      <div className="relative">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") { setOpen(false); (e.target as HTMLInputElement).blur(); }
            if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            if (e.key === "Enter") go(hits[cursor]);
          }}
          placeholder="Search for accounts, SDRs, campaigns, meetings..."
          className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-700 placeholder:text-slate-400 shadow-sm focus:outline-none focus:border-[#C94C1E]/40 focus:ring-2 focus:ring-[#C94C1E]/10"
        />
        {q && (
          <button
            onClick={() => { setQ(""); setHits([]); inputRef.current?.focus(); }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-40 max-h-[70vh] overflow-y-auto">
          {busy && hits.length === 0 && (
            <div className="px-4 py-6 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 size={14} className="animate-spin" /> Searching…
            </div>
          )}
          {!busy && hits.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-slate-400">
              Nothing matches “{q.trim()}”.
            </div>
          )}
          {grouped.map(([group, list]) => (
            <div key={group} className="py-1.5">
              <p className="px-4 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{group}</p>
              {list.map((h) => {
                const idx = hits.indexOf(h);
                return (
                  <button
                    key={h.id}
                    onMouseEnter={() => setCursor(idx)}
                    onClick={() => go(h)}
                    className={`w-full text-left px-4 py-2 flex items-center gap-3 ${idx === cursor ? "bg-[#C94C1E]/5" : "hover:bg-slate-50"}`}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-800 truncate">{h.title}</span>
                      {h.sub && <span className="block text-xs text-slate-400 truncate">{h.sub}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function RangePicker({
  preset, range, onChange, compact = false,
}: {
  preset: RangePreset;
  range: DateRange;
  onChange: (next: { preset: RangePreset; range?: DateRange }) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The two date inputs are a draft, not the range: they are filled from the live range
  // each time the panel opens and only become the range when "Apply" is pressed.
  const [draft, setDraft] = useState<DateRange>(range);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const label = preset === "custom"
    ? rangeLabel(range.from, range.to)
    : RANGE_PRESETS.find((p) => p.key === preset)?.label || rangeLabel(range.from, range.to);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => { if (!open) setDraft(range); setOpen((o) => !o); }}
        className={`flex items-center gap-2 bg-white border border-slate-200 rounded-xl shadow-sm hover:border-slate-300 transition-colors ${compact ? "px-2.5 py-1.5" : "px-3.5 py-2.5"}`}
      >
        <CalendarDays size={compact ? 13 : 16} className="text-[#C94C1E]" />
        <span className={`font-medium text-slate-700 ${compact ? "text-xs" : "text-sm"}`}>
          {compact ? label : rangeLabel(range.from, range.to)}
        </span>
        <ChevronDown size={compact ? 12 : 14} className="text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-xl z-40 p-1.5">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => { onChange({ preset: p.key }); setOpen(false); }}
              className={`w-full text-left px-3 py-2 text-sm rounded-lg transition-colors ${preset === p.key ? "bg-[#C94C1E]/8 text-[#C94C1E] font-semibold" : "text-slate-600 hover:bg-slate-50"}`}
            >
              {p.label}
            </button>
          ))}
          <div className="mt-1.5 pt-2.5 border-t border-slate-100 px-2 pb-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Custom range</p>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={draft.from}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#C94C1E]/40"
              />
              <span className="text-slate-300 text-xs">–</span>
              <input
                type="date"
                value={draft.to}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#C94C1E]/40"
              />
            </div>
            <button
              onClick={() => { if (draft.from && draft.to) { onChange({ preset: "custom", range: draft }); setOpen(false); } }}
              className="mt-2 w-full px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors"
            >
              Apply range
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The stand-in portrait, for accounts with no photo of their own. */
const FALLBACK_AVATAR = "/avatar-demo.svg";

const ROLE_LABEL: Record<string, string> = {
  ent_admin: "Head of Sales",
  sdr: "SDR",
  ae: "Account Executive",
};

/**
 * The person, and the one thing they need from their own face: a way out.
 *
 * A photo rather than initials — a monogram in the corner of a working console reads as a
 * placeholder somebody forgot to finish. When the account has no picture, the drawn
 * stand-in is used rather than a stock photograph of someone who does not exist.
 */
function ProfileMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("mousedown", onDocClick); document.removeEventListener("keydown", onEsc); };
  }, []);

  const photo = user?.avatarUrl || FALLBACK_AVATAR;
  const standing = ROLE_LABEL[String(user?.entRole || "")] || "Admin";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 hover:bg-slate-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/30"
        title={user?.name || "Account"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo}
          alt={user?.name || "Profile"}
          width={36}
          height={36}
          referrerPolicy="no-referrer"
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_AVATAR; }}
          className="w-9 h-9 rounded-full object-cover ring-2 ring-white shadow-sm bg-slate-100"
        />
        <ChevronDown size={14} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
          <div className="flex items-center gap-3 px-3.5 py-3 border-b border-slate-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo}
              alt=""
              width={40}
              height={40}
              referrerPolicy="no-referrer"
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_AVATAR; }}
              className="w-10 h-10 rounded-full object-cover bg-slate-100"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{user?.name || "Account"}</p>
              <p className="text-xs text-slate-400 truncate">{user?.email}</p>
            </div>
          </div>
          <div className="px-3.5 py-2 border-b border-slate-100">
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded bg-[#C94C1E]/8 text-[#C94C1E]">
              {standing}
            </span>
            {user?.company?.name && <span className="ml-2 text-xs text-slate-400">{user.company.name}</span>}
          </div>
          <div className="p-1.5">
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-2.5 py-2 text-sm text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <Settings size={15} className="text-slate-400" /> Settings
            </Link>
            <button
              type="button"
              onClick={() => { setOpen(false); logout(); }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CommandCenterTopBar({
  preset, range, onRangeChange, onRefresh, refreshing,
}: {
  preset: RangePreset;
  range: DateRange;
  onRangeChange: (next: { preset: RangePreset; range?: DateRange }) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <div className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/70 px-6 py-3">
      <div className="flex items-center gap-4">
        <GlobalSearch />
        <div className="ml-auto flex items-center gap-2.5">
          <RangePicker preset={preset} range={range} onChange={onRangeChange} />
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title="Recalculate every number on this page"
            className="grid place-items-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-[#C94C1E] hover:border-slate-300 disabled:opacity-60 transition-colors"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
          </button>
          <NotificationBell />
          <span className="w-px h-7 bg-slate-200" />
          <ProfileMenu />
        </div>
      </div>
    </div>
  );
}
