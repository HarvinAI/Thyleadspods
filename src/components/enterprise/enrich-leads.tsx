"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Coins, Loader2, Mail, Phone, ScanSearch, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { WaterfallBuffer, announceBalance, knownReveal, publishReveal, useCredits } from "@/components/enterprise/reveal-contact";
import { contactKeyOf, costOf, isBigSenior, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";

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

const SENIOR = /\b(chief|ceo|cto|cfo|coo|cmo|cro|cpo|cio|ciso|cxo|founder|co-?founder|president|vp|svp|evp|vice president|head|director|partner|owner|managing director|general manager|gm)\b/i;

const contactOf = (l: EnrichLead): RevealInput => ({ name: l.name, title: l.title, linkedin: l.linkedin, company: l.company, domain: l.domain, employeeCount: l.employeeCount });

function costRange(kind: RevealKind, l: EnrichLead): [number, number] {
  const known = Number(String(l.employeeCount ?? "").replace(/[^\d]/g, "")) > 0;
  if (known) { const c = costOf(kind, l.title, l.employeeCount); return [c, c]; }
  const low = kind === "email" ? 1 : 10;
  const high = kind === "email" ? 3 : 18;
  return [low, SENIOR.test(String(l.title || "")) ? high : low];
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
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cx("relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-40", on ? "bg-[#C94C1E]" : "bg-slate-300")}>
      <span className={cx("absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

export function EnrichLeadsModal({ leads, onClose, onDone }: { leads: EnrichLead[]; onClose: () => void; onDone?: () => void }) {
  const { user } = useAuth();
  const wallet = useCredits();
  const [email, setEmail] = useState(true);
  const [phone, setPhone] = useState(false);
  const [phase, setPhase] = useState<"setup" | "running" | "done">("setup");
  const [results, setResults] = useState<Record<string, Outcome>>({});
  const [spent, setSpent] = useState(0);
  const startBalance = useRef<number | null>(null);

  const plan = useMemo(() => {
    const rows = leads.map((l) => ({ l, key: contactKeyOf(contactOf(l)) }));
    const pick = (kind: RevealKind) => rows.filter((r) => needs(kind, r.l, r.key));
    const sum = (kind: RevealKind, list: typeof rows): [number, number] => list.reduce<[number, number]>((acc, r) => { const [a, b] = costRange(kind, r.l); return [acc[0] + a, acc[1] + b]; }, [0, 0]);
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

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && phase !== "running") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, phase]);

  async function run() {
    if (!user?.email || tasks.length === 0) return;
    setPhase("running");
    startBalance.current = balance;
    let i = 0;
    let lastBalance: number | null = balance;
    const work = async () => {
      while (i < tasks.length) {
        const t = tasks[i++];
        const id = `${t.lead.id}:${t.kind}`;
        let outcome: Outcome = "error";
        try {
          const r = await fetch("/api/enterprise/reveal", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: user.email, kind: t.kind, projectId: t.lead.projectId || "", contact: t.contact }),
          });
          const j = await r.json().catch(() => null) as { status?: string; value?: string; balance?: number } | null;
          if (typeof j?.balance === "number") { lastBalance = j.balance; announceBalance(j.balance); }
          if (j?.status === "revealed") { outcome = "found"; publishReveal(t.key, t.kind, "revealed", j.value || ""); }
          else if (j?.status === "pending") { outcome = "pending"; publishReveal(t.key, t.kind, "pending", ""); }
          else if (j?.status === "not_found") { outcome = "not_found"; publishReveal(t.key, t.kind, "not_found", ""); }
          else if (j?.status === "no_credits") outcome = "no_credits";
        } catch { outcome = "error"; }
        setResults((m) => ({ ...m, [id]: outcome }));
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, work));
    if (startBalance.current != null && lastBalance != null) setSpent(Math.max(0, startBalance.current - lastBalance));
    setPhase("done");
    onDone?.();
  }

  const done = Object.keys(results).length;
  const count = (o: Outcome, kind?: RevealKind) => Object.entries(results).filter(([k, v]) => v === o && (!kind || k.endsWith(`:${kind}`))).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  const card = (kind: RevealKind, on: boolean, set: (v: boolean) => void) => {
    const p = kind === "email" ? plan.email : plan.phone;
    const Icon = kind === "email" ? Mail : Phone;
    const empty = p.list.length === 0;
    return (
      <div className={cx("rounded-2xl border p-4 transition-colors", on && !empty ? "border-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 bg-white")}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className={cx("w-10 h-10 rounded-xl grid place-items-center shrink-0", on && !empty ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-500")}><Icon size={18} /></span>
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
          <span className="text-slate-500">{kind === "email" ? "1 credit each · 3 for a senior title at a 1,000+ company" : "10 credits each · 18 for a senior title at a 1,000+ company"}</span>
          <span className={cx("font-bold tabular-nums", on && !empty ? "text-slate-900" : "text-slate-400")}>{empty ? "—" : `${fmtRange(p.cost)} credits`}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Enrich people">
      <div className="absolute inset-0 bg-slate-900/40" onClick={() => phase !== "running" && onClose()} />
      <div className="relative w-full max-w-[560px] bg-white rounded-2xl shadow-2xl overflow-hidden">
        <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-[17px] font-bold text-slate-900">{phase === "done" ? "Enrichment complete" : `Enrich ${leads.length.toLocaleString()} lead${leads.length === 1 ? "" : "s"}`}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">{phase === "setup" ? "Choose what to find. Credits are only charged when Harvin finds a value." : phase === "running" ? "Finding contact details. Keep this open until it finishes." : "New details now show in the table."}</p>
          </div>
          {phase !== "running" && <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>}
        </header>

        {phase === "setup" && (
          <div className="px-6 py-5 space-y-3">
            {card("email", email, setEmail)}
            {card("phone", phone, setPhone)}
            {plan.noKey > 0 && <p className="text-[12px] text-amber-700">{plan.noKey} lead{plan.noKey === 1 ? "" : "s"} can&apos;t be enriched: they need a LinkedIn URL, or a name and company domain.</p>}
          </div>
        )}

        {phase !== "setup" && (
          <div className="px-6 py-6">
            <div className="flex items-center gap-5">
              <div className="relative w-20 h-20 shrink-0">
                <svg viewBox="0 0 36 36" className="w-20 h-20 -rotate-90">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="#F1F5F9" strokeWidth="3.5" />
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="#C94C1E" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(pct / 100) * 97.4} 97.4`} className="transition-[stroke-dasharray] duration-500 ease-out" />
                </svg>
                <span className="absolute inset-0 grid place-items-center">
                  {phase === "done" ? <Check size={26} className="text-[#C94C1E]" /> : <span className="text-[15px] font-bold text-slate-900 tabular-nums">{pct}%</span>}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-slate-900 flex items-center gap-2">
                  {phase === "running" ? <><ScanSearch size={15} className="text-[#C94C1E] animate-pulse" />Enriching {done.toLocaleString()} of {tasks.length.toLocaleString()}…</> : `${tasks.length.toLocaleString()} lookups done`}
                </p>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className={cx("h-full rounded-full bg-[#C94C1E] transition-all duration-500", phase === "running" && "animate-pulse")} style={{ width: `${Math.max(4, pct)}%` }} />
                </div>
                {phase === "running" && <div className="mt-3 flex items-center gap-2 text-[12px] text-slate-500"><WaterfallBuffer key={done} kind={email ? "email" : "phone"} /><span>Harvin database → Verified sources → Deep search</span></div>}
                {phase === "done" && <p className="text-[12.5px] text-slate-500 mt-2">{spent > 0 ? `${spent.toLocaleString()} credits used.` : "No credits used."}</p>}
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              {email && plan.email.list.length > 0 && <Stat icon={Mail} label="Emails found" value={count("found", "email")} of={plan.email.list.length} />}
              {phone && plan.phone.list.length > 0 && <Stat icon={Phone} label="Phones found" value={count("found", "phone")} of={plan.phone.list.length} />}
              <Stat label="Not available" value={count("not_found") + count("pending")} sub="No credits charged" muted />
              {count("no_credits") + count("error") > 0 && <Stat label="Skipped" value={count("no_credits") + count("error")} sub={count("no_credits") ? "Ran out of credits" : "Couldn't reach the service"} warn />}
            </div>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/60">
          {phase === "setup" ? (
            <>
              <div className="text-[12.5px]">
                <p className="text-slate-500">Total cost</p>
                <p className="text-[16px] font-bold text-slate-900 tabular-nums flex items-center gap-1.5"><Coins size={15} className="text-[#C94C1E]" />{fmtRange(total)} credits</p>
                {balance != null && <p className={cx("text-[11.5px]", short ? "text-amber-700" : "text-slate-400")}>{short ? `You have ${balance.toLocaleString()}. Lookups stop when credits run out.` : `${balance.toLocaleString()} credits available`}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="button" onClick={() => void run()} disabled={tasks.length === 0}
                  className="h-10 px-5 rounded-xl bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2">
                  <ScanSearch size={15} />Enrich {tasks.length ? `${tasks.length.toLocaleString()} lookup${tasks.length === 1 ? "" : "s"}` : ""}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="text-[12.5px] text-slate-500">{phase === "running" ? "Running 4 lookups at a time" : "Only details that were found are charged."}</span>
              <button type="button" onClick={onClose} disabled={phase === "running"}
                className="h-10 px-5 rounded-xl bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2">
                {phase === "running" ? <><Loader2 size={15} className="animate-spin" />Enriching…</> : "Done"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, of, sub, muted, warn }: { icon?: typeof Mail; label: string; value: number; of?: number; sub?: string; muted?: boolean; warn?: boolean }) {
  return (
    <div className={cx("rounded-xl border px-3.5 py-2.5", warn ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white")}>
      <p className="text-[12px] text-slate-500 flex items-center gap-1.5">{Icon && <Icon size={12} />}{label}</p>
      <p className={cx("text-[20px] font-bold tabular-nums leading-tight mt-0.5", warn ? "text-amber-800" : muted ? "text-slate-500" : "text-slate-900")}>{value.toLocaleString()}{of != null && <span className="text-[13px] font-semibold text-slate-400"> / {of.toLocaleString()}</span>}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

export function EnrichButton({ leads, onDone, className }: { leads: EnrichLead[]; onDone?: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={leads.length === 0}
        className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#C94C1E] text-white text-[12.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-50", className)}>
        <ScanSearch size={14} />Enrich{leads.length ? ` (${leads.length.toLocaleString()})` : ""}
      </button>
      {open && <EnrichLeadsModal leads={leads} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}
