"use client";

import { useState } from "react";
import { Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { PRESET_SKILLS, coachingSend, type CoachingMember, type CoachingPlan } from "./coaching-data";

type Step = { id: string; text: string; dueAt: string };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function plusDays(n: number): string {
  return new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
}

export default function CoachingPlanModal({ actor, members, plan, presetMember, onClose, onSaved }: {
  actor: string;
  members: CoachingMember[];
  plan?: CoachingPlan | null;
  presetMember?: string;
  onClose: () => void;
  onSaved: (plan: CoachingPlan) => void;
}) {
  const editing = !!plan;
  const [member, setMember] = useState(plan?.memberEmail || presetMember || "");
  const initialSkill = plan?.skill || "";
  const [skill, setSkill] = useState(initialSkill && !PRESET_SKILLS.includes(initialSkill) ? "__custom" : initialSkill);
  const [customSkill, setCustomSkill] = useState(initialSkill && !PRESET_SKILLS.includes(initialSkill) ? initialSkill : "");
  const [goal, setGoal] = useState(plan?.goal || "");
  const [steps, setSteps] = useState<Step[]>(
    plan?.actions.length
      ? plan.actions.map((a) => ({ id: a.id, text: a.text, dueAt: a.dueAt ? new Date(a.dueAt).toISOString().slice(0, 10) : "" }))
      : [{ id: "", text: "", dueAt: "" }],
  );
  const [startDate, setStartDate] = useState(plan?.startDate || today());
  const [reviewDate, setReviewDate] = useState(plan?.reviewDate || plusDays(30));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sdrs = members.filter((m) => m.role === "sdr");
  const aes = members.filter((m) => m.role === "ae");
  const pickedName = members.find((m) => m.email === member)?.name || plan?.memberName || "";

  async function save() {
    setError("");
    const finalSkill = skill === "__custom" ? customSkill.trim() : skill;
    const cleanSteps = steps.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text);
    if (!member) { setError("Pick who this plan is for."); return; }
    if (!finalSkill) { setError("Choose the skill to improve."); return; }
    if (!cleanSteps.length) { setError("Add at least one action step."); return; }
    if (reviewDate && startDate && reviewDate < startDate) { setError("The review date can't be before the start date."); return; }
    setBusy(true);
    const body = { skill: finalSkill, goal: goal.trim(), actions: cleanSteps.map((s) => ({ id: s.id || undefined, text: s.text, dueAt: s.dueAt })), startDate, reviewDate };
    const res = editing
      ? await coachingSend("PATCH", actor, { id: plan!.id, action: "edit", ...body })
      : await coachingSend("POST", actor, { memberEmail: member, ...body });
    setBusy(false);
    if (!res.ok || !res.plan) { setError(res.error || "Couldn't save the plan."); return; }
    onSaved(res.plan);
  }

  const field = "mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px] bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20";

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/40" onClick={onClose} />
      <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(620px,94vw)] max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col">
        <div className="px-6 pt-5 pb-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-bold text-slate-900 inline-flex items-center gap-2"><Sparkles size={18} className="text-violet-600" />{editing ? "Edit coaching plan" : "Create coaching plan"}</h3>
            <p className="text-[12.5px] text-slate-500 mt-0.5">{pickedName ? `For ${pickedName}` : "Pick an SDR or AE and the skill they should improve."}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="px-6 py-4 overflow-y-auto space-y-4">
          <label className="block text-[12.5px] font-semibold text-slate-700">Team member
            <select value={member} onChange={(e) => setMember(e.target.value)} disabled={editing} className={field}>
              <option value="">Select an SDR or AE…</option>
              {sdrs.length > 0 && <optgroup label="SDRs">{sdrs.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}</optgroup>}
              {aes.length > 0 && <optgroup label="Account Executives">{aes.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}</optgroup>}
            </select>
            {members.length === 0 && <span className="block mt-1 text-[11.5px] font-normal text-amber-700">No SDRs or AEs on your team yet — invite them from Team Settings first.</span>}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-[12.5px] font-semibold text-slate-700">Skill to improve
              <select value={skill} onChange={(e) => setSkill(e.target.value)} className={field}>
                <option value="">Choose a skill…</option>
                {PRESET_SKILLS.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value="__custom">Other…</option>
              </select>
            </label>
            {skill === "__custom" && (
              <label className="block text-[12.5px] font-semibold text-slate-700">Custom skill
                <input value={customSkill} onChange={(e) => setCustomSkill(e.target.value)} placeholder="e.g. Multi-threading" className={field} />
              </label>
            )}
          </div>
          <label className="block text-[12.5px] font-semibold text-slate-700">Goal
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={2} placeholder="What does success look like? e.g. Raise meeting acceptance from 55% to 70%"
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
          </label>
          <div>
            <p className="text-[12.5px] font-semibold text-slate-700">Action steps</p>
            <ul className="mt-1.5 space-y-2">
              {steps.map((s, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="w-5 text-[12px] text-slate-400 tabular-nums text-right">{i + 1}.</span>
                  <input value={s.text} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                    placeholder="e.g. Shadow 3 discovery calls with a top AE" className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
                  <input type="date" value={s.dueAt} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, dueAt: e.target.value } : x)))}
                    title="Due date (optional)" className="w-[140px] h-9 px-2 rounded-lg border border-slate-200 text-[12.5px] text-slate-600" />
                  <button type="button" onClick={() => setSteps((all) => (all.length > 1 ? all.filter((_, j) => j !== i) : [{ id: "", text: "", dueAt: "" }]))}
                    title="Remove step" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setSteps((all) => [...all, { id: "", text: "", dueAt: "" }])}
              className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#C94C1E] hover:underline"><Plus size={13} /> Add step</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12.5px] font-semibold text-slate-700">Start date
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={field} />
            </label>
            <label className="block text-[12.5px] font-semibold text-slate-700">Review date
              <input type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} className={field} />
            </label>
          </div>
          {error && <p className="text-[12.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={busy}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-60">
            {busy && <Loader2 size={14} className="animate-spin" />}{editing ? "Save changes" : "Create plan"}
          </button>
        </div>
      </div>
    </>
  );
}
