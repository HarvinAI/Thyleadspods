"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Radar, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { WaterfallBuffer, announceBalance } from "@/components/enterprise/reveal-contact";
import { CREDIT_RATES } from "@/lib/enterprise/pricing";

type Signal = { type: string; title: string; url: string; source: string; snippet: string; publishedAt: string };
type Monitoring = { active: boolean; renewsOn: string; stopReason: string };
type Row = { domain: string; status: "revealed" | "none"; signals: Signal[]; revealedAt: string; monitoring?: Monitoring };
type State = { status: "idle" | "loading" | "revealed" | "none" | "no_credits" | "error"; signals: Signal[]; message: string; monitoring: Monitoring };

const OFF: Monitoring = { active: false, renewsOn: "", stopReason: "" };
const MONTHLY = `${CREDIT_RATES.signalMonitorMonth} credits per company per month`;
const renewLabel = (iso: string) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; };

export const SIGNAL_META: Record<string, { label: string; dot: string; chip: string }> = {
  funding: { label: "Funding", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  acquisition: { label: "M&A", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 border-violet-200" },
  hiring: { label: "Hiring", dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700 border-sky-200" },
  layoff: { label: "Layoffs", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 border-rose-200" },
  scaling: { label: "Expansion", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700 border-amber-200" },
};

const known = new Map<string, Row | null>();
const listeners = new Map<string, Set<(r: Row | null) => void>>();
const queued = new Map<string, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  for (const [actor, set] of queued) {
    queued.delete(actor);
    const list = Array.from(set);
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100);
      fetch(`/api/enterprise/signals?actor=${encodeURIComponent(actor)}&domains=${encodeURIComponent(chunk.join(","))}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { revealed?: Row[] } | null) => {
          const by = new Map<string, Row>((j?.revealed || []).map((r) => [r.domain, r]));
          for (const d of chunk) { const row = by.get(d) || null; known.set(d, row); listeners.get(d)?.forEach((fn) => fn(row)); }
        })
        .catch(() => undefined);
    }
  }
}

function watch(actor: string, domain: string, fn: (r: Row | null) => void) {
  const set = listeners.get(domain) || new Set();
  set.add(fn);
  listeners.set(domain, set);
  if (known.has(domain)) fn(known.get(domain) || null);
  else {
    const q = queued.get(actor) || new Set<string>();
    q.add(domain);
    queued.set(actor, q);
    if (!timer) timer = setTimeout(flush, 60);
  }
  return () => { set.delete(fn); };
}

const cleanDomain = (d: string) => String(d || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const when = (iso: string) => {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? `${days}d ago` : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export function publishSignals(domain: string, status: "revealed" | "none", signals: Signal[], revealedAt?: string, monitoring?: Monitoring) {
  const d = cleanDomain(domain);
  if (!d) return;
  const row: Row = { domain: d, status, signals: signals || [], revealedAt: revealedAt || new Date().toISOString(), monitoring: monitoring || known.get(d)?.monitoring || OFF };
  known.set(d, row);
  listeners.get(d)?.forEach((fn) => fn(row));
}

function useSignals(domain: string) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const d = cleanDomain(domain);
  const [st, setSt] = useState<State>({ status: "idle", signals: [], message: "", monitoring: OFF });
  useEffect(() => {
    if (!actor || !d) return;
    return watch(actor, d, (row) => {
      if (!row) return;
      setSt({ status: row.status, signals: row.signals || [], message: "", monitoring: row.monitoring || OFF });
    });
  }, [actor, d]);
  const send = async (payload: Record<string, unknown>) => {
    if (!actor || st.status === "loading") return;
    const before = st;
    setSt({ ...st, status: "loading", message: "" });
    const r = await fetch("/api/enterprise/signals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, domain: d, ...payload }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j) { setSt({ ...before, message: "Network error. Try again." }); return; }
    if (typeof j.balance === "number") announceBalance(j.balance);
    if (j.status === "revealed" || j.status === "none") { publishSignals(d, j.status, j.signals || [], j.revealedAt, j.monitoring || OFF); setSt({ status: j.status, signals: j.signals || [], message: "", monitoring: j.monitoring || OFF }); return; }
    setSt({ ...before, status: before.status === "idle" ? j.status : before.status, message: j.message || "Something went wrong. Try again." });
  };
  return { st, start: (name: string) => send({ name }), stop: () => send({ action: "stop" }) };
}

function SignalList({ signals }: { signals: Signal[] }) {
  return (
    <ul className="divide-y divide-slate-100">
      {signals.map((s, i) => {
        const m = SIGNAL_META[s.type] || { label: s.type, dot: "bg-slate-400", chip: "bg-slate-50 text-slate-600 border-slate-200" };
        return (
          <li key={`${s.url}-${i}`} className="py-2.5 flex gap-3 min-w-0">
            <span className={cx("shrink-0 inline-flex h-6 items-center rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap", m.chip)}>{m.label}</span>
            <div className="min-w-0 flex-1">
              <a href={s.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-slate-800 hover:text-[#8B2E3A] hover:underline line-clamp-2">{s.title}</a>
              <p className="text-[11.5px] text-slate-500 mt-0.5 flex items-center gap-1">{[s.source, when(s.publishedAt)].filter(Boolean).join(" · ")}<ExternalLink size={10} /></p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Dots({ signals }: { signals: Signal[] }) {
  const types = Array.from(new Set(signals.map((s) => s.type)));
  return <span className="flex -space-x-0.5">{types.map((t) => <span key={t} className={cx("w-2 h-2 rounded-full ring-2 ring-white", SIGNAL_META[t]?.dot || "bg-slate-400")} />)}</span>;
}

function MonitorControl({ st, start, stop, name, compact }: { st: State; start: (name: string) => void; stop: () => void; name: string; compact?: boolean }) {
  if (st.monitoring.active) {
    return (
      <span className={cx("inline-flex items-center gap-2 text-slate-500", compact ? "text-[11.5px]" : "text-[12px]")}>
        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Monitoring</span>
        {st.monitoring.renewsOn && <span>renews {renewLabel(st.monitoring.renewsOn)}</span>}
        <button type="button" onClick={(e) => { e.stopPropagation(); stop(); }} className="font-semibold text-slate-600 hover:text-rose-600 underline-offset-2 hover:underline">Stop</button>
      </span>
    );
  }
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); start(name); }} title={`Track hiring, layoff, M&A, funding and expansion news, checked daily · ${MONTHLY}`}
      className={cx("inline-flex items-center gap-1.5 rounded-md border font-semibold whitespace-nowrap border-[#8B2E3A]/40 text-[#8B2E3A] bg-[#FBF2F4] hover:bg-[#F5E3E6]", compact ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[12.5px]")}>
      <Radar size={compact ? 12 : 13} />{compact ? "Monitor" : `Monitor signals · ${CREDIT_RATES.signalMonitorMonth} credits/month`}
    </button>
  );
}

export function RevealSignalsCell({ domain, name }: { domain: string; name: string }) {
  const { st, start, stop } = useSignals(domain);
  const [open, setOpen] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !pop.current?.contains(t)) setOpen(null); };
    const close = (e: Event) => { if (e.target instanceof Node && pop.current?.contains(e.target)) return; setOpen(null); };
    document.addEventListener("mousedown", h);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", h); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);
  if (st.status === "loading") return <WaterfallBuffer kind="signal" />;
  if (st.signals.length > 0) {
    return (
      <div ref={ref} className="relative inline-block">
        <button type="button" onClick={(e) => {
          e.stopPropagation();
          if (open) { setOpen(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          const w = Math.min(380, window.innerWidth - 16);
          const below = window.innerHeight - r.bottom > 340 || r.top < 340;
          const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
          setOpen(below ? { top: r.bottom + 6, left } : { bottom: window.innerHeight - r.top + 6, left });
        }}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-slate-200 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap">
          {st.monitoring.active && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Monitoring" />}
          <Dots signals={st.signals} />{st.signals.length} signal{st.signals.length === 1 ? "" : "s"}
        </button>
        {open && typeof document !== "undefined" && createPortal(
          <div ref={pop} onClick={(e) => e.stopPropagation()} style={{ top: open.top, bottom: open.bottom, left: open.left }} className="fixed z-[95] w-[380px] max-w-[calc(100vw-16px)] rounded-xl border border-slate-200 bg-white shadow-xl p-3 text-left">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[13px] font-semibold text-slate-900">Signals · {name}</p>
              <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} /></button>
            </div>
            <div className="max-h-[300px] overflow-y-auto"><SignalList signals={st.signals} /></div>
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <MonitorControl st={st} start={start} stop={stop} name={name} compact />
              {st.message && <span className="text-[11.5px] text-amber-700 truncate" title={st.message}>{st.message}</span>}
            </div>
          </div>,
          document.body,
        )}
      </div>
    );
  }
  if (st.monitoring.active || st.status === "none") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-400" title={st.message || (st.monitoring.active ? "No news found yet. Checked daily while monitoring is on." : "No news found when this company was last checked.")}>
        {st.monitoring.active && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
        Not available
        <button type="button" onClick={(e) => { e.stopPropagation(); start(name); }}
          title={st.monitoring.active ? "Check for news now" : `Check for news again. Restarts monitoring at ${MONTHLY} unless this month is already paid.`}
          className="underline underline-offset-2 text-slate-500 hover:text-[#8B2E3A]">Retry</button>
      </span>
    );
  }
  return (
    <span title={st.message || undefined} className={cx(st.message && "[&>button]:border-amber-300 [&>button]:bg-amber-50 [&>button]:text-amber-700")}>
      <MonitorControl st={st} start={start} stop={stop} name={name} compact />
    </span>
  );
}

export function RevealSignalsPanel({ domain, name }: { domain: string; name: string }) {
  const { st, start, stop } = useSignals(domain);
  return (
    <div className="mt-4 rounded-xl border border-slate-200 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-slate-900 flex items-center gap-2"><Radar size={15} className="text-[#8B2E3A]" />News signals</p>
          <p className="text-[12px] text-slate-500">Hiring, layoffs, M&amp;A, funding and expansion, checked daily while monitoring is on. {MONTHLY}. Stop anytime.</p>
        </div>
        {st.status === "loading" ? <WaterfallBuffer kind="signal" /> : <MonitorControl st={st} start={start} stop={stop} name={name} />}
      </div>
      {st.signals.length > 0 && <div className="mt-2 max-h-[420px] overflow-y-auto pr-1 rounded-lg"><SignalList signals={st.signals} /></div>}
      {st.signals.length === 0 && st.monitoring.active && st.status !== "loading" && <p className="mt-2 text-[12.5px] text-slate-500">No news yet. Harvin checks this company every day.</p>}
      {st.message && <p className="mt-2 text-[12.5px] text-amber-700">{st.message}</p>}
    </div>
  );
}
