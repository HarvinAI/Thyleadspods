"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, FlaskConical, Plus, Trash2, Wand2 } from "lucide-react";
import { Avatar, Breadcrumb, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, ErrorBox, Input, Label, LeadForm, Modal, Note, Select, StatusBadge, SAMPLES, type LeadInput } from "@/components/enterprise/inbound/ui";
import { RoutingView } from "@/components/enterprise/inbound/results";
import type { RoutingResp } from "@/components/enterprise/inbound/routing";
import { FIELD_BY_KEY, LEAD_FIELDS, OP_BY_KEY, REGIONS, operatorsFor, type Condition } from "@/lib/enterprise/inbound/fields";
import type { RouteResult } from "@/lib/enterprise/inbound/route";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type Draft = { id?: string; name: string; status: string; conditions: Condition[]; sdrs: string[]; distribution: "round_robin" | "queue"; unavailable: "fallback" | "next_rule" };

let seq = 0;
const uid = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;
const BLANK: Draft = { name: "", status: "draft", conditions: [{ id: "c1", field: "region", op: "eq", value: "" }], sdrs: [], distribution: "round_robin", unavailable: "fallback" };

function problems(d: Draft, known: Set<string>): string[] {
  const out: string[] = [];
  if (!d.name.trim()) out.push("Enter a rule name.");
  if (!d.conditions.length) out.push("Add at least one condition.");
  for (const c of d.conditions) {
    const o = OP_BY_KEY.get(c.op);
    if (!c.field) out.push("Choose a field for every condition.");
    else if (o?.needsValue && !c.value.trim()) out.push(`Enter a value for ${FIELD_BY_KEY.get(c.field)?.label}.`);
  }
  if (!d.sdrs.filter((e) => known.has(e)).length) out.push("Select at least one eligible SDR.");
  return Array.from(new Set(out));
}

