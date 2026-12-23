"use client";

import { notifyTask } from "@/lib/enterprise/task-alerts";
import { SquashSwitch } from "@/components/ui/motion";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, Coins, Loader2, Lock, Mail, Phone, ScanSearch, X } from "lucide-react";
import { requestUpgrade } from "@/lib/enterprise/upgrade-event";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { announceBalance, knownReveal, publishReveal, refreshCredits, useCredits } from "@/components/enterprise/reveal-contact";
import { contactKeyOf, costOf, isBigSenior, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";
import { creditsLabel } from "@/lib/enterprise/pricing";

export type EnrichLead = {
  id: string;
  name: string;
  title?: string;
  linkedin?: string;
  company?: string;
  domain?: string;
  employeeCount?: string | number;
  projectId?: string;
  email?: string;
  phone?: string;
};

type Outcome = "found" | "pending" | "not_found" | "no_credits" | "error";
type Task = { lead: EnrichLead; kind: RevealKind; key: string; contact: RevealInput };


const contactOf = (l: EnrichLead): RevealInput => ({ name: l.name, title: l.title, linkedin: l.linkedin, company: l.company, domain: l.domain, employeeCount: l.employeeCount });

function costRange(kind: RevealKind): [number, number] {
  const c = costOf(kind);
  return [c, c];
}

function needs(kind: RevealKind, l: EnrichLead, key: string): boolean {
  if (!key) return false;
  if (kind === "email" ? l.email : l.phone) return false;
  const k = knownReveal(key, kind);
  return !(k && (k.status === "revealed" || k.status === "pending" || k.status === "not_found"));
}

const fmtRange = ([a, b]: [number, number]) => (a === b ? a.toLocaleString() : `${a.toLocaleString()}–${b.toLocaleString()}`);

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <SquashSwitch on={on} onChange={onChange} label={label} disabled={disabled} />
  );
}

type Job = { total: number; done: number; found: { email: number; phone: number }; missing: number; skipped: number; noCredits: number; spent: number; kinds: RevealKind[]; status: "running" | "done"; stop: boolean };

let job: Job | null = null;
const jobListeners = new Set<() => void>();
const emitJob = () => jobListeners.forEach((fn) => fn());
const setJob = (next: Job | null) => { job = next; emitJob(); };
const subscribeJob = (fn: () => void) => { jobListeners.add(fn); return () => { jobListeners.delete(fn); }; };
const useJob = () => useSyncExternalStore(subscribeJob, () => job, () => null);

