"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, Lock, Search, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";

export type Option = { value: string; label?: string; count?: number };

const ISO: Record<string, string> = {
  india: "in", "united states": "us", "united kingdom": "gb", canada: "ca", australia: "au", germany: "de", france: "fr",
  singapore: "sg", "united arab emirates": "ae", netherlands: "nl", spain: "es", italy: "it", japan: "jp", china: "cn",
  brazil: "br", mexico: "mx", ireland: "ie", sweden: "se", switzerland: "ch", israel: "il", indonesia: "id", malaysia: "my",
  philippines: "ph", vietnam: "vn", thailand: "th", "saudi arabia": "sa", "south africa": "za", nigeria: "ng", kenya: "ke",
  egypt: "eg", "new zealand": "nz", denmark: "dk", norway: "no", finland: "fi", poland: "pl", belgium: "be", austria: "at",
  portugal: "pt", "hong kong": "hk", "south korea": "kr", bangladesh: "bd", "sri lanka": "lk", pakistan: "pk", nepal: "np", qatar: "qa",
};

export function Flag({ country, size = 18 }: { country: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const code = ISO[String(country || "").toLowerCase()];
  if (!code || broken) return null;
  return (
    <img src={`https://flagcdn.com/w40/${code}.png`} alt="" width={size} height={Math.round(size * 0.7)} onError={() => setBroken(true)}
      className="inline-block rounded-[2px] object-cover shrink-0 ring-1 ring-black/5" style={{ width: size, height: Math.round(size * 0.7) }} />
  );
}

export function LocationCell({ country, location }: { country: string; location: string }) {
  const text = country || location;
  if (!text) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex items-center gap-2 max-w-[170px]" title={location || country}>
      <Flag country={country} />
      <span className="truncate">{text}</span>
    </span>
  );
}

export function LinkedInGlyph({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="4" fill="#0A66C2" />
      <path fill="#fff" d="M7.1 9.6h-2.6V19h2.6V9.6zM5.8 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm13.7 8.6c0-2.6-.6-4.2-3.4-4.2-1.4 0-2.3.7-2.6 1.4V9.6h-2.5V19h2.6v-4.7c0-1.2.2-2.4 1.8-2.4 1.5 0 1.5 1.4 1.5 2.5V19h2.6v-5.4z" />
    </svg>
  );
}

export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  if (ms < 0) return "upcoming";
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo} month${mo === 1 ? "" : "s"} ago`;
  const y = Math.floor(d / 365);
  return `${y} year${y === 1 ? "" : "s"} ago`;
}

export function useToast(): [ReactNode, (ok: boolean, text: string) => void] {
  const [toast, setToast] = useState<{ ok: boolean; text: string; id: number } | null>(null);
  const say = useCallback((ok: boolean, text: string) => {
    const id = Date.now();
    setToast({ ok, text, id });
    window.setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 4200);
  }, []);
  const node = toast ? (
    <div className={cx("fixed bottom-6 right-6 z-[90] max-w-sm rounded-xl px-4 py-3 text-[13px] font-medium shadow-lg border",
      toast.ok ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200")}>
      {toast.text}
    </div>
  ) : null;
  return [node, say];
}

function usePopover(open: boolean, setOpen: (v: boolean) => void, align: "left" | "right" = "left", width = 220) {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const w = Math.max(width, r.width);
      let left = align === "right" ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      const up = r.bottom + 320 > window.innerHeight && r.top > 340;
      setPos({ top: up ? r.top - 6 : r.bottom + 6, left, up });
    };
    place();
    const close = (e: Event) => { if (panel.current && e.target instanceof Node && panel.current.contains(e.target)) return; setOpen(false); };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [open, align, width, setOpen]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchor.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, setOpen]);
  return { anchor, panel, pos };
}

function Floating({ pos, width, panelRef, children }: { pos: { top: number; left: number; up: boolean } | null; width: number; panelRef: React.RefObject<HTMLDivElement | null>; children: ReactNode }) {
  if (!pos || typeof document === "undefined") return null;
  return createPortal(
    <div ref={panelRef} className="fixed z-[80] bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5"
      style={{ top: pos.top, left: pos.left, width, transform: pos.up ? "translateY(-100%)" : undefined }}>
      {children}
    </div>,
    document.body,
  );
}

export function LabeledSelect({ label, value, options, onChange, allLabel = "All", width = 170, searchable }: {
  label: string; value: string; options: Option[]; onChange: (v: string) => void; allLabel?: string; width?: number; searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { anchor, panel, pos } = usePopover(open, setOpen, "left", Math.max(width, 220));
  const current = options.find((o) => o.value === value);
  const shown = value ? (current?.label || value) : allLabel;
  const needle = q.trim().toLowerCase();
  const list = needle ? options.filter((o) => (o.label || o.value).toLowerCase().includes(needle)) : options;
  const showSearch = searchable ?? options.length > 8;
  return (
    <div className="shrink-0" style={{ width }}>
      <button ref={anchor} type="button" onClick={() => { setOpen((o) => !o); setQ(""); }}
        className={cx("w-full h-[52px] px-3.5 rounded-xl border bg-white text-left flex items-center justify-between gap-2 transition-colors",
          open ? "border-[var(--focus)] ring-2 ring-[var(--focus-ring)]" : value ? "border-[#E9C3C8]" : "border-slate-200 hover:border-slate-300")}>
        <span className="min-w-0">
          <span className="block text-[11.5px] font-medium text-slate-500 leading-tight">{label}</span>
          <span className={cx("block text-[13.5px] leading-tight mt-0.5 truncate", value ? "font-semibold text-slate-900" : "text-slate-800")}>{shown}</span>
        </span>
        <ChevronDown size={15} className={cx("text-slate-400 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <Floating pos={pos} width={Math.max(width, 220)} panelRef={panel}>
          {showSearch && (
            <div className="px-2 pb-1.5 pt-0.5">
              <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg border border-slate-200">
                <Search size={13} className="text-slate-400" />
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`}
                  className="flex-1 min-w-0 text-[12.5px] focus:outline-none bg-transparent" />
              </label>
            </div>
          )}
          <div className="max-h-72 overflow-auto">
            <button type="button" onClick={() => { onChange(""); setOpen(false); }}
              className={cx("w-full flex items-center justify-between px-3.5 py-2 text-[13px] hover:bg-slate-50", !value ? "font-semibold text-slate-900" : "text-slate-700")}>
              {allLabel}{!value && <Check size={14} className="text-[#8B2E3A]" />}
            </button>
            {list.length === 0 && <p className="px-3.5 py-2 text-[12.5px] text-slate-400">No matches</p>}
            {list.map((o) => (
              <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }}
                className={cx("w-full flex items-center justify-between gap-3 px-3.5 py-2 text-[13px] hover:bg-slate-50 text-left", o.value === value ? "font-semibold text-slate-900" : "text-slate-700")}>
                <span className="truncate">{o.label || o.value}</span>
                <span className="flex items-center gap-2 shrink-0">
                  {o.count !== undefined && <span className="text-[11.5px] text-slate-400 tabular-nums">{o.count.toLocaleString()}</span>}
                  {o.value === value && <Check size={14} className="text-[#8B2E3A]" />}
                </span>
              </button>
            ))}
          </div>
        </Floating>
      )}
    </div>
  );
}

