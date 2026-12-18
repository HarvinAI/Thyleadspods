"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Mail, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export const BRAND = "#8B2E3A";

export type ToastTone = "ok" | "warn" | "err";
export type ToastFn = (msg: string, tone?: ToastTone) => void;

export function useToast(): { toast: ToastFn; node: ReactNode } {
  const [item, setItem] = useState<{ msg: string; tone: ToastTone; id: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback<ToastFn>((msg, tone = "ok") => {
    if (timer.current) clearTimeout(timer.current);
    setItem({ msg, tone, id: Date.now() });
    timer.current = setTimeout(() => setItem(null), 3600);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const node = item ? (
    <div key={item.id} role="status" className="fixed z-[80] bottom-6 left-1/2 -translate-x-1/2 max-w-[90vw]">
      <div className={cx(
        "flex items-center gap-2.5 pl-3 pr-2 py-2.5 rounded-xl shadow-lg border text-[13px] font-medium",
        item.tone === "ok" && "bg-slate-900 text-white border-slate-800",
        item.tone === "warn" && "bg-amber-50 text-amber-800 border-amber-200",
        item.tone === "err" && "bg-rose-50 text-rose-700 border-rose-200",
      )}>
        {item.tone === "ok" && <Check size={15} className="text-emerald-400 shrink-0" />}
        <span>{item.msg}</span>
        <button type="button" onClick={() => setItem(null)} className="p-1 rounded-md opacity-60 hover:opacity-100" aria-label="Dismiss"><X size={13} /></button>
      </div>
    </div>
  ) : null;
  return { toast, node };
}

export function Popover({ open, onClose, children, align = "left", className }: {
  open: boolean; onClose: () => void; children: ReactNode; align?: "left" | "right"; className?: string;
}) {
  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className={cx(
        "absolute z-50 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5",
        align === "right" ? "right-0" : "left-0",
        className,
      )}>
        {children}
      </div>
    </>
  );
}

export function MenuItem({ icon: Icon, label, onClick, danger, active, hint }: {
  icon?: LucideIcon; label: ReactNode; onClick: () => void; danger?: boolean; active?: boolean; hint?: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick}
      className={cx("w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-slate-50",
        danger ? "text-rose-600" : "text-slate-700", active && "font-semibold text-slate-900")}>
      {Icon && <Icon size={15} className={danger ? "text-rose-500" : "text-slate-400"} />}
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {hint && <span className="text-[11.5px] text-slate-400">{hint}</span>}
      {active && <Check size={14} className="text-[#8B2E3A]" />}
    </button>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, width = 460 }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-h-[90vh] flex flex-col" style={{ maxWidth: width }}>
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 -mr-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X size={17} /></button>
        </div>
        <div className="px-5 py-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function PrimaryBtn({ children, onClick, disabled, icon: Icon, className, type = "button" }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; icon?: LucideIcon; className?: string; type?: "button" | "submit";
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={cx("inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13.5px] font-semibold shadow-sm disabled:opacity-60 transition-colors", className)}>
      {Icon && <Icon size={15} />}{children}
    </button>
  );
}

export function GhostBtn({ children, onClick, disabled, className }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cx("inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60", className)}>
      {children}
    </button>
  );
}

export function ViewCard({ on, icon: Icon, title, sub, onClick }: { on: boolean; icon: LucideIcon; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cx("flex items-center gap-3.5 w-full @min-[820px]:w-[300px] @min-[1250px]:w-[340px] h-[70px] px-4 rounded-2xl border text-left transition-colors",
        on ? "bg-[var(--select-soft)] border-[var(--select-border)] shadow-[0_1px_0_rgba(139, 46, 58,0.08)]" : "bg-white border-slate-200 hover:border-slate-300")}>
      <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0", on ? "bg-[#F2D6DA] text-[var(--select)]" : "bg-slate-100 text-slate-500")}>
        <Icon size={21} />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold text-slate-900">{title}</span>
        <span className="block text-[12.5px] text-slate-500 truncate">{sub}</span>
      </span>
    </button>
  );
}

export function LinkedInGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <rect width="24" height="24" rx="4" fill="#0A66C2" />
      <path fill="#fff" d="M6.94 9.5H4.5V19h2.44V9.5ZM5.72 5.5a1.41 1.41 0 1 0 0 2.82 1.41 1.41 0 0 0 0-2.82ZM19.5 13.6c0-2.55-1.36-4.28-3.73-4.28-1.14 0-1.98.62-2.33 1.25V9.5H11.1V19h2.44v-5.02c0-1.32.25-2.6 1.89-2.6 1.6 0 1.63 1.5 1.63 2.68V19h2.44v-5.4Z" />
    </svg>
  );
}

export function ChannelSwitch({ value, onChange }: { value: "email" | "linkedin"; onChange: (c: "email" | "linkedin") => void }) {
  const opts: Array<{ key: "email" | "linkedin"; label: string }> = [
    { key: "email", label: "Email" },
    { key: "linkedin", label: "LinkedIn" },
  ];
  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-white border border-slate-200">
      {opts.map((o) => {
        const on = value === o.key;
        return (
          <button key={o.key} type="button" onClick={() => onChange(o.key)} aria-pressed={on}
            className={cx("inline-flex items-center gap-2 h-10 px-5 rounded-xl text-[14px] font-semibold transition-colors",
              on ? "bg-[var(--select-soft)] border border-[var(--select-border)] text-[var(--select)]" : "border border-transparent text-slate-600 hover:text-slate-900")}>
            {o.key === "linkedin" ? <LinkedInGlyph size={18} /> : <Mail size={18} className="text-slate-500" />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

export function initialsOf(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

const AV = [
  ["#FDE7C7", "#B45309"], ["#DBEAFE", "#1D4ED8"], ["#EDE9FE", "#6D28D9"], ["#FCE7F3", "#BE185D"],
  ["#DCFCE7", "#15803D"], ["#E0F2FE", "#0369A1"], ["#FFE4E6", "#BE123C"], ["#F1F5F9", "#475569"],
];

export function Initials({ name, size = 40, gold }: { name: string; size?: number; gold?: boolean }) {
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, fg] = gold ? ["#F5B544", "#FFFFFF"] : AV[h % AV.length];
  return (
    <span className="inline-grid place-items-center rounded-full font-bold shrink-0 select-none"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(10, Math.round(size * 0.36)) }}>
      {initialsOf(name)}
    </span>
  );
}

export function fmtListTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function fmtFull(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function fmtShortStamp(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${date} at ${time}`;
}

export function categoryTone(cat: string): string {
  const v = (cat || "").toLowerCase();
  if (/not.*interest|not.*relevant|wrong.*person|do.*not.*contact|dnc|bounce|sender.*originat|unsub|reject|invalid|negative|block/.test(v)) return "bg-rose-50 text-rose-600 border-rose-200";
  if (/out.*of.*office|ooo|vacation|holiday/.test(v)) return "bg-amber-50 text-amber-700 border-amber-200";
  if (/interest|positive|book|meeting|qualified|follow/.test(v)) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (/info|later/.test(v)) return "bg-sky-50 text-sky-700 border-sky-200";
  return "bg-slate-50 text-slate-600 border-slate-200";
}

export function prettyCategory(cat: string): string {
  const s = String(cat || "").replace(/[-_]+/g, " ").trim();
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function textToHtml(text: string): string {
  return escapeHtml(text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}

export function htmlToText(html: string): string {
  return (html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
