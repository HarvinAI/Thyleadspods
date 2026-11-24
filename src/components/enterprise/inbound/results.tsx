"use client";

import { AlertOctagon, CheckCircle2, CircleDashed, Users, XCircle } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import type { Evaluation } from "@/lib/enterprise/inbound/qualify";
import type { RouteResult } from "@/lib/enterprise/inbound/route";

const VERDICT = {
  qualified: { label: "Qualified", body: "The lead meets the profile's criteria.", cls: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: CheckCircle2 },
  review: { label: "Needs review", body: "The score falls between the review and qualify thresholds, so it needs a manual decision.", cls: "border-amber-200 bg-amber-50 text-amber-800", icon: CircleDashed },
  disqualified: { label: "Not qualified", body: "The lead does not meet the profile's criteria.", cls: "border-slate-200 bg-slate-50 text-slate-700", icon: XCircle },
  error: { label: "Evaluation error", body: "The lead couldn't be evaluated because data is missing or invalid.", cls: "border-rose-200 bg-rose-50 text-rose-800", icon: AlertOctagon },
} as const;

function Mark({ ok, missing }: { ok: boolean; missing?: boolean }) {
  if (missing) return <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-rose-600"><AlertOctagon size={13} />Missing</span>;
  return ok ? <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-emerald-600"><CheckCircle2 size={13} />Passed</span>
    : <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-slate-500"><XCircle size={13} />Failed</span>;
}

export function EvaluationView({ ev, title }: { ev: Evaluation; title?: string }) {
  const v = VERDICT[ev.verdict];
  const Icon = v.icon;
  return (
    <div className="space-y-4">
      <div className={cx("rounded-xl border px-4 py-3.5 flex items-start gap-3", v.cls)}>
        <Icon size={20} className="shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[15px] font-bold">{title ? `${title}: ` : ""}{v.label}</p>
            <p className="text-[13px] font-semibold tabular-nums">Score {ev.score} / 100 <span className="font-normal opacity-75">· qualify ≥ {ev.thresholds.qualify}, review ≥ {ev.thresholds.review}</span></p>
          </div>
          <p className="text-[12.5px] mt-0.5">{ev.reason}</p>
        </div>
      </div>
      {ev.checks.length > 0 && (
        <div>
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Basic checks</p>
          <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            {ev.checks.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0"><span className="block text-[13px] font-semibold text-slate-800">{c.label}</span><span className="block text-[12px] text-slate-500 truncate">{c.detail}</span></span>
                <Mark ok={c.passed} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {ev.conditions.length > 0 && (
        <div>
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Conditions</p>
          <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            {ev.conditions.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-800">{c.label}
                    <span className={cx("text-[10.5px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded", c.required ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500")}>{c.required ? "Required" : `Optional · weight ${c.weight || 1}`}</span>
                  </span>
                  <span className="block text-[12px] text-slate-500 truncate">{c.detail}</span>
                </span>
                <Mark ok={c.passed} missing={c.missing} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function RoutingView({ r, simulated }: { r: RouteResult; simulated?: boolean }) {
  return (
    <div className="space-y-4">
      <div className={cx("rounded-xl border px-4 py-3.5", r.queue ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50")}>
        {simulated && <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">Simulation · No lead was assigned and no one was notified</p>}
        <div className="flex items-center gap-3">
          <span className={cx("w-10 h-10 rounded-xl grid place-items-center", r.queue ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}><Users size={18} /></span>
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-slate-900">{r.queue ? "Manager queue" : `${simulated ? "Would go to " : ""}${r.assignedName}`}</p>
            <p className="text-[12.5px] text-slate-600">{r.reason}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-slate-600">
          <span><b className="text-slate-800">Rule:</b> {r.ruleName}</span>
          <span><b className="text-slate-800">Method:</b> {r.method === "rule" ? (/queue/.test(r.reason) ? "Queue (longest waiting)" : "Round robin") : r.method === "owner" ? "Existing account owner" : r.method === "fallback_sdr" ? "Fallback SDR" : "Fallback: manager queue"}</span>
        </div>
      </div>
      <div>
        <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">How the decision was made</p>
        <ol className="relative border-l-2 border-slate-100 ml-2 space-y-3">
          {r.trace.map((t, i) => (
            <li key={i} className="pl-5 relative">
              <span className={cx("absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 border-white", t.ok ? "bg-emerald-500" : "bg-slate-300")} />
              <p className="text-[13px] font-semibold text-slate-800">{t.label}</p>
              <p className="text-[12.5px] text-slate-500">{t.detail}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