export type MenuItem = { label: string; icon?: React.ComponentType<{ size?: number; className?: string }>; onClick: () => void; danger?: boolean; hidden?: boolean };

export function KebabMenu({ items, trigger, width = 210, align = "right" }: { items: MenuItem[]; trigger: ReactNode; width?: number; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const { anchor, panel, pos } = usePopover(open, setOpen, align, width);
  return (
    <>
      <button ref={anchor} type="button" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        className={cx("inline-grid place-items-center min-w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800", open && "bg-slate-100 text-slate-800")}>
        {trigger}
      </button>
      {open && (
        <Floating pos={pos} width={width} panelRef={panel}>
          {items.filter((i) => !i.hidden).map((it) => {
            const Icon = it.icon;
            return (
              <button key={it.label} type="button" onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick(); }}
                className={cx("w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-left hover:bg-slate-50", it.danger ? "text-rose-600" : "text-slate-700")}>
                {Icon && <Icon size={15} className={it.danger ? "text-rose-500" : "text-slate-500"} />}{it.label}
              </button>
            );
          })}
        </Floating>
      )}
    </>
  );
}

export function SplitButton({ label, icon, onMain, items, width = 240 }: { label: string; icon?: ReactNode; onMain: () => void; items: MenuItem[]; width?: number }) {
  const [open, setOpen] = useState(false);
  const { anchor, panel, pos } = usePopover(open, setOpen, "right", width);
  return (
    <div className="inline-flex items-stretch h-11 rounded-xl bg-[#8B2E3A] text-white shadow-sm">
      <button type="button" onClick={onMain} className="inline-flex items-center gap-2 pl-4 pr-3 rounded-l-xl text-[14px] font-semibold hover:bg-[#70232E]">
        {icon}{label}
      </button>
      <span className="w-px bg-white/25 my-2" />
      <button ref={anchor} type="button" onClick={() => setOpen((o) => !o)} className="px-2.5 rounded-r-xl hover:bg-[#70232E]" aria-label="More options">
        <ChevronDown size={16} className={cx("transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <Floating pos={pos} width={width} panelRef={panel}>
          {items.filter((i) => !i.hidden).map((it) => {
            const Icon = it.icon;
            return (
              <button key={it.label} type="button" onClick={() => { setOpen(false); it.onClick(); }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] text-slate-700 text-left hover:bg-slate-50">
                {Icon && <Icon size={15} className="text-slate-500" />}{it.label}
              </button>
            );
          })}
        </Floating>
      )}
    </div>
  );
}

