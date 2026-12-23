"use client";

import { notifyTask } from "@/lib/enterprise/task-alerts";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronRight, Coins, Gem, Globe, Minus, Plus, Radar, Search, X, Zap } from "lucide-react";
import { INLINE_MENU, placeMenu, useFloating, useInlineMenu } from "@/components/enterprise/data-building/dropdown";
import { cx } from "@/components/enterprise/head/kit";
import type { Confidence, FitStatus, TalPriority } from "@/lib/enterprise/data-building-rules";
import { ENRICH_MENU } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES } from "@/lib/enterprise/pricing";
import { withBase } from "@/lib/base-path";
import { TableLoadingOverlay } from "@/components/enterprise/table-loading";
import { refreshCredits, useCredits } from "@/components/enterprise/reveal-contact";

export type Project = { id: string; clientName: string };
export type ProfileOption = { id: string; name: string; status: string };
export type Base = { head: boolean; projects: Project[]; profileOptions: ProfileOption[] };

export type Summary = {
  profiles: number; activeProfiles: number; accounts: number; discovered30: number; scored: number;
  relevant: number; fitRate: number; tal: number; talCompany: number; limit: number;
};

export type AccountRow = {
  projectId: string; domain: string; name: string; owner: string; assignedTo?: string; industry: string; location: string; country: string;
  employees: string; revenue: string; tech: string[]; leads: number; stage: string;
  score: number | null; confidence: Confidence | null; status: FitStatus | null; missing: string[]; reason?: string;
  state: "candidate" | "active" | "rejected" | "archived" | null; priority: TalPriority | null;
  profileId: string; profileName: string; updatedAt: string | null; addedToTalAt: string | null;
};

export const ORANGE = "#8B2E3A";

type DbParams = Record<string, string | number | undefined>;
type DbResult = { ok: boolean; data: unknown; error: string };

const DB_CACHE = new Map<string, { at: number; data: unknown }>();
const DB_INFLIGHT = new Map<string, Promise<DbResult>>();
const DB_CACHE_MAX = 80;
const PREFETCH_FRESH_MS = 30_000;

export function dbQuery(actor: string, params: DbParams): string {
  const sp = new URLSearchParams({ actor });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") sp.set(k, String(v));
  return sp.toString();
}

const DB_STORE_KEY = "db-cache-v1";
const DB_STORE_MAX = 12;
const DB_STORE_ENTRY_MAX = 400_000;

function restoreDbCache() {
  if (typeof window === "undefined" || DB_CACHE.size) return;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(DB_STORE_KEY) || "[]") as Array<[string, { at: number; data: unknown }]>;
    for (const [q, v] of saved) if (!DB_CACHE.has(q)) DB_CACHE.set(q, { at: 0, data: v.data });
  } catch {}
}

let persistTimer = 0;
function persistDbCache() {
  if (typeof window === "undefined" || persistTimer) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = 0;
    const out: Array<[string, { at: number; data: unknown }]> = [];
    let size = 0;
    for (const [q, v] of Array.from(DB_CACHE.entries()).reverse()) {
      if (out.length >= DB_STORE_MAX) break;
      const json = JSON.stringify(v.data);
      if (json.length > DB_STORE_ENTRY_MAX || size + json.length > 3_000_000) continue;
      size += json.length;
      out.push([q, { at: v.at, data: v.data }]);
    }
    try { window.sessionStorage.setItem(DB_STORE_KEY, JSON.stringify(out.reverse())); } catch {}
  }, 1500);
}

function remember(query: string, data: unknown) {
  DB_CACHE.delete(query);
  DB_CACHE.set(query, { at: Date.now(), data });
  if (DB_CACHE.size > DB_CACHE_MAX) { const first = DB_CACHE.keys().next().value; if (first) DB_CACHE.delete(first); }
  persistDbCache();
}

const DB_LISTENERS = new Map<string, Set<(data: unknown) => void>>();
const DB_REFRESHING = new Set<string>();

function refreshStale(query: string, attempt = 0) {
  if (attempt === 0 && DB_REFRESHING.has(query)) return;
  DB_REFRESHING.add(query);
  window.setTimeout(() => {
    fetch(`/api/data-building?${query}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (r.ok && j) {
          remember(query, j);
          DB_LISTENERS.get(query)?.forEach((fn) => fn(j));
        }
        if (r.ok && r.headers.get("X-Stale") === "1" && attempt < 1) refreshStale(query, attempt + 1);
        else DB_REFRESHING.delete(query);
      })
      .catch(() => { DB_REFRESHING.delete(query); });
  }, attempt === 0 ? 2500 : 6000);
}

function loadDb(query: string, fresh: boolean): Promise<DbResult> {
  const id = `${query}#${fresh ? 1 : 0}`;
  const running = DB_INFLIGHT.get(id);
  if (running) return running;
  const url = new URLSearchParams(query);
  if (fresh) url.set("fresh", "1");
  const p = fetch(`/api/data-building?${url.toString()}`, { cache: "no-store" })
    .then(async (r) => {
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) return { ok: false, data: null, error: String(j?.error || "Couldn't load data. Try again.") };
      remember(query, j);
      if (r.headers.get("X-Stale") === "1") refreshStale(query);
      return { ok: true, data: j, error: "" };
    })
    .catch(() => ({ ok: false, data: null, error: "Couldn't load data. Try again." }))
    .finally(() => { DB_INFLIGHT.delete(id); });
  DB_INFLIGHT.set(id, p);
  return p;
}

export function prefetchDb(actor: string, params: DbParams): Promise<unknown> {
  if (!actor) return Promise.resolve();
  restoreDbCache();
  const query = dbQuery(actor, params);
  const hit = DB_CACHE.get(query);
  if (hit && Date.now() - hit.at < PREFETCH_FRESH_MS) return Promise.resolve();
  return loadDb(query, false);
}

export function useDb<T>(actor: string, params: DbParams, version: number) {
  const query = dbQuery(actor, params);
  const key = `${query}#${version}`;
  const [state, setState] = useState<{ query: string; data: T | null; error: string; loadedKey: string }>(() => ({
    query, data: (DB_CACHE.get(query)?.data as T | undefined) ?? null, error: "", loadedKey: "",
  }));
  const fresh = useRef(false);
  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    const wantFresh = fresh.current;
    fresh.current = false;
    restoreDbCache();
    const hit = DB_CACHE.get(query);
    if (hit) void Promise.resolve().then(() => { if (!cancelled) setState((s) => (s.query === query && s.data != null ? s : { ...s, query, data: hit.data as T })); });
    loadDb(query, wantFresh).then((r) => {
      if (cancelled) return;
      setState((s) => (r.ok ? { query, data: r.data as T, error: "", loadedKey: key } : { ...s, error: r.error, loadedKey: key }));
    });
    return () => { cancelled = true; };
  }, [actor, key, query]);
  useEffect(() => {
    const fn = (data: unknown) => setState((s) => (s.query === query ? { ...s, data: data as T } : s));
    let set = DB_LISTENERS.get(query);
    if (!set) { set = new Set(); DB_LISTENERS.set(query, set); }
    set.add(fn);
    return () => { set.delete(fn); if (set.size === 0) DB_LISTENERS.delete(query); };
  }, [query]);
  const markFresh = useCallback(() => { fresh.current = true; }, []);
  const cached = state.query === query ? null : (DB_CACHE.get(query)?.data as T | undefined) ?? null;
  const pending = state.loadedKey !== key;
  const current = (state.query === query && state.data != null) || cached != null;
  return { data: cached ?? state.data, error: state.error, loading: pending && !current, refreshing: pending, markFresh };
}

