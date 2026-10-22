"use client";

import { useState } from "react";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { Breadcrumb } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, ErrorBox, LeadForm, Note, Select, StatusBadge, SAMPLES, type LeadInput } from "@/components/enterprise/inbound/ui";
import { EvaluationView, RoutingView } from "@/components/enterprise/inbound/results";
import { DIST_LABEL, type RoutingResp } from "@/components/enterprise/inbound/routing";
import { describe } from "@/lib/enterprise/inbound/fields";
import type { Evaluation } from "@/lib/enterprise/inbound/qualify";
import type { RouteResult } from "@/lib/enterprise/inbound/route";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type Result = { routing: RouteResult; lead: Record<string, string>; evaluation: Evaluation | null; profileName: string };

export default function RoutingTest({ ctx }: { ctx: InCtx }) {
  const { data, error } = useInbound<RoutingResp>(ctx.actor, { view: "routing" }, ctx.version);
  const recent = useInbound<{ items: Array<{ id: string; name: string; email: string; company: string }> }>(ctx.actor, { view: "enquiries", page: 1 }, ctx.version);
  const post = usePost(ctx.actor);
  const [lead, setLead] = useState<LeadInput>({ ...SAMPLES[1].lead });
  const [pick, setPick] = useState("1");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!data) return <PageLoader />;
  const used = Array.from(new Set(data.rules.filter((r) => r.status === "enabled").flatMap((r) => r.conditions.map((c) => c.field))));
  const names = new Map(data.sdrs.map((s) => [s.email, s.name]));

  const choose = async (v: string) => {
    setPick(v); setResult(null);
    if (v.startsWith("e:")) {
      const r = await fetch(`/api/inbound?${new URLSearchParams({ actor: ctx.actor, view: "enquiry", id: v.slice(2) })}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (r?.enquiry?.lead) setLead(Object.fromEntries(Object.entries(r.enquiry.lead as Record<string, string>).filter(([k]) => k !== "source")));
    } else setLead(v === "" ? {} : { ...(SAMPLES[Number(v)]?.lead || {}) });
  };
  const run = async () => {
    setBusy(true);
    const r = await post<Result>("testRouting", { lead });
    setBusy(false);
    if (r.error) { ctx.say(false, r.error); return; }
    setResult(r);
  };

  return (
    <div className="pt-4">
      <Breadcrumb items={[{ label: "Inbound", href: "/inbound" }, { label: "Routing Rules", href: "/inbound?tab=routing" }, { label: "Test routing" }]} />
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back" onClick={() => ctx.go("routing")} className="mt-1 w-9 h-9 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ArrowLeft size={16} /></button>
          <div>
            <h1 className="text-[24px] font-semibold text-slate-900">Test routing</h1>
            <p className="text-[13.5px] text-slate-500 mt-0.5">See which SDR a lead would go to with your active rules. This is a simulation: no counters move, nothing is assigned and no one is notified.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-5 items-start">
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="text-[15px] font-bold text-slate-900">Lead</h3>
            <Select className="w-72" value={pick} onChange={choose} placeholder="Start from an empty lead" ariaLabel="Test lead"
              options={[...SAMPLES.map((s, i) => ({ value: String(i), label: `Sample: ${s.label}` })), ...(recent.data?.items || []).slice(0, 15).map((e) => ({ value: `e:${e.id}`, label: `Real enquiry: ${e.name || e.email}${e.company ? ` · ${e.company}` : ""}` }))]} />
          </div>
          <LeadForm value={lead} onChange={(v) => { setLead(v); setResult(null); }} fields={Array.from(new Set(["name", "email", "company", "domain", "title", ...used, "country", "state", "region"]))} highlight={used} />
          <div className="mt-4"><Btn variant="primary" icon={FlaskConical} busy={busy} onClick={run}>Run simulation</Btn></div>
        </section>

        <div className="space-y-5">
          {result ? (
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-5">
              <h3 className="text-[15px] font-bold text-slate-900">Simulation result</h3>
              {result.lead.region && !lead.region && <Note tone="blue">Region worked out as <b>{result.lead.region}</b> from the country and state.</Note>}
              <RoutingView r={result.routing} simulated />
              {result.evaluation ? (
                <div className="pt-4 border-t border-slate-100">
                  <p className="text-[12.5px] text-slate-500 mb-3">For reference, how <b>{result.profileName}</b> would score this lead. In live use, only qualified leads are routed.</p>
                  <EvaluationView ev={result.evaluation} />
                </div>
              ) : <Note tone="amber">No qualification profile is active, so live enquiries currently wait for a manual review before routing.</Note>}
            </section>
          ) : (
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
              <h3 className="text-[15px] font-bold text-slate-900 mb-3">Rules that will be checked, in order</h3>
              {data.rules.filter((r) => r.status === "enabled").length === 0 ? <p className="text-[13px] text-slate-500">No active rules. Every lead will go to the fallback: {data.settings.fallback === "sdr" ? names.get(data.settings.fallbackSdr) || "the fallback SDR" : "the manager queue"}.</p> : (
                <ol className="space-y-2">
                  {data.settings.ownerFirst && <li className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px]"><b className="text-slate-800">Existing account owner</b><span className="block text-[12px] text-slate-500">If the company is already in an SDR&apos;s workspace</span></li>}
                  {data.rules.filter((r) => r.status === "enabled").map((r) => (
                    <li key={r.id} className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px]">
                      <div className="flex items-center justify-between gap-2"><b className="text-slate-800">{r.order}. {r.name}</b><StatusBadge status={r.status} /></div>
                      <span className="block text-[12px] text-slate-500">{r.conditions.map(describe).join(" AND ")} → {r.sdrs.map((e) => names.get(e) || e).join(", ")} · {DIST_LABEL[r.distribution]}</span>
                    </li>
                  ))}
                  <li className="rounded-xl border border-dashed border-slate-300 px-3.5 py-2.5 text-[13px] text-slate-600">Fallback: {data.settings.fallback === "sdr" ? names.get(data.settings.fallbackSdr) || "fallback SDR" : "manager queue"}</li>
                </ol>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
