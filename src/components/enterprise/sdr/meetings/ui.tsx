"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ChevronDown, MoreHorizontal, X, XCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export type ToastMsg = { kind: "ok" | "err"; text: string } | null;

export function useToast(): [ToastMsg, (kind: "ok" | "err", text: string) => void] {
  const [msg, setMsg] = useState<ToastMsg>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((kind: "ok" | "err", text: string) => {
    setMsg({ kind, text });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 4000);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [msg, show];
}

export function Toast({ msg }: { msg: ToastMsg }) {
  if (!msg) return null;
  const Icon = msg.kind === "ok" ? CheckCircle2 : XCircle;
  return (
    <div role="status" className={cx("fixed bottom-6 right-6 z-[120] max-w-sm flex items-start gap-2.5 rounded-xl px-4 py-3 text-[13.5px] shadow-lg border",
      msg.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-700")}>
      <Icon size={17} className="shrink-0 mt-px" />
      <span>{msg.text}</span>
    </div>
  );
}

const noop = () => () => {};

export function Portal({ children }: { children: ReactNode }) {
  const ready = useSyncExternalStore(noop, () => true, () => false);
  return ready ? createPortal(children, document.body) : null;
}

export function Modal({ children, onClose, width = 640, z = 90, label }: { children: ReactNode; onClose: () => void; width?: number; z?: number; label?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <Portal>
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]" style={{ zIndex: z }} onClick={onClose} />
      <div role="dialog" aria-label={label} aria-modal="true"
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-32px)] max-h-[calc(100vh-32px)] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200"
        style={{ zIndex: z + 1, maxWidth: width }}>
        {children}
      </div>
    </Portal>
  );
}

export function CloseButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className={cx("p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100", className)}>
      <X size={19} />
    </button>
  );
}

export type MenuItem = { label: string; icon?: LucideIcon; onClick: () => void; danger?: boolean; hidden?: boolean };

export function Kebab({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const shown = items.filter((i) => !i.hidden);
  const open = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const up = r.bottom + 44 * shown.length + 16 > window.innerHeight;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, r.right - 208), up });
  };
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("resize", close); document.removeEventListener("scroll", close, true); };
  }, [pos]);
  return (
    <>
      <button ref={btn} type="button" aria-label={label} onClick={() => (pos ? setPos(null) : open())}
        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100">
        <MoreHorizontal size={18} />
      </button>
      {pos && (
        <Portal>
          <div className="fixed inset-0 z-[95]" onClick={() => setPos(null)} />
          <div className="fixed z-[96] w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5"
            style={{ left: pos.left, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}>
            {shown.map((it) => (
              <button key={it.label} type="button" onClick={() => { setPos(null); it.onClick(); }}
                className={cx("w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-left", it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50")}>
                {it.icon && <it.icon size={15} className="shrink-0" />}{it.label}
              </button>
            ))}
          </div>
        </Portal>
      )}
    </>
  );
}

export const inputCls = "w-full h-11 px-3.5 rounded-xl border bg-white text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10 disabled:bg-slate-50 disabled:text-slate-500";

export function FieldLabel({ children, required, optional, htmlFor }: { children: ReactNode; required?: boolean; optional?: boolean; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-[13px] font-medium text-slate-600 mb-1.5">
      {children}{required && <span className="text-rose-500"> *</span>}{optional && <span className="text-slate-400 font-normal"> (optional)</span>}
    </label>
  );
}

export function Dropdown<T extends string>({ value, options, onChange, placeholder, error, id, render, className }: {
  value: T | ""; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; placeholder?: string; error?: boolean; id?: string;
  render?: (v: T) => ReactNode; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const toggle = () => {
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect();
      setUp(r.bottom + 260 > window.innerHeight && r.top > 280);
    }
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const current = options.find((o) => o.value === value);
  return (
    <div ref={ref} className={cx("relative", className)}>
      <button id={id} type="button" onClick={toggle} aria-haspopup="listbox" aria-expanded={open}
        className={cx(inputCls, "flex items-center justify-between gap-2 text-left", error ? "border-rose-400" : "border-slate-200")}>
        <span className={cx("truncate", !current && "text-slate-400")}>{current ? (render ? render(current.value) : current.label) : placeholder || "Select"}</span>
        <ChevronDown size={16} className="text-slate-500 shrink-0" />
      </button>
      {open && (
        <div role="listbox" className={cx("absolute z-[70] left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-64 overflow-auto", up ? "bottom-full mb-1" : "top-full mt-1")}>
          {options.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value} onClick={() => { onChange(o.value); setOpen(false); }}
              className={cx("block w-full text-left px-3.5 py-2 text-[13.5px] hover:bg-slate-50", o.value === value ? "font-semibold text-slate-900 bg-slate-50" : "text-slate-700")}>
              {render ? render(o.value) : o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Combo({ value, onChange, options, placeholder, error, id, onPick, inputRef }: {
  value: string; onChange: (v: string) => void; options: Array<{ value: string; hint?: string }>; placeholder?: string; error?: boolean; id?: string;
  onPick?: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const q = value.trim().toLowerCase();
  const list = options.filter((o) => !q || o.value.toLowerCase().includes(q)).slice(0, 8);
  return (
    <div ref={ref} className="relative">
      <input id={id} ref={inputRef} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Tab") setOpen(false); }}
        className={cx(inputCls, "pr-10", error ? "border-rose-400" : "border-slate-200")} />
      <button type="button" tabIndex={-1} aria-label="Show options" onClick={() => setOpen((o) => !o)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">
        <ChevronDown size={16} />
      </button>
      {open && list.length > 0 && (
        <div className="absolute z-[70] left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-60 overflow-auto">
          {list.map((o) => (
            <button key={o.value + (o.hint || "")} type="button" onClick={() => { onChange(o.value); onPick?.(o.value); setOpen(false); }}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-[13.5px] text-left text-slate-700 hover:bg-slate-50">
              <span className="truncate">{o.value}</span>
              {o.hint && <span className="text-[11.5px] text-slate-400 shrink-0">{o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  return children ? <p className="mt-1 text-[11.5px] text-rose-600">{children}</p> : null;
}
