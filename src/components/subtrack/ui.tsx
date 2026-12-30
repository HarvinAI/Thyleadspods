"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { X, Loader2, Search } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { withBase } from "@/lib/base-path";

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
export const money = (a: number, c: string) => (a ? `${c === "INR" ? "₹" : "$"}${a.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—");
export const fmtYmd = (ymd: string | null) => {
  if (!ymd) return "—";
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "—" : `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
export const fmtSize = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export function useActor() {
  const { user } = useAuth();
  return user?.email || "";
}

export function useSubtrackApi() {
  const actor = useActor();
  const withActor = useCallback((path: string) => `/api/subtrack${path}${path.includes("?") ? "&" : "?"}actor=${encodeURIComponent(actor)}`, [actor]);
  const get = useCallback(async <T,>(path: string): Promise<T> => {
    const r = await fetch(withActor(path), { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Couldn't load this. Try again.");
    return j as T;
  }, [withActor]);
  const send = useCallback(async <T,>(path: string, method: "POST" | "PATCH" | "DELETE", body?: Record<string, unknown>): Promise<T> => {
    const r = method === "DELETE"
      ? await fetch(withActor(path), { method })
      : await fetch(`/api/subtrack${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(body || {}), actor }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "That didn't save. Try again.");
    return j as T;
  }, [actor, withActor]);
  const upload = useCallback(async (path: string, files: File[], extra?: Record<string, string>) => {
    const fd = new FormData();
    fd.append("actor", actor);
    for (const [k, v] of Object.entries(extra || {})) fd.append(k, v);
    for (const f of files) fd.append("file", f);
    const r = await fetch(`/api/subtrack${path}`, { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j.skipped) throw new Error(j.error || "Upload failed. Try again.");
    return j as { created?: number; skipped?: string[] };
  }, [actor]);
  return useMemo(() => ({ get, send, upload, withActor, actor }), [get, send, upload, withActor, actor]);
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8B2E3A] mb-1">Subscription Dashboard</p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="text-sm text-slate-500 mt-1">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return <div className="px-6 lg:px-8 py-7 max-w-[1400px] mx-auto">{children}</div>;
}

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-slate-200 bg-white", className)}>{children}</div>;
}

export function CardHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, icon, tone = "default", onClick }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; tone?: "default" | "warn" | "good"; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={cx("text-left rounded-xl border bg-white p-4 transition-colors", tone === "warn" ? "border-amber-200" : "border-slate-200", onClick && "hover:border-slate-300 cursor-pointer")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-slate-500">{label}</span>
        {icon && <span className={cx("grid h-7 w-7 place-items-center rounded-lg", tone === "warn" ? "bg-amber-50 text-amber-600" : tone === "good" ? "bg-emerald-50 text-emerald-600" : "bg-[#8B2E3A]/10 text-[#8B2E3A]")}>{icon}</span>}
      </div>
      <div className="mt-2 text-[22px] font-bold tracking-tight text-slate-900 tabular-nums truncate">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500 truncate">{sub}</div>}
    </Tag>
  );
}

export function Btn({ children, onClick, kind = "primary", disabled, type = "button", title }: { children: React.ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "ghost" | "danger"; disabled?: boolean; type?: "button" | "submit"; title?: string }) {
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled}
      className={cx("inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        kind === "primary" && "bg-[#8B2E3A] hover:bg-[#7A2833] text-white",
        kind === "secondary" && "border border-slate-200 bg-white hover:bg-slate-50 text-slate-700",
        kind === "ghost" && "text-slate-600 hover:bg-slate-100",
        kind === "danger" && "text-red-600 hover:bg-red-50")}>
      {children}
    </button>
  );
}

export function IconBtn({ children, onClick, title, danger, disabled, href }: { children: React.ReactNode; onClick?: () => void; title: string; danger?: boolean; disabled?: boolean; href?: string }) {
  const cls = cx("grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition-colors disabled:opacity-40", danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-slate-100 hover:text-slate-900");
  if (href) return <a href={withBase(href)} title={title} aria-label={title} className={cls} download>{children}</a>;
  return <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} className={cls}>{children}</button>;
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode }> }) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cx("h-8 px-3 rounded-md text-[13px] font-medium transition-colors", value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const inputBase = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]";
export const inputCls = `${inputBase} w-full`;

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-[12px] font-medium text-slate-600 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        className={cx("w-full max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl", wide ? "max-w-[620px]" : "max-w-[480px]")}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-100">{footer}</div>}
      </div>
    </div>
  );
}

export function useToast() {
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);
  const node = toast ? (
    <div role="status" className={cx("fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg", toast.ok ? "bg-[#1F2329] text-white" : "bg-[#B42318] text-white")}>{toast.msg}</div>
  ) : null;
  return { say: (msg: string, ok = true) => setToast({ msg, ok }), node };
}

export function Empty({ children, icon, title, action }: { children: React.ReactNode; icon?: React.ReactNode; title?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-5 py-14 text-center">
      {icon && <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[#8B2E3A]/10 text-[#8B2E3A]">{icon}</span>}
      {title && <p className="text-sm font-semibold text-slate-900">{title}</p>}
      <p className={cx("text-sm text-slate-500 max-w-sm", title && "mt-1")}>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Toolbar({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-slate-100 bg-slate-50/70">
      {children}
      {right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = "Search", className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cx("relative", className || "w-56")}>
      <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={cx(inputBase, "w-full pl-8")} />
    </div>
  );
}

export const thCls = "px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100 whitespace-nowrap";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 px-5 py-14 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{label}</div>;
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{children}</div>;
}
