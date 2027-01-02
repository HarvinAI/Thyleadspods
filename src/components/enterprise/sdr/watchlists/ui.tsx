"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Loader2, MoreHorizontal, Search, Star, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";

export { Logo };

export function useToast(): [ReactNode, (ok: boolean, text: string) => void] {
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<number | null>(null);
  const show = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);
  const node = toast ? (
    <div className={cx("fixed bottom-6 right-6 z-[80] max-w-sm px-4 py-3 rounded-xl shadow-lg text-[13.5px] font-medium", toast.ok ? "bg-slate-900 text-white" : "bg-rose-600 text-white")}>{toast.text}</div>
  ) : null;
  return [node, show];
}

export async function readError(r: Response, fallback: string): Promise<string> {
  try { const j = await r.json(); return String(j?.error || fallback); } catch { return fallback; }
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }) : "—";
}

export function ago(iso?: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "—";
  if (ms < 60_000) return "Just now";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m} min${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  const mo = Math.floor(d / 30);
  return `${mo} month${mo === 1 ? "" : "s"} ago`;
}

export function csvText(headers: string[], rows: Array<Array<string | number>>): string {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csv = csvText(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function FitPill({ value }: { value: number }) {
  const cls = value >= 80 ? "bg-emerald-50 text-emerald-700" : value >= 70 ? "bg-amber-50 text-amber-700" : value >= 50 ? "bg-orange-50 text-orange-600" : "bg-rose-50 text-rose-600";
  return <span className={cx("inline-grid place-items-center min-w-[44px] h-7 px-2 rounded-md text-[13px] font-semibold tabular-nums", cls)}>{value}</span>;
}

export function SortHead({ label, active, dir, onClick, className }: { label: ReactNode; active: boolean; dir: "asc" | "desc"; onClick: () => void; className?: string }) {
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button type="button" onClick={onClick} className={cx("inline-flex items-center gap-1.5 font-semibold hover:text-slate-800", active && "text-slate-800", className)}>
      {label}<Icon size={13} className={active ? "text-[var(--select)]" : "text-slate-400"} />
    </button>
  );
}

export function Checkbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: () => void; label?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={indeterminate ? "mixed" : checked} aria-label={label || "Select"} onClick={(e) => { e.stopPropagation(); onChange(); }}
      className={cx("w-[18px] h-[18px] rounded-[5px] border grid place-items-center shrink-0 transition-colors",
        checked || indeterminate ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "bg-white border-slate-300 hover:border-slate-400")}>
      {checked ? <Check size={12} strokeWidth={3} /> : indeterminate ? <span className="w-2 h-[2px] bg-white rounded" /> : null}
    </button>
  );
}

export type MenuItem = { label: string; icon?: typeof Check; onClick?: () => void; href?: string; danger?: boolean; confirm?: string };

