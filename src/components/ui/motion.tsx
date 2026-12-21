"use client";

import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type CSSProperties, type ReactNode,
} from "react";
import { Search, X } from "lucide-react";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

export function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduce(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

export function SquashSwitch({ on, onChange, disabled, label, size = "md", className }: {
  on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; size?: "sm" | "md"; className?: string;
}) {
  const [moved, setMoved] = useState(0);
  const sm = size === "sm";
  const knob = sm ? 16 : 20;
  const track = sm ? "h-5 w-9" : "h-6 w-11";
  const travel = sm ? 16 : 20;
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
      onClick={() => { setMoved((n) => n + 1); onChange(!on); }}
      className={cx("relative inline-flex shrink-0 rounded-full transition-colors duration-300 disabled:opacity-40", track, on ? "bg-[var(--select-fill)]" : "bg-slate-300", className)}>
      <span className="absolute top-0.5 left-0.5 transition-transform duration-[380ms] ease-[cubic-bezier(.5,0,.2,1)]"
        style={{ width: knob, height: knob, transform: `translateX(${on ? travel : 0}px)` }}>
        <span key={moved} className={cx("block w-full h-full rounded-full bg-white shadow", moved > 0 && (on ? "mo-squash-r" : "mo-squash-l"))} />
      </span>
    </button>
  );
}

