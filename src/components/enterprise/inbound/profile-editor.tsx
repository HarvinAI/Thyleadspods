"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FolderPlus, Plus, Trash2 } from "lucide-react";
import { Breadcrumb, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, ErrorBox, Input, Label, Select, StatusBadge, TextArea, Toggle } from "@/components/enterprise/inbound/ui";
import { FIELD_BY_KEY, LEAD_FIELDS, OP_BY_KEY, describe, describeGroup, isGroup, operatorsFor, type Condition, type Group } from "@/lib/enterprise/inbound/fields";
import { CHECK_LABELS, DEFAULT_CHECKS, validateProfile, type Checks } from "@/lib/enterprise/inbound/qualify";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

export type Draft = { id?: string; name: string; description: string; status: string; checks: Checks; criteria: Group; thresholds: { qualify: number; review: number } };

let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const newCond = (): Condition => ({ id: uid("c"), field: "", op: "eq", value: "", weight: 1, required: false });

const BLANK: Draft = {
  name: "", description: "", status: "draft", checks: { ...DEFAULT_CHECKS },
  criteria: { id: "root", logic: "AND", items: [
    { id: "c1", field: "seniority", op: "in", value: "C-Level, Founder, VP, Head, Director", weight: 3, required: false },
    { id: "c2", field: "employees", op: "gt", value: "50", weight: 2, required: false },
  ] },
  thresholds: { qualify: 80, review: 55 },
};

function mapGroup(g: Group, id: string, fn: (g: Group) => Group): Group {
  if (g.id === id) return fn(g);
  return { ...g, items: g.items.map((x) => (isGroup(x) ? mapGroup(x, id, fn) : x)) };
}

function mapCond(g: Group, id: string, fn: (c: Condition) => Condition | null): Group {
  return { ...g, items: g.items.map((x) => (isGroup(x) ? mapCond(x, id, fn) : x.id === id ? fn(x) : x)).filter((x): x is Condition | Group => !!x) };
}

function removeGroup(g: Group, id: string): Group {
  return { ...g, items: g.items.filter((x) => !(isGroup(x) && x.id === id)).map((x) => (isGroup(x) ? removeGroup(x, id) : x)) };
}

function condErrors(c: Condition): string {
  if (!c.field) return "Pick a field";
  const o = OP_BY_KEY.get(c.op);
  if (!o) return "Pick an operator";
  if (o.needsValue && !String(c.value || "").trim()) return "Enter a value";
  if ((c.op === "gt" || c.op === "lt") && !Number.isFinite(Number(String(c.value).replace(/[, ]/g, "")))) return "Enter a number";
  return "";
}

