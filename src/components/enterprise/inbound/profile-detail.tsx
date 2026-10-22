"use client";

import { useState } from "react";
import { ArrowLeft, FlaskConical, Pencil, Play, Power } from "lucide-react";
import { Breadcrumb, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, ErrorBox, LeadForm, Note, Select, StatusBadge, SAMPLES, ago, type LeadInput } from "@/components/enterprise/inbound/ui";
import { EvaluationView } from "@/components/enterprise/inbound/results";
import { describe, isGroup, type Condition, type Group } from "@/lib/enterprise/inbound/fields";
import { CHECK_LABELS, type Checks, type Evaluation } from "@/lib/enterprise/inbound/qualify";
import type { Draft } from "@/components/enterprise/inbound/profile-editor";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

function Tree({ g, depth = 0 }: { g: Group; depth?: number }) {
  return (
    <div className={cx(depth > 0 && "rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-2.5")}>
      {g.items.map((x, i) => (
        <div key={x.id}>
          {i > 0 && <p className="text-[10.5px] font-bold tracking-wider text-slate-400 my-1.5 pl-1">{g.logic}</p>}
          {isGroup(x) ? <Tree g={x} depth={depth + 1} /> : <CondLine c={x} />}
        </div>
      ))}
    </div>
  );
}

function CondLine({ c }: { c: Condition }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <span className="text-[13px] text-slate-800">{describe(c)}</span>
      <span className={cx("text-[10.5px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded", c.required ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500")}>{c.required ? "Required" : `Optional · ×${c.weight || 1}`}</span>
    </div>
  );
}

export default function ProfileDetail({ ctx, id }: { ctx: InCtx; id: string }) {
  const { data, error } = useInbound<{ profile: Draft & { updatedAt: string } }>(ctx.actor, { view: "profile", id }, ctx.version);
  const recent = useInbound<{ items: Array<{ id: string; name: string; email: string; company: string }> }>(ctx.actor, { view: "enquiries", page: 1 }, ctx.version);
  const post = usePost(ctx.actor);
  const [lead, setLead] = useState<LeadInput>(SAMPLES[0].lead);
  const [sample, setSample] = useState("0");
  const [result, setResult] = useState<{ evaluation: Evaluation; lead: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);

  if (error) return <ErrorBox>{error}</ErrorBox>;
  const p = data?.profile;
  if (!p) return <PageLoader />;

  const pick = async (v: string) => {
    setSample(v);
    setResult(null);
    if (v.startsWith("e:")) {
      const r = await fetch(`/api/inbound?${new URLSearchParams({ actor: ctx.actor, view: "enquiry", id: v.slice(2) })}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (r?.enquiry?.lead) setLead(Object.fromEntries(Object.entries(r.enquiry.lead as Record<string, string>).filter(([k]) => k !== "source")));
    } else if (v !== "") setLead(SAMPLES[Number(v)]?.lead || {});
    else setLead({});
  };
  const run = async () => {
    setBusy("test");
    const r = await post<{ evaluation: Evaluation; lead: Record<string, string> }>("testProfile", { profile: p, lead });
    setBusy("");
    if (r.error) { ctx.say(false, r.error); return; }
    setResult({ evaluation: r.evaluation, lead: r.lead });
  };
  const toggle = async () => {
    setBusy("status");
    const r = await post("profileStatus", { id, status: p.status === "active" ? "inactive" : "active" });
    setBusy(""); setConfirm(false);
    ctx.say(!r.error, r.error || (p.status === "active" ? "Profile deactivated" : "Profile activated"));
    ctx.refresh();
  };
  const fieldsUsed = (function walk(g: Group, out: string[] = []): string[] { for (const x of g.items) { if (isGroup(x)) walk(x, out); else if (x.field) out.push(x.field); } return out; })(p.criteria);
  const formFields = Array.from(new Set(["name", "email", "company", "title", ...fieldsUsed, "country", "state"]));

  return (
    <div className="pt-4">
      <Breadcrumb items={[{ label: "Inbound", href: "/inbound" }, { label: "Qualification Rules", href: "/inbound?tab=qualification" }, { label: p.name }]} />
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back" onClick={() => ctx.go("qualification")} className="mt-1 w-9 h-9 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ArrowLeft size={16} /></button>
          <div>
            <div className="flex items-center gap-2.5"><h1 className="text-[24px] font-semibold text-slate-900">{p.name}</h1><StatusBadge status={p.status} /></div>
            <p className="text-[13.5px] text-slate-500 mt-0.5">{p.description || "No description"} · Updated {ago(p.updatedAt)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn icon={Pencil} onClick={() => ctx.go("qualification", { profile: id, edit: "1" })}>Edit profile</Btn>
          <Btn icon={Power} variant={p.status === "active" ? "danger" : "primary"} onClick={() => setConfirm(true)}>{p.status === "active" ? "Deactivate" : "Activate"}</Btn>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-5 items-start">
        <div className="space-y-4">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900 mb-3">Configuration</h3>
            <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Basic checks</p>
            <div className="flex flex-wrap gap-1.5 mb-4">
              {(Object.keys(CHECK_LABELS) as Array<keyof Checks>).map((k) => (
                <span key={k} className={cx("px-2 py-1 rounded-lg text-[12px] font-medium border", p.checks[k] ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-slate-50 border-slate-200 text-slate-400 line-through")}>{CHECK_LABELS[k].label}</span>
              ))}
            </div>
            <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Conditions</p>
            {p.criteria.items.length ? <Tree g={p.criteria} /> : <p className="text-[13px] text-slate-500">No conditions. Every lead that passes the basic checks qualifies.</p>}
            <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mt-4 mb-1.5">Thresholds</p>
            <p className="text-[13px] text-slate-700">Qualified at {p.thresholds.qualify}+ · Review at {p.thresholds.review}+</p>
          </section>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><FlaskConical size={16} className="text-[#C94C1E]" />Test this profile</h3>
              <p className="text-[12.5px] text-slate-500">Runs the profile on a lead without saving anything. Live assignments and the profile&apos;s status don&apos;t change.</p>
            </div>
            <Select className="w-72" value={sample} onChange={pick} placeholder="Start from an empty lead" ariaLabel="Test lead"
              options={[...SAMPLES.map((s, i) => ({ value: String(i), label: `Sample: ${s.label}` })), ...(recent.data?.items || []).slice(0, 15).map((e) => ({ value: `e:${e.id}`, label: `Real enquiry: ${e.name || e.email}${e.company ? ` · ${e.company}` : ""}` }))]} />
          </div>
          <LeadForm value={lead} onChange={(v) => { setLead(v); setResult(null); }} fields={formFields} highlight={fieldsUsed} />
          <div className="mt-4 flex items-center gap-3">
            <Btn variant="primary" icon={Play} busy={busy === "test"} onClick={run}>Run test</Btn>
            {p.status !== "active" && <span className="text-[12px] text-slate-500">This profile is {p.status}. Tests work the same way.</span>}
          </div>
          {result && (
            <div className="mt-5 pt-5 border-t border-slate-100 space-y-3">
              <Note tone="blue">Test result. Nothing was saved, assigned or sent.{result.lead.region && !lead.region ? <> Region worked out as <b>{result.lead.region}</b>.</> : null}{result.lead.seniority && !lead.seniority ? <> Seniority worked out as <b>{result.lead.seniority}</b>.</> : null}</Note>
              <EvaluationView ev={result.evaluation} />
            </div>
          )}
        </section>
      </div>

      <Confirm open={confirm} busy={busy === "status"} onClose={() => setConfirm(false)} onConfirm={toggle} tone={p.status === "active" ? "danger" : "primary"}
        title={p.status === "active" ? "Deactivate this profile?" : "Activate this profile?"} confirm={p.status === "active" ? "Deactivate" : "Activate"}
        body={p.status === "active" ? "Lead sources using it will fall back to another active profile. If none is active, new enquiries wait for a manual review." : "New enquiries will be qualified with this profile from now on. Enquiries already received are not re-scored."} />
    </div>
  );
}