async function runJob(actor: string, tasks: Task[], startBalance: number | null, onDone?: () => void) {
  setJob({ total: tasks.length, done: 0, found: { email: 0, phone: 0 }, missing: 0, skipped: 0, noCredits: 0, spent: 0, kinds: Array.from(new Set(tasks.map((t) => t.kind))), status: "running", stop: false });
  for (const t of tasks) publishReveal(t.key, t.kind, "queued", "");
  let i = 0;
  let lastBalance: number | null = startBalance;
  const bump = (fn: (j: Job) => Job) => { if (job) setJob(fn({ ...job, found: { ...job.found } })); };
  const attempt = async (t: Task): Promise<Outcome> => {
    try {
      const r = await fetch("/api/enterprise/reveal", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, kind: t.kind, projectId: t.lead.projectId || "", contact: t.contact }),
      });
      const j = await r.json().catch(() => null) as { status?: string; value?: string; balance?: number } | null;
      if (typeof j?.balance === "number") { lastBalance = j.balance; announceBalance(j.balance); }
      if (j?.status === "revealed") { publishReveal(t.key, t.kind, "revealed", j.value || ""); return "found"; }
      if (j?.status === "pending") { publishReveal(t.key, t.kind, "pending", ""); return "pending"; }
      if (j?.status === "not_found") { publishReveal(t.key, t.kind, "not_found", ""); return "not_found"; }
      if (j?.status === "no_credits") { publishReveal(t.key, t.kind, "no_credits", ""); return "no_credits"; }
      if (j?.status === "locked") { publishReveal(t.key, t.kind, "idle", ""); if (job) job.stop = true; return "no_credits"; }
    } catch { }
    return "error";
  };
  const record = (t: Task, outcome: Outcome) => bump((j) => ({
    ...j, done: j.done + 1,
    found: outcome === "found" ? { ...j.found, [t.kind]: j.found[t.kind] + 1 } : j.found,
    missing: j.missing + (outcome === "not_found" || outcome === "pending" ? 1 : 0),
    noCredits: j.noCredits + (outcome === "no_credits" ? 1 : 0),
    skipped: j.skipped + (outcome === "error" ? 1 : 0),
    spent: startBalance != null && lastBalance != null ? Math.max(0, startBalance - lastBalance) : j.spent,
  }));
  const retry: Task[] = [];
  const work = async () => {
    while (i < tasks.length) {
      const t = tasks[i++];
      if (job?.stop) { publishReveal(t.key, t.kind, "idle", ""); bump((j) => ({ ...j, done: j.done + 1, skipped: j.skipped + 1 })); continue; }
      publishReveal(t.key, t.kind, "loading", "");
      const outcome = await attempt(t);
      if (outcome === "error") { publishReveal(t.key, t.kind, "queued", ""); retry.push(t); continue; }
      record(t, outcome);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, work));
  for (const t of retry) {
    if (job?.stop) { publishReveal(t.key, t.kind, "idle", ""); bump((j) => ({ ...j, done: j.done + 1, skipped: j.skipped + 1 })); continue; }
    publishReveal(t.key, t.kind, "loading", "");
    let outcome: Outcome = "error";
    for (let n = 0; n < 3 && outcome === "error"; n++) {
      if (n > 0) await new Promise((r) => setTimeout(r, 2000 * n));
      outcome = await attempt(t);
    }
    if (outcome === "error") publishReveal(t.key, t.kind, "error", "");
    record(t, outcome);
  }
  bump((j) => ({ ...j, status: "done" }));
  if (job) {
    const { found, missing, noCredits, skipped, kinds, spent } = job as Job;
    const got = [kinds.includes("email") ? `${found.email.toLocaleString()} email${found.email === 1 ? "" : "s"}` : "", kinds.includes("phone") ? `${found.phone.toLocaleString()} phone number${found.phone === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
    const rest = [missing ? `${missing.toLocaleString()} not available yet` : "", noCredits ? `${noCredits.toLocaleString()} skipped, not enough credits` : "", skipped ? `${skipped.toLocaleString()} not finished` : "", spent ? `${spent.toLocaleString()} credits used` : ""].filter(Boolean).join(" · ");
    if (notifyTask({ title: `Finished enriching: ${got} found`, detail: rest, href: "/data-building/lists?view=people", action: "View people", tone: noCredits || skipped ? "problem" : "done" })) setJob(null);
  }
  onDone?.();
}

const barOwners: string[] = [];
const ownerListeners = new Set<() => void>();
const subscribeOwners = (fn: () => void) => { ownerListeners.add(fn); return () => { ownerListeners.delete(fn); }; };

export function EnrichProgressBar() {
  const j = useJob();
  const id = useId();
  const [mounted, setMounted] = useState(false);
  const owner = useSyncExternalStore(subscribeOwners, () => barOwners[0] || "", () => "");
  useEffect(() => {
    barOwners.push(id);
    ownerListeners.forEach((fn) => fn());
    const t = window.setTimeout(() => setMounted(true), 0);
    return () => { window.clearTimeout(t); const i = barOwners.indexOf(id); if (i >= 0) barOwners.splice(i, 1); ownerListeners.forEach((fn) => fn()); };
  }, [id]);
  useEffect(() => {
    if (j?.status !== "running") return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [j?.status]);
  if (!j || !mounted || owner !== id) return null;
  const pct = j.total ? Math.round((j.done / j.total) * 100) : 0;
  const what = j.kinds.length === 2 ? "emails and phone numbers" : j.kinds[0] === "phone" ? "phone numbers" : "emails";
  const running = j.status === "running";
  return createPortal(
    <div role="status" aria-live="polite" className="fixed top-3 left-1/2 -translate-x-1/2 z-[85] w-[min(680px,calc(100vw-32px))] rounded-2xl border border-slate-200 bg-white shadow-[0_12px_32px_rgba(15,23,42,0.16)] px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="w-8 h-8 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0">{running ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-slate-900 truncate">
            {running ? `Enriching ${what} · ${j.done.toLocaleString()} of ${j.total.toLocaleString()}` : `Enrichment complete · ${j.total.toLocaleString()} lookups`}
          </p>
          <p className="text-[12px] text-slate-500 truncate">
            {[j.kinds.includes("email") ? `${j.found.email.toLocaleString()} email${j.found.email === 1 ? "" : "s"} found` : "", j.kinds.includes("phone") ? `${j.found.phone.toLocaleString()} phone${j.found.phone === 1 ? "" : "s"} found` : "", `${j.missing.toLocaleString()} not available`, j.noCredits ? `${j.noCredits.toLocaleString()} skipped (out of credits)` : "", j.skipped ? `${j.skipped.toLocaleString()} skipped` : "", !running ? (j.spent ? `${j.spent.toLocaleString()} credits used` : "no credits used") : ""].filter(Boolean).join(" · ")}
          </p>
        </div>
        <span className="text-[13px] font-bold tabular-nums text-slate-900">{pct}%</span>
        {running
          ? <button type="button" onClick={() => job && setJob({ ...job, stop: true })} disabled={j.stop} className="h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{j.stop ? "Stopping…" : "Stop"}</button>
          : <button type="button" onClick={() => setJob(null)} aria-label="Dismiss" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={15} /></button>}
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full bg-[#8B2E3A] transition-all duration-500" style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
    </div>,
    document.body,
  );
}

export function EnrichLeadsModal({ leads, onClose, onDone }: { leads: EnrichLead[]; onClose: () => void; onDone?: () => void }) {
  const { user } = useAuth();
  const wallet = useCredits();
  useEffect(() => { void refreshCredits(user?.email || ""); }, [user?.email]);
  const current = useJob();
  const [email, setEmail] = useState(true);
  const [phone, setPhone] = useState(false);

  const plan = useMemo(() => {
    const rows = leads.map((l) => ({ l, key: contactKeyOf(contactOf(l)) }));
    const pick = (kind: RevealKind) => rows.filter((r) => needs(kind, r.l, r.key));
    const sum = (kind: RevealKind, list: typeof rows): [number, number] => { const [a, b] = costRange(kind); return [a * list.length, b * list.length]; };
    const em = pick("email"), ph = pick("phone");
    return {
      noKey: rows.filter((r) => !r.key).length,
      email: { list: em, cost: sum("email", em), have: leads.length - em.length - rows.filter((r) => !r.key).length, big: em.filter((r) => isBigSenior(r.l.title, r.l.employeeCount)).length },
      phone: { list: ph, cost: sum("phone", ph), have: leads.length - ph.length - rows.filter((r) => !r.key).length, big: ph.filter((r) => isBigSenior(r.l.title, r.l.employeeCount)).length },
    };
  }, [leads]);

  const total: [number, number] = [(email ? plan.email.cost[0] : 0) + (phone ? plan.phone.cost[0] : 0), (email ? plan.email.cost[1] : 0) + (phone ? plan.phone.cost[1] : 0)];
  const tasks: Task[] = useMemo(() => [
    ...(email ? plan.email.list.map((r) => ({ lead: r.l, kind: "email" as const, key: r.key, contact: contactOf(r.l) })) : []),
    ...(phone ? plan.phone.list.map((r) => ({ lead: r.l, kind: "phone" as const, key: r.key, contact: contactOf(r.l) })) : []),
  ], [email, phone, plan]);
  const balance = wallet?.balance ?? null;
  const short = balance != null && total[1] > balance;
  const busy = current?.status === "running";

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  function start() {
    if (!user?.email || tasks.length === 0 || busy) return;
    void runJob(user.email, tasks, balance, onDone);
    onClose();
  }
  const card = (kind: RevealKind, on: boolean, set: (v: boolean) => void) => {
    const p = kind === "email" ? plan.email : plan.phone;
    const Icon = kind === "email" ? Mail : Phone;
    const empty = p.list.length === 0;
    return (
      <div className={cx("rounded-2xl border p-4 transition-colors", on && !empty ? "border-[#8B2E3A] bg-[#FDF8F9]" : "border-slate-200 bg-white")}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", on && !empty ? "bg-[#8B2E3A] text-white" : "bg-slate-100 text-slate-500")}><Icon size={18} /></span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-bold text-slate-900">Enrich {kind === "email" ? "email" : "phone number"}</p>
              <p className="text-[12.5px] text-slate-500 mt-0.5">
                {empty ? `All selected leads already have ${kind === "email" ? "an email" : "a phone number"}` : `${p.list.length.toLocaleString()} lead${p.list.length === 1 ? "" : "s"} need ${kind === "email" ? "an email" : "a phone number"}`}
                {p.have > 0 && !empty ? ` · ${p.have.toLocaleString()} already have one` : ""}
              </p>
            </div>
          </div>
          <Switch on={on && !empty} onChange={set} disabled={empty} label={`Enrich ${kind}`} />
        </div>
        <div className="mt-3 pt-3 border-t border-slate-200/70 flex items-center justify-between text-[12.5px]">
          <span className="text-slate-500">{`${creditsLabel(costOf(kind))} each, charged only when found`}</span>
          <span className={cx("font-bold tabular-nums", on && !empty ? "text-slate-900" : "text-slate-400")}>{empty ? "—" : `${fmtRange(p.cost)} credits`}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Enrich people">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative w-full max-w-[560px] bg-white rounded-2xl shadow-2xl overflow-hidden">
        <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-[17px] font-bold text-slate-900">{`Enrich ${leads.length.toLocaleString()} lead${leads.length === 1 ? "" : "s"}`}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">Choose what to find. You&apos;re only charged when Harvin finds a value, and you can keep working while it runs.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
        </header>
        <div className="px-6 py-5 space-y-3">
          {card("email", email, setEmail)}
          {card("phone", phone, setPhone)}
          {plan.noKey > 0 && <p className="text-[12px] text-amber-700">{plan.noKey} lead{plan.noKey === 1 ? "" : "s"} can&apos;t be enriched. Each needs a LinkedIn URL, or a name and company domain.</p>}
          {busy && <p className="text-[12px] text-amber-700">Another enrichment is in progress. You can start this one when it finishes.</p>}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/60">
          <div className="text-[12.5px]">
            <p className="text-slate-500">Total cost</p>
            <p className="text-[16px] font-bold text-slate-900 tabular-nums flex items-center gap-1.5"><Coins size={15} className="text-[#8B2E3A]" />{fmtRange(total)} credits</p>
            {balance != null && <p className={cx("text-[11.5px]", short ? "text-amber-700" : "text-slate-400")}>{`${short ? `You have ${balance.toLocaleString()}` : `${balance.toLocaleString()} credits available`}${wallet?.scoped === "member" ? " (assigned to you by your admin)" : ""}${short ? ". Lookups stop when credits run out." : ""}`}</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={start} disabled={tasks.length === 0 || busy}
              className="h-10 px-5 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2">
              <ScanSearch size={15} />Enrich {tasks.length ? `${tasks.length.toLocaleString()} lookup${tasks.length === 1 ? "" : "s"}` : ""}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function EnrichButton({ leads, onDone, className }: { leads: EnrichLead[]; onDone?: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const free = useCredits()?.tier === "free";
  return (
    <>
      <button type="button" onClick={() => (free ? requestUpgrade("Emails and phone numbers aren't included on the free plan. Upgrade to Starter or above to reveal them.") : setOpen(true))} disabled={leads.length === 0}
        title={free ? "Upgrade to reveal emails and phone numbers" : undefined}
        className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold hover:bg-[#70232E] disabled:opacity-50", className)}>
        {free ? <Lock size={14} /> : <ScanSearch size={14} />}Enrich{leads.length ? ` (${leads.length.toLocaleString()})` : ""}
      </button>
      {open && <EnrichLeadsModal leads={leads} onClose={() => setOpen(false)} onDone={onDone} />}
      <EnrichProgressBar />
    </>
  );
}
