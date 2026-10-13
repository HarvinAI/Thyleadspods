"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Mail } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import type { SdrCampaignStatus, SdrChannel } from "@/lib/enterprise/sdr-demo-campaigns";

export const BRAND = "#C94C1E";
export const LINKEDIN = "#0A66C2";

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
export const pctNum = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
export const pct = (part: number, whole: number) => `${pctNum(part, whole).toFixed(1)}%`;

export function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDateTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

export function LinkedInGlyph({ size = 20, rounded = "rounded-md" }: { size?: number; rounded?: string }) {
  return (
    <span className={cx("inline-grid place-items-center text-white font-bold shrink-0", rounded)} style={{ width: size, height: size, background: LINKEDIN, fontSize: Math.round(size * 0.5) }}>
      in
    </span>
  );
}

export function ChannelTile({ channel, size = 52, solid = true }: { channel: SdrChannel; size?: number; solid?: boolean }) {
  if (channel === "linkedin") {
    return (
      <span className="inline-grid place-items-center rounded-xl text-white font-bold shrink-0 shadow-sm" style={{ width: size, height: size, background: LINKEDIN, fontSize: Math.round(size * 0.48) }}>
        in
      </span>
    );
  }
  return (
    <span className={cx("inline-grid place-items-center rounded-xl shrink-0", solid ? "text-white shadow-sm" : "bg-[#FEF3EE] text-[#C94C1E]")}
      style={{ width: size, height: size, ...(solid ? { background: BRAND } : {}) }}>
      <Mail size={Math.round(size * 0.46)} strokeWidth={solid ? 2 : 1.9} />
    </span>
  );
}

export function StatusChip({ status }: { status: SdrCampaignStatus }) {
  const map: Record<SdrCampaignStatus, string> = {
    active: "bg-emerald-50 text-emerald-600 border-emerald-100",
    paused: "bg-amber-50 text-amber-600 border-amber-100",
    completed: "bg-sky-50 text-sky-600 border-sky-100",
    draft: "bg-slate-100 text-slate-500 border-slate-200",
  };
  return <span className={cx("inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold tracking-wide shrink-0", map[status])}>{status.toUpperCase()}</span>;
}

export function StatusDot({ status }: { status: SdrCampaignStatus }) {
  const color = status === "active" ? "#22C55E" : status === "paused" ? "#F59E0B" : status === "completed" ? "#38BDF8" : "#94A3B8";
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-700 whitespace-nowrap">
      <span className="w-2 h-2 rounded-full" style={{ background: color }} />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

export function useOutside<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open, onClose]);
  return ref;
}

export function Modal({ title, subtitle, onClose, children, width = "max-w-lg" }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; width?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/40" onClick={onClose} />
      <div className={cx("fixed z-[71] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-h-[86vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200", width)}>
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 -mr-1 rounded-lg grid place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700">×</button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </>
  );
}

export function Toast({ msg, tone = "ok", onDone }: { msg: string; tone?: "ok" | "err"; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [msg, onDone]);
  return (
    <div className={cx("fixed bottom-6 right-6 z-[90] max-w-sm px-4 py-3 rounded-xl shadow-lg text-[13px] font-medium border",
      tone === "ok" ? "bg-slate-900 text-white border-slate-900" : "bg-rose-50 text-rose-700 border-rose-200")}>
      {msg}
    </div>
  );
}
