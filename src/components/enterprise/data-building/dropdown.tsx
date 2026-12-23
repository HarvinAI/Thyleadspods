"use client";

import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export type DropdownOption = { value: string; label: string; count?: number | null; disabled?: boolean; hint?: string; group?: string; suffix?: string; tag?: string };

type Variant = "field" | "tall" | "compact" | "custom" | "bare";

const TRIGGER: Record<Variant, string> = {
  field: "h-10 w-full pl-3 pr-9 rounded-lg border bg-white text-[13.5px] text-slate-800",
  tall: "h-[52px] w-full pl-3.5 pr-9 rounded-xl border bg-white text-[13.5px] text-slate-800",
  compact: "h-8 pl-2.5 pr-8 rounded-md border bg-white text-[13px] text-slate-800",
  custom: "pr-8 border bg-white text-slate-800",
  bare: "h-full w-full min-w-0 pl-0.5 pr-7 bg-transparent font-medium",
};

function highlight(text: string, needle: string): ReactNode {
  if (!needle) return text;
  const i = text.toLowerCase().indexOf(needle);
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark className="bg-transparent text-[#8B2E3A] font-semibold">{text.slice(i, i + needle.length)}</mark>{text.slice(i + needle.length)}</>;
}

export const PANE_HEIGHT = "@min-[1000px]:h-[calc(100dvh-61px)]";

export const InlineMenus = createContext(false);

export function useInlineMenu(open: boolean, menu: React.RefObject<HTMLElement | null>) {
  const inline = useContext(InlineMenus);
  useEffect(() => {
    if (!open || !inline) return;
    let t = 0;
    const show = () => { window.clearTimeout(t); t = window.setTimeout(() => menu.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 80); };
    show();
    const field = menu.current?.parentElement;
    const ro = field ? new ResizeObserver(show) : null;
    if (field) ro?.observe(field);
    return () => { window.clearTimeout(t); ro?.disconnect(); };
  }, [open, inline, menu]);
  return inline;
}

export const placeMenu = (inline: boolean, node: ReactNode) => (inline ? node : createPortal(node, document.body));
export const INLINE_MENU: CSSProperties = { position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, scrollMarginBottom: 12, maxHeight: 320, zIndex: 20 };

export function useFloating(open: boolean, anchor: React.RefObject<HTMLElement | null>, minWidth = 0, maxHeight = 320) {
  const [style, setStyle] = useState<CSSProperties>({ position: "fixed", visibility: "hidden" });
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = anchor.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const vw = window.innerWidth, vh = window.innerHeight;
        const width = Math.min(Math.max(r.width, minWidth), vw - 16);
        const below = vh - r.bottom - 8;
        const room = Math.max(Math.min(maxHeight, 260), Math.min(maxHeight, below - 4));
        const left = Math.min(Math.max(8, r.left), vw - width - 8);
        setStyle({ position: "fixed", left, width, maxHeight: room, top: r.bottom + 4, zIndex: 120 });
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const ro = typeof ResizeObserver !== "undefined" && anchor.current ? new ResizeObserver(place) : null;
    if (ro && anchor.current) ro.observe(anchor.current);
    return () => { cancelAnimationFrame(frame); ro?.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, anchor, minWidth, maxHeight]);
  return style;
}

export type DropdownMulti = { values: string[]; onChange: (v: string[]) => void; allValue: string };

