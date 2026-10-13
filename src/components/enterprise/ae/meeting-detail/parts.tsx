"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { aeSend, useAeActor } from "@/components/enterprise/ae/ae-ui";
import type { AiKind } from "./types";

export function Panel({ icon, tone = "orange", title, badge, action, children, className, bodyClassName }: {
  icon?: ReactNode; tone?: "orange" | "violet" | "red" | "green" | "blue" | "amber" | "slate" | "sky"; title: ReactNode; badge?: ReactNode;
  action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  const tones: Record<string, string> = {
    orange: "bg-orange-50 text-orange-600", violet: "bg-violet-50 text-violet-600", red: "bg-rose-50 text-rose-600",
    green: "bg-emerald-50 text-emerald-600", blue: "bg-blue-50 text-blue-600", amber: "bg-amber-50 text-amber-600",
    slate: "bg-slate-100 text-slate-600", sky: "bg-sky-50 text-sky-600",
  };
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="flex items-center gap-3 min-w-0">
          {icon && <span className={cx("w-9 h-9 rounded-xl flex items-center justify-center shrink-0", tones[tone])}>{icon}</span>}
          <h3 className="text-[15px] font-bold text-slate-900 truncate">{title}</h3>
          {badge}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cx("px-5 pb-5 pt-3", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Bullets({ items, color = "bg-orange-500", empty }: { items: string[]; color?: string; empty?: string }) {
  if (!items.length) return <p className="text-[13px] text-slate-400">{empty || "Nothing to show yet."}</p>;
  return (
    <ul className="space-y-2">
      {items.map((t, i) => (
        <li key={`${i}-${t.slice(0, 20)}`} className="flex gap-2.5 text-[13.5px] text-slate-700 leading-snug">
          <span className={cx("mt-[7px] w-1.5 h-1.5 rounded-full shrink-0", color)} />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

export function BetaBadge() {
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">Beta</span>;
}

export type AiState<T> = { data: T | null; loading: boolean; error: string; configured: boolean; nodata: boolean; run: (regenerate?: boolean) => void };

type AiLocal<T> = { sig: string; data: T | null; loading: boolean; error: string; configured: boolean; nodata: boolean };

export function useAi<T>(meetingKey: string, kind: AiKind, initial: T | null | undefined, opts: { auto?: boolean; itemId?: string; enabled?: boolean; onResult?: (data: T) => void } = {}): AiState<T> {
  const actor = useAeActor();
  const itemId = opts.itemId || "";
  const sig = `${meetingKey}|${kind}|${itemId}`;
  const [local, setLocal] = useState<AiLocal<T>>({ sig: "", data: null, loading: false, error: "", configured: true, nodata: false });
  const started = useRef("");
  const onResult = useRef(opts.onResult);
  useEffect(() => { onResult.current = opts.onResult; });

  const run = useCallback((regenerate = false) => {
    if (!actor) return;
    setLocal((cur) => ({ sig, data: cur.sig === sig ? cur.data : null, loading: true, error: "", configured: true, nodata: false }));
    aeSend<{ ok?: boolean; configured?: boolean; nodata?: boolean; result?: T; error?: string }>("/api/ae/meetings/ai", "POST", actor, { key: meetingKey, kind, regenerate, itemId })
      .then(({ data: j, error: err }) => {
        if (j.ok && j.result) onResult.current?.(j.result);
        setLocal((cur) => {
          if (cur.sig !== sig) return cur;
          if (j.ok && j.result) return { ...cur, data: j.result, loading: false, configured: true };
          return { ...cur, loading: false, configured: j.configured !== false, nodata: !!j.nodata, error: j.error || err || "Couldn't generate this right now." };
        });
      });
  }, [actor, meetingKey, kind, itemId, sig]);

  useEffect(() => {
    if (!opts.auto || opts.enabled === false || initial || !actor || started.current === sig) return;
    started.current = sig;
    void Promise.resolve().then(() => run(false));
  }, [opts.auto, opts.enabled, initial, actor, sig, run]);

  const mine = local.sig === sig;
  return {
    data: (mine && local.data) || initial || null,
    loading: mine && local.loading,
    error: mine ? local.error : "",
    configured: mine ? local.configured : true,
    nodata: mine && local.nodata,
    run,
  };
}

export function AiStatus({ ai, label = "Generate with AI", idle }: { ai: AiState<unknown>; label?: string; idle?: string }) {
  if (ai.loading) {
    return <p className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 size={14} className="animate-spin" /> Thinking it through…</p>;
  }
  if (ai.error) {
    return (
      <div className="text-[13px]">
        <p className={ai.configured && !ai.nodata ? "text-rose-600" : "text-slate-500"}>{ai.error}</p>
        {ai.configured && !ai.nodata && (
          <button type="button" onClick={() => ai.run(true)} className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#C94C1E] hover:underline">
            <RefreshCw size={12} /> Try again
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="text-[13px] text-slate-500">
      {idle && <p className="mb-2">{idle}</p>}
      <button type="button" onClick={() => ai.run(false)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200">
        <Sparkles size={13} /> {label}
      </button>
    </div>
  );
}

export function RegenButton({ ai }: { ai: AiState<unknown> }) {
  return (
    <button type="button" onClick={() => ai.run(true)} disabled={ai.loading}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 disabled:opacity-60">
      <RefreshCw size={12} className={ai.loading ? "animate-spin" : ""} /> Regenerate
    </button>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, wide }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cx("fixed z-[81] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[88vh]",
        wide ? "w-[min(760px,94vw)]" : "w-[min(520px,94vw)]")}>
        <div className="px-6 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="px-6 py-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </>
  );
}

export function Btn({ children, onClick, primary, disabled, busy, type = "button", className, title }: {
  children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; busy?: boolean; type?: "button" | "submit"; className?: string; title?: string;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy} title={title}
      className={cx("inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed",
        primary ? "bg-[#C94C1E] hover:bg-[#A93D18] text-white shadow-sm" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50", className)}>
      {busy && <Loader2 size={14} className="animate-spin" />}
      {children}
    </button>
  );
}

export const inputCls = "w-full px-3 py-2 text-[13.5px] border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]/40";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-[12px] font-semibold text-slate-600 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11.5px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export function Meter({ label, value, tone = "bg-emerald-500" }: { label: string; value: number; tone?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value || 0)));
  const word = v >= 70 ? "High" : v >= 40 ? "Medium" : "Low";
  const wordTone = v >= 70 ? "text-emerald-600" : v >= 40 ? "text-amber-600" : "text-rose-600";
  return (
    <div className="flex items-center gap-3">
      <span className="w-32 text-[13px] text-slate-600 shrink-0">{label}</span>
      <span className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><span className={cx("block h-full rounded-full", tone)} style={{ width: `${v}%` }} /></span>
      <span className={cx("w-16 text-right text-[12.5px] font-semibold", wordTone)}>{word}</span>
    </div>
  );
}

export function initialsOf(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export function Bubble({ name, size = 40, tone = "violet" }: { name: string; size?: number; tone?: "violet" | "pink" | "blue" | "green" }) {
  const tones = { violet: "bg-violet-100 text-violet-700", pink: "bg-pink-100 text-pink-700", blue: "bg-blue-100 text-blue-700", green: "bg-emerald-100 text-emerald-700" };
  return (
    <span className={cx("rounded-full flex items-center justify-center font-bold shrink-0", tones[tone])} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initialsOf(name)}
    </span>
  );
}

export function useFlash(): [string, (m: string) => void] {
  const [msg, setMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 3500);
  }, []);
  return [msg, show];
}

export function FlashBar({ msg }: { msg: string }) {
  if (!msg) return null;
  return <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-[13px] font-medium shadow-lg">{msg}</div>;
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function Linkedin({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}
