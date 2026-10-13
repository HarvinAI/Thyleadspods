"use client";

import { useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Circle, Loader2, MessageSquare, Pencil, Plus, Sparkles, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import CoachingPlanModal from "./coaching-plan-modal";
import { coachingSend, fmtDay, progressOf, useCoaching, type CoachingPlan } from "./coaching-data";

const STATUS: Record<CoachingPlan["status"], { label: string; cls: string }> = {
  active: { label: "Active", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  completed: { label: "Completed", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  cancelled: { label: "Cancelled", cls: "bg-slate-100 text-slate-500 border-slate-200" },
};

function StatusPill({ status }: { status: CoachingPlan["status"] }) {
  const s = STATUS[status];
  return <span className={cx("inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold", s.cls)}>{s.label}</span>;
}

function Progress({ plan }: { plan: CoachingPlan }) {
  const p = progressOf(plan);
  return (
    <div className="flex items-center gap-2">
      <span className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-violet-500" style={{ width: `${p.pct}%` }} /></span>
      <span className="text-[11.5px] text-slate-500 tabular-nums whitespace-nowrap">{p.done}/{p.total} steps</span>
    </div>
  );
}

function overdue(plan: CoachingPlan): boolean {
  return plan.status === "active" && !!plan.reviewDate && plan.reviewDate < new Date().toISOString().slice(0, 10);
}

export function PlanRow({ plan, showMember, onOpen }: { plan: CoachingPlan; showMember: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-violet-300 hover:bg-violet-50/30 transition-colors">
      <div className="flex items-start gap-2.5">
        {showMember && <Avatar name={plan.memberName} size={30} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {showMember && <span className="text-[13px] font-semibold text-slate-800 truncate">{plan.memberName}</span>}
            {showMember && <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">{plan.memberRole === "ae" ? "AE" : "SDR"}</span>}
            <StatusPill status={plan.status} />
          </div>
          <p className="text-[13px] text-slate-700 mt-0.5 truncate"><Sparkles size={12} className="inline text-violet-500 mr-1 -mt-0.5" />{plan.skill}</p>
          <div className="mt-2"><Progress plan={plan} /></div>
          <p className={cx("mt-1.5 text-[11.5px] inline-flex items-center gap-1", overdue(plan) ? "text-rose-600 font-semibold" : "text-slate-400")}>
            <CalendarDays size={11} /> Review {fmtDay(plan.reviewDate)}{overdue(plan) ? " · overdue" : ""}
          </p>
        </div>
      </div>
    </button>
  );
}

export function CoachingPlanDrawer({ plan, actor, isHead, readOnly, onClose, onChanged, onEdit }: {
  plan: CoachingPlan; actor: string; isHead: boolean; readOnly: boolean;
  onClose: () => void; onChanged: (p: CoachingPlan) => void; onEdit: () => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const scope = isHead ? undefined : "mine";
  const canTick = !isHead && !readOnly && plan.status === "active";

  async function run(key: string, body: Record<string, unknown>) {
    setBusy(key); setError("");
    const res = await coachingSend("PATCH", actor, { id: plan.id, scope, ...body });
    setBusy("");
    if (!res.ok || !res.plan) { setError(res.error); return false; }
    onChanged(res.plan);
    return true;
  }

  const p = progressOf(plan);
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/30" onClick={onClose} />
      <aside className="fixed z-[70] top-0 right-0 h-full w-[min(480px,100vw)] bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><h3 className="text-[16px] font-bold text-slate-900 truncate">{plan.skill}</h3><StatusPill status={plan.status} /></div>
            <p className="text-[12.5px] text-slate-500 mt-0.5">{isHead ? `${plan.memberName} · ${plan.memberRole === "ae" ? "Account Executive" : "SDR"}` : `Set by ${plan.createdByName || "your manager"}`}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {plan.goal && (
            <section>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Goal</p>
              <p className="mt-1 text-[13.5px] text-slate-700 whitespace-pre-wrap">{plan.goal}</p>
            </section>
          )}
          <section className="grid grid-cols-3 gap-3">
            <div><p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Start</p><p className="text-[13px] text-slate-700 mt-0.5">{fmtDay(plan.startDate)}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Review</p><p className={cx("text-[13px] mt-0.5", overdue(plan) ? "text-rose-600 font-semibold" : "text-slate-700")}>{fmtDay(plan.reviewDate)}</p></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Progress</p><p className="text-[13px] text-slate-700 mt-0.5">{p.pct}%</p></div>
          </section>
          <section>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Action steps</p>
            <ul className="mt-2 space-y-1.5">
              {plan.actions.map((a) => (
                <li key={a.id}>
                  <button type="button" disabled={!canTick || !!busy} onClick={() => void run(`step:${a.id}`, { action: "toggle", stepId: a.id })}
                    className={cx("w-full flex items-start gap-2.5 p-2.5 rounded-lg border text-left", a.done ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200", canTick ? "hover:border-violet-300" : "cursor-default")}>
                    {busy === `step:${a.id}` ? <Loader2 size={17} className="animate-spin text-slate-400 mt-px shrink-0" />
                      : a.done ? <CheckCircle2 size={17} className="text-emerald-600 mt-px shrink-0" /> : <Circle size={17} className="text-slate-300 mt-px shrink-0" />}
                    <span className="min-w-0 flex-1">
                      <span className={cx("block text-[13px]", a.done ? "text-slate-500 line-through" : "text-slate-800")}>{a.text}</span>
                      {(a.dueAt > 0 || a.doneAt > 0) && <span className="block text-[11.5px] text-slate-400 mt-0.5">{a.done && a.doneAt ? `Done ${fmtDay(a.doneAt)}` : `Due ${fmtDay(a.dueAt)}`}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!isHead && plan.status === "active" && !readOnly && <p className="mt-2 text-[11.5px] text-slate-400">Tick a step when you&apos;ve done it — your manager sees your progress.</p>}
          </section>
          <section>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5"><MessageSquare size={12} /> Comments</p>
            <ul className="mt-2 space-y-2.5">
              {plan.comments.length === 0 && <li className="text-[12.5px] text-slate-400">No comments yet.</li>}
              {plan.comments.map((c, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <Avatar name={c.byName || c.by} size={26} />
                  <div className="min-w-0">
                    <p className="text-[12px] text-slate-500"><b className="text-slate-700">{c.byName || c.by}</b> · {fmtDay(c.at)}</p>
                    <p className="text-[13px] text-slate-700 whitespace-pre-wrap">{c.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            {!readOnly && (
              <div className="mt-3 flex items-end gap-2">
                <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Add a comment…"
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
                <button type="button" disabled={!comment.trim() || !!busy}
                  onClick={async () => { if (await run("comment", { action: "comment", text: comment.trim() })) setComment(""); }}
                  className="h-9 px-3.5 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold disabled:opacity-50">
                  {busy === "comment" ? <Loader2 size={13} className="animate-spin" /> : "Post"}
                </button>
              </div>
            )}
          </section>
          {plan.activity.length > 0 && (
            <section>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">History</p>
              <ul className="mt-2 space-y-1">
                {plan.activity.slice().reverse().slice(0, 12).map((a, i) => (
                  <li key={i} className="text-[12px] text-slate-500">{fmtDay(a.at)} · <span className="text-slate-700">{a.byName}</span> — {a.text}</li>
                ))}
              </ul>
            </section>
          )}
          {error && <p className="text-[12.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
        </div>
        {isHead && !readOnly && (
          <div className="px-5 py-3.5 border-t border-slate-100">
            {confirmCancel ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] text-slate-700">Cancel this plan? {plan.memberName.split(" ")[0]} will see it as cancelled.</span>
                <div className="flex gap-2 shrink-0">
                  <button type="button" onClick={() => setConfirmCancel(false)} className="h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700">Keep</button>
                  <button type="button" disabled={!!busy} onClick={async () => { if (await run("cancel", { action: "cancel" })) setConfirmCancel(false); }}
                    className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[12.5px] font-semibold">Cancel plan</button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                {plan.status === "active" && (
                  <>
                    <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Pencil size={13} /> Edit</button>
                    <button type="button" disabled={!!busy} onClick={() => void run("complete", { action: "complete" })}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12.5px] font-semibold disabled:opacity-60">
                      {busy === "complete" ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Mark completed
                    </button>
                    <button type="button" onClick={() => setConfirmCancel(true)} className="ml-auto h-9 px-3 rounded-lg text-[12.5px] font-semibold text-rose-600 hover:bg-rose-50">Cancel plan</button>
                  </>
                )}
                {plan.status !== "active" && (
                  <button type="button" disabled={!!busy} onClick={() => void run("reopen", { action: "reopen" })}
                    className="h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Reopen plan</button>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}

export default function CoachingPlans({ mode, member, presetMember, title = "Coaching Plans", openCreate, onCreateHandled, openPlanId, limit, className, hideWhenEmpty }: {
  mode: "head" | "member";
  member?: string;
  presetMember?: string;
  title?: string;
  openCreate?: boolean;
  onCreateHandled?: () => void;
  openPlanId?: string;
  limit?: number;
  className?: string;
  hideWhenEmpty?: boolean;
}) {
  const { data, error, actor, replace } = useCoaching({ scope: mode === "member" ? "mine" : undefined, member });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CoachingPlan | null>(null);
  const [openId, setOpenId] = useState(openPlanId || "");
  const [filter, setFilter] = useState<"active" | "all">("active");

  useEffect(() => {
    if (!openCreate) return;
    const t = setTimeout(() => { setCreating(true); onCreateHandled?.(); }, 0);
    return () => clearTimeout(t);
  }, [openCreate, onCreateHandled]);

  const isHead = data?.role === "head";
  const readOnly = !!data?.readOnly;
  const all = data?.plans || [];
  const shown = (filter === "active" ? all.filter((p) => p.status === "active") : all).slice(0, limit || 999);
  const open = all.find((p) => p.id === openId) || null;
  if (hideWhenEmpty && !creating && !open && (!data || !all.some((p) => p.status === "active"))) return null;

  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5", className)}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-[15px] font-bold text-slate-900 inline-flex items-center gap-2"><Sparkles size={16} className="text-violet-600" />{title}</h3>
        <div className="flex items-center gap-2">
          {all.length > 0 && (
            <select value={filter} onChange={(e) => setFilter(e.target.value as "active" | "all")} className="h-8 px-2 rounded-lg border border-slate-200 text-[12px] text-slate-600 bg-white">
              <option value="active">Active</option>
              <option value="all">All plans</option>
            </select>
          )}
          {isHead && !readOnly && (
            <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold"><Plus size={13} /> New plan</button>
          )}
        </div>
      </div>
      {error && <p className="text-[12.5px] text-rose-700">{error}</p>}
      {!data && !error && <div className="h-20 rounded-xl bg-slate-50 animate-pulse" />}
      {data && shown.length === 0 && (
        <div className="py-6 text-center">
          <p className="text-[13.5px] font-semibold text-slate-700">{all.length ? "No active coaching plans" : isHead ? "No coaching plans yet" : "No coaching plans yet"}</p>
          <p className="text-[12.5px] text-slate-500 mt-1">{isHead ? "Create a plan to help an SDR or AE improve a specific skill." : "When your manager sets a coaching plan for you, it shows up here."}</p>
          {isHead && !readOnly && <button type="button" onClick={() => setCreating(true)} className="mt-3 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-violet-300 bg-violet-50/60 text-violet-700 text-[12.5px] font-semibold hover:bg-violet-100"><Plus size={13} /> Create coaching plan</button>}
        </div>
      )}
      {shown.length > 0 && (
        <div className="space-y-2">
          {shown.map((p) => <PlanRow key={p.id} plan={p} showMember={isHead && !member} onOpen={() => setOpenId(p.id)} />)}
        </div>
      )}
      {creating && data && (
        <CoachingPlanModal actor={actor} members={data.members} presetMember={presetMember} onClose={() => setCreating(false)}
          onSaved={(p) => { replace(p); setCreating(false); setOpenId(p.id); }} />
      )}
      {editing && data && (
        <CoachingPlanModal actor={actor} members={data.members} plan={editing} onClose={() => setEditing(null)}
          onSaved={(p) => { replace(p); setEditing(null); }} />
      )}
      {open && !editing && (
        <CoachingPlanDrawer plan={open} actor={actor} isHead={isHead} readOnly={readOnly} onClose={() => setOpenId("")}
          onChanged={replace} onEdit={() => setEditing(open)} />
      )}
    </section>
  );
}
