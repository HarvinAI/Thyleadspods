"use client";

import { notifyTask } from "@/lib/enterprise/task-alerts";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Clock, Coins, Copy, Flag, Loader2, Lock, Mail, Phone } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { CellLoading } from "@/components/enterprise/cell-loading";
import { cx } from "@/components/enterprise/head/kit";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";
import { contactKeyOf, costLabel, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";

type Wallet = { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; teamBalance?: number; scoped?: "member" | "head" | ""; periodKey: string; tier?: string };

const STALE_MS = 15_000;
const credits: { actor: string; wallet: Wallet | null; at: number; inflight: Promise<void> | null; recheck: ReturnType<typeof setTimeout> | null } = { actor: "", wallet: null, at: 0, inflight: null, recheck: null };
const creditSubs = new Set<() => void>();
const emitCredits = () => { for (const f of creditSubs) f(); };

export function refreshCredits(actor = credits.actor): Promise<void> {
  const who = String(actor || "").trim().toLowerCase();
  if (!who) return Promise.resolve();
  if (credits.inflight && credits.actor === who) return credits.inflight;
  if (credits.actor !== who) { credits.actor = who; credits.wallet = null; emitCredits(); }
  const p = fetch(`/api/enterprise/credits?actor=${encodeURIComponent(who)}&brief=1`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { if (credits.actor === who && j?.wallet) { credits.wallet = j.wallet as Wallet; credits.at = Date.now(); emitCredits(); } })
    .catch(() => undefined)
    .finally(() => { if (credits.inflight === p) credits.inflight = null; });
  credits.inflight = p;
  return p;
}

export function useCredits(): Wallet | null {
  const { user } = useAuth();
  const who = String(user?.email || "").toLowerCase();
  const wallet = useSyncExternalStore(
    (f) => { creditSubs.add(f); return () => { creditSubs.delete(f); }; },
    () => (credits.actor === who ? credits.wallet : null),
    () => null,
  );
  useEffect(() => {
    if (!who) return;
    if (credits.actor !== who || !credits.wallet || Date.now() - credits.at > STALE_MS) void refreshCredits(who);
    const onFocus = () => { if (document.visibilityState === "visible" && Date.now() - credits.at > STALE_MS) void refreshCredits(who); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const tick = setInterval(onFocus, 60_000);
    return () => { window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); clearInterval(tick); };
  }, [who]);
  return wallet;
}

export function CreditsBadge({ className }: { className?: string }) {
  const w = useCredits();
  if (!w) return null;
  const low = w.balance < 20;
  return (
    <span title={`${w.allowanceLeft.toLocaleString()} of ${w.monthlyAllowance.toLocaleString()} monthly credits left${w.topupLeft ? ` + ${w.topupLeft.toLocaleString()} top-up` : ""}. A verified email costs ${creditsLabel(CREDIT_RATES.verifiedEmail)}, a phone ${creditsLabel(CREDIT_RATES.phone)}.`}
      className={cx("inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-[12.5px] font-semibold tabular-nums whitespace-nowrap", low ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-700", className)}>
      <Coins size={14} className={low ? "text-amber-600" : "text-[#8B2E3A]"} />
      {w.balance.toLocaleString()} credits
    </span>
  );
}

export const DATA_PAGE = /^\/(data-building|active-tal|leads|accounts|watchlists?|intelligence|signals)(\/|$)/;

export function CreditsPill({ compact }: { compact?: boolean } = {}) {
  const w = useCredits();
  if (!w) return null;
  const low = w.balance < 20;
  const usedPct = w.monthlyAllowance ? Math.min(100, Math.round(((w.monthlyAllowance - w.allowanceLeft) / w.monthlyAllowance) * 100)) : 0;
  if (compact) {
    return (
      <div title={`${w.allowanceLeft.toLocaleString()} of ${w.monthlyAllowance.toLocaleString()} monthly credits left${w.topupLeft ? `, plus ${w.topupLeft.toLocaleString()} top-up credits` : ""}. A verified email costs ${creditsLabel(CREDIT_RATES.verifiedEmail)}, a phone ${creditsLabel(CREDIT_RATES.phone)}. Nothing is charged when nothing is found.`}
        className={cx("inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[12px] whitespace-nowrap", low ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-800")}>
        <span className="tabular-nums font-semibold">{w.balance.toLocaleString()}</span><span className={low ? "text-amber-700" : "text-slate-500"}>credits</span>
      </div>
    );
  }
  return (
    <div title={`A verified email costs ${creditsLabel(CREDIT_RATES.verifiedEmail)}, a phone ${creditsLabel(CREDIT_RATES.phone)}. Nothing is charged when nothing is found.${w.topupLeft ? ` Includes ${w.topupLeft.toLocaleString()} top-up credits.` : ""}`}
      className={cx("flex items-center gap-3 h-11 pl-2 pr-4 rounded-xl border shadow-sm", low ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white")}>
      <span className={cx("w-8 h-8 rounded-lg grid place-items-center shrink-0", low ? "bg-amber-500 text-white" : "bg-[#8B2E3A] text-white")}><Coins size={16} /></span>
      <span className="leading-tight">
        <span className={cx("block text-[16px] font-bold tabular-nums", low ? "text-amber-800" : "text-slate-900")}>{w.balance.toLocaleString()} <span className="text-[12px] font-semibold text-slate-500">credits</span></span>
        <span className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
          <span className="w-14 h-1 rounded-full bg-slate-200 overflow-hidden"><span className={cx("block h-full rounded-full", low ? "bg-amber-500" : "bg-[#8B2E3A]")} style={{ width: `${100 - usedPct}%` }} /></span>
          {w.allowanceLeft.toLocaleString()} of {w.monthlyAllowance.toLocaleString()} this month
        </span>
      </span>
    </div>
  );
}

type State = { status: "idle" | "queued" | "loading" | "revealed" | "pending" | "not_found" | "no_credits" | "error"; value: string; message: string; flag?: string };

export const WATERFALL = ["Harvin database", "Verified sources", "Deep search"];
const STEP_AT = [0, 1800, 6000];

export function WaterfallBuffer({ kind, className, since }: { kind: RevealKind | "signal"; className?: string; since?: number }) {
  const [start] = useState(() => since || Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(t);
  }, []);
  const steps = kind === "signal" ? ["Scanning news", "Reading articles", "Classifying signals"] : WATERFALL;
  const elapsed = now - start;
  const step = STEP_AT.filter((at) => elapsed >= at).length - 1;
  return (
    <span className={cx("inline-flex items-center gap-2 h-7 px-2.5 rounded-md border border-[#8B2E3A]/30 bg-[#FBF2F4] text-[12px] font-semibold text-[#70232E] whitespace-nowrap", className)}
      title={steps.map((s, i) => `${i + 1}. ${s}`).join("  →  ")} role="status" aria-live="polite">
      <Loader2 size={12} className="animate-spin shrink-0" />
      <span className="flex items-center gap-0.5" aria-hidden>
        {steps.map((s, i) => <span key={s} className={cx("h-1.5 w-3 rounded-full transition-colors", i < step ? "bg-[var(--select-fill)]" : i === step ? "bg-[var(--select-fill)] animate-pulse" : "bg-[#8B2E3A]/20")} />)}
      </span>
      <span>{steps[Math.max(0, step)]}…</span>
    </span>
  );
}
type Known = { kind: RevealKind; status: string; value: string; flag?: string };

const known = new Map<string, Known[]>();
const listeners = new Map<string, Set<(rows: Known[]) => void>>();
const queued = new Map<string, Set<string>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  flushTimer = null;
  for (const [actor, keys] of queued) {
    queued.delete(actor);
    const list = Array.from(keys);
    for (let i = 0; i < list.length; i += 80) {
      const chunk = list.slice(i, i + 80);
      fetch(`/api/enterprise/reveal?actor=${encodeURIComponent(actor)}&keys=${encodeURIComponent(chunk.join(","))}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { revealed?: Array<{ contactKey: string } & Known> } | null) => {
          const by = new Map<string, Known[]>();
          for (const k of chunk) by.set(k, []);
          for (const r of j?.revealed || []) by.get(r.contactKey)?.push({ kind: r.kind, status: r.status, value: r.value, flag: r.flag || "" });
          for (const [k, rows] of by) { known.set(k, rows); listeners.get(k)?.forEach((fn) => fn(rows)); }
        })
        .catch(() => undefined);
    }
  }
}

function watchKey(actor: string, key: string, fn: (rows: Known[]) => void): () => void {
  const set = listeners.get(key) || new Set();
  set.add(fn);
  listeners.set(key, set);
  const cached = known.get(key);
  if (cached) fn(cached);
  else {
    const q = queued.get(actor) || new Set<string>();
    q.add(key);
    queued.set(actor, q);
    if (!flushTimer) flushTimer = setTimeout(flush, 60);
  }
  return () => { set.delete(fn); };
}

function remember(key: string, row: Known) {
  const rows = (known.get(key) || []).filter((r) => r.kind !== row.kind);
  rows.push(row);
  known.set(key, rows);
}

export function publishReveal(key: string, kind: RevealKind, status: string, value: string, flag = "") {
  if (!key) return;
  remember(key, { kind, status, value, flag });
  const rows = known.get(key) || [];
  listeners.get(key)?.forEach((fn) => fn(rows));
}

export function knownReveal(key: string, kind: RevealKind): { status: string; value: string } | null {
  const row = (known.get(key) || []).find((r) => r.kind === kind);
  return row ? { status: row.status, value: row.value } : null;
}

export function announceBalance(balance: number) {
  if (!Number.isFinite(balance)) return;
  if (credits.wallet) { credits.wallet = { ...credits.wallet, balance }; emitCredits(); }
  if (credits.recheck) clearTimeout(credits.recheck);
  credits.recheck = setTimeout(() => { credits.recheck = null; credits.at = 0; void refreshCredits(); }, 1500);
}

export function RevealContact({ kind, value, contact, projectId, className }: {
  kind: RevealKind; value?: string; contact: RevealInput; projectId?: string; className?: string;
}) {
  const { user } = useAuth();
  const [st, setSt] = useState<State>({ status: value ? "revealed" : "idle", value: value || "", message: "" });
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const actor = user?.email || "";
  const key = contactKeyOf(contact);
  const cost = costLabel(kind);
  const wallet = useCredits();
  const freePlan = wallet?.tier === "free";

  const shown = useRef(true);
  useEffect(() => { shown.current = true; return () => { shown.current = false; if (timer.current) clearInterval(timer.current); }; }, []);


  const poll = useCallback(() => {
    if (timer.current || !actor || !key) return;
    const started = Date.now();
    timer.current = setInterval(async () => {
      if (Date.now() - started > 20 * 60_000) { if (timer.current) clearInterval(timer.current); timer.current = null; return; }
      const j = await fetch(`/api/enterprise/reveal?actor=${encodeURIComponent(actor)}&keys=${encodeURIComponent(key)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      const row = (j?.revealed || []).find((r: { kind: string }) => r.kind === kind) as { status: string; value: string } | undefined;
      if (!row || row.status === "pending") return;
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
      if (j?.wallet) announceBalance(j.wallet.balance);
      remember(key, { kind, status: row.status, value: row.value });
      setSt(row.status === "revealed" ? { status: "revealed", value: row.value, message: "" } : { status: "not_found", value: "", message: `No ${kind === "email" ? "email" : "phone number"} found. Credits refunded.` });
    }, 15_000);
  }, [actor, key, kind]);

  useEffect(() => {
    if (value || !key || !actor) return;
    return watchKey(actor, key, (rows) => {
      const row = rows.find((r) => r.kind === kind);
      if (!row) return;
      if (row.status === "revealed" && row.value) setSt({ status: "revealed", value: row.value, message: "", flag: row.flag || "" });
      else if (row.status === "pending") { setSt({ status: "pending", value: "", message: "" }); poll(); }
      else if (row.status === "not_found" || row.status === "invalid") setSt({ status: "not_found", value: "", message: row.status === "invalid" ? "Marked invalid. Credits refunded." : "" });
      else if (row.status === "queued") setSt({ status: "queued", value: "", message: "" });
      else if (row.status === "loading") setSt({ status: "loading", value: "", message: "" });
      else if (row.status === "no_credits" || row.status === "error") setSt({ status: row.status, value: "", message: "" });
      else if (row.status === "idle") setSt({ status: "idle", value: "", message: "" });
    });
  }, [key, kind, value, actor, poll]);

  const run = async (retry = false) => {
    if (!user?.email || st.status === "loading") return;
    setSt({ status: "loading", value: "", message: "" });
    const r = await fetch("/api/enterprise/reveal", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, kind, projectId: projectId || "", contact, ...(retry ? { retry: true } : {}) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j) { setSt({ status: "error", value: "", message: "Network error. Try again." }); return; }
    if (j.status === "locked") { setSt({ status: "idle", value: "", message: "" }); requestUpgrade(j.message); return; }
    if (typeof j.balance === "number") announceBalance(j.balance);
    if (!shown.current && contact.name && (j.status === "revealed" || j.status === "not_found")) {
      const what = kind === "email" ? "email" : "phone number";
      notifyTask({ title: j.status === "revealed" ? `Found the ${what} for ${contact.name}` : `No ${what} available for ${contact.name}`, detail: j.status === "revealed" ? String(j.value || "") : "No credits used." });
    }
    if (j.status === "pending" && shown.current) poll();
    if (key && (j.status === "revealed" || j.status === "pending" || j.status === "not_found")) remember(key, { kind, status: j.status, value: j.value || "" });
    setSt({ status: j.status, value: j.value || "", message: j.message || "" });
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(st.value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {}
  };

  const [reporting, setReporting] = useState(false);
  const reportInvalid = async () => {
    if (!user?.email || reporting) return;
    setReporting(true);
    const r = await fetch("/api/enterprise/reveal", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "report_invalid", kind, contact }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setReporting(false);
    if (!r?.ok || !j) { setSt((s) => ({ ...s, message: j?.error || "Couldn't report this contact. Try again." })); return; }
    if (key) publishReveal(key, kind, "revealed", st.value, "review");
    setSt((s) => ({ ...s, flag: "review", message: j.message || "" }));
  };

  if (st.status === "revealed" && st.value) {
    const Icon = kind === "email" ? Mail : Phone;
    return (
      <span className={cx("inline-flex items-center gap-1.5 min-w-0 max-w-full", className)}>
        <Icon size={13} className="text-slate-400 shrink-0" />
        <a href={kind === "email" ? `mailto:${st.value}` : `tel:${st.value.replace(/[^\d+]/g, "")}`} className="truncate text-[12.5px] text-slate-700 hover:text-[#8B2E3A] hover:underline" title={st.value}>{st.value}</a>
        <button type="button" onClick={() => void copy()} title="Copy" className="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0">{copied ? <Check size={12} /> : <Copy size={12} />}</button>
        {!value && st.flag === "review" && (
          <span title={st.message || `Harvin is verifying this ${kind === "email" ? "email" : "number"}. If it's incorrect, your credits are refunded.`}
            className="inline-flex items-center gap-1 h-5 px-1.5 rounded-md border border-amber-200 bg-amber-50 text-[11px] font-medium text-amber-700 whitespace-nowrap shrink-0"><Clock size={10} />Under review</span>
        )}
        {!value && !st.flag && (
          <button type="button" onClick={() => void reportInvalid()} disabled={reporting} title={st.message || `Report this ${kind === "email" ? "email" : "number"} as incorrect. If Harvin confirms it, your credits are refunded.`} aria-label="Report as incorrect"
            className="p-0.5 rounded text-slate-300 hover:text-rose-600 shrink-0 disabled:opacity-50">{reporting ? <Loader2 size={12} className="animate-spin" /> : <Flag size={12} />}</button>
        )}
      </span>
    );
  }

  if (st.status === "loading") return <WaterfallBuffer kind={kind} className={className} />;

  if (st.status === "queued") {
    return <CellLoading className={className} steps={kind === "email" ? ["Finding email", "Checking sources", "Verifying"] : ["Finding number", "Checking sources", "Verifying"]} />;
  }

  if (st.status === "pending") {
    return (
      <span title="Harvin is still searching. This can take up to an hour, and credits are charged only if a result is found."
        className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-[12px] text-slate-500 whitespace-nowrap", className)}>
        <Clock size={12} className="text-slate-400" />Still searching · not charged yet
      </span>
    );
  }

  if (st.status === "not_found" || st.status === "no_credits" || st.status === "error") {
    return (
      <span className={cx("inline-flex items-center gap-1.5 text-[12px]", st.status === "not_found" ? "text-slate-400" : "text-amber-700", className)} title={st.message}>
        {st.status === "not_found" ? "Not available" : st.status === "no_credits" ? "Not enough credits" : "Couldn't reveal"}
        <button type="button" onClick={(e) => { e.stopPropagation(); void run(st.status === "not_found"); }}
          title={st.status === "not_found" ? `Search again · ${cost} credit${cost === "1" ? "" : "s"}, only if found` : "Try again"}
          className={cx("underline underline-offset-2", st.status === "not_found" ? "text-slate-500 hover:text-[#8B2E3A]" : "hover:text-amber-900")}>Retry</button>
      </span>
    );
  }

  if (freePlan) {
    return (
      <button type="button" onClick={(e) => { e.stopPropagation(); requestUpgrade(`${kind === "email" ? "Emails" : "Phone numbers"} aren't included on the free plan. Upgrade to Starter or above to reveal them.`); }}
        title={`Upgrade to reveal ${kind === "email" ? "emails" : "phone numbers"}`}
        className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-500 whitespace-nowrap hover:text-slate-700 hover:border-slate-300 transition-colors", className)}>
        <Lock size={12} />
        {kind === "email" ? "Email" : "Phone"}
        <span className="inline-flex items-center h-4 px-1.5 rounded bg-[#FAEFF1] text-[10px] font-semibold text-[#8B2E3A]">Upgrade</span>
      </button>
    );
  }

  const disabled = !key;
  return (
    <button type="button" onClick={() => void run()} disabled={disabled}
      title={disabled ? "Needs a LinkedIn URL, or a name and company domain" : `Reveal ${kind} · ${cost} credit${cost === "1" ? "" : "s"}`}
      className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[12px] font-semibold whitespace-nowrap transition-colors",
        disabled ? "border-slate-200 text-slate-300 cursor-not-allowed" : "border-[#8B2E3A]/40 text-[#8B2E3A] bg-[#FBF2F4] hover:bg-[#F5E3E6]", className)}>
      <Lock size={12} />
      {kind === "email" ? "Reveal email" : "Reveal phone"}
    </button>
  );
}