export default function RuleEditor({ ctx, id }: { ctx: InCtx; id: string }) {
  const { data, error } = useInbound<RoutingResp>(ctx.actor, { view: "routing" }, 0);
  const post = usePost(ctx.actor);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<"activate" | "leave" | "delete" | null>(null);
  const [testing, setTesting] = useState(false);
  const [lead, setLead] = useState<LeadInput>({ ...SAMPLES[1].lead });
  const [result, setResult] = useState<RouteResult | null>(null);

  if (data && !draft) {
    const r = id ? data.rules.find((x) => x.id === id) : null;
    const d: Draft = r ? { id: r.id, name: r.name, status: r.status, conditions: r.conditions, sdrs: r.sdrs, distribution: r.distribution, unavailable: r.unavailable } : BLANK;
    setDraft(d); setInitial(JSON.stringify(d));
  }
  const dirty = !!draft && JSON.stringify(draft) !== initial;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!data || !draft) return <PageLoader />;
  if (id && !data.rules.some((x) => x.id === id)) return <ErrorBox>This routing rule no longer exists.</ErrorBox>;

  const known = new Set(data.sdrs.map((s) => s.email));
  const errs = problems(draft, known);
  const live = draft.status === "enabled";
  const regionValues = draft.conditions.filter((c) => c.field === "region" && c.value).flatMap((c) => c.value.split(",").map((v) => v.trim().toLowerCase()));
  const suggested = data.sdrs.filter((s) => s.region && regionValues.some((r) => s.region.toLowerCase().includes(r) || r.includes(s.region.toLowerCase())));
  const setCond = (cid: string, patch: Partial<Condition>) => setDraft({ ...draft, conditions: draft.conditions.map((c) => (c.id === cid ? { ...c, ...patch } : c)) });
  const leave = () => ctx.go("routing");

  const save = async (activate: boolean) => {
    setShow(true);
    if ((activate || live) && errs.length) { setConfirm(null); return; }
    if (!draft.name.trim()) return;
    setBusy(activate ? "activate" : "save");
    const r = await post<{ id?: string; status?: string }>("saveRule", { rule: draft, activate });
    setBusy(""); setConfirm(null);
    if (r.error) { ctx.say(false, r.error); return; }
    const next = { ...draft, id: r.id, status: r.status || draft.status };
    setDraft(next); setInitial(JSON.stringify(next));
    ctx.say(true, activate ? "Rule saved and activated" : live ? "Changes saved to the active rule" : "Saved as draft");
    ctx.refresh();
    if (!id && r.id) ctx.go("routing", { rule: r.id });
  };
  const runTest = async () => {
    setBusy("test");
    const r = await post<{ routing: RouteResult }>("testRouting", { lead, rule: { ...draft, id: draft.id || "" } });
    setBusy("");
    if (r.error) { ctx.say(false, r.error); return; }
    setResult(r.routing);
  };

  return (
    <div className="pt-4">
      <Breadcrumb items={[{ label: "Inbound", href: "/inbound" }, { label: "Routing rules", href: "/inbound?tab=routing" }, { label: id ? draft.name || "Rule" : "New rule" }]} />
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back" onClick={() => (dirty ? setConfirm("leave") : leave())} className="mt-1 w-9 h-9 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ArrowLeft size={16} /></button>
          <div>
            <div className="flex items-center gap-2.5"><h1 className="text-[24px] font-semibold text-slate-900">{id ? "Edit routing rule" : "New routing rule"}</h1><StatusBadge status={draft.status} /></div>
            <p className="text-[13.5px] text-slate-500 mt-0.5">Route qualified leads that match these conditions to the right SDRs.{dirty && <span className="ml-2 text-amber-700 font-medium">Unsaved changes</span>}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {id && <Btn variant="danger" icon={Trash2} onClick={() => setConfirm("delete")}>Delete</Btn>}
          <Btn icon={FlaskConical} onClick={() => { setTesting(true); setResult(null); }}>Test this rule</Btn>
          {!live && <Btn busy={busy === "save"} onClick={() => save(false)}>Save as draft</Btn>}
          {live ? <Btn variant="primary" busy={busy === "save"} onClick={() => save(false)}>Save changes</Btn>
            : <Btn variant="primary" busy={busy === "activate"} onClick={() => { setShow(true); if (!errs.length) setConfirm("activate"); }}>Save and activate</Btn>}
        </div>
      </div>

      {show && errs.length > 0 && <div className="mb-4"><ErrorBox><p className="font-semibold">{live ? "Active rules must stay complete:" : "Fix these issues before activating:"}</p><ul className="list-disc pl-4 mt-1">{errs.map((e) => <li key={e}>{e}</li>)}</ul></ErrorBox></div>}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <label className="block"><Label required>Rule name</Label><Input value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="e.g. North India" invalid={show && !draft.name.trim()} /></label>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900">A. Routing conditions</h3>
            <p className="text-[12.5px] text-slate-500 mb-3">All conditions must match for this rule to apply. If the form doesn&apos;t send a region, it&apos;s detected from the lead&apos;s country and state.</p>
            <div className="space-y-2.5">
              {draft.conditions.map((c, i) => {
                const f = FIELD_BY_KEY.get(c.field);
                const o = OP_BY_KEY.get(c.op);
                const bad = show && (!c.field || (o?.needsValue && !c.value.trim()));
                return (
                  <div key={c.id}>
                    {i > 0 && <p className="text-[10.5px] font-bold tracking-wider text-slate-400 my-1.5 pl-1">AND</p>}
                    <div className={cx("grid grid-cols-1 md:grid-cols-[1fr_1fr_1.4fr_auto] gap-2 rounded-xl border p-3", bad ? "border-rose-200" : "border-slate-200")}>
                      <Select value={c.field} onChange={(v) => setCond(c.id, { field: v, op: operatorsFor(v)[0]?.key || "eq", value: "" })} placeholder="Field" options={LEAD_FIELDS.map((x) => ({ value: x.key, label: x.label }))} ariaLabel="Field" />
                      <Select value={c.op} onChange={(v) => setCond(c.id, { op: v as Condition["op"] })} options={operatorsFor(c.field || "name").map((x) => ({ value: x.key, label: x.label }))} ariaLabel="Operator" disabled={!c.field} />
                      {!o?.needsValue ? <div className="h-10 flex items-center px-3 text-[12.5px] text-slate-400">No value needed</div>
                        : f?.options && c.op !== "in" ? <Select value={c.value} onChange={(v) => setCond(c.id, { value: v })} placeholder="Choose" options={f.options.map((x) => ({ value: x, label: x }))} invalid={!!bad} />
                          : <Input value={c.value} onChange={(v) => setCond(c.id, { value: v })} invalid={!!bad} placeholder={c.op === "in" ? "Separate values with commas" : "Value"} />}
                      <button type="button" aria-label="Remove condition" onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((x) => x.id !== c.id) })} className="w-10 h-10 rounded-lg grid place-items-center text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
                    </div>
                    {c.field === "region" && (c.op === "eq" || c.op === "in") && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {REGIONS.map((r) => {
                          const vals = c.value.split(",").map((v) => v.trim()).filter(Boolean);
                          const on = vals.includes(r);
                          return <button key={r} type="button" onClick={() => {
                            if (c.op === "eq") setCond(c.id, { value: r });
                            else setCond(c.id, { value: (on ? vals.filter((v) => v !== r) : [...vals, r]).join(", ") });
                          }} className={cx("px-2.5 h-7 rounded-lg text-[12px] font-medium border", on ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-300")}>{r}</button>;
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              <Btn size="sm" icon={Plus} onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, { id: uid(), field: "", op: "eq", value: "" }] })}>Add condition</Btn>
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">B. Eligible SDRs</h3>
                <p className="text-[12.5px] text-slate-500">Only selected SDRs who aren&apos;t paused receive leads from this rule.</p>
              </div>
              {suggested.length > 0 && suggested.some((s) => !draft.sdrs.includes(s.email)) && (
                <Btn size="sm" variant="soft" icon={Wand2} onClick={() => setDraft({ ...draft, sdrs: Array.from(new Set([...draft.sdrs, ...suggested.map((s) => s.email)])) })}>Add SDRs from this region ({suggested.length})</Btn>
              )}
            </div>
            {data.sdrs.length === 0 ? <Note tone="amber">No SDRs on your team yet. Invite them from Team settings first.</Note> : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {data.sdrs.map((s) => {
                  const on = draft.sdrs.includes(s.email);
                  return (
                    <button key={s.email} type="button" onClick={() => setDraft({ ...draft, sdrs: on ? draft.sdrs.filter((e) => e !== s.email) : [...draft.sdrs, s.email] })}
                      className={cx("flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors", on ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:border-slate-300")}>
                      <span className={cx("w-4 h-4 rounded border grid place-items-center shrink-0", on ? "bg-[var(--select-fill)] border-[var(--select-border)]" : "border-slate-300 bg-white")}>{on && <span className="w-2 h-2 bg-white rounded-sm" />}</span>
                      <Avatar name={s.name} size={28} />
                      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-slate-800 truncate">{s.name}</span><span className="block text-[11.5px] text-slate-500 truncate">{s.region || "No region set"} · {s.assigned30} inbound in 30 days</span></span>
                      {s.paused && <span className="text-[10.5px] font-bold uppercase text-amber-600">Paused</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {draft.sdrs.filter((e) => !known.has(e)).length > 0 && (
              <div className="mt-3"><Note tone="amber">{draft.sdrs.filter((e) => !known.has(e)).join(", ")} {draft.sdrs.filter((e) => !known.has(e)).length === 1 ? "is" : "are"} no longer on the team. <button type="button" className="font-semibold underline" onClick={() => setDraft({ ...draft, sdrs: draft.sdrs.filter((e) => known.has(e)) })}>Remove</button></Note></div>
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900">C. Distribution</h3>
            <p className="text-[12.5px] text-slate-500 mb-3">How leads are shared when more than one SDR is eligible.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {([["round_robin", "Round robin", "SDRs take turns in order: A → B → C → A. Leads that arrive at the same time are never assigned to the same SDR by mistake."],
                ["queue", "Queue", "The SDR who has waited longest since their last inbound lead goes next. Manually assigned leads count too."]] as const).map(([k, l, d]) => (
                <button key={k} type="button" onClick={() => setDraft({ ...draft, distribution: k })} className={cx("text-left rounded-xl border px-3.5 py-3", draft.distribution === k ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:border-slate-300")}>
                  <span className="block text-[13px] font-semibold text-slate-800">{l}</span><span className="block text-[12px] text-slate-500 mt-0.5">{d}</span>
                </button>
              ))}
            </div>
            <p className="text-[12px] text-slate-400 mt-2">Weighted and capacity-based distribution are coming soon.</p>

            <h4 className="text-[13.5px] font-bold text-slate-900 mt-5 mb-2">If no eligible SDR is available</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {([["fallback", "Use the fallback", "The manager queue, or the fallback SDR set on the Routing rules page"], ["next_rule", "Try the next rule", "Continue to the next rule in the list"]] as const).map(([k, l, d]) => (
                <button key={k} type="button" onClick={() => setDraft({ ...draft, unavailable: k })} className={cx("text-left rounded-xl border px-3.5 py-3", draft.unavailable === k ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:border-slate-300")}>
                  <span className="block text-[13px] font-semibold text-slate-800">{l}</span><span className="block text-[12px] text-slate-500 mt-0.5">{d}</span>
                </button>
              ))}
            </div>
          </section>
        </div>

        <aside className="xl:sticky xl:top-4 space-y-4">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 text-[13px] text-slate-600 space-y-2">
            <h3 className="text-[15px] font-bold text-slate-900 mb-1">Summary</h3>
            <p>When a qualified lead has <b className="text-slate-800">{draft.conditions.filter((c) => c.field).map((c) => `${FIELD_BY_KEY.get(c.field)?.label.toLowerCase()} ${OP_BY_KEY.get(c.op)?.label} ${c.value}`.trim()).join(" and ") || "…"}</b>,</p>
            <p>send it to <b className="text-slate-800">{draft.sdrs.filter((e) => known.has(e)).map((e) => data.sdrs.find((s) => s.email === e)?.name).join(", ") || "…"}</b>{draft.sdrs.length > 1 ? <> using <b className="text-slate-800">{draft.distribution === "queue" ? "the queue" : "round robin"}</b></> : null}.</p>
            <p>If no one is available, {draft.unavailable === "next_rule" ? "try the next rule" : "use the fallback"}.</p>
          </section>
          <section className={cx("rounded-2xl border p-4 text-[12.5px]", errs.length ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>
            {errs.length ? <><p className="font-bold mb-1">Not ready to activate</p><ul className="list-disc pl-4 space-y-0.5">{errs.map((e) => <li key={e}>{e}</li>)}</ul></> : <p className="font-bold">Ready to activate</p>}
          </section>
        </aside>
      </div>

      <Modal open={testing} onClose={() => setTesting(false)} title="Test this rule" subtitle="Runs with your current unsaved settings. Simulations don't update counters, assign leads or notify anyone." width={720}
        footer={<><Btn onClick={() => setTesting(false)}>Close</Btn><Btn variant="primary" icon={FlaskConical} busy={busy === "test"} onClick={runTest}>Run simulation</Btn></>}>
        <div className="space-y-4">
          <LeadForm value={lead} onChange={(v) => { setLead(v); setResult(null); }} fields={Array.from(new Set(["name", "email", "company", "title", ...draft.conditions.map((c) => c.field).filter(Boolean), "country", "state", "region"]))} highlight={draft.conditions.map((c) => c.field)} />
          {result && <RoutingView r={result} simulated />}
        </div>
      </Modal>

      <Confirm open={confirm === "activate"} busy={busy === "activate"} onClose={() => setConfirm(null)} onConfirm={() => save(true)} title="Activate this routing rule?" confirm="Activate"
        body="Qualified leads that match this rule will be assigned to its SDRs automatically, added to their lead lists, and the SDRs will be notified. Test the rule first if you're unsure." />
      <Confirm open={confirm === "leave"} onClose={() => setConfirm(null)} onConfirm={() => { setConfirm(null); leave(); }} title="Discard your changes?" confirm="Discard" tone="danger" body="You have unsaved changes on this rule." />
      <Confirm open={confirm === "delete"} busy={busy === "delete"} onClose={() => setConfirm(null)} tone="danger" title={`Delete "${draft.name}"?`} confirm="Delete"
        body="This can't be undone. Leads already assigned by this rule stay with their SDRs."
        onConfirm={async () => { setBusy("delete"); const r = await post("deleteRule", { id }); setBusy(""); setConfirm(null); ctx.say(!r.error, r.error || "Rule deleted"); if (!r.error) { ctx.refresh(); leave(); } }} />
    </div>
  );
}
