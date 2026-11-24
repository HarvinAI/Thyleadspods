"use client";

import { useState } from "react";
import { Check, Lightbulb, Loader2, Sparkles, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { aeSend, useAeActor } from "@/components/enterprise/ae/ae-ui";
import { PriorityPill, TypeChip, dueLabel, type TaskPriority, type TaskType } from "@/components/enterprise/sdr/tasks/task-meta";

type Suggestion = {
  title: string; description: string; type: TaskType; priority: TaskPriority; dueAt: string;
  relatedCompany: string; relatedDomain: string; relatedContact: string; reason: string;
};

export default function AiTasksCard({ onAdded }: { onAdded: () => void }) {
  const actor = useAeActor();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function generate() {
    setOpen(true); setLoading(true); setErr(""); setNote("");
    try {
      const r = await fetch(`/api/ae/tasks/suggest?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "Couldn't generate tasks. Try again."); setItems([]); }
      else { setItems(j.suggestions || []); setPicked(new Set((j.suggestions || []).map((_: unknown, i: number) => i))); setNote(j.note || ""); }
    } catch { setErr("Network error — try again"); }
    setLoading(false);
  }

  async function add() {
    setSaving(true); setErr("");
    let added = 0;
    for (const i of Array.from(picked).sort((a, b) => a - b)) {
      const s = items[i];
      const r = await aeSend("/api/sdr/tasks", "POST", actor, {
        title: s.title, description: s.description, type: s.type, priority: s.priority, status: "pending", dueAt: s.dueAt,
        relatedCompany: s.relatedCompany, relatedDomain: s.relatedDomain, relatedContact: s.relatedContact, scope: s.relatedDomain ? "account" : "mine",
      });
      if (!r.ok) { setErr(r.error); break; }
      added += 1;
    }
    setSaving(false);
    if (added) { onAdded(); setOpen(false); }
  }

  return (
    <>
      <div className="mt-6 rounded-2xl bg-[#FFF7EE] border border-[#FCE3C8] p-4">
        <p className="flex items-center gap-2 text-[15px] font-bold text-[#C2410C]"><Lightbulb size={18} className="text-amber-500" /> Plan your next steps</p>
        <p className="mt-1.5 text-[13px] text-slate-600 leading-snug">Turn every meeting into a clear list of follow-up tasks.</p>
        <button type="button" onClick={() => void generate()} className="mt-3 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-violet-100 text-violet-700 text-[13.5px] font-semibold hover:bg-violet-200">
          <Sparkles size={15} /> Generate tasks
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-[80] bg-slate-900/30 flex items-center justify-center p-4" onClick={() => !saving && setOpen(false)}>
          <div className="w-full max-w-[640px] max-h-[86vh] bg-white rounded-2xl shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 flex items-center gap-2"><Sparkles size={17} className="text-violet-600" /> Suggested tasks</h3>
                <p className="text-[12.5px] text-slate-500 mt-0.5">Based on your meetings and open opportunities. Select the tasks to add.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={17} /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
              {loading ? <div className="py-12 grid place-items-center"><Loader2 size={22} className="animate-spin text-violet-400" /></div>
                : items.length === 0 ? <p className="py-10 text-center text-[13.5px] text-slate-500">{note || err || "No new task suggestions right now. You're up to date."}</p>
                : items.map((s, i) => {
                  const on = picked.has(i);
                  const dl = dueLabel(s.dueAt, false);
                  return (
                    <button key={i} type="button" onClick={() => setPicked((p) => { const n = new Set(p); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
                      className={cx("w-full text-left flex gap-3 p-3 rounded-xl border", on ? "border-violet-300 bg-violet-50/50" : "border-slate-200 hover:bg-slate-50")}>
                      <span className={cx("mt-0.5 w-5 h-5 rounded-md border grid place-items-center shrink-0", on ? "bg-violet-600 border-violet-600 text-white" : "border-slate-300")}>{on && <Check size={13} />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-slate-900">{s.title}</span>
                        {s.description && <span className="block text-[12.5px] text-slate-500 mt-0.5">{s.description}</span>}
                        <span className="mt-2 flex flex-wrap items-center gap-2">
                          <TypeChip type={s.type} /><PriorityPill priority={s.priority} />
                          <span className="text-[12px] text-slate-500">{dl.text}</span>
                          {s.relatedCompany && <span className="text-[12px] text-slate-500">· {s.relatedCompany}</span>}
                        </span>
                        {s.reason && <span className="block mt-1.5 text-[11.5px] text-violet-600">{s.reason}</span>}
                      </span>
                    </button>
                  );
                })}
            </div>
            {err && items.length > 0 && <p className="px-5 pb-2 text-[12.5px] text-rose-600">{err}</p>}
            <div className="px-5 py-3.5 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700">Cancel</button>
              <button type="button" onClick={() => void add()} disabled={saving || loading || picked.size === 0}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-50">
                {saving && <Loader2 size={15} className="animate-spin" />} Add {picked.size} task{picked.size === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