export function GlideIndicator({ containerRef, activeKey, className, underline }: {
  containerRef: React.RefObject<HTMLElement | null>; activeKey: string; className?: string; underline?: boolean;
}) {
  const pill = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(null);
  const place = useCallback((animate: boolean) => {
    const c = containerRef.current;
    const el = pill.current;
    const a = c?.querySelector<HTMLElement>('[data-glide-on="true"]');
    if (!c || !el) return;
    if (!a) { el.style.opacity = "0"; return; }
    const left = a.offsetLeft;
    const right = c.clientWidth - (a.offsetLeft + a.offsetWidth);
    const prev = last.current;
    last.current = left;
    const fast = "220ms cubic-bezier(.3,0,.2,1)";
    const slow = "380ms cubic-bezier(.5,0,.2,1) 40ms";
    el.style.transition = !animate || prev === null || prev === left ? "none" : left > prev ? `right ${fast}, left ${slow}` : `left ${fast}, right ${slow}`;
    el.style.left = `${left}px`;
    el.style.right = `${right}px`;
    if (underline) { el.style.bottom = "0px"; el.style.height = "2px"; }
    else { el.style.top = `${a.offsetTop}px`; el.style.height = `${a.offsetHeight}px`; }
    el.style.opacity = "1";
  }, [containerRef, underline]);
  useLayoutEffect(() => { place(true); }, [place, activeKey]);
  useEffect(() => {
    const c = containerRef.current;
    if (!c || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(c);
    return () => ro.disconnect();
  }, [containerRef, place]);
  return <span ref={pill} aria-hidden className={cx("absolute pointer-events-none", className)} style={{ opacity: 0 }} />;
}

export type GlideOption<T extends string> = { key: T; label: ReactNode; icon?: React.ComponentType<{ size?: number }>; title?: string };

export function GlideTabs<T extends string>({ value, options, onChange, label, size = "md", fill = false, className }: {
  value: T; options: Array<GlideOption<T>>; onChange: (v: T) => void; label: string; size?: "sm" | "md" | "lg"; fill?: boolean; className?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  const h = size === "sm" ? "h-7 px-3 text-[12.5px]" : size === "lg" ? "h-11 px-5 text-[14px]" : "h-9 px-4 text-[13.5px]";
  return (
    <div ref={group} role="radiogroup" aria-label={label}
      className={cx("glide-track relative gap-1 p-1 rounded-xl border border-slate-200 bg-slate-50", fill ? "grid" : "inline-flex", className)}
      style={fill ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}>
      <GlideIndicator containerRef={group} activeKey={value} className="glide-pill rounded-lg bg-white shadow-[0_1px_2px_rgba(15,23,42,0.10)] ring-1 ring-slate-200/70" />
      {options.map((o) => {
        const on = value === o.key;
        const Icon = o.icon;
        return (
          <button key={o.key} type="button" role="radio" aria-checked={on} data-glide-on={on} title={o.title} onClick={() => onChange(o.key)}
            className={cx("glide-opt relative inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2E3A]/40",
              h, on ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {Icon && <Icon size={size === "lg" ? 16 : 14} />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SkeletonHandoff({ ready, skeleton, children, className }: { ready: boolean; skeleton: ReactNode; children: ReactNode; className?: string }) {
  const [phase, setPhase] = useState<"load" | "reveal" | "done">(ready ? "done" : "load");
  const [prevReady, setPrevReady] = useState(ready);
  if (ready !== prevReady) {
    setPrevReady(ready);
    setPhase(ready ? (phase === "load" ? "reveal" : "done") : "load");
  }
  useEffect(() => {
    if (phase !== "reveal") return;
    const t = setTimeout(() => setPhase("done"), 720);
    return () => clearTimeout(t);
  }, [phase]);
  if (phase === "load") return <div className={className}>{skeleton}</div>;
  return (
    <div className={cx("relative", className)}>
      <div className={phase === "reveal" ? "mo-handoff-in" : undefined}>{children}</div>
      {phase === "reveal" && <div aria-hidden className="mo-handoff-out absolute inset-x-0 top-0 pointer-events-none">{skeleton}</div>}
    </div>
  );
}

export function ProgressButton({ busy, progress, children, className, barClassName = "bg-[#8B2E3A]", disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy: boolean; progress?: number; barClassName?: string;
}) {
  const [phase, setPhase] = useState<"idle" | "busy" | "finish">(busy ? "busy" : "idle");
  const [prevBusy, setPrevBusy] = useState(busy);
  if (busy !== prevBusy) {
    setPrevBusy(busy);
    setPhase(busy ? "busy" : phase === "busy" ? "finish" : "idle");
  }
  const [creep, setCreep] = useState(0);
  useEffect(() => {
    if (phase !== "busy") return;
    const t = requestAnimationFrame(() => setCreep(1));
    return () => { cancelAnimationFrame(t); setCreep(0); };
  }, [phase]);
  useEffect(() => {
    if (phase !== "finish") return;
    const t = setTimeout(() => setPhase("idle"), 520);
    return () => clearTimeout(t);
  }, [phase]);
  const bar = phase !== "idle";
  const fill = phase === "finish" ? 100 : progress != null ? Math.max(4, Math.min(100, progress)) : creep ? 88 : 6;
  return (
    <span className="relative inline-grid place-items-center align-middle">
      <button {...rest} disabled={disabled || bar} aria-busy={phase === "busy"}
        className={cx(className, "transition-[opacity,transform] duration-300", bar && "opacity-0 scale-x-[0.96]")}>
        {children}
      </button>
      <span aria-hidden className={cx("absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-slate-200 overflow-hidden transition-[opacity,transform] duration-300 origin-center",
        bar ? "opacity-100 scale-x-100" : "opacity-0 scale-x-50")}>
        <span className={cx("block h-full rounded-full", barClassName)}
          style={{ width: `${fill}%`, transition: phase === "finish" ? "width 220ms ease-out" : progress != null ? "width 300ms ease-out" : "width 9s cubic-bezier(.1,.6,.2,1)" }} />
      </span>
    </span>
  );
}

export function useClickOrigin() {
  const point = useRef<{ x: number; y: number } | null>(null);
  const capture = useCallback((e: { clientX: number; clientY: number }) => { point.current = { x: e.clientX, y: e.clientY }; }, []);
  return { point, capture };
}

export function OriginPop({ origin, className, children, style }: {
  origin: React.RefObject<{ x: number; y: number } | null>; className?: string; children: ReactNode; style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const p = origin.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.transformOrigin = p ? `${p.x - r.left}px ${p.y - r.top}px` : "top right";
    el.classList.add("mo-origin-pop");
  }, [origin]);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}

export function ExpandSearch({ value, onChange, placeholder = "Search", width = 260, label }: {
  value: string; onChange: (v: string) => void; placeholder?: string; width?: number; label?: string;
}) {
  const [open, setOpen] = useState(!!value);
  const input = useRef<HTMLInputElement>(null);
  const shown = open || !!value;
  return (
    <div className={cx("relative h-8 rounded-md border overflow-hidden transition-[width,border-color,background-color] duration-[420ms] ease-[cubic-bezier(.5,0,.2,1)] focus-within:border-slate-400",
      shown ? "bg-white border-slate-200" : "bg-transparent border-transparent")}
      style={{ width: shown ? width : 32 }}
      data-open={shown}>
      <button type="button" aria-label={label || placeholder} tabIndex={shown ? -1 : 0}
        onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}
        className={cx("absolute top-0 left-0 h-full w-8 grid place-items-center text-slate-500 hover:text-slate-900 transition-transform duration-[420ms] ease-[cubic-bezier(.5,0,.2,1)]",
          shown ? "pointer-events-none" : "rounded-md hover:bg-slate-100")}
        style={{ transform: shown ? "translateX(-2px) rotate(-90deg) scale(.9)" : "none" }}>
        <Search size={15} className={cx("transition-transform duration-[420ms]", shown && "rotate-90")} />
      </button>
      <input ref={input} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label || placeholder}
        tabIndex={shown ? 0 : -1}
        onBlur={() => { if (!value) setOpen(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") { onChange(""); setOpen(false); input.current?.blur(); } }}
        className={cx("absolute inset-y-0 left-8 right-7 text-[13px] bg-transparent focus:outline-none transition-opacity duration-300", shown ? "opacity-100 delay-150" : "opacity-0")} />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => { onChange(""); input.current?.focus(); }}
          className="absolute top-0 right-0 h-full w-7 grid place-items-center text-slate-400 hover:text-slate-700"><X size={14} /></button>
      )}
    </div>
  );
}

export function useVelocityTilt() {
  const [tilt, setTilt] = useState(0);
  const [dragging, setDragging] = useState(false);
  const last = useRef<{ x: number; t: number; v: number } | null>(null);
  const reduce = useReducedMotion();
  const start = useCallback((x: number) => { last.current = { x, t: performance.now(), v: 0 }; }, []);
  const move = useCallback((x: number) => {
    const l = last.current;
    if (!l || reduce) return;
    const t = performance.now();
    const dt = Math.max(1, t - l.t);
    const v = l.v * 0.6 + ((x - l.x) / dt) * 0.4;
    last.current = { x, t, v };
    setDragging(true);
    setTilt(Math.max(-28, Math.min(28, v * 14)));
  }, [reduce]);
  const end = useCallback(() => { last.current = null; setDragging(false); setTilt(0); }, []);
  const style: CSSProperties = {
    transform: `rotate(${tilt}deg) scale(${dragging ? 1.06 : 1})`,
    transition: dragging ? "transform 90ms linear" : "transform 620ms cubic-bezier(.34,1.8,.5,1)",
  };
  return { start, move, end, style };
}
