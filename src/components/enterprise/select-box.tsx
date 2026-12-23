"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export type SelectGroup<T> = { key: string; label: string; hint?: string; dot?: string; rows: T[] };

const fmt = (v: number) => v.toLocaleString("en-US");
const WIDTH = 316;

export default function SelectBox<T>({ noun, rows, total, max = Infinity, all, load, isPicked, count, onPick, onClear, groups = [], disabled = false }: {
  noun: string; rows: T[]; total: number; max?: number; all?: T[]; load?: (n: number) => Promise<T[] | null>;
  isPicked: (row: T) => boolean; count: number; onPick: (list: T[], replace: boolean) => void; onClear: () => void; groups?: Array<SelectGroup<T>>; disabled?: boolean;
}) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [mode, setMode] = useState("number");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const open = !!pos;
  const everything = Math.min(total, max);
  const pageAll = rows.length > 0 && rows.every(isPicked);
  const some = !pageAll && count > 0;
  const wanted = Math.floor(Number(text));
  const valid = mode !== "number" || (Number.isFinite(wanted) && wanted >= 1);

  useEffect(() => {
    if (!open) return;
    const outside = (t: EventTarget | null) => !(t instanceof Node) || (!box.current?.contains(t) && !btn.current?.contains(t));
    const away = (e: MouseEvent) => { if (outside(e.target)) setPos(null); };
    const scrolled = (e: Event) => { if (outside(e.target)) setPos(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setPos(null); btn.current?.focus(); } };
    const resized = () => setPos(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("scroll", scrolled, true);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("scroll", scrolled, true);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", resized);
    };
  }, [open]);

  const toggle = () => {
    if (open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    setMode("number"); setText(String(Math.min(25, Math.max(1, everything)))); setFailed(false);
    setPos({ left: Math.max(8, Math.min(r.left - 6, window.innerWidth - WIDTH - 8)), top: Math.max(8, Math.min(r.bottom + 8, window.innerHeight - 380)) });
  };

  const apply = async () => {
    if (busy || !valid) return;
    const group = groups.find((g) => g.key === mode);
    if (mode === "page") { onPick(rows, false); setPos(null); return; }
    if (group) { onPick(group.rows, true); setPos(null); return; }
    const n = mode === "all" ? everything : Math.min(wanted, everything);
    setFailed(false);
    let list = all ? all.slice(0, n) : null;
    if (!list && load) { setBusy(true); list = await load(n).catch(() => null); setBusy(false); }
    if (!list) { setFailed(true); return; }
    onPick(list.slice(0, n), true);
    setPos(null);
  };

  const option = (key: string, label: string, chip?: number, extra?: { dot?: string; hint?: string; off?: boolean }) => (
    <label className={cx("flex items-center gap-2.5 min-h-8 text-[13px]", extra?.off ? "opacity-45" : "cursor-pointer", mode === key ? "text-slate-900" : "text-slate-600")}>
      <input type="radio" name="select-how-many" checked={mode === key} disabled={extra?.off} onChange={() => setMode(key)} className="w-4 h-4 shrink-0 accent-[var(--select)]" />
      {extra?.dot && <span className={cx("w-2 h-2 rounded-full", extra.dot)} />}
      <span>{label}</span>
      {extra?.hint && <span className="text-[11.5px] text-slate-400">{extra.hint}</span>}
      {chip != null && <span className="px-1.5 h-5 grid place-items-center rounded bg-slate-100 font-mono text-[11.5px] tabular-nums text-slate-600">{fmt(chip)}</span>}
    </label>
  );

  return (
    <>
      <button ref={btn} type="button" disabled={disabled || total === 0} onClick={(e) => { e.stopPropagation(); toggle(); }} aria-haspopup="dialog" aria-expanded={open}
        aria-label={count > 0 ? `${fmt(count)} ${noun} selected. Change selection` : `Select ${noun}`} title={`Select ${noun}`}
        className={cx("relative w-[18px] h-[18px] rounded-[5px] border grid place-items-center transition-colors shrink-0 align-middle disabled:opacity-50",
          pageAll || some ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "bg-white border-slate-300 hover:border-slate-400")}>
        {pageAll ? <Check size={12} strokeWidth={3} /> : some ? <span className="w-2 h-0.5 bg-current rounded" /> : null}
      </button>
      {pos && createPortal(
        <div ref={box} role="dialog" aria-label={`Select ${noun}`} className="fixed z-[96] rounded-xl border border-slate-200 bg-white text-left font-normal normal-case tracking-normal shadow-2xl" style={{ left: pos.left, top: pos.top, width: WIDTH }}>
          <form noValidate onSubmit={(e) => { e.preventDefault(); void apply(); }}>
            <div className="px-4 pt-3 pb-3 space-y-1 max-h-[310px] overflow-y-auto">
              {option("number", `Select number of ${noun}`)}
              <input type="number" min={1} max={everything} step={1} value={text} autoFocus aria-label={`Number of ${noun}`}
                onFocus={(e) => { setMode("number"); e.target.select(); }} onChange={(e) => setText(e.target.value)}
                className="block ml-[26px] w-[calc(100%-26px)] h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] tabular-nums text-slate-900 focus:outline-none focus:border-slate-400" />
              {total > rows.length && option("page", "Select this page", rows.length)}
              {option("all", everything < total ? "Select the first" : "Select all", everything)}
              {groups.map((g) => <div key={g.key}>{option(g.key, g.label, g.rows.length, { dot: g.dot, hint: g.hint, off: g.rows.length === 0 })}</div>)}
              {failed && <p role="alert" className="text-[12px] text-rose-600">Couldn&apos;t select these. Try again.</p>}
            </div>
            <div className="flex items-center gap-1 px-3 py-2.5 border-t border-slate-200">
              {count > 0 && <button type="button" onClick={() => { onClear(); setPos(null); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear {fmt(count)}</button>}
              <button type="button" onClick={() => setPos(null)} className="ml-auto h-8 px-3 rounded-lg text-[13px] font-medium text-slate-700 hover:bg-slate-100">Cancel</button>
              <button type="submit" disabled={busy || !valid} className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[var(--primary)] text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-50">
                {busy && <Loader2 size={13} className="animate-spin" />}Apply
              </button>
            </div>
          </form>
        </div>, document.body)}
    </>
  );
}