function ValueInput({ c, onChange, invalid }: { c: Condition; onChange: (v: string) => void; invalid: boolean }) {
  const f = FIELD_BY_KEY.get(c.field);
  const o = OP_BY_KEY.get(c.op);
  if (!o?.needsValue) return <div className="h-10 flex items-center px-3 text-[12.5px] text-slate-400">No value needed</div>;
  if (f?.options && c.op === "in") {
    const picked = c.value.split(",").map((s) => s.trim()).filter(Boolean);
    return (
      <div className={cx("min-h-10 flex flex-wrap gap-1 p-1.5 rounded-xl border bg-white", invalid ? "border-rose-300" : "border-slate-200")}>
        {f.options.map((opt) => {
          const on = picked.includes(opt);
          return <button key={opt} type="button" onClick={() => onChange((on ? picked.filter((p) => p !== opt) : [...picked, opt]).join(", "))}
            className={cx("px-2 h-7 rounded-lg text-[12px] font-medium border", on ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-300")}>{opt}</button>;
        })}
      </div>
    );
  }
  if (f?.options) return <Select value={c.value} onChange={onChange} placeholder="Choose a value" options={f.options.map((x) => ({ value: x, label: x }))} invalid={invalid} />;
  return <Input value={c.value} onChange={onChange} invalid={invalid} placeholder={f?.type === "number" ? "e.g. 50" : c.op === "in" || c.op === "contains" || c.op === "not_contains" ? "Separate several values with commas" : "Value"} />;
}

function CondRow({ c, onChange, onRemove, showErrors }: { c: Condition; onChange: (c: Condition) => void; onRemove: () => void; showErrors: boolean }) {
  const err = showErrors ? condErrors(c) : "";
  const ops = c.field ? operatorsFor(c.field) : [];
  return (
    <div className={cx("rounded-xl border bg-white p-3", err ? "border-rose-200" : "border-slate-200")}>
      <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr_1.6fr] gap-2">
        <Select value={c.field} onChange={(v) => { const first = operatorsFor(v)[0]?.key || "eq"; onChange({ ...c, field: v, op: operatorsFor(v).some((o) => o.key === c.op) ? c.op : first, value: "" }); }}
          placeholder="Field" options={LEAD_FIELDS.map((f) => ({ value: f.key, label: f.label }))} invalid={!!err && !c.field} ariaLabel="Field" />
        <Select value={c.field ? c.op : ""} onChange={(v) => onChange({ ...c, op: v as Condition["op"] })} placeholder="Operator" disabled={!c.field}
          options={ops.map((o) => ({ value: o.key, label: o.label }))} ariaLabel="Operator" />
        <ValueInput c={c} onChange={(v) => onChange({ ...c, value: v })} invalid={!!err && err !== "Pick a field"} />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-[12.5px] font-medium text-slate-700" title="A required condition must pass for the lead to qualify. An optional condition adds to the score.">
            <Toggle on={!!c.required} onChange={(v) => onChange({ ...c, required: v })} label="Required" />Required
          </label>
          {!c.required && (
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600" title="How much this condition counts towards the score, compared with the other optional conditions.">
              Weight
              <select value={c.weight || 1} onChange={(e) => onChange({ ...c, weight: Number(e.target.value) })} className="h-8 px-2 rounded-lg border border-slate-200 text-[12.5px] bg-white">
                {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </label>
          )}
          {err && <span className="text-[12px] font-medium text-rose-600">{err}</span>}
        </div>
        <button type="button" onClick={onRemove} aria-label="Remove condition" className="w-8 h-8 rounded-lg grid place-items-center text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function GroupBox({ g, depth, set, showErrors }: { g: Group; depth: number; set: (fn: (root: Group) => Group) => void; showErrors: boolean }) {
  return (
    <div className={cx("space-y-2.5", depth > 0 && "rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] text-slate-600">
          <span>{depth === 0 ? "Required conditions combine with" : "Inside this group, combine with"}</span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {(["AND", "OR"] as const).map((l) => (
              <button key={l} type="button" onClick={() => set((r) => mapGroup(r, g.id, (x) => ({ ...x, logic: l })))}
                className={cx("px-3 h-7 rounded-md text-[12px] font-bold", g.logic === l ? "bg-[#C94C1E] text-white" : "text-slate-500 hover:text-slate-800")}>{l}</button>
            ))}
          </div>
          <span className="text-slate-400">{g.logic === "AND" ? "(all must pass)" : "(any one can pass)"}</span>
        </div>
        {depth > 0 && <button type="button" onClick={() => set((r) => removeGroup(r, g.id))} className="text-[12px] font-semibold text-rose-600 hover:underline">Remove group</button>}
      </div>
      {g.items.map((x, i) => (
        <div key={x.id}>
          {i > 0 && <div className="flex items-center gap-2 my-1.5"><span className="h-px flex-1 bg-slate-200" /><span className="text-[10.5px] font-bold tracking-wider text-slate-400">{g.logic}</span><span className="h-px flex-1 bg-slate-200" /></div>}
          {isGroup(x) ? <GroupBox g={x} depth={depth + 1} set={set} showErrors={showErrors} />
            : <CondRow c={x} showErrors={showErrors} onChange={(nc) => set((r) => mapCond(r, x.id, () => nc))} onRemove={() => set((r) => mapCond(r, x.id, () => null))} />}
        </div>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <Btn size="sm" icon={Plus} onClick={() => set((r) => mapGroup(r, g.id, (x) => ({ ...x, items: [...x.items, newCond()] })))}>Add condition</Btn>
        {depth < 2 && <Btn size="sm" variant="ghost" icon={FolderPlus} onClick={() => set((r) => mapGroup(r, g.id, (x) => ({ ...x, items: [...x.items, { id: uid("g"), logic: g.logic === "AND" ? "OR" : "AND", items: [newCond(), newCond()] }] })))}>Add group</Btn>}
      </div>
    </div>
  );
}

export default function ProfileEditor({ ctx, id }: { ctx: InCtx; id: string }) {
  const { data, error } = useInbound<{ profile: Draft }>(ctx.actor, id ? { view: "profile", id } : null, 0);
  const post = usePost(ctx.actor);
  const [draft, setDraft] = useState<Draft | null>(id ? null : BLANK);
  const [initial, setInitial] = useState(id ? "" : JSON.stringify(BLANK));
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState("");
  const [serverErrs, setServerErrs] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<"activate" | "leave" | null>(null);

  if (id && data?.profile && !draft) { setDraft(data.profile); setInitial(JSON.stringify(data.profile)); }
  const dirty = !!draft && JSON.stringify(draft) !== initial;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const errs = useMemo(() => (draft ? validateProfile(draft) : []), [draft]);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!draft) return <PageLoader />;

  const set = (fn: (root: Group) => Group) => setDraft({ ...draft, criteria: fn(draft.criteria) });
  const leave = () => ctx.go("qualification", id ? { profile: id } : undefined);
  const save = async (activate: boolean) => {
    setShowErrors(true);
    if (!draft.name.trim()) { setServerErrs(["Give the profile a name."]); return; }
    if (activate && errs.length) { setServerErrs(errs); setConfirm(null); return; }
    setBusy(activate ? "activate" : "draft");
    const r = await post<{ id?: string; status?: string }>("saveProfile", { profile: draft, activate });
    setBusy("");
    setConfirm(null);
    if (r.error) { setServerErrs(r.errors || [r.error]); ctx.say(false, r.error); return; }
    setInitial(JSON.stringify(draft));
    ctx.say(true, activate ? "Saved and activated. New enquiries are evaluated with this profile." : r.status === "active" ? "Changes saved to the live profile" : "Saved as a draft");
    ctx.refresh();
    ctx.go("qualification", { profile: r.id || id });
  };
  const required = (function count(g: Group): number { return g.items.reduce((n, x) => n + (isGroup(x) ? count(x) : x.required ? 1 : 0), 0); })(draft.criteria);
  const optional = (function count(g: Group): number { return g.items.reduce((n, x) => n + (isGroup(x) ? count(x) : x.required ? 0 : 1), 0); })(draft.criteria);
  const optList = (function walk(g: Group, out: Condition[] = []): Condition[] { for (const x of g.items) { if (isGroup(x)) walk(x, out); else if (!x.required && x.field) out.push(x); } return out; })(draft.criteria);

  return (
    <div className="pt-4">
      <Breadcrumb items={[{ label: "Inbound", href: "/inbound" }, { label: "Qualification Rules", href: "/inbound?tab=qualification" }, { label: id ? draft.name || "Profile" : "New profile" }]} />
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back" onClick={() => (dirty ? setConfirm("leave") : leave())} className="mt-1 w-9 h-9 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ArrowLeft size={16} /></button>
          <div>
            <div className="flex items-center gap-2.5"><h1 className="text-[24px] font-semibold text-slate-900">{id ? "Edit qualification profile" : "New qualification profile"}</h1><StatusBadge status={draft.status} /></div>
            <p className="text-[13.5px] text-slate-500 mt-0.5">Decide which enquiries are worth an SDR&apos;s time.{dirty && <span className="ml-2 text-amber-700 font-medium">Unsaved changes</span>}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => (dirty ? setConfirm("leave") : leave())}>Cancel</Btn>
          {draft.status !== "active" && <Btn busy={busy === "draft"} onClick={() => save(false)}>Save as draft</Btn>}
          {draft.status === "active" ? <Btn variant="primary" busy={busy === "activate"} onClick={() => save(true)}>Save changes</Btn>
            : <Btn variant="primary" busy={busy === "activate"} onClick={() => { setShowErrors(true); if (errs.length) { setServerErrs(errs); return; } setConfirm("activate"); }}>Save and activate</Btn>}
        </div>
      </div>

      {serverErrs.length > 0 && showErrors && (errs.length > 0 || serverErrs.some((e) => !errs.includes(e))) && (
        <div className="mb-4"><ErrorBox><p className="font-semibold">Fix these before activating:</p><ul className="list-disc pl-4 mt-1">{(errs.length ? errs : serverErrs).map((e) => <li key={e}>{e}</li>)}</ul></ErrorBox></div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-5 items-start">
        <div className="space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <label className="block"><Label required>Profile name</Label><Input value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="e.g. Mid-market decision makers" invalid={showErrors && !draft.name.trim()} /></label>
            <label className="block"><Label>Description</Label><TextArea rows={2} value={draft.description} onChange={(v) => setDraft({ ...draft, description: v })} placeholder="Who this profile is for, so your team knows when to use it" /></label>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900">Basic checks</h3>
            <p className="text-[12.5px] text-slate-500 mb-3">A lead that fails any of these is not qualified, whatever its score.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {(Object.keys(CHECK_LABELS) as Array<keyof Checks>).map((k) => (
                <label key={k} className="flex items-start gap-3 rounded-xl border border-slate-200 px-3.5 py-3 cursor-pointer hover:bg-slate-50">
                  <Toggle on={draft.checks[k]} onChange={(v) => setDraft({ ...draft, checks: { ...draft.checks, [k]: v } })} label={CHECK_LABELS[k].label} />
                  <span><span className="block text-[13px] font-semibold text-slate-800">{CHECK_LABELS[k].label}</span><span className="block text-[12px] text-slate-500">{CHECK_LABELS[k].hint}</span></span>
                </label>
              ))}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Conditions</h3>
                <p className="text-[12.5px] text-slate-500"><b className="text-slate-700">Required</b> conditions must pass (using AND / OR). <b className="text-slate-700">Optional</b> conditions build the score.</p>
              </div>
              <span className="text-[12px] text-slate-500">{required} required · {optional} optional</span>
            </div>
            <GroupBox g={draft.criteria} depth={0} set={set} showErrors={showErrors} />
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900">Score thresholds</h3>
            <p className="text-[12.5px] text-slate-500 mb-3">Score = optional conditions passed, by weight, out of 100. With no optional conditions, a lead that passes the required ones scores 100.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label><Label hint="At or above this score the lead is qualified and routed automatically.">Qualify at</Label>
                <Input value={String(draft.thresholds.qualify)} onChange={(v) => setDraft({ ...draft, thresholds: { ...draft.thresholds, qualify: Number(v.replace(/\D/g, "")) || 0 } })} invalid={showErrors && !(draft.thresholds.qualify > 0 && draft.thresholds.qualify <= 100)} /></label>
              <label><Label hint="Between this and the qualify score, the lead waits for a person to decide.">Send for review at</Label>
                <Input value={String(draft.thresholds.review)} onChange={(v) => setDraft({ ...draft, thresholds: { ...draft.thresholds, review: Number(v.replace(/\D/g, "")) || 0 } })} invalid={showErrors && !(draft.thresholds.review < draft.thresholds.qualify)} /></label>
            </div>
          </section>
        </div>

        <aside className="xl:sticky xl:top-4 space-y-4">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <h3 className="text-[15px] font-bold text-slate-900 mb-3">Logic preview</h3>
            <ol className="space-y-3 text-[12.5px] text-slate-600">
              <li><span className="font-bold text-slate-800">1. Basic checks</span><br />{(Object.keys(CHECK_LABELS) as Array<keyof Checks>).filter((k) => draft.checks[k]).map((k) => CHECK_LABELS[k].label).join(", ") || "None"}</li>
              <li><span className="font-bold text-slate-800">2. Must match</span><br />{required ? <span className="font-mono text-[12px] text-slate-700">{describeGroup(prune(draft.criteria, true) || { id: "x", logic: "AND", items: [] })}</span> : "Nothing required"}</li>
              <li><span className="font-bold text-slate-800">3. Score from</span>
                {optList.length ? <ul className="mt-1 space-y-0.5">{optList.map((c) => <li key={c.id} className="flex justify-between gap-2"><span className="truncate">{describe(c)}</span><span className="text-slate-400 shrink-0">×{c.weight || 1}</span></li>)}</ul> : <><br />No optional conditions</>}
              </li>
              <li><span className="font-bold text-slate-800">4. Result</span><br />≥ {draft.thresholds.qualify} qualified · ≥ {draft.thresholds.review} review · lower is not qualified. Missing data on a required field is an evaluation error.</li>
            </ol>
          </section>
          <section className={cx("rounded-2xl border p-4 text-[12.5px]", errs.length ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>
            {errs.length ? <><p className="font-bold mb-1">Not ready to activate</p><ul className="list-disc pl-4 space-y-0.5">{errs.map((e) => <li key={e}>{e}</li>)}</ul><p className="mt-2">You can still save it as a draft.</p></> : <p className="font-bold">Ready to activate</p>}
          </section>
        </aside>
      </div>

      <Confirm open={confirm === "activate"} busy={busy === "activate"} onClose={() => setConfirm(null)} onConfirm={() => save(true)} title="Save and activate this profile?" confirm="Activate"
        body="New enquiries will be qualified with this profile right away. Enquiries already received are not re-scored. Use Test profile first if you want to check a sample lead." />
      <Confirm open={confirm === "leave"} onClose={() => setConfirm(null)} onConfirm={() => { setConfirm(null); leave(); }} title="Discard your changes?" confirm="Discard" tone="danger"
        body="You have unsaved changes on this profile. Leaving now loses them." />
    </div>
  );
}

function prune(g: Group, required: boolean): Group | null {
  const items = g.items.map((x) => (isGroup(x) ? prune(x, required) : !!x.required === required && x.field ? x : null)).filter((x): x is Condition | Group => !!x);
  return items.length ? { ...g, items } : null;
}