export function Kebab({ items }: { items: MenuItem[] }) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const btn = useRef<HTMLButtonElement | null>(null);
  const close = () => { setPos(null); setConfirming(null); };
  function toggle() {
    if (pos) { close(); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const right = Math.max(8, window.innerWidth - r.right);
    const below = window.innerHeight - r.bottom;
    setPos(below < 260 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right });
    setConfirming(null);
  }
  useEffect(() => {
    if (!pos) return;
    const onScroll = () => close();
    window.addEventListener("resize", onScroll);
    document.getElementById("app-scroll-main")?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("resize", onScroll);
      document.getElementById("app-scroll-main")?.removeEventListener("scroll", onScroll);
    };
  }, [pos]);
  return (
    <div className="inline-block">
      <button ref={btn} type="button" aria-label="More actions" onClick={(e) => { e.stopPropagation(); toggle(); }}
        className="w-8 h-8 rounded-lg grid place-items-center text-slate-600 hover:bg-slate-100">
        <MoreHorizontal size={18} />
      </button>
      {pos && (
        <>
          <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); close(); }} />
          <div className="fixed z-50 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 text-left whitespace-normal" style={pos} onClick={(e) => e.stopPropagation()}>
            {items.map((it, i) => {
              const Icon = it.icon;
              if (confirming === i) {
                return (
                  <div key={i} className="px-3 py-2">
                    <p className="text-[12.5px] text-slate-700 mb-2">{it.confirm}</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => { close(); it.onClick?.(); }} className="flex-1 h-8 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold hover:bg-rose-700">{it.label}</button>
                      <button type="button" onClick={() => setConfirming(null)} className="flex-1 h-8 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                    </div>
                  </div>
                );
              }
              const cls = cx("flex w-full items-center gap-2.5 px-3.5 py-2 text-[13px] text-left", it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50");
              const inner = <>{Icon && <Icon size={15} className={it.danger ? "text-rose-500" : "text-slate-500"} />}{it.label}</>;
              return it.href
                ? <Link key={i} href={it.href} className={cls} onClick={close}>{inner}</Link>
                : <button key={i} type="button" className={cls} onClick={() => { if (it.confirm) setConfirming(i); else { close(); it.onClick?.(); } }}>{inner}</button>;
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function Pager({ page, total, limit, onPage, onLimit, noun, summaryLeft }: {
  page: number; total: number; limit: number; onPage: (p: number) => void; onLimit?: (n: number) => void; noun: string; summaryLeft?: ReactNode;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  const nums: Array<number | "…"> = [];
  if (pages <= 7) for (let i = 1; i <= pages; i++) nums.push(i);
  else {
    const set = new Set([1, 2, 3, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages));
    const sorted = Array.from(set).sort((a, b) => a - b);
    sorted.forEach((n, i) => { if (i > 0 && n - sorted[i - 1] > 1) nums.push("…"); nums.push(n); });
  }
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="flex items-center gap-6 text-[13px] text-slate-500">
        {summaryLeft}
        <span>Showing {from}–{to} of {total.toLocaleString("en-US")} {noun}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className="w-9 h-9 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={15} /></button>
        {nums.map((n, i) => n === "…"
          ? <span key={`e${i}`} className="px-1 text-slate-400">…</span>
          : <button key={n} type="button" onClick={() => onPage(n)} className={cx("min-w-9 h-9 px-2 rounded-lg text-[13px] font-semibold", n === page ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>{n}</button>)}
        <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} className="w-9 h-9 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={15} /></button>
        {onLimit && (
          <div className="relative flex items-center gap-2 ml-3 text-[12.5px] text-slate-500">
            <span className="whitespace-nowrap">Rows per page</span>
            <button type="button" onClick={() => setOpen((o) => !o)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white inline-flex items-center gap-2 text-[13px] text-slate-700">{limit}<ChevronDown size={13} /></button>
            {open && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
                <div className="absolute right-0 bottom-11 z-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1 w-20">
                  {[10, 25, 50, 100].map((n) => (
                    <button key={n} type="button" onClick={() => { setOpen(false); onLimit(n); }} className={cx("block w-full px-3 py-1.5 text-left text-[13px] hover:bg-slate-50", n === limit ? "font-semibold text-slate-900" : "text-slate-700")}>{n}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, width = 640 }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/40 grid place-items-center p-4" onMouseDown={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-h-[90vh] flex flex-col" style={{ maxWidth: width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="text-[13px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100 shrink-0"><X size={17} /></button>
        </div>
        <div className="px-6 pb-4 overflow-y-auto min-h-0 flex-1">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export type PickAccount = { ref: string; projectId: string; domain: string; company: string; industry: string; country: string; leads: number; client: string };

export function AccountPicker({ actor, selected, onToggle, onToggleMany }: {
  actor: string; selected: Set<string>; onToggle: (a: PickAccount) => void; onToggleMany: (rows: PickAccount[], on: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<PickAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const reqId = useRef(0);

  const load = useCallback(async (offset: number, query: string) => {
    const id = ++reqId.current;
    if (offset === 0) setLoading(true); else setMore(true);
    try {
      const r = await fetch(`/api/sdr/watchlists/accounts?actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(query)}&offset=${offset}&limit=40`, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load accounts. Try again."));
      const j = await r.json();
      if (id !== reqId.current) return;
      setTotal(Number(j.total) || 0);
      setRows((prev) => (offset === 0 ? j.rows || [] : [...prev, ...(j.rows || [])]));
      setError("");
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : "Couldn't load accounts. Try again.");
    } finally {
      if (id === reqId.current) { setLoading(false); setMore(false); }
    }
  }, [actor]);

  useEffect(() => {
    const t = window.setTimeout(() => { void load(0, q); }, q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [q, load]);

  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.ref));
  return (
    <div>
      <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white">
        <Search size={15} className="text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts by name or domain" className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none" />
      </label>
      <div className="flex items-center justify-between mt-3 mb-2 text-[12.5px] text-slate-500">
        <span>{total.toLocaleString("en-US")} account{total === 1 ? "" : "s"}{q ? " match" : " in your database"}</span>
        {rows.length > 0 && (
          <button type="button" onClick={() => onToggleMany(rows, !allOn)} className="font-semibold text-[#8B2E3A] hover:underline">{allOn ? "Clear shown" : `Select shown (${rows.length})`}</button>
        )}
      </div>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
        {loading ? (
          <div className="py-10 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
        ) : error ? (
          <p className="py-8 text-center text-[13px] text-rose-600">{error}</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-slate-500">{q ? "No accounts match that search." : "You don't have any accounts yet."}</p>
        ) : rows.map((a) => (
          <div key={a.ref} role="button" tabIndex={0} onClick={() => onToggle(a)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(a); } }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 cursor-pointer">
            <Checkbox checked={selected.has(a.ref)} onChange={() => onToggle(a)} label={`Select ${a.company}`} />
            <Logo domain={a.domain} name={a.company} size={30} rounded="rounded-lg" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-slate-800 truncate">{a.company}</span>
              <span className="block text-[11.5px] text-slate-500 truncate">{[a.domain, a.industry, a.country].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="text-[11.5px] text-slate-500 whitespace-nowrap">{a.leads} lead{a.leads === 1 ? "" : "s"}</span>
          </div>
        ))}
        {!loading && rows.length < total && (
          <button type="button" onClick={() => void load(rows.length, q)} className="w-full py-2.5 text-[12.5px] font-semibold text-[#8B2E3A] hover:bg-slate-50">
            {more ? "Loading…" : `Load more (${(total - rows.length).toLocaleString("en-US")} left)`}
          </button>
        )}
      </div>
    </div>
  );
}

export function Stepper({ step, watchlistId }: { step: 3 | 4; watchlistId: string }) {
  const steps = [
    { n: 1, label: "Watchlists", href: "/watchlists" },
    { n: 2, label: "Accounts", href: `/watchlists/${encodeURIComponent(watchlistId)}` },
    { n: 3, label: "Target Profile", href: `/watchlists/${encodeURIComponent(watchlistId)}?step=icp` },
    { n: 4, label: "Decision makers", href: `/watchlists/${encodeURIComponent(watchlistId)}?step=makers` },
  ];
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-5 py-3.5 mb-6 overflow-x-auto">
      <ol className="flex items-center gap-3 min-w-max">
        {steps.map((s, i) => {
          const done = s.n < step;
          const current = s.n === step;
          const reachable = s.n <= step;
          const body = (
            <span className="inline-flex items-center gap-2.5">
              <span className={cx("w-7 h-7 rounded-full grid place-items-center text-[12.5px] font-bold shrink-0",
                done ? "bg-[#8B2E3A] text-white" : current ? "bg-[var(--select-fill)] text-[var(--select-ink)] ring-4 ring-[#FDE5D9]" : "bg-slate-100 text-slate-400")}>
                {done ? <Check size={14} strokeWidth={3} /> : s.n}
              </span>
              <span className={cx("text-[13.5px] whitespace-nowrap", current ? "font-bold text-slate-900" : done ? "text-slate-700" : "text-slate-400")}>{s.label}</span>
            </span>
          );
          return (
            <li key={s.n} className="flex items-center gap-3">
              {reachable && !current ? <Link href={s.href} className="hover:opacity-80">{body}</Link> : body}
              {i < steps.length - 1 && <ChevronRight size={16} className="text-slate-300 mx-2 @min-[1060px]:mx-8" />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function selKey(id: string): string {
  return `sdr:wl:${id}:selected`;
}
export function icpKey(id: string): string {
  return `sdr:wl:${id}:icp`;
}
export function readSession<T>(key: string, fallback: T): T {
  try { const v = window.sessionStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
export function writeSession(key: string, value: unknown) {
  try { window.sessionStorage.setItem(key, JSON.stringify(value)); } catch { return; }
}

export function WlTitle({ name, count, starred, onStar, noun }: { name: string; count: number; starred: boolean; onStar: () => void; noun?: [string, string] }) {
  return (
    <div className="flex items-center gap-3 min-w-0 flex-wrap">
      <button type="button" aria-label={starred ? "Unstar watchlist" : "Star watchlist"} onClick={onStar} className="w-9 h-9 grid place-items-center rounded-lg hover:bg-amber-50 shrink-0">
        <Star size={26} strokeWidth={1.8} className={starred ? "text-amber-400 fill-amber-400" : "text-amber-400"} />
      </button>
      <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight min-w-0 break-words">{name}</h1>
      <span className="inline-flex items-center h-8 px-3 rounded-lg bg-slate-100 text-[13.5px] text-slate-600 whitespace-nowrap">{count.toLocaleString("en-US")} {count === 1 ? (noun?.[0] || "account") : (noun?.[1] || "accounts")}</span>
    </div>
  );
}

export function Popover({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className={cx("absolute z-40 mt-2 bg-white border border-slate-200 rounded-xl shadow-lg", className)}>{children}</div>
    </>
  );
}

export function LinkedInGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4.98 3.5C4.98 4.88 3.87 6 2.5 6S0 4.88 0 3.5 1.12 1 2.5 1s2.48 1.12 2.48 2.5zM.22 8.25h4.56V23H.22V8.25zM8.34 8.25h4.37v2.02h.06c.61-1.15 2.1-2.37 4.32-2.37 4.62 0 5.47 3.04 5.47 7V23h-4.56v-7.13c0-1.7-.03-3.89-2.37-3.89-2.37 0-2.74 1.85-2.74 3.77V23H8.34V8.25z" />
    </svg>
  );
}