export function SortLabel({ label, sortKey, sort, onSort, numeric }: { label: ReactNode; sortKey: string; sort: string; onSort: (next: string) => void; numeric?: boolean }) {
  const active = sort.replace(/^-/, "") === sortKey;
  const desc = sort.startsWith("-");
  const Icon = !active ? ArrowUpDown : desc ? ArrowDown : ArrowUp;
  const next = active ? (desc ? sortKey : `-${sortKey}`) : numeric ? `-${sortKey}` : sortKey;
  return (
    <button type="button" onClick={() => onSort(next)} aria-label={`Sort by ${typeof label === "string" ? label : sortKey}`}
      className={cx("group/sort inline-flex items-center gap-1.5 hover:text-slate-800", active && "text-slate-800")}>
      {label}<Icon size={13} className={active ? "text-[var(--select)]" : "text-slate-300 group-hover/sort:text-slate-500"} />
    </button>
  );
}

export async function dbPost(actor: string, body: Record<string, unknown>): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  const r = await fetch("/api/data-building", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }),
  }).catch(() => null);
  const json = r ? ((await r.json().catch(() => ({}))) as Record<string, unknown>) : { error: "Network error. Try again." };
  return { ok: !!r?.ok, json };
}

export function scoreCls(n: number | null): string {
  if (n == null) return "bg-slate-100 text-slate-500";
  if (n >= 80) return "bg-emerald-50 text-emerald-700";
  if (n >= 60) return "bg-amber-50 text-amber-700";
  return "bg-rose-50 text-rose-600";
}

export function ScorePill({ n, size = 40, reason }: { n: number | null; size?: number; reason?: string }) {
  const [tip, setTip] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const has = n != null && n > 0;
  if (!has) return <span className="inline-flex items-center h-7 px-2 rounded-lg bg-slate-100 text-[12px] font-semibold text-slate-500 whitespace-nowrap">Not scored</span>;
  const v = Math.max(0, Math.min(100, Math.round(n as number)));
  const stroke = 3;
  const r = (size - stroke) / 2 - 0.5;
  const c = 2 * Math.PI * r;
  const tone = v >= 80 ? { ring: "#16A34A", text: "text-emerald-700" } : v >= 60 ? { ring: "#D97706", text: "text-amber-700" } : { ring: "#DC2626", text: "text-rose-700" };
  return (
    <span className="relative inline-grid place-items-center shrink-0" style={{ width: size, height: size }} aria-label={`Fit ${v}`} tabIndex={reason !== undefined ? 0 : undefined}
      onMouseEnter={(e) => { if (reason === undefined) return; const r = e.currentTarget.getBoundingClientRect(); setTip({ x: r.left + r.width / 2, y: r.top, below: r.top < 170 }); }}
      onMouseLeave={() => setTip(null)}
      onFocus={(e) => { if (reason === undefined) return; const r = e.currentTarget.getBoundingClientRect(); setTip({ x: r.left + r.width / 2, y: r.top, below: r.top < 170 }); }}
      onBlur={() => setTip(null)}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill={tone.ring} fillOpacity={0.12} stroke={tone.ring} strokeOpacity={0.22} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.ring} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} />
      </svg>
      <span className={cx("absolute inset-0 grid place-items-center tabular-nums font-bold tracking-tight", tone.text)} style={{ fontSize: v === 100 ? size * 0.3 : size * 0.34 }}>{v}</span>
      {tip && typeof document !== "undefined" && createPortal(
        <span role="tooltip" className="fixed z-[100] w-max max-w-[320px] rounded-lg bg-slate-900 px-3 py-2 text-left text-[12.5px] leading-snug text-white shadow-xl pointer-events-none"
          style={{ left: Math.min(Math.max(12, tip.x - 160), window.innerWidth - 332), top: tip.below ? tip.y + size + 8 : undefined, bottom: tip.below ? undefined : window.innerHeight - tip.y + 8 }}>
          <span className="block font-semibold mb-0.5">Fit {v}/100</span>
          <span className="block text-slate-200">{reason?.trim() || "No explanation recorded"}</span>
        </span>,
        document.body,
      )}
    </span>
  );
}

const CONF: Record<Confidence, string> = { High: "bg-emerald-50 text-emerald-700", Medium: "bg-amber-50 text-amber-700", Low: "bg-rose-50 text-rose-600" };
export function ConfidencePill({ c }: { c: Confidence | null }) {
  if (!c) return <span className="text-[12.5px] text-slate-400">Not available</span>;
  return <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold", CONF[c])}>{c}</span>;
}

const STATUS: Record<FitStatus, { label: string; cls: string }> = {
  relevant: { label: "Relevant", cls: "bg-emerald-50 text-emerald-700" },
  review: { label: "Needs review", cls: "bg-amber-50 text-amber-700" },
  not_relevant: { label: "Not relevant", cls: "bg-rose-50 text-rose-600" },
};
export function StatusPill({ s }: { s: FitStatus | null }) {
  if (!s) return <span className="text-[12.5px] text-slate-400">Not available</span>;
  return <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap", STATUS[s].cls)}>{STATUS[s].label}</span>;
}

const PRIO: Record<TalPriority, { label: string; cls: string }> = {
  high: { label: "High", cls: "bg-emerald-50 text-emerald-700" },
  medium: { label: "Medium", cls: "bg-amber-50 text-amber-700" },
  low: { label: "Low", cls: "bg-rose-50 text-rose-600" },
};
export function PriorityPill({ p }: { p: TalPriority | null }) {
  if (!p) return <span className="text-[12.5px] text-slate-400">Not available</span>;
  return <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold", PRIO[p].cls)}>{PRIO[p].label}</span>;
}