function pageWindow(page: number, pages: number): Array<number | "gap"> {
  if (pages <= 6) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | "gap"> = [];
  const start = page <= 4 ? 1 : Math.min(page - 2, pages - 4);
  const end = Math.min(pages, page <= 4 ? 5 : start + 4);
  if (start > 1) { out.push(1); if (start > 2) out.push("gap"); }
  for (let i = start; i <= end; i++) out.push(i);
  if (end < pages) out.push("gap");
  return out;
}

export function Pager({ page, pages, onPage: setPage, per, onPer, summary, locked }: { page: number; pages: number; onPage: (p: number) => void; per: number; onPer: (n: number) => void; summary: ReactNode; locked?: boolean }) {
  const btn = "h-9 min-w-9 px-2 rounded-lg text-[13px] font-semibold grid place-items-center";
  const onPage = (n: number) => (locked && n > 1 ? requestUpgrade() : setPage(n));
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3.5 border-t border-slate-100">
      <span className="text-[13px] text-slate-500">{summary}</span>
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={cx(btn, "border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40")} aria-label="Previous page"><ChevronLeft size={15} /></button>
        {pageWindow(page, pages).map((n, i) => n === "gap"
          ? <span key={`g${i}`} className="px-1 text-slate-400">…</span>
          : <button key={n} type="button" onClick={() => onPage(n)}
              className={cx(btn, n === page ? "border border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "border border-slate-200 text-slate-600 hover:bg-slate-50")}>{n}</button>)}
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={cx(btn, "border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40")} aria-label="Next page"><ChevronRight size={15} /></button>
      </div>
      {locked ? <button type="button" onClick={() => requestUpgrade()} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#8B2E3A] hover:underline"><Lock size={13} />Upgrade to see all</button> : <label className="flex items-center gap-2.5 text-[13px] text-slate-500">
        Rows per page
        <span className="relative">
          <select value={per} onChange={(e) => onPer(Number(e.target.value))}
            className="appearance-none h-9 pl-3 pr-8 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 focus:outline-none focus:border-[#8B2E3A]">
            {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        </span>
      </label>}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, width = 520 }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-900/40 px-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[90vh] flex flex-col" style={{ maxWidth: width }}>
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="@container px-5 py-4 overflow-auto">{children}</div>
        {footer && <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-[12.5px] font-semibold text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11.5px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = "w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10";

export function PrimaryBtn({ children, onClick, busy, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; busy?: boolean; disabled?: boolean; type?: "button" | "submit" }) {
  return (
    <button type={type} onClick={onClick} disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-60">
      {busy && <Loader2 size={15} className="animate-spin" />}{children}
    </button>
  );
}

export function GhostBtn({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">{children}</button>;
}

export function ProjectSelect({ projects, value, onChange, label = "Client" }: { projects: Array<{ id: string; clientName: string }>; value: string; onChange: (v: string) => void; label?: string }) {
  if (projects.length <= 1) return null;
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        <option value="">{label === "Client" ? "Choose a client…" : `Choose ${label.toLowerCase().startsWith("sdr") ? "an" : "a"} ${label}…`}</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.clientName}</option>)}
      </select>
    </Field>
  );
}

export async function downloadCsv(url: string, fileName: string): Promise<boolean> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return false;
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    return true;
  } catch { return false; }
}

export async function downloadCsvOrError(url: string, fileName: string): Promise<string> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      return j.error || "Couldn't export. Try again.";
    }
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    return "";
  } catch { return "Couldn't export. Try again."; }
}

export type CampaignTarget = { projectId: string; id: string; name: string; status: string };

export function CampaignModal({ targets, count, noun, onClose, onPick }: {
  targets: CampaignTarget[]; count: number; noun: string; onClose: () => void; onPick: (t: CampaignTarget) => Promise<void>;
}) {
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const list = targets.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Modal title="Add to campaign" subtitle={`${count} ${noun}${count === 1 ? "" : "s"} selected`} onClose={onClose}>
      {targets.length === 0 ? (
        <div className="text-[13px] text-slate-600 space-y-3">
          <p>There are no email campaigns for your clients yet. Create one from Campaigns, then add these {noun}s to it.</p>
          <Link href="/campaigns" className="inline-flex h-10 items-center px-4 rounded-xl bg-[#8B2E3A] text-white font-semibold">Go to campaigns</Link>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200">
            <Search size={14} className="text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaigns" className="flex-1 min-w-0 text-[13px] focus:outline-none" />
          </label>
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-80 overflow-auto">
            {list.map((t) => (
              <li key={`${t.projectId}:${t.id}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-800 truncate">{t.name}</p>
                  <p className="text-[11.5px] text-slate-500 capitalize">{t.status || "draft"}</p>
                </div>
                <button type="button" disabled={!!busy} onClick={async () => { setBusy(t.id); await onPick(t); setBusy(""); }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] text-[12.5px] font-semibold hover:bg-[#F2D6DA] disabled:opacity-60 shrink-0">
                  {busy === t.id && <Loader2 size={13} className="animate-spin" />}Add
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="px-3.5 py-3 text-[13px] text-slate-400">No campaigns match.</li>}
          </ul>
        </div>
      )}
    </Modal>
  );
}
