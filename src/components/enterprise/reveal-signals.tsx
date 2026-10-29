"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Radar, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { WaterfallBuffer, announceBalance } from "@/components/enterprise/reveal-contact";

type Signal = { type: string; title: string; url: string; source: string; snippet: string; publishedAt: string };
type Row = { domain: string; status: "revealed" | "none"; signals: Signal[]; revealedAt: string };
type State = { status: "idle" | "loading" | "revealed" | "none" | "no_credits" | "error"; signals: Signal[]; message: string };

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

export function publishSignals(domain: string, status: "revealed" | "none", signals: Signal[], revealedAt?: string) {
  const d = cleanDomain(domain);
  if (!d) return;
  const row: Row = { domain: d, status, signals: signals || [], revealedAt: revealedAt || new Date().toISOString() };
  known.set(d, row);
  listeners.get(d)?.forEach((fn) => fn(row));
}

function useSignals(domain: string) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const d = cleanDomain(domain);
  const [st, setSt] = useState<State>({ status: "idle", signals: [], message: "" });
  useEffect(() => {
    if (!actor || !d) return;
    return watch(actor, d, (row) => {
      if (!row) return;
      setSt({ status: row.status, signals: row.signals || [], message: "" });
    });
  }, [actor, d]);
  const run = async (name: string) => {
    if (!actor || st.status === "loading") return;
    setSt({ status: "loading", signals: [], message: "" });
    const r = await fetch("/api/enterprise/signals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, domain: d, name }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j) { setSt({ status: "error", signals: [], message: "Network error. Try again." }); return; }
    if (typeof j.balance === "number") announceBalance(j.balance);
    if (j.status === "revealed" || j.status === "none") {
      const row: Row = { domain: d, status: j.status, signals: j.signals || [], revealedAt: j.revealedAt || new Date().toISOString() };
      known.set(d, row);
      listeners.get(d)?.forEach((fn) => fn(row));
    }
    setSt({ status: j.status, signals: j.signals || [], message: j.message || "" });
  };
  return { st, run, canRun: !!(d || actor) };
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
              <a href={s.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-slate-800 hover:text-[#C94C1E] hover:underline line-clamp-2">{s.title}</a>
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

export function RevealSignalsCell({ domain, name }: { domain: string; name: string }) {
  const { st, run } = useSignals(domain);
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
  if (st.status === "none") return <span className="text-[12px] text-slate-400" title="No hiring, layoff, M&A, funding or expansion news in the last 60 days">None</span>;
  if (st.status === "revealed") {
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
          <Dots signals={st.signals} />{st.signals.length} signal{st.signals.length === 1 ? "" : "s"}
        </button>
        {open && typeof document !== "undefined" && createPortal(
          <div ref={pop} onClick={(e) => e.stopPropagation()} style={{ top: open.top, bottom: open.bottom, left: open.left }} className="fixed z-[95] w-[380px] max-w-[calc(100vw-16px)] rounded-xl border border-slate-200 bg-white shadow-xl p-3 text-left">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[13px] font-semibold text-slate-900">Signals · {name}</p>
              <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} /></button>
            </div>
            <div className="max-h-[300px] overflow-y-auto"><SignalList signals={st.signals} /></div>
          </div>,
          document.body,
        )}
      </div>
    );
  }
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); void run(name); }} title={st.message || "Reveal hiring, layoff, M&A, funding and expansion news · 1 credit, only if something is found"}
      className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[12px] font-semibold whitespace-nowrap",
        st.status === "error" || st.status === "no_credits" ? "border-amber-300 bg-amber-50 text-amber-700" : "border-[#C94C1E]/40 text-[#C94C1E] bg-[#FEF6F1] hover:bg-[#FBE7DB]")}>
      <Radar size={12} />{st.status === "no_credits" ? "No credits" : st.status === "error" ? "Retry" : "Reveal"}
    </button>
  );
}

export function RevealSignalsPanel({ domain, name }: { domain: string; name: string }) {
  const { st, run } = useSignals(domain);
  return (
    <div className="mt-4 rounded-xl border border-slate-200 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-slate-900 flex items-center gap-2"><Radar size={15} className="text-[#C94C1E]" />News signals</p>
          <p className="text-[12px] text-slate-500">Hiring, layoffs, M&amp;A, funding and expansion in the last 60 days.</p>
        </div>
        {st.status === "loading" ? <WaterfallBuffer kind="signal" />
          : st.status === "revealed" || st.status === "none" ? null
            : <button type="button" onClick={() => void run(name)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#C94C1E]/40 bg-[#FEF6F1] text-[12.5px] font-semibold text-[#C94C1E] hover:bg-[#FBE7DB]"><Radar size={13} />Reveal signals · 1 credit</button>}
      </div>
      {st.status === "revealed" && <div className="mt-2"><SignalList signals={st.signals} /></div>}
      {st.status === "none" && <p className="mt-2 text-[12.5px] text-slate-500">No hiring, layoff, M&amp;A, funding or expansion news in the last 60 days. No credits used.</p>}
      {(st.status === "error" || st.status === "no_credits") && <p className="mt-2 text-[12.5px] text-amber-700">{st.message}</p>}
    </div>
  );
}