export function MissingChips({ items }: { items: string[] }) {
  if (items.length === 0) return <span className="text-[12.5px] text-slate-400">Not available</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {items.slice(0, 2).map((m) => <span key={m} className="inline-flex items-center h-6 px-2 rounded-md bg-amber-50 text-amber-700 text-[11.5px] font-semibold whitespace-nowrap">{m}</span>)}
      {items.length > 2 && <span className="inline-flex items-center h-6 px-1.5 rounded-md bg-slate-100 text-slate-500 text-[11.5px] font-semibold">+{items.length - 2}</span>}
    </span>
  );
}

export function Checkbox({ checked, onChange, label, indeterminate }: { checked: boolean; onChange: () => void; label: string; indeterminate?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={indeterminate ? "mixed" : checked} aria-label={label} onClick={(e) => { e.stopPropagation(); onChange(); }}
      className={cx("w-[18px] h-[18px] rounded-[5px] border grid place-items-center transition-colors shrink-0",
        checked || indeterminate ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "bg-white border-slate-300 hover:border-slate-400")}>
      {checked ? <Check size={12} strokeWidth={3} /> : indeterminate ? <span className="w-2 h-0.5 bg-white rounded" /> : null}
    </button>
  );
}

export function TagInput({ value, onChange, options = [], placeholder = "Add", invalid, addLabel, counts, resolve, excluded, onModes, canExclude }: {
  value: string[]; onChange: (v: string[]) => void; options?: string[]; placeholder?: string; invalid?: boolean; addLabel?: string; counts?: Record<string, number>;
  resolve?: (text: string) => string;
  excluded?: string[]; onModes?: (included: string[], excluded: string[]) => void; canExclude?: (item: string) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pressing = useRef(false);
  const inline = useInlineMenu(open, menu);
  const floating = useFloating(open && !inline, wrap, onModes ? 360 : 260, 380);
  const style = inline ? INLINE_MENU : floating;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (wrap.current?.contains(t) || menu.current?.contains(t)) return; setOpen(false); setQ(""); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const modal = !!onModes;
  const exc = modal ? excluded || [] : [];
  const all = [...value, ...exc];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const has = (o: string) => all.some((v) => same(v, o));
  const isExc = (o: string) => exc.some((v) => same(v, o));
  const setAll = (inc: string[], ex: string[]) => (onModes ? onModes(inc, ex) : onChange(inc));
  const without = (l: string[], t: string) => l.filter((v) => !same(v, t));
  const setMode = (o: string, mode: "include" | "exclude") => {
    const t = (resolve ? resolve(o) : o).trim();
    if (!t) return;
    const inc = without(value, t), ex = without(exc, t);
    const already = mode === "include" ? value.some((v) => same(v, t)) : isExc(t);
    if (already) setAll(inc, ex);
    else if (mode === "include") setAll([...inc, t], ex);
    else setAll(inc, [...ex, t]);
    setQ("");
    input.current?.focus();
  };
  const toggle = (o: string) => {
    const t = (resolve ? resolve(o) : o).trim();
    if (!t) return;
    if (has(t)) setAll(without(value, t), without(exc, t)); else setAll([...value, t], exc);
    setQ("");
    input.current?.focus();
  };
  const remove = (v: string) => setAll(without(value, v), without(exc, v));
  const needle = q.trim().toLowerCase();
  const alt = needle && resolve ? resolve(q).trim().toLowerCase() : "";
  const matches = options.filter((o) => !needle || o.toLowerCase().includes(needle) || (alt && o.toLowerCase() === alt));
  const list = matches.slice(0, 400);
  const selectable = matches.filter((o) => o.trim().toLowerCase() !== "any" && !has(o));
  const selectAll = () => { setAll([...value.filter((v) => v.trim().toLowerCase() !== "any"), ...selectable], exc.filter((v) => !selectable.some((o) => same(o, v)))); setQ(""); input.current?.focus(); };
  const shown = value.length > 4 ? value.slice(0, 3) : value;
  const shownExc = exc.length > 3 ? exc.slice(0, 2) : exc;
  const canAdd = !!needle && !options.some((o) => o.toLowerCase() === needle || (alt && o.toLowerCase() === alt)) && !has(q);
  const rows = (canAdd ? 1 : 0) + list.length;
  useEffect(() => { if (open) menu.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active, open]);
  const close = () => { setOpen(false); setQ(""); input.current?.blur(); };
  const pickActive = () => { if (canAdd && active === 0) toggle(q); else { const o = list[active - (canAdd ? 1 : 0)]; if (o) toggle(o); } };
  return (
    <div ref={wrap} className="relative">
      <div onMouseDown={() => { pressing.current = true; }} onClick={() => { pressing.current = false; setOpen(true); input.current?.focus(); }}
        className={cx("min-h-[40px] w-full flex flex-wrap items-center gap-1.5 pl-2 pr-9 py-1.5 rounded-lg border bg-white cursor-text transition-colors",
          open ? "border-[var(--focus)] ring-2 ring-[var(--focus-ring)]" : invalid ? "border-rose-300" : "border-slate-200 hover:border-slate-300")}>
        {shown.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-[#8B2E3A]/10 text-[#70232E] text-[12.5px] font-medium">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={(e) => { e.stopPropagation(); remove(v); }} className="p-0.5 rounded text-[#8B2E3A]/70 hover:text-[#70232E] hover:bg-[#8B2E3A]/15"><X size={12} /></button>
          </span>
        ))}
        {shown.length < value.length && (
          <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); input.current?.focus(); }} title={value.slice(shown.length, shown.length + 40).join(", ")}
            className="inline-flex items-center h-6 px-2 rounded-md border border-slate-200 bg-slate-50 text-slate-700 text-[12.5px] font-medium hover:bg-slate-100">+{(value.length - shown.length).toLocaleString()} more</button>
        )}
        {shownExc.map((v) => (
          <span key={`x-${v}`} title={`Excluded: ${v}`} className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-slate-100 border border-dashed border-slate-300 text-slate-600 text-[12.5px] font-medium">
            {v}<span className="ml-0.5 text-[11px] font-semibold text-slate-500">Excluded</span>
            <button type="button" aria-label={`Remove ${v}`} onClick={(e) => { e.stopPropagation(); remove(v); }} className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200"><X size={12} /></button>
          </span>
        ))}
        {shownExc.length < exc.length && (
          <span className="inline-flex items-center h-6 px-2 rounded-md border border-dashed border-slate-300 text-slate-600 text-[12.5px] font-medium" title={exc.slice(shownExc.length, shownExc.length + 40).join(", ")}>+{(exc.length - shownExc.length).toLocaleString()} excluded</span>
        )}
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }} onFocus={() => { if (!pressing.current) setOpen(true); }} onBlur={() => { pressing.current = false; }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(rows - 1, i + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); if (open && rows) pickActive(); else if (q.trim()) toggle(q); }
            else if (e.key === "," && q.trim()) { e.preventDefault(); toggle(q); }
            else if (e.key === "Backspace" && !q && all.length) remove(exc.length ? exc[exc.length - 1] : value[value.length - 1]);
            else if (e.key === "Escape") { setOpen(false); setQ(""); }
          }}
          placeholder={all.length ? "" : placeholder} aria-label={placeholder}
          style={{ minWidth: q ? `min(100%, ${Math.ceil(q.length * 1.15) + 2}ch)` : all.length ? 12 : 60 }}
          className="flex-1 h-6 px-1 text-[13px] bg-transparent focus:outline-none placeholder:text-slate-400" />
        <button type="button" aria-label={open ? "Close list" : "Open list"} aria-expanded={open} tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => { e.stopPropagation(); if (open) close(); else { setOpen(true); input.current?.focus(); } }}
          className={cx("absolute right-1.5 top-1/2 -translate-y-1/2 grid h-7 w-7 place-items-center rounded-md transition-colors", open ? "bg-slate-100 text-slate-700" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700")}>
          <ChevronDown size={15} className={cx("transition-transform duration-200", open && "rotate-180")} />
        </button>
      </div>
      {open && typeof document !== "undefined" && placeMenu(inline,
        <div ref={menu} style={style} onMouseDown={(e) => e.preventDefault()}
          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.18)] animate-[ddIn_120ms_ease-out]">
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 h-10 text-[12px]">
            <Search size={13} className="shrink-0 text-slate-400" />
            <span className="min-w-0 flex-1 truncate text-slate-500">{needle ? <>{list.length.toLocaleString()} match{list.length === 1 ? "" : "es"} for <span className="font-medium text-slate-800">“{q.trim()}”</span></> : <>Type to search <span className="text-slate-400">· {options.length.toLocaleString()} options</span></>}</span>
            {options.length > 1 && selectable.length > 0 && (needle || selectable.length <= 1000) && (
              <button type="button" onClick={selectAll} className="shrink-0 h-6 px-2 rounded-md font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors">{needle ? `Select ${selectable.length.toLocaleString()}` : "Select all"}</button>
            )}
          </div>
          <div role="listbox" aria-multiselectable className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
            {canAdd && (
              <button type="button" data-i={0} onMouseEnter={() => setActive(0)} onClick={() => toggle(q)}
                className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#8B2E3A]", active === 0 && "bg-slate-100")}>
                <Plus size={14} />{addLabel || "Add"} “{q.trim()}”
              </button>
            )}
            {list.length === 0 && !canAdd && <p className="px-3 py-6 text-center text-[12.5px] text-slate-400">No matches</p>}
            {list.map((o, j) => {
              const i = j + (canAdd ? 1 : 0);
              const on = has(o);
              const at = needle ? o.toLowerCase().indexOf(needle) : -1;
              const label = at >= 0 ? <>{o.slice(0, at)}<mark className="bg-transparent text-[#8B2E3A] font-semibold">{o.slice(at, at + needle.length)}</mark>{o.slice(at + needle.length)}</> : o;
              if (modal) {
                const ex = isExc(o), inc = on && !ex, excludable = !canExclude || canExclude(o);
                const pick = (mode: "include" | "exclude", checked: boolean) => (
                  <button type="button" tabIndex={-1} aria-pressed={checked} aria-label={`${mode === "include" ? "Include" : "Exclude"} ${o}`}
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); setMode(o, mode); }}
                    className={cx("inline-flex items-center gap-1 h-6 rounded-[5px] text-[11.5px] font-medium transition-colors", inline ? "px-1" : "px-2",
                      checked ? (mode === "include" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-rose-600 text-[#fff]") : "text-slate-500 hover:bg-slate-100 hover:text-slate-900")}>
                    {!inline && (mode === "include" ? <Check size={11} strokeWidth={2.75} /> : <Minus size={11} strokeWidth={2.75} />)}
                    {mode === "include" ? "Include" : "Exclude"}
                  </button>
                );
                const reveal = i === active;
                return (
                  <div key={o} role="option" aria-selected={on} data-i={i} onMouseEnter={() => setActive(i)} onClick={() => toggle(o)}
                    className={cx("flex w-full items-center rounded-lg h-9 text-left text-[13px] cursor-pointer transition-colors", inline ? "gap-1.5 pl-2 pr-1" : "gap-2.5 px-2.5", i === active ? "bg-slate-50 text-slate-900" : "text-slate-700")}>
                    {!inline && <span aria-hidden className={cx("grid h-4 w-4 shrink-0 place-items-center rounded border transition-colors",
                      inc ? "border-[var(--select-border)] bg-[var(--select-fill)] text-[var(--select-ink)]" : ex ? "border-rose-600 bg-rose-600 text-[#fff]" : "border-slate-300")}>
                      {inc ? <Check size={11} strokeWidth={3} /> : ex ? <Minus size={11} strokeWidth={3} /> : null}
                    </span>}
                    <span className={cx("min-w-0 flex-1 truncate", inc && "font-medium text-slate-900", ex && "text-slate-500 line-through decoration-slate-400")} title={o}>{label}</span>
                    {counts?.[o] != null && <span className="shrink-0 text-[12px] tabular-nums text-slate-400">{counts[o].toLocaleString()}</span>}
                    <span role="group" aria-label={`Include or exclude ${o}`}
                      className={cx("flex shrink-0 items-center gap-0.5 rounded-md border p-0.5 transition-colors", reveal ? "border-slate-300 bg-white" : "border-slate-200 bg-white")}>
                      {pick("include", inc)}
                      {excludable && <><span aria-hidden className={cx("h-4 w-px bg-slate-300", !inline && "mx-0.5")} />{pick("exclude", ex)}</>}
                    </span>
                  </div>
                );
              }
              return (
                <button key={o} type="button" role="option" aria-selected={on} data-i={i} onMouseEnter={() => setActive(i)} onClick={() => toggle(o)}
                  className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 h-9 text-left text-[13px] transition-colors", i === active ? "bg-slate-50 text-slate-900" : "text-slate-700")}>
                  <span className={cx("grid h-4 w-4 shrink-0 place-items-center rounded border transition-colors", on ? "border-[var(--select-border)] bg-[var(--select-fill)] text-[var(--select-ink)]" : "border-slate-300 bg-white")}>{on && <Check size={11} strokeWidth={3} />}</span>
                  <span className={cx("min-w-0 flex-1 truncate", on && "font-medium text-slate-900")} title={o}>{label}</span>
                  {counts?.[o] != null && <span className="shrink-0 text-[12px] tabular-nums text-slate-400">{counts[o].toLocaleString()}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-slate-100 px-3 h-11">
            <span className="min-w-0 flex-1 truncate text-[12px] text-slate-500">
              {all.length === 0 ? "Nothing selected" : modal ? `${value.length.toLocaleString()} included${exc.length ? ` · ${exc.length.toLocaleString()} excluded` : ""}` : `${value.length.toLocaleString()} selected`}
            </span>
            {all.length > 0 && <button type="button" onClick={() => setAll([], [])} className="shrink-0 h-7 px-2.5 rounded-md text-[12px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors">Clear</button>}
            <button type="button" onClick={close} className="shrink-0 h-7 px-3 rounded-md bg-slate-900 text-white text-[12px] font-semibold hover:bg-slate-800 transition-colors">Done</button>
          </div>
        </div>,
      )}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <span className="mx-auto w-14 h-14 rounded-2xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center">{icon}</span>
      <p className="mt-4 text-[16px] font-bold text-slate-900">{title}</p>
      <p className="mt-1.5 text-[13.5px] text-slate-500 max-w-md mx-auto">{body}</p>
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  );
}

export function Btn({ children, onClick, variant = "outline", icon, disabled, busy, className, title, size = "md" }: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "outline" | "danger" | "soft"; icon?: ReactNode; disabled?: boolean; busy?: boolean; className?: string; title?: string; size?: "md" | "sm";
}) {
  const cls = variant === "primary" ? "bg-[#8B2E3A] text-white border-[#8B2E3A] hover:bg-[#70232E] shadow-sm"
    : variant === "danger" ? "bg-white text-rose-600 border-rose-200 hover:bg-rose-50"
      : variant === "soft" ? "bg-[#FAEFF1] text-[#8B2E3A] border-[#EED5D9] hover:bg-[#F6E4E7]"
        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300";
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} title={title}
      className={cx("inline-flex items-center justify-center border font-semibold transition-colors disabled:opacity-50 whitespace-nowrap", size === "sm" ? "gap-1.5 h-8 px-2.5 rounded-md text-[12.5px]" : "gap-2 h-10 px-4 rounded-xl text-[13.5px]", cls, className)}>
      {busy ? <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" /> : icon}{children}
    </button>
  );
}

export function UsageBar({ used, limit, compact }: { used: number; limit: number; compact?: boolean }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = pct >= 95 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className={cx("min-w-0", compact ? "w-[220px]" : "w-[300px]")}>
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="font-semibold text-slate-600">Target List usage</span>
        <span className="text-slate-500 tabular-nums"><b className="text-slate-800">{used.toLocaleString()}</b> / {limit.toLocaleString()}</span>
      </div>
      <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className={cx("h-full rounded-full", tone)} style={{ width: `${Math.max(pct, used ? 2 : 0)}%` }} /></div>
    </div>
  );
}

export function TableShell({ children, loading, fill, maxH = "max-h-[calc(100vh-230px)]" }: { children: ReactNode; loading?: boolean; fill?: boolean; maxH?: string }) {
  return (
    <div className={cx("relative", fill && "flex-1 min-h-0", loading && "min-h-[460px]")}>
      <div className={cx("overflow-auto", fill ? "h-full overscroll-contain" : maxH)}>{children}</div>
      <TableLoadingOverlay show={!!loading} />
    </div>
  );
}

export const thCls = "sticky top-0 z-10 px-4 h-10 text-left text-[12.5px] font-medium text-slate-500 whitespace-nowrap bg-white shadow-[inset_0_-1px_0_var(--color-slate-200)]";

const stickyBase = "sticky top-0 z-20 h-10 text-left text-[12.5px] font-medium text-slate-500 whitespace-nowrap bg-white";
export function stickyTh(col: 0 | 1, extra?: string) {
  return cx(stickyBase, col === 0 ? "left-0 w-11 min-w-[44px] max-w-[44px] pl-4 pr-1 shadow-[inset_0_-1px_0_var(--color-slate-200)]" : "left-11 px-4 shadow-[inset_-1px_0_0_var(--color-slate-100),inset_0_-1px_0_var(--color-slate-200)]", extra);
}
export function stickyTd(col: 0 | 1, selected?: boolean, extra?: string) {
  return cx("sticky z-[5] py-2.5 text-[13px] text-slate-700 border-b border-slate-100 align-middle",
    col === 0 ? "left-0 w-11 min-w-[44px] max-w-[44px] pl-4 pr-1" : "left-11 px-4 shadow-[inset_-1px_0_0_var(--color-slate-100)]",
    selected ? "bg-[#FCF6F7]" : "bg-white group-hover:bg-slate-50", extra);
}

export function useColumnWidths(tableKey: string) {
  const storeKey = `harvin:colw:${tableKey}`;
  const [widths, setWidths] = useState<Record<string, number>>({});
  useEffect(() => {
    const t = window.setTimeout(() => {
      try { const raw = window.localStorage.getItem(storeKey); if (raw) setWidths(JSON.parse(raw) as Record<string, number>); } catch {}
    }, 0);
    return () => window.clearTimeout(t);
  }, [storeKey]);
  const setWidth = useCallback((col: string, w: number | null) => {
    setWidths((prev) => {
      const next = { ...prev };
      if (w == null) delete next[col]; else next[col] = Math.round(w);
      try { window.localStorage.setItem(storeKey, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [storeKey]);
  const colStyle = useCallback((col: string): CSSProperties | undefined => (widths[col] ? { width: widths[col], minWidth: widths[col], maxWidth: widths[col] } : undefined), [widths]);
  const handle = useCallback((col: string) => ({ onResize: (w: number) => setWidth(col, w), onReset: () => setWidth(col, null) }), [setWidth]);
  return { widths, setWidth, colStyle, handle };
}

export function ColResizer({ onResize, onReset }: { onResize: (w: number) => void; onReset: () => void }) {
  const [drag, setDrag] = useState(false);
  const start = (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const th = e.currentTarget.parentElement;
    if (!th) return;
    const startX = e.clientX;
    const startW = th.getBoundingClientRect().width;
    setDrag(true);
    const move = (ev: PointerEvent) => onResize(Math.max(80, Math.min(600, startW + ev.clientX - startX)));
    const up = () => { setDrag(false); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <span role="separator" aria-orientation="vertical" aria-label="Resize column" title="Drag to resize, double-click to reset"
      onPointerDown={start} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); onReset(); }}
      className="group/rs absolute -right-1.5 top-0 h-full w-3 cursor-col-resize select-none touch-none z-30 flex items-center justify-center">
      <span className={cx("block rounded-full transition-all", drag ? "w-[3px] h-full bg-[#8B2E3A]" : "w-px h-[60%] bg-slate-300 group-hover/rs:w-[3px] group-hover/rs:h-full group-hover/rs:bg-[#8B2E3A]")} />
    </span>
  );
}

const hrefOf = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);


const iconBtn = "inline-grid place-items-center w-5 h-5 rounded-[5px] border border-slate-200 bg-white text-slate-500 hover:text-[#0A66C2] hover:border-slate-300 shrink-0 transition-colors";

export function LinkedInLink({ url, label, size = 16 }: { url?: string; label: string; size?: number }) {
  if (!url) return null;
  return (
    <a href={hrefOf(url)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} aria-label={label} title={label}
      className="inline-grid place-items-center shrink-0 rounded-[4px] transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A66C2]/40" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="2" fill="#fff" />
        <path fill="#0A66C2" d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.125 2.062 2.062 0 0 1 0 4.125zM7.119 20.452H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
      </svg>
    </a>
  );
}

export function WebsiteLink({ domain, label }: { domain?: string; label: string }) {
  if (!domain) return null;
  return (
    <a href={hrefOf(domain)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} aria-label={label} title={label} className={cx(iconBtn, "hover:text-slate-800")}>
      <Globe size={12} />
    </a>
  );
}

export function CompanyLinks({ linkedin, domain, name }: { linkedin?: string; domain?: string; name: string }) {
  if (!linkedin && !domain) return null;
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <LinkedInLink url={linkedin} label={`${name} on LinkedIn`} />
      <WebsiteLink domain={domain} label={`${name} website`} />
    </span>
  );
}

const AV_BG = ["#F6E4E7", "#FEF3C7", "#DCFCE7", "#DBEAFE", "#EDE9FE", "#FCE7F3", "#CCFBF1", "#E0F2FE", "#FFEDD5", "#ECFCCB"];
const AV_SKIN = ["#FFDBB4", "#F9D7B9", "#EDB98A", "#D08B5B", "#AE5D29", "#8D5524"];
const AV_HAIR = ["#2C1B18", "#4A312C", "#724133", "#A55728", "#B58143", "#D6B370", "#71717A"];
const AV_SHIRT = ["#8B2E3A", "#334155", "#0F766E", "#1D4ED8", "#7C3AED", "#BE185D", "#B45309", "#475569"];
const avatarCache = new Map<string, string>();

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function isFemaleName(name: string): boolean {
  const first = (name || "").trim().split(/[\s.,]+/).find((w) => /[a-z]/i.test(w) && !/^(dr|mr|mrs|ms|miss|prof|sir|er|ca|adv)$/i.test(w)) || "";
  const letters = first.toLowerCase().replace(/[^a-z]/g, "");
  return /[aeiou]$/.test(letters);
}

export function dummyAvatar(seed: string, name = seed): string {
  const female = isFemaleName(name);
  const k = `${female ? "f" : "m"}|${seed.trim().toLowerCase() || "?"}`;
  const hit = avatarCache.get(k);
  if (hit) return hit;
  const h = hashOf(k);
  const h2 = hashOf(`${k}#`);
  const bg = AV_BG[h % AV_BG.length];
  const skin = AV_SKIN[(h >>> 8) % AV_SKIN.length];
  const hair = AV_HAIR[(h >>> 16) % AV_HAIR.length];
  const shirt = AV_SHIRT[h2 % AV_SHIRT.length];
  const style = female ? 2 : (h2 >>> 8) % 2;
  const back = style === 2 ? `<path d="M18 28c0-10 6-16 14-16s14 6 14 16v13c-5 2-23 2-28 0z" fill="${hair}"/>` : "";
  const front = style === 1
    ? `<path d="M19 28c-1-10 5-16 13-16s14 6 13 16c-2-3-3-6-3-8-6 2-14 1-20-3-1 4-2 8-3 11z" fill="${hair}"/>`
    : `<path d="M20 26c0-8 5-13 12-13s12 5 12 13c-3-4-7-6-12-6s-9 2-12 6z" fill="${hair}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/>${back}<path d="M10 64c0-12 10-20 22-20s22 8 22 20z" fill="${shirt}"/><rect x="28" y="36" width="8" height="9" rx="3" fill="${skin}"/><circle cx="32" cy="27" r="12" fill="${skin}"/>${front}</svg>`;
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  avatarCache.set(k, uri);
  return uri;
}

export function PersonAvatar({ photo, name, seed, size = 32, className }: { photo?: string; name: string; seed?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = photo && !failed ? photo : dummyAvatar(seed || name, name);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={name} width={size} height={size} onError={() => setFailed(true)} className={cx("rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100", className)} style={{ width: size, height: size }} />;
}
export const tdCls = "px-4 py-2.5 text-[13px] text-slate-700 border-b border-slate-100 align-middle";

type EnrichTally = { done: number; found: number; none: number; skipped: number; failed: number };

export function EnrichCompanies({ actor, companies, className, label = "Enrich", title, size }: { actor: string; companies: Array<{ domain: string; name: string }>; className?: string; label?: string; title?: string; size?: "md" | "sm" }) {
  const [open, setOpen] = useState(false);
  const [signals, setSignals] = useState(true);
  const [phase, setPhase] = useState<"setup" | "running" | "done">("setup");
  const [tally, setTally] = useState<EnrichTally>({ done: 0, found: 0, none: 0, skipped: 0, failed: 0 });
  const [stopped, setStopped] = useState("");
  const wallet = useCredits();
  const list = companies.filter((c) => c.domain);
  const [running, setRunning] = useState(0);
  const n = running || list.length;
  const openNow = useRef(false);
  const show = (on: boolean) => { openNow.current = on; setOpen(on); };
  useEffect(() => () => { openNow.current = false; }, []);

  const close = () => { show(false); if (phase === "running") return; setPhase("setup"); setRunning(0); setTally({ done: 0, found: 0, none: 0, skipped: 0, failed: 0 }); setStopped(""); };

  const run = async () => {
    setPhase("running"); setRunning(list.length);
    const leaving = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", leaving);
    const { announceBalance } = await import("@/components/enterprise/reveal-contact");
    const { publishSignals } = await import("@/components/enterprise/reveal-signals");
    const t: EnrichTally = { done: 0, found: 0, none: 0, skipped: 0, failed: 0 };
    let halt = "";
    let next = 0;
    const work = async () => {
      while (!halt && next < list.length) {
        const c = list[next++];
        const r = await fetch("/api/enterprise/signals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, domain: c.domain, name: c.name }) }).catch(() => null);
        const j = r ? await r.json().catch(() => null) as { status?: string; signals?: Array<{ type: string; title: string; url: string; source: string; snippet: string; publishedAt: string }>; balance?: number; revealedAt?: string; message?: string; monitoring?: { active: boolean; renewsOn: string; stopReason: string } } | null : null;
        if (typeof j?.balance === "number") announceBalance(j.balance);
        if (j?.status === "revealed") { t.found += 1; publishSignals(c.domain, "revealed", j.signals || [], j.revealedAt, j.monitoring); }
        else if (j?.status === "none") { t.none += 1; publishSignals(c.domain, "none", [], j.revealedAt, j.monitoring); }
        else if (j?.status === "no_credits") { t.skipped += 1; halt = j.message || "Your team is out of credits."; }
        else t.failed += 1;
        t.done += 1;
        setTally({ ...t });
      }
    };
    await Promise.all([work(), work(), work()]);
    if (halt) { t.skipped += Math.max(0, list.length - t.done); setTally({ ...t }); }
    window.removeEventListener("beforeunload", leaving);
    if (openNow.current) { setStopped(halt); setPhase("done"); return; }
    setPhase("setup"); setRunning(0); setTally({ done: 0, found: 0, none: 0, skipped: 0, failed: 0 });
    notifyTask({
      title: `Finished finding signals for ${list.length.toLocaleString()} ${list.length === 1 ? "company" : "companies"}`, tone: halt || t.failed ? "problem" : "done",
      detail: [`${t.found.toLocaleString()} with news`, t.none ? `${t.none.toLocaleString()} with none yet` : "", t.failed ? `${t.failed.toLocaleString()} failed` : "", halt].filter(Boolean).join(" · "),
    });
  };

  const pct = n ? Math.round((tally.done / n) * 100) : 0;
  return (
    <>
      <Btn onClick={() => { void refreshCredits(actor); show(true); }} disabled={n === 0} icon={<Radar size={14} />} size={size} className={size === "sm" ? className : className || "h-9 px-3 text-[12.5px]"}>{label}</Btn>
      {open && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[90] bg-slate-900/40 backdrop-blur-[2px] grid place-items-center p-4" onClick={close}>
          <div className="w-full max-w-[520px] rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${title || "Enrich"} ${n} companies`}>
            <header className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
              <div>
                <h2 className="text-[17px] font-semibold text-slate-900">{title || "Enrich"} {n.toLocaleString()} {n === 1 ? "company" : "companies"}</h2>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{phase === "setup" ? "Choose what Harvin should add to the selected companies." : phase === "running" ? "You can close this window and keep working. Harvin tells you when it's done." : "Complete."}</p>
              </div>
              <button type="button" onClick={close} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
            </header>
            <div className="px-6 py-5">
              {phase === "setup" ? (
                <label className={cx("flex items-start gap-3 rounded-xl border px-4 py-3.5 cursor-pointer", signals ? "border-[#EACACF] bg-[#FAEFF1]/60" : "border-slate-200")}>
                  <input type="checkbox" checked={signals} onChange={(e) => setSignals(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--select)]" />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-slate-900">Monitor news signals</span>
                    <span className="block text-[12.5px] text-slate-500">Hiring, layoffs, M&amp;A, funding and expansion news, checked daily. Renews monthly until you stop it.</span>
                    <span className="block text-[12.5px] font-semibold text-[#8B2E3A] mt-1.5">Up to {(n * CREDIT_RATES.signalMonitorMonth).toLocaleString()} credits this month · {CREDIT_RATES.signalMonitorMonth} per company per month, however many signals are found · companies already monitored this month are free</span>
                    {wallet && <span className={cx("block text-[12px] mt-1", wallet.balance < CREDIT_RATES.signalMonitorMonth ? "text-amber-700" : "text-slate-500")}>{Math.floor(wallet.balance).toLocaleString()} credits available{wallet.scoped === "member" ? " (assigned to you by your admin)" : ""}{wallet.balance < n * CREDIT_RATES.signalMonitorMonth && wallet.balance >= CREDIT_RATES.signalMonitorMonth ? `, enough for ${Math.floor(wallet.balance / CREDIT_RATES.signalMonitorMonth).toLocaleString()} of ${n.toLocaleString()} companies` : ""}</span>}
                  </span>
                </label>
              ) : (
                <div>
                  <div className="flex items-center justify-between text-[13px] mb-1.5">
                    <span className="font-semibold text-slate-800">{phase === "running" ? "Starting monitoring" : "Monitoring started"} {tally.done.toLocaleString()} / {n.toLocaleString()}</span>
                    <span className="text-slate-500 tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#8B2E3A] transition-all duration-300" style={{ width: `${Math.max(phase === "running" ? 3 : 0, pct)}%` }} /></div>
                  <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[["Signals found", tally.found, "text-emerald-700"], ["No news yet", tally.none, "text-slate-700"], ["Skipped", tally.skipped, "text-amber-700"], ["Failed", tally.failed, "text-rose-700"]].map(([k, v, cls]) => (
                      <div key={k as string} className="rounded-lg bg-slate-50 px-3 py-2"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k}</dt><dd className={cx("text-[16px] font-bold tabular-nums", cls as string)}>{(v as number).toLocaleString()}</dd></div>
                    ))}
                  </dl>
                  {stopped && <p className="mt-3 text-[12.5px] text-amber-700">{stopped} The remaining companies were skipped.</p>}
                  {phase === "done" && !stopped && <p className="mt-3 text-[12.5px] text-slate-500">Each company renews at {CREDIT_RATES.signalMonitorMonth} credits on the 1st of the month. You can stop monitoring from any company&apos;s Signals cell.</p>}
                </div>
              )}
            </div>
            <footer className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-100">
              {phase === "setup" && <Btn onClick={close}>Cancel</Btn>}
              {phase === "setup" && <Btn variant="primary" onClick={() => void run()} disabled={!signals || n === 0}>{title ? label : <>Enrich {n.toLocaleString()} {n === 1 ? "company" : "companies"}</>}</Btn>}
              {phase === "running" && <Btn onClick={close}>Run in background</Btn>}
              {phase === "done" && <Btn variant="primary" onClick={close}>Close</Btn>}
            </footer>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

const creditText = (n: number) => (n === 0 ? "Free" : `${n.toLocaleString()} credit${n === 1 ? "" : "s"} / account`);

export function EnrichColumnsButton({ added, accounts, scope, onEnrich, align = "left", className, disabled, disabledNote, size = "md", detail = false }: {
  detail?: boolean; added: string[]; accounts: number; scope: string; onEnrich: (keys: string[]) => Promise<boolean>; align?: "left" | "right"; className?: string; disabled?: boolean; disabledNote?: string; size?: "md" | "sm";
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const count = accounts;
  const unit = detail ? ["company", "companies"] : ["account", "accounts"];
  const perAccount = ENRICH_MENU.filter((c) => picked.includes(c.key)).reduce((n, c) => n + c.price, 0);
  const total = perAccount * count;
  const wallet = useCredits();
  const balance = wallet ? Math.floor(wallet.balance) : null;
  const short = perAccount > 0 && count > 0 && balance != null && balance < perAccount;
  const partial = !short && total > 0 && balance != null && balance < total;
  const reach = perAccount > 0 && balance != null ? Math.floor(balance / perAccount) : 0;
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  async function go() {
    if (picked.length === 0 || busy || short) return;
    setBusy(true);
    const ok = await onEnrich(picked);
    setBusy(false);
    if (ok) { setOpen(false); setPicked([]); }
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => { if (!open) void refreshCredits(); setOpen((o) => !o); }} aria-expanded={open} aria-label={detail ? "Premium filter" : undefined}
        className={detail ? cx("inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-[13px] font-medium text-slate-800 whitespace-nowrap", open ? "border-slate-300" : "border-slate-200 hover:border-slate-300") : cx("border inline-flex items-center whitespace-nowrap transition-colors", size === "sm" ? "h-8 px-2.5 rounded-md gap-1.5 text-[13px] font-medium" : "px-3.5 rounded-xl gap-2 text-[13.5px] font-semibold", open ? "border-[var(--focus)] bg-white text-slate-800" : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50", size === "sm" ? className : className || "h-10")}>
        {detail ? <><Gem size={14} className="text-slate-500" /><span data-label>Premium filter</span></> : <><Zap size={size === "sm" ? 14 : 15} className="text-[#8B2E3A]" />Enrichment</>}
        <ChevronDown size={14} className={cx("text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className={cx("absolute mt-1.5 z-30 w-[360px] max-w-[calc(100vw-32px)] bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)]", align === "right" ? "right-0" : "left-0")}>
            <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-100">
              <p className="text-[14px] font-semibold text-slate-900">{detail ? "Add details to companies" : "Enrich more columns"}</p>
              <p className="text-[12.5px] text-slate-500 mt-0.5">Harvin researches these for {scope}.</p>
            </div>
            <div className="max-h-[50vh] overflow-y-auto py-1.5">
              {ENRICH_MENU.map((c) => {
                const isAdded = added.includes(c.key);
                const on = picked.includes(c.key);
                return (
                  <div key={c.key} role="button" tabIndex={isAdded ? -1 : 0} aria-disabled={isAdded} onClick={() => { if (!isAdded) toggle(c.key); }}
                    onKeyDown={(e) => { if (!isAdded && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(c.key); } }}
                    className={cx("flex items-start gap-3 px-4 py-2", isAdded ? "opacity-60 cursor-default" : "cursor-pointer hover:bg-slate-50")}>
                    <span className="pt-0.5">{isAdded ? <span className="w-[18px] h-[18px] rounded-[5px] border border-slate-200 bg-slate-100 grid place-items-center text-slate-400"><Check size={12} strokeWidth={3} /></span> : <Checkbox label={c.label} checked={on} onChange={() => toggle(c.key)} />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium text-slate-800">{c.label}</span>
                      <span className="block text-[12px] text-slate-500 truncate">{c.hint}</span>
                    </span>
                    {isAdded
                      ? <span className="shrink-0 mt-0.5 h-5 px-2 rounded-full bg-slate-100 text-[11px] font-semibold text-slate-500 inline-flex items-center">Added</span>
                      : <span className={cx("shrink-0 mt-0.5 h-5 px-2 rounded-full text-[11px] font-semibold inline-flex items-center whitespace-nowrap", c.price ? "border border-[#EACACF] bg-[#F7ECEE] text-[#8B2E3A]" : "border border-emerald-200 bg-emerald-50 text-emerald-700")}>{detail ? creditText(c.price).replace("account", "company") : creditText(c.price)}</span>}
                  </div>
                );
              })}
            </div>
            <div className="px-4 py-3 border-t border-slate-100">
              <p className="text-[12.5px] text-slate-600 mb-2.5">
                {disabled && disabledNote ? disabledNote
                  : picked.length === 0 ? (detail ? "Pick the details to add." : "Select columns to add.")
                    : total > 0 ? `Up to ${total.toLocaleString()} credit${total === 1 ? "" : "s"} for ${count.toLocaleString()} ${unit[count === 1 ? 0 : 1]} · charged only when a value is found`
                      : `Free for ${count.toLocaleString()} ${unit[count === 1 ? 0 : 1]}`}
              </p>
              {partial && !disabled && (
                <div className="mb-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">
                  You have {balance!.toLocaleString()} credits, enough for at least {reach.toLocaleString()} of {count.toLocaleString()} {unit[1]}. Harvin fills as many as your credits cover and only charges for values it finds.
                </div>
              )}
              {short && !disabled && (
                <div role="alert" className="mb-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">
                  <p className="flex items-center gap-1.5 font-semibold"><Coins size={13} />Not enough credits</p>
                  <p className="mt-0.5">One {unit[0]} needs up to {perAccount.toLocaleString()} credit{perAccount === 1 ? "" : "s"} and you have {balance!.toLocaleString()}{wallet?.scoped === "member" ? " of the credits your admin assigned you" : ""}. <a href={withBase("/billing")} className="font-semibold underline underline-offset-2">Add credits</a></p>
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                <Btn onClick={() => setOpen(false)} className="h-9 px-3 text-[13px]">Cancel</Btn>
                <Btn variant="primary" onClick={() => void go()} busy={busy} disabled={disabled || short || picked.length === 0 || count === 0} icon={<Zap size={14} />} className="h-9 px-3.5 text-[13px]">Enrich</Btn>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}


export function PeopleStack({ people, total, onOpen, size = 34 }: { people?: Array<{ name: string; photo?: string }>; total: number; onOpen?: () => void; size?: number }) {
  const shown = (people || []).slice(0, 3);
  const count = Math.max(total, shown.length);
  if (count === 0) return <span className="text-[12.5px] text-slate-400 whitespace-nowrap">None yet</span>;
  const more = count - shown.length;
  const circles = shown.length + (more > 0 ? 1 : 0);
  const width = circles * size - (circles - 1) * 10 + 22;
  return (
    <button type="button" style={{ minWidth: width }} onClick={(e) => { if (!onOpen) return; e.stopPropagation(); onOpen(); }} title={`${count.toLocaleString()} ${count === 1 ? "person" : "people"}`}
      aria-label={`${count.toLocaleString()} ${count === 1 ? "person" : "people"}`} className="group/ppl inline-flex items-center shrink-0 whitespace-nowrap">
      {shown.map((p, i) => (
        <span key={`${p.name}-${i}`} className={cx("relative shrink-0 rounded-full ring-2 ring-white bg-white", i > 0 && "-ml-2.5")} style={{ zIndex: 3 - i }}>
          <PersonAvatar photo={p.photo} name={p.name} size={size} className="border-0" />
        </span>
      ))}
      {more > 0 && (
        <span className={cx("relative shrink-0 rounded-full ring-2 ring-white bg-slate-100 text-slate-700 font-bold grid place-items-center tabular-nums", shown.length > 0 && "-ml-2.5")}
          style={{ width: size, height: size, fontSize: more > 99 ? 10.5 : 12.5 }}>+{more > 999 ? "999" : more}</span>
      )}
      <ChevronRight size={16} className="ml-1.5 shrink-0 text-slate-400 group-hover/ppl:text-slate-700 transition-colors" />
    </button>
  );
}
