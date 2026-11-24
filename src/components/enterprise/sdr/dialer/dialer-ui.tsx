"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ClipboardPaste, Copy, Delete, MoreHorizontal, Phone, X } from "lucide-react";
import { looksDialable, pastedNumber, toE164 } from "@/lib/dialer-number";
import { cx } from "@/components/enterprise/head/kit";

export const BRAND = "#C94C1E";

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

export function fmtDuration(sec: number): string {
  const s = Math.round(sec);
  if (s <= 0) return "-";
  const m = Math.floor(s / 60), r = s % 60;
  return m > 0 ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`;
}

export function fmtTalk(sec: number): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

export function istDayKey(t: number): string {
  return new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function when(iso: string | null): string {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "-";
  const today = istDayKey(Date.now());
  const day = istDayKey(t);
  if (day === today) return new Date(t).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  if (day === istDayKey(Date.now() - 86_400_000)) return "Yesterday";
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function longWhen(iso: string | null): string {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

const OUTCOME_TONE: Record<string, string> = {
  Connected: "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Left Voicemail": "bg-orange-50 text-orange-600 border-orange-200",
  "No Answer": "bg-slate-100 text-slate-600 border-slate-200",
  "Not Interested": "bg-rose-50 text-rose-600 border-rose-200",
  "Meeting Booked": "bg-teal-50 text-teal-700 border-teal-200",
  "Call Back Later": "bg-amber-50 text-amber-700 border-amber-200",
  "Wrong Number": "bg-slate-100 text-slate-500 border-slate-200",
  Gatekeeper: "bg-sky-50 text-sky-700 border-sky-200",
};

export function outcomeTone(o: string): string {
  return OUTCOME_TONE[o] || "bg-slate-100 text-slate-600 border-slate-200";
}

export function OutcomeChip({ outcome }: { outcome: string }) {
  return <span className={cx("inline-flex items-center px-2 py-0.5 rounded-md border text-[11.5px] font-semibold whitespace-nowrap", outcomeTone(outcome))}>{outcome}</span>;
}

export function IntentChip({ intent }: { intent: string }) {
  const tone = intent === "High Intent" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
    : intent === "Priority" ? "bg-rose-50 text-rose-600 border-rose-200"
      : "bg-slate-100 text-slate-600 border-slate-200";
  return <span className={cx("inline-flex items-center px-2 py-0.5 rounded-md border text-[11.5px] font-semibold whitespace-nowrap", tone)}>{intent}</span>;
}

export function Modal({ title, subtitle, onClose, children, footer, width = 520 }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-h-[88vh] flex flex-col" style={{ maxWidth: width }}>
        <header className="flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-lg grid place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"><X size={16} /></button>
        </header>
        <div className="px-5 py-4 overflow-auto min-h-0">{children}</div>
        {footer && <footer className="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2 flex-wrap">{footer}</footer>}
      </div>
    </div>
  );
}

export function Kebab({ items, label = "More actions" }: { items: Array<{ label: string; onClick: () => void; danger?: boolean; disabled?: boolean }>; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-label={label} onClick={() => setOpen((o) => !o)} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100">
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            {items.map((it) => (
              <button key={it.label} type="button" disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}
                className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent", it.danger ? "text-rose-600" : "text-slate-700")}>
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function Dropdown({ value, options, onChange, className, icon }: { value: string; options: string[]; onChange: (v: string) => void; className?: string; icon?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cx("relative", className)}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="w-full inline-flex items-center justify-between gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:border-slate-300">
        <span className="inline-flex items-center gap-2 truncate">{icon}{value}</span>
        <ChevronDown size={14} className="text-slate-400 shrink-0" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 min-w-full w-max max-w-[260px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
            {options.map((o) => (
              <button key={o} type="button" onClick={() => { onChange(o); setOpen(false); }}
                className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", o === value ? "font-semibold text-slate-900" : "text-slate-700")}>
                {o}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const KEYS: Array<[string, string]> = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "+"], ["#", ""]];

export function IosKeypad({ onDial, onDigit, inCall = false, hint, initial = "", autoFocus = false, busyLabel }: {
  onDial: (number: string) => Promise<void> | void; onDigit?: (d: string) => void; inCall?: boolean; hint?: ReactNode; initial?: string; autoFocus?: boolean; busyLabel?: string;
}) {
  const [number, setNumber] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const dialled = toE164(number);
  const ready = inCall ? false : looksDialable(number);

  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const say = (msg: string) => { setFlash(msg); window.setTimeout(() => setFlash(""), 1600); };

  const acceptPasted = (text: string) => {
    const found = pastedNumber(text);
    if (!found) { setError("No phone number found in the pasted text."); return; }
    setError("");
    setNumber(found);
    say("Pasted");
  };

  const press = (d: string) => {
    setError("");
    setNumber((n) => n + d);
    if (inCall) onDigit?.(d);
  };

  async function pasteFromClipboard() {
    try { acceptPasted(await navigator.clipboard.readText()); }
    catch { input.current?.focus(); setError("Press ⌘V to paste."); }
  }

  async function copyNumber() {
    const text = dialled || number;
    if (!text) return;
    try { await navigator.clipboard.writeText(text); say("Copied"); }
    catch { input.current?.select(); setError("Press ⌘C to copy."); }
  }

  async function ring() {
    if (!ready || busy) return;
    setBusy(true); setError("");
    try { await onDial(dialled || number.trim()); setNumber(""); }
    catch { setError("Couldn't place the call. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="w-full max-w-[300px] mx-auto">
      <div className="h-14 flex flex-col items-center justify-center">
        <input ref={input} value={number}
          onChange={(e) => { setError(""); setNumber(e.target.value.replace(/[^0-9+*#()\-.\s]/g, "")); }}
          onPaste={(e) => { const t = e.clipboardData.getData("text"); if (!t.trim()) return; e.preventDefault(); acceptPasted(t); }}
          onKeyDown={(e) => { if (e.key === "Enter") void ring(); }}
          inputMode="tel" autoComplete="tel" spellCheck={false} aria-label="Phone number" placeholder={inCall ? "Tones" : "Enter a number"}
          className="w-full bg-transparent text-center text-[26px] font-light tracking-wide text-slate-900 tabular-nums leading-none outline-none placeholder:text-slate-300 placeholder:font-light" />
        {dialled && dialled !== number && !inCall && <p className="text-[11px] text-slate-400 mt-1 tabular-nums">Will dial {dialled}</p>}
      </div>
      <div className="flex items-center justify-center gap-1.5 -mt-1">
        <button type="button" onClick={() => void pasteFromClipboard()} title="Paste a number from the clipboard"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[#C94C1E] hover:bg-slate-100"><ClipboardPaste size={12} /> Paste</button>
        {number && (
          <button type="button" onClick={() => void copyNumber()} title="Copy this number"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[#C94C1E] hover:bg-slate-100"><Copy size={12} /> Copy</button>
        )}
        {number && (
          <button type="button" onClick={() => { setNumber(""); setError(""); input.current?.focus(); }} title="Clear"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-rose-600 hover:bg-slate-100">Clear</button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3 mt-2 justify-items-center">
        {KEYS.map(([k, sub]) => (
          <button key={k} type="button" onClick={() => press(k)}
            onContextMenu={k === "0" ? (e) => { e.preventDefault(); press("+"); } : undefined}
            title={k === "0" ? "Right-click for +" : undefined}
            className="w-[64px] h-[64px] rounded-full bg-slate-100 hover:bg-slate-200 active:bg-slate-300 transition-colors flex flex-col items-center justify-center leading-none">
            <span className="text-[24px] font-normal text-slate-900">{k}</span>
            {sub && <span className="text-[9px] font-semibold tracking-[0.12em] text-slate-500 mt-0.5">{sub}</span>}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 text-[11.5px] text-rose-600 text-center">{error}</p>}
      {!error && flash && <p className="mt-3 text-[11.5px] font-semibold text-emerald-600 text-center">{flash}</p>}
      <div className="grid grid-cols-3 items-center mt-4 justify-items-center">
        <span />
        {inCall ? <span /> : (
          <button type="button" onClick={() => void ring()} disabled={!ready || busy} title={ready ? "Call" : "Enter a full number"}
            className="w-[64px] h-[64px] rounded-full bg-emerald-500 hover:bg-emerald-600 text-white grid place-items-center shadow-sm disabled:bg-slate-200 disabled:text-slate-400 transition-colors">
            {busy ? <span className="text-[10px] font-semibold">{busyLabel || "..."}</span> : <Phone size={24} />}
          </button>
        )}
        <button type="button" onClick={() => setNumber((n) => n.slice(0, -1))} title="Delete"
          className={cx("p-2 rounded-full text-slate-500 hover:bg-slate-100", number ? "" : "invisible")}><Delete size={22} /></button>
      </div>
      {hint && <p className="mt-3 text-[11px] text-slate-400 text-center leading-snug">{hint}</p>}
    </div>
  );
}

export function KeypadModal({ onClose, onDial, onDigit, inCall, busyLabel, hint, initial = "" }: {
  onClose: () => void; onDial: (number: string) => Promise<void> | void; onDigit?: (d: string) => void; inCall: boolean; busyLabel?: string; hint?: ReactNode; initial?: string;
}) {
  return (
    <Modal title={inCall ? "Keypad" : "New call"} subtitle={inCall ? "Tones are sent to the live call." : undefined} onClose={onClose} width={340}>
      <IosKeypad onDial={onDial} onDigit={onDigit} inCall={inCall} hint={inCall ? undefined : hint} initial={initial} autoFocus busyLabel={busyLabel} />
    </Modal>
  );
}

export function Toast({ message, tone = "slate", onClose }: { message: string; tone?: "slate" | "red" | "green"; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 5000);
    return () => window.clearTimeout(t);
  }, [message, onClose]);
  return (
    <div className={cx("fixed z-[95] bottom-5 right-5 max-w-[min(420px,92vw)] rounded-xl px-4 py-3 shadow-xl text-[13px] font-medium text-white flex items-start gap-3",
      tone === "red" ? "bg-rose-600" : tone === "green" ? "bg-emerald-600" : "bg-slate-900")}>
      <span className="flex-1">{message}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><X size={14} /></button>
    </div>
  );
}

export function CompanyLogo({ domain, name, size = 22 }: { domain: string; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const letter = (name || domain || "?").trim()[0]?.toUpperCase() || "?";
  if (!domain || failed) {
    return <span className="inline-grid place-items-center rounded-md bg-blue-600 text-white font-bold shrink-0" style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}>{letter}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`https://logo.clearbit.com/${encodeURIComponent(domain)}`} alt="" width={size} height={size} onError={() => setFailed(true)} className="rounded-md shrink-0 object-contain bg-white" style={{ width: size, height: size }} />
  );
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