export function Dropdown({ value, onChange, options, placeholder = "Select…", ariaLabel, variant = "field", className, menuWidth = 220, searchable, disabled, invalid, prefix, title, accent, multi }: {
  value: string; onChange: (v: string) => void; options: DropdownOption[]; placeholder?: string; ariaLabel?: string; variant?: Variant; className?: string;
  menuWidth?: number; searchable?: boolean; disabled?: boolean; invalid?: boolean; prefix?: ReactNode; title?: string; accent?: boolean; multi?: DropdownMulti;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const inline = useInlineMenu(open, menu);
  const floating = useFloating(open && !inline, btn, menuWidth);
  const style = inline ? INLINE_MENU : floating;
  const canSearch = searchable ?? options.length > 8;
  const needle = q.trim().toLowerCase();
  const list = useMemo(() => options.filter((o) => !needle || o.label.toLowerCase().includes(needle)), [options, needle]);
  const picked = multi ? options.filter((o) => multi.values.includes(o.value)) : [];
  const current: DropdownOption | undefined = multi
    ? (picked.length === 0 ? options.find((o) => o.value === multi.allValue) : picked.length === 1 ? picked[0] : { value: "__many", label: picked.map((o) => o.label).join(", "), count: picked.every((o) => o.count != null) ? picked.reduce((n, o) => n + (o.count || 0), 0) : null })
    : options.find((o) => o.value === value);
  const isOn = (o: DropdownOption) => (multi ? (multi.values.length === 0 ? o.value === multi.allValue : multi.values.includes(o.value)) : o.value === value);

  const close = useCallback((focus = true) => { setOpen(false); setQ(""); if (focus) btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || menu.current?.contains(t)) return;
      close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);
  const openMenu = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
    if (canSearch) requestAnimationFrame(() => search.current?.focus());
  };
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (o: DropdownOption | undefined) => {
    if (!o || o.disabled) return;
    if (multi) {
      if (o.value === multi.allValue) { multi.onChange([]); close(); return; }
      const next = multi.values.includes(o.value) ? multi.values.filter((v) => v !== o.value) : [...multi.values, o.value];
      const real = options.filter((x) => x.value !== multi.allValue && !x.disabled);
      multi.onChange(real.length > 1 && next.length >= real.length ? [] : next);
      return;
    }
    onChange(o.value);
    close();
  };
  const step = (dir: 1 | -1) => {
    if (list.length === 0) return;
    let i = active;
    for (let n = 0; n < list.length; n++) {
      i = (i + dir + list.length) % list.length;
      if (!list[i].disabled) break;
    }
    setActive(i);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
    else if (e.key === "Enter") { e.preventDefault(); choose(list[active]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(false);
  };

  return (
    <>
      <button ref={btn} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel} title={title}
        onClick={() => (open ? close() : openMenu())} onKeyDown={onKey}
        className={cx("relative inline-flex items-center text-left transition-colors focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed", TRIGGER[variant],
          variant !== "bare" && (open ? "border-[var(--focus)] ring-2 ring-[var(--focus-ring)]" : invalid ? "border-rose-300" : "border-slate-200 hover:border-slate-300 focus-visible:border-[#8B2E3A] focus-visible:ring-2 focus-visible:ring-[#8B2E3A]/15"),
          className)}>
        {prefix}
        <span className={cx("min-w-0 flex-1 truncate", !current && "text-slate-400")}>{current ? current.label : placeholder}</span>
        {current?.count != null && variant !== "bare" && <span className="ml-2 shrink-0 text-[12px] tabular-nums text-slate-400">{current.count.toLocaleString()}</span>}
        <ChevronDown size={15} className={cx("absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none transition-transform duration-150", open && "rotate-180")} />
      </button>
      {open && typeof document !== "undefined" && placeMenu(inline,
        <div ref={menu} style={style} onKeyDown={onKey}
          className={cx("flex flex-col overflow-hidden rounded-xl bg-white animate-[ddIn_120ms_ease-out]", accent ? "border-2 border-[#8B2E3A] shadow-[0_0_0_4px_rgba(139, 46, 58,0.18),0_24px_60px_rgba(0,0,0,0.55)]" : "border border-slate-300 ring-1 ring-black/5 shadow-[0_16px_40px_rgba(15,23,42,0.28)]")}>
          {canSearch && (
            <div className="relative shrink-0 border-b border-slate-100 p-2">
              <Search size={14} className="absolute left-4.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} placeholder="Search…" aria-label="Search options"
                className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:bg-white" />
            </div>
          )}
          <div role="listbox" aria-label={ariaLabel} aria-multiselectable={multi ? true : undefined} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
            {list.length === 0 && <p className="px-3 py-6 text-center text-[12.5px] text-slate-400">No matches</p>}
            {list.map((o, i) => {
              const on = isOn(o);
              const heading = o.group && (i === 0 || list[i - 1].group !== o.group) ? o.group : "";
              return (
                <Fragment key={o.value || `__${i}`}>
                {heading && <p className={cx("px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400", i === 0 ? "pt-1.5" : "mt-1 pt-2.5 border-t border-slate-100")}>{heading}</p>}
                <button type="button" role="option" aria-selected={on} aria-disabled={o.disabled} data-i={i} disabled={o.disabled}
                  onMouseEnter={() => !o.disabled && setActive(i)} onClick={() => choose(o)}
                  className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors",
                    o.disabled ? "cursor-not-allowed text-slate-400" : i === active ? "bg-slate-100 text-slate-900" : "text-slate-700",
                    on && "font-semibold text-slate-900")}>
                  <span className="grid w-4 shrink-0 place-items-center">{on && <Check size={14} strokeWidth={2.5} className="text-[#8B2E3A]" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate tabular-nums">{highlight(o.label, needle)}{o.suffix && <span className="ml-1.5 font-normal text-slate-400">{o.suffix}</span>}</span>
                    {o.hint && <span className="block truncate text-[11.5px] font-normal text-slate-400">{o.hint}</span>}
                  </span>
                  {o.count != null && <span className="shrink-0 text-[12px] tabular-nums text-slate-400">{o.count.toLocaleString()}</span>}
                  {o.tag && <span className="shrink-0 rounded-md border border-slate-200 px-1.5 py-px text-[11px] font-medium text-slate-500">{o.tag}</span>}
                </button>
                </Fragment>
              );
            })}
          </div>
        </div>,
      )}
    </>
  );
}
