"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, BarChart3, CheckCircle2, ExternalLink, FileText, Handshake, Lightbulb, Link2, Loader2, NotebookPen,
  Plus, Quote, Sparkles, Target, Trash2,
} from "lucide-react";
import { Badge, cx } from "@/components/enterprise/head/kit";
import {
  OUTCOME_TEXT, STAGE_TEXT, StageBadge, aeSend, fmtDate, inrFull, useAeData,
} from "@/components/enterprise/ae/ae-ui";
import { AiStatus, BetaBadge, Btn, Bullets, Field, Meter, Panel, RegenButton, inputCls, useAi } from "./parts";
import { Participants } from "./upcoming-tabs";
import type { Ctx } from "./meeting-detail";
import type { OppLite, SummaryAi, Task } from "./types";

function useSummary(ctx: Ctx) {
  return useAi<SummaryAi>(ctx.d.meeting.key, "summary", ctx.d.ai.summary, { auto: true, enabled: ctx.d.aiLive, onResult: (r) => ctx.remember("summary", r) });
}

function useMeetingTasks(ctx: Ctx) {
  const m = ctx.d.meeting;
  const company = ctx.d.account?.company || m.company;
  const domain = ctx.d.account?.domain || m.domain;
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!ctx.actor) return;
    let off = false;
    const q = company || domain || m.prospect;
    const qs = new URLSearchParams({ actor: ctx.actor, limit: "100", sort: "latest" });
    if (q) qs.set("q", q);
    fetch(`/api/sdr/tasks?${qs.toString()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        const rows: Task[] = Array.isArray(j.tasks) ? j.tasks : [];
        const lc = (s: string) => s.toLowerCase();
        setTasks(rows.filter((t) => (domain && lc(t.relatedDomain) === lc(domain))
          || (company && lc(t.relatedCompany) === lc(company))
          || (m.prospect && lc(t.relatedContact) === lc(m.prospect))));
      })
      .catch(() => { if (!off) setTasks([]); });
    return () => { off = true; };
  }, [ctx.actor, company, domain, m.prospect, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const create = useCallback(async (title: string, opts: { dueAt?: number; type?: string; priority?: string; description?: string } = {}) => {
    const r = await aeSend("/api/sdr/tasks", "POST", ctx.actor, {
      title, description: opts.description || `From meeting: ${m.title}`, type: opts.type || "other", priority: opts.priority || "medium", status: "pending",
      scope: "account", dueAt: opts.dueAt ? new Date(opts.dueAt).toISOString() : null,
      relatedDomain: domain || "", relatedCompany: company || "", relatedContact: m.prospect || "", projectId: m.projectId || "",
    });
    if (r.ok) reload();
    return r;
  }, [ctx.actor, m, company, domain, reload]);
  return { tasks, reload, create };
}

function nowMs(): number {
  return Date.now();
}

function isPast(iso: string | null): boolean {
  return !!iso && Date.parse(iso) < Date.now();
}

function guessType(title: string): string {
  const t = title.toLowerCase();
  if (/(email|send|share|deck|case study|proposal)/.test(t)) return "email";
  if (/(call|phone|ring)/.test(t)) return "call";
  if (/(meeting|demo|schedule|sync)/.test(t)) return "meeting";
  if (/(research|review|identify)/.test(t)) return "research";
  return "other";
}

function outcomeLabel(ctx: Ctx, s: SummaryAi | null): string {
  const m = ctx.d.meeting;
  if (m.outcome === "qualified" && m.opportunityId) return "Qualified – Opportunity Created";
  if (m.outcome) return OUTCOME_TEXT[m.outcome] || m.outcome;
  return s?.outcomeLabel || "Awaiting your outcome";
}

function NextSteps({ ctx, steps }: { ctx: Ctx; steps: Array<{ title: string; dueInDays?: number }> }) {
  const { tasks, create } = useMeetingTasks(ctx);
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const base = ctx.d.meeting.startAt || nowMs();
  const existing = new Map((tasks || []).map((t) => [t.title.toLowerCase(), t]));
  async function add(stepTitle: string, dueAt?: number) {
    setBusy(stepTitle);
    const r = await create(stepTitle, { dueAt, type: guessType(stepTitle) });
    setBusy("");
    ctx.flash(r.ok ? "Task created" : r.error);
  }
  return (
    <div>
      <ul className="space-y-2.5">
        {steps.map((s) => {
          const dueAt = base + Math.max(0, Number(s.dueInDays) || 0) * 86_400_000;
          const task = existing.get(s.title.toLowerCase());
          const done = task?.status === "done";
          return (
            <li key={s.title} className="flex items-center gap-3 text-[13.5px]">
              <button type="button" disabled={!!task || busy === s.title} onClick={() => void add(s.title, dueAt)}
                title={task ? "Task already created" : "Create a task for this"}
                className={cx("w-5 h-5 rounded border-2 flex items-center justify-center shrink-0",
                  task ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 hover:border-[#C94C1E]")}>
                {busy === s.title ? <Loader2 size={11} className="animate-spin text-slate-500" /> : task ? <CheckCircle2 size={12} /> : null}
              </button>
              <span className={cx("flex-1 text-slate-700", done && "line-through text-slate-400")}>{s.title}</span>
              <span className="text-[12px] text-slate-500 shrink-0">Due {fmtDate(task?.dueAt ? Date.parse(task.dueAt) : dueAt, { month: "short", day: "numeric" })}</span>
            </li>
          );
        })}
        {!steps.length && <li className="text-[13px] text-slate-400">No next steps captured yet.</li>}
      </ul>
      {adding ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input autoFocus className={cx(inputCls, "flex-1 min-w-[180px]")} placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input type="date" className={cx(inputCls, "w-40")} value={due} onChange={(e) => setDue(e.target.value)} />
          <Btn primary busy={busy === title && !!title} onClick={async () => {
            if (!title.trim()) return;
            await add(title.trim(), due ? new Date(`${due}T10:00:00`).getTime() : undefined);
            setTitle(""); setDue(""); setAdding(false);
          }}>Add</Btn>
          <Btn onClick={() => setAdding(false)}>Cancel</Btn>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#C94C1E] hover:underline"><Plus size={14} /> Add Task</button>
      )}
      <p className="mt-2 text-[11.5px] text-slate-400">Ticking a step creates it as a task in your Tasks list.</p>
    </div>
  );
}

export function SummaryTab({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const m = d.meeting;
  const ai = useSummary(ctx);
  const s = ai.data;
  const confidence = Math.max(0, Math.min(100, Math.round(Number(s?.confidence) || 0)));
  const label = outcomeLabel(ctx, s);
  const good = m.outcome === "qualified" || (!m.outcome && confidence >= 60);
  const riskTone = s?.riskLevel === "High" ? "red" : s?.riskLevel === "Low" ? "green" : "amber";
  const files = [
    ...d.documents.map((doc) => ({ key: doc.id, name: doc.name, sub: doc.category || "Document", href: `/api/portal/documents/${encodeURIComponent(doc.id)}`, icon: <FileText size={18} className="text-rose-500" /> })),
    ...(m.link ? [{ key: "link", name: "Meeting link", sub: m.platform || "Link", href: m.link, icon: <Link2 size={18} className="text-blue-600" /> }] : []),
  ];
  const aiMissing = !d.aiLive
    ? <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace yet.</p>
    : <AiStatus ai={ai} label="Generate summary" idle="Summarise this meeting from your notes, feedback and interactions." />;

  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1.15fr_1fr_1fr] gap-5 items-start">
      <div className="space-y-5">
        <Panel icon={<Sparkles size={18} />} tone="blue" title="AI Meeting Summary"
          action={s ? <div className="flex items-center gap-2"><span className="text-[11.5px] text-slate-400">Generated by Harvin AI</span><RegenButton ai={ai} /></div> : undefined}>
          {s ? (
            <>
              <p className="text-[13.5px] text-slate-700 leading-relaxed">{s.summary}</p>
              {!!s.discussionPoints?.length && (
                <div className="mt-4 rounded-xl bg-orange-50/60 border border-orange-100 p-4">
                  <p className="flex items-center gap-2 text-[14px] font-bold text-slate-900 mb-3"><FileText size={16} className="text-orange-600" /> Key Discussion Points</p>
                  <Bullets items={s.discussionPoints} color="bg-orange-500" />
                </div>
              )}
            </>
          ) : aiMissing}
        </Panel>
        <Participants ctx={ctx} />
      </div>

      <div className="space-y-5">
        <Panel icon={<Handshake size={18} />} tone="green" title="Meeting Outcome">
          <div className={cx("px-4 py-3 rounded-xl text-[15px] font-semibold", good ? "bg-emerald-50 text-emerald-800" : m.outcome ? "bg-rose-50 text-rose-700" : "bg-slate-50 text-slate-600")}>{label}</div>
          {s && (
            <div className="mt-4 flex items-center gap-3">
              <span className="text-[13px] text-slate-600 w-24">Confidence</span>
              <span className="flex-1 grid grid-cols-10 gap-1">
                {Array.from({ length: 10 }).map((_, i) => <span key={i} className={cx("h-2 rounded-full", i < Math.round(confidence / 10) ? "bg-emerald-500" : "bg-slate-200")} />)}
              </span>
              <span className="text-[13px] font-semibold text-slate-800 w-10 text-right">{confidence}%</span>
            </div>
          )}
          {(s?.quote || m.feedback) && (
            <div className="mt-4 rounded-xl bg-emerald-50/50 border border-emerald-100 p-4 flex gap-3">
              <Quote size={20} className="text-emerald-600 shrink-0" />
              <p className="text-[13px] text-slate-700 italic">{m.feedback || s?.quote}</p>
            </div>
          )}
        </Panel>
        <Panel icon={<ArrowRight size={18} />} tone="blue" title="Next Steps">
          {s ? <NextSteps ctx={ctx} steps={s.nextSteps || []} /> : <NextSteps ctx={ctx} steps={[]} />}
        </Panel>
        {!!files.length && (
          <Panel icon={<Link2 size={18} />} tone="slate" title="Related Files & Links">
            <ul className="space-y-2">
              {files.map((f) => (
                <li key={f.key}>
                  <a href={f.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-1 py-1.5 rounded-lg hover:bg-slate-50">
                    {f.icon}
                    <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-semibold text-slate-800 truncate">{f.name}</span><span className="block text-[11.5px] text-slate-500">{f.sub}</span></span>
                    <ExternalLink size={15} className="text-slate-400" />
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <div className="space-y-5">
        <Panel icon={<AlertTriangle size={18} />} tone="amber" title="Opportunity Risk Signals" className="bg-gradient-to-br from-amber-50/50 to-white"
          badge={s?.riskLevel ? <Badge tone={riskTone}>{s.riskLevel}</Badge> : undefined}>
          {s ? <Bullets items={s.risks || []} color="bg-amber-500" empty="No risks flagged." /> : aiMissing}
        </Panel>
        <Panel icon={<Lightbulb size={18} />} tone="violet" title="Follow-up Recommendation">
          {s?.followUp ? <p className="px-4 py-3 rounded-xl bg-violet-50 text-[13.5px] text-violet-900 leading-relaxed">{s.followUp}</p> : s ? <p className="text-[13px] text-slate-400">No recommendation.</p> : aiMissing}
        </Panel>
        <Panel icon={<BarChart3 size={18} />} tone="green" title="Meeting Sentiment">
          {s?.sentiment ? (
            <div className="space-y-3.5">
              <Meter label="Overall Sentiment" value={Number(s.sentiment.overall) || 0} />
              <Meter label="Interest Level" value={Number(s.sentiment.interest) || 0} />
              <Meter label="Buying Intent" value={Number(s.sentiment.buyingIntent) || 0} />
            </div>
          ) : s ? <p className="text-[13px] text-slate-400">Not enough signal to score sentiment.</p> : aiMissing}
        </Panel>
      </div>
    </div>
  );
}

export function ActionItemsTab({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const ai = useSummary(ctx);
  const { tasks, create } = useMeetingTasks(ctx);
  const [busy, setBusy] = useState("");
  const existing = new Set((tasks || []).map((t) => t.title.toLowerCase()));
  const items = ai.data?.actionItems || [];
  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1.3fr_1fr] gap-5 items-start">
      <Panel icon={<CheckCircle2 size={18} />} tone="green" title="Action Items" badge={<BetaBadge />} action={ai.data ? <RegenButton ai={ai} /> : undefined}>
        {ai.data ? (
          items.length ? (
            <ul className="divide-y divide-slate-100">
              {items.map((it) => {
                const made = existing.has(it.title.toLowerCase());
                return (
                  <li key={it.title} className="py-3 flex items-center gap-3">
                    <span className="flex-1 text-[13.5px] text-slate-800">{it.title}</span>
                    <Badge tone={it.owner === "Prospect" ? "purple" : it.owner === "SDR" ? "blue" : "orange"}>{it.owner || "AE"}</Badge>
                    {(it.owner || "AE") === "AE" && (
                      made
                        ? <span className="text-[12px] font-semibold text-emerald-600 w-24 text-right">Task created</span>
                        : <Btn className="w-24 !px-2 !py-1.5 text-[12px]" busy={busy === it.title} onClick={async () => {
                          setBusy(it.title);
                          const r = await create(it.title, { type: guessType(it.title), dueAt: Date.now() + 2 * 86_400_000 });
                          setBusy("");
                          ctx.flash(r.ok ? "Task created" : r.error);
                        }}>Make task</Btn>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[13px] text-slate-400">No action items were captured.</p>
        ) : d.aiLive ? <AiStatus ai={ai} label="Extract action items" /> : <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace yet.</p>}
      </Panel>
      <Panel icon={<NotebookPen size={18} />} tone="amber" title="Your Notes" action={<Btn className="!py-1.5" onClick={ctx.openNote}><Plus size={14} /> Add note</Btn>}>
        {d.meeting.aeNotes.length ? (
          <ul className="space-y-3">
            {[...d.meeting.aeNotes].reverse().map((n) => (
              <li key={`${n.at}-${n.text.slice(0, 10)}`} className="border-l-2 border-orange-400 pl-3">
                <p className="text-[13.5px] text-slate-700 whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-[11.5px] text-slate-400">{fmtDate(n.at)} · {n.byName}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-slate-400">No notes yet. Notes feed the AI summary and action items.</p>}
        {d.meeting.sdrNotes && (
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <p className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-500 mb-1">SDR notes</p>
            <p className="text-[13px] text-slate-700 whitespace-pre-wrap">{d.meeting.sdrNotes}</p>
          </div>
        )}
      </Panel>
    </div>
  );
}

const PRIORITY_TONE: Record<string, "red" | "amber" | "green"> = { high: "red", medium: "amber", low: "green" };

export function TasksTab({ ctx }: { ctx: Ctx }) {
  const { tasks, reload, create } = useMeetingTasks(ctx);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState("medium");
  const [busy, setBusy] = useState("");
  async function toggle(t: Task) {
    setBusy(t.id);
    const r = await aeSend("/api/sdr/tasks", "PATCH", ctx.actor, { id: t.id, status: t.status === "done" ? "pending" : "done" });
    setBusy("");
    if (!r.ok) ctx.flash(r.error); else reload();
  }
  async function remove(t: Task) {
    setBusy(t.id);
    const r = await fetch(`/api/sdr/tasks?actor=${encodeURIComponent(ctx.actor)}&id=${encodeURIComponent(t.id)}`, { method: "DELETE" }).catch(() => null);
    setBusy("");
    if (!r?.ok) ctx.flash("Couldn't delete the task"); else { ctx.flash("Task deleted"); reload(); }
  }
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80">
      <div className="px-5 pt-4 pb-3 flex flex-wrap items-center gap-2 border-b border-slate-100">
        <h3 className="text-[16px] font-bold text-slate-900 mr-auto">Tasks & Follow-ups</h3>
        <input className={cx(inputCls, "w-64")} placeholder="New task for this account…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input type="date" className={cx(inputCls, "w-40")} value={due} onChange={(e) => setDue(e.target.value)} />
        <select className={cx(inputCls, "w-32")} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        <Btn primary busy={busy === "new"} onClick={async () => {
          if (!title.trim()) { ctx.flash("Give the task a title"); return; }
          setBusy("new");
          const r = await create(title.trim(), { priority, type: guessType(title), dueAt: due ? new Date(`${due}T10:00:00`).getTime() : undefined });
          setBusy("");
          if (r.ok) { setTitle(""); setDue(""); ctx.flash("Task added"); } else ctx.flash(r.error);
        }}><Plus size={15} /> Add Task</Btn>
      </div>
      {tasks === null ? (
        <div className="py-10 flex justify-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
      ) : !tasks.length ? (
        <p className="px-5 py-10 text-center text-[13px] text-slate-500">No tasks for {ctx.d.account?.company || ctx.d.meeting.company || "this account"} yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead className="text-left text-[12px] text-slate-500 bg-slate-50/70">
              <tr><th className="px-5 py-2.5 w-10" /><th className="px-3 py-2.5 font-semibold">Task</th><th className="px-3 py-2.5 font-semibold">Type</th><th className="px-3 py-2.5 font-semibold">Priority</th><th className="px-3 py-2.5 font-semibold">Due</th><th className="px-3 py-2.5 font-semibold">Status</th><th className="px-3 py-2.5" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.map((t) => {
                const overdue = t.status !== "done" && isPast(t.dueAt);
                return (
                  <tr key={t.id}>
                    <td className="px-5 py-3">
                      <input type="checkbox" checked={t.status === "done"} disabled={busy === t.id} onChange={() => void toggle(t)} className="w-4 h-4 accent-[#C94C1E]" />
                    </td>
                    <td className="px-3 py-3">
                      <p className={cx("font-semibold text-slate-900", t.status === "done" && "line-through text-slate-400")}>{t.title}</p>
                      {t.description && <p className="text-[12px] text-slate-500 truncate max-w-[420px]">{t.description}</p>}
                    </td>
                    <td className="px-3 py-3 capitalize text-slate-600">{t.type.replace("_", " ")}</td>
                    <td className="px-3 py-3"><Badge tone={PRIORITY_TONE[t.priority] || "slate"}>{t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}</Badge></td>
                    <td className={cx("px-3 py-3", overdue ? "text-rose-600 font-semibold" : "text-slate-600")}>{t.dueAt ? fmtDate(Date.parse(t.dueAt)) : "—"}</td>
                    <td className="px-3 py-3"><Badge tone={t.status === "done" ? "green" : t.status === "in_progress" ? "blue" : "amber"}>{t.status === "done" ? "Done" : t.status === "in_progress" ? "In Progress" : t.status === "not_started" ? "Not Started" : "Pending"}</Badge></td>
                    <td className="px-3 py-3 text-right">
                      <button type="button" onClick={() => void remove(t)} disabled={busy === t.id} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Delete task"><Trash2 size={15} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="px-5 py-3 border-t border-slate-100 text-right">
        <Link href="/ae/tasks" className="text-[12.5px] font-semibold text-blue-600 hover:underline">Open all tasks</Link>
      </div>
    </section>
  );
}

type OppList = { opportunities: Array<OppLite & { domain?: string }> };
type OppOne = { opportunity: OppLite & { description?: string; painPoints?: string[]; contacts?: Array<{ name: string; title: string }>; lastActivityText?: string } };

export function OpportunityTab({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const m = d.meeting;
  const linked = useAeData<OppOne>(m.opportunityId ? `/api/ae/opportunities?id=${encodeURIComponent(m.opportunityId)}` : null);
  const list = useAeData<OppList>(m.opportunityId ? null : "/api/ae/opportunities");
  const company = d.account?.company || m.company;
  const pains = d.ai.brief?.painPoints?.length ? d.ai.brief.painPoints : m.sdrNotes ? m.sdrNotes.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 6) : [];
  const [form, setForm] = useState(() => ({
    name: company ? `${company} — New Business` : "",
    stage: m.outcome === "qualified" ? "evaluation" : (m.stage && m.stage !== "closed_won" && m.stage !== "closed_lost" ? m.stage : "discovery"),
    amount: "",
    closeDate: "",
    description: d.ai.summary?.summary || "",
    painPoints: pains.join("\n"),
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState("");

  if (m.opportunityId) {
    if (linked.loading) return <div className="py-16 flex justify-center text-slate-400"><Loader2 size={20} className="animate-spin" /></div>;
    const o = linked.data?.opportunity;
    if (!o) return <p className="py-10 text-center text-[13px] text-slate-500">{linked.error || "The linked opportunity couldn't be found."}</p>;
    return (
      <Panel icon={<Target size={18} />} tone="orange" title="Linked Opportunity"
        action={<Link href={`/ae/opportunities/${encodeURIComponent(o.id)}`} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#C94C1E] hover:bg-[#A93D18] text-white">Open opportunity <ArrowRight size={15} /></Link>}>
        <div className="grid grid-cols-2 @min-[900px]:grid-cols-4 gap-4">
          <div><p className="text-[12px] text-slate-500">Opportunity</p><p className="text-[15px] font-bold text-slate-900">{o.name}</p><p className="text-[12.5px] text-slate-500">{o.company}</p></div>
          <div><p className="text-[12px] text-slate-500">Stage</p><div className="mt-1"><StageBadge stage={o.stage} /></div></div>
          <div><p className="text-[12px] text-slate-500">Amount</p><p className="text-[15px] font-bold text-slate-900">{inrFull(o.amount)}</p></div>
          <div><p className="text-[12px] text-slate-500">Close date</p><p className="text-[15px] font-bold text-slate-900">{o.closeDate ? fmtDate(Date.parse(o.closeDate)) : "—"}</p></div>
        </div>
        {o.description && <p className="mt-4 text-[13.5px] text-slate-700 leading-relaxed">{o.description}</p>}
        {!!o.painPoints?.length && <div className="mt-4"><p className="text-[13px] font-bold text-slate-900 mb-2">Pain points</p><Bullets items={o.painPoints} color="bg-rose-500" /></div>}
        {o.lastActivityText && <p className="mt-4 text-[12px] text-slate-400">Last activity: {o.lastActivityText}</p>}
      </Panel>
    );
  }

  async function createOpp() {
    if (!form.name.trim() || !company) { setErr(company ? "Give the opportunity a name." : "This meeting has no account name."); return; }
    setBusy(true); setErr("");
    const r = await aeSend<{ opportunity?: { id: string } }>("/api/ae/opportunities", "POST", ctx.actor, {
      name: form.name.trim(), company, domain: d.account?.domain || m.domain, projectId: m.projectId,
      industry: d.account?.industry || m.industry, companySize: d.account?.size || "", location: d.account?.location || m.location,
      website: d.account?.website || "", stage: form.stage, amount: Number(form.amount.replace(/[^\d.]/g, "")) || 0,
      closeDate: form.closeDate, description: form.description, painPoints: form.painPoints,
      contacts: d.prospect.name || d.prospect.email ? [{ name: d.prospect.name, title: d.prospect.title, email: d.prospect.email, phone: d.prospect.phone, linkedin: d.prospect.linkedin, role: "Champion" }] : [],
      sourceMeetingKey: m.key, sdrEmail: m.bookedByRole === "SDR" ? m.bookedByEmail : "", sdrName: m.bookedByRole === "SDR" ? m.bookedByName : "",
      source: m.bookedByRole === "SDR" ? "SDR meeting" : "AE sourced",
    });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    ctx.flash("Opportunity created");
    ctx.reload();
  }

  async function linkExisting() {
    if (!pick) return;
    setBusy(true); setErr("");
    const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: m.key, action: "link", opportunityId: pick });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    ctx.flash("Meeting linked to the opportunity");
    ctx.reload();
  }

  const options = (list.data?.opportunities || []).filter((o) => o.stage !== "closed_lost");
  const suggested = options.filter((o) => company && o.company.toLowerCase() === company.toLowerCase());
  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1.4fr_1fr] gap-5 items-start">
      <Panel icon={<Target size={18} />} tone="orange" title="Create Opportunity">
        <p className="-mt-1 mb-4 text-[12.5px] text-slate-500">Prefilled from this meeting — the prospect is added as a stakeholder{m.bookedByRole === "SDR" ? " and the SDR joins the opportunity team" : ""}.</p>
        <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-3.5">
          <Field label="Opportunity name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Account"><input className={cx(inputCls, "bg-slate-50")} value={company} readOnly /></Field>
          <Field label="Stage">
            <select className={inputCls} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
              {Object.entries(STAGE_TEXT).filter(([k]) => !k.startsWith("closed")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Amount (₹)"><input className={inputCls} inputMode="numeric" placeholder="e.g. 1200000" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Expected close date"><input type="date" className={inputCls} value={form.closeDate} onChange={(e) => setForm({ ...form, closeDate: e.target.value })} /></Field>
          <div />
          <div className="@min-[700px]:col-span-2"><Field label="Description"><textarea className={cx(inputCls, "min-h-[80px]")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
          <div className="@min-[700px]:col-span-2"><Field label="Pain points" hint="One per line"><textarea className={cx(inputCls, "min-h-[80px]")} value={form.painPoints} onChange={(e) => setForm({ ...form, painPoints: e.target.value })} /></Field></div>
        </div>
        {err && <p className="mt-3 text-[12.5px] text-rose-600">{err}</p>}
        <div className="mt-4 flex justify-end"><Btn primary busy={busy} onClick={() => void createOpp()}><Plus size={15} /> Create Opportunity</Btn></div>
      </Panel>
      <Panel icon={<Link2 size={18} />} tone="blue" title="Or link an existing opportunity">
        {list.loading ? <Loader2 size={18} className="animate-spin text-slate-400" /> : options.length ? (
          <>
            <select className={inputCls} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose an opportunity…</option>
              {suggested.length > 0 && <optgroup label={`For ${company}`}>{suggested.map((o) => <option key={o.id} value={o.id}>{o.name} · {STAGE_TEXT[o.stage] || o.stage}</option>)}</optgroup>}
              <optgroup label="All open opportunities">{options.filter((o) => !suggested.includes(o)).map((o) => <option key={o.id} value={o.id}>{o.name} — {o.company}</option>)}</optgroup>
            </select>
            <div className="mt-3 flex justify-end"><Btn disabled={!pick} busy={busy} onClick={() => void linkExisting()}>Link meeting</Btn></div>
          </>
        ) : <p className="text-[13px] text-slate-500">You don&apos;t have any open opportunities yet.</p>}
      </Panel>
    </div>
  );
}

type Reasons = { reasons: string[] };

export function FeedbackTab({ ctx }: { ctx: Ctx }) {
  const m = ctx.d.meeting;
  const meta = useAeData<Reasons>("/api/ae/meetings");
  const [outcome, setOutcome] = useState(m.outcome || "");
  const [feedback, setFeedback] = useState(m.feedback);
  const [reason, setReason] = useState(m.disqualReason);
  const [stage, setStage] = useState(m.stage || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const needsReason = outcome === "disqualified" || outcome === "not_qualified";
  async function save() {
    if (!outcome) { setErr("Pick an outcome."); return; }
    if (needsReason && !reason) { setErr("Pick a reason so your SDR learns from it."); return; }
    setBusy(true); setErr("");
    const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: m.key, action: "outcome", outcome, feedback, disqualReason: needsReason ? reason : "", stage: stage || undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    ctx.flash("Feedback saved");
    ctx.reload();
  }
  const outcomes: Array<{ key: string; label: string; tone: string }> = [
    { key: "qualified", label: "Qualified", tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
    { key: "follow_up", label: "Follow Up", tone: "border-amber-300 bg-amber-50 text-amber-800" },
    { key: "not_qualified", label: "Not Qualified", tone: "border-rose-300 bg-rose-50 text-rose-700" },
    { key: "disqualified", label: "Disqualified", tone: "border-rose-300 bg-rose-50 text-rose-700" },
    { key: "no_show", label: "No Show", tone: "border-slate-300 bg-slate-100 text-slate-700" },
  ];
  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1.4fr_1fr] gap-5 items-start">
      <Panel icon={<Handshake size={18} />} tone="green" title="Meeting Feedback">
        <p className="-mt-1 mb-4 text-[12.5px] text-slate-500">{m.bookedByRole === "SDR" ? `${m.bookedByName} sees this — it helps them book better meetings.` : "Record how this meeting went."}</p>
        <p className="text-[12px] font-semibold text-slate-600 mb-2">Outcome</p>
        <div className="flex flex-wrap gap-2">
          {outcomes.map((o) => (
            <button key={o.key} type="button" onClick={() => setOutcome(o.key)}
              className={cx("px-4 py-2 rounded-xl border text-[13.5px] font-semibold transition-colors", outcome === o.key ? o.tone : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
              {o.label}
            </button>
          ))}
        </div>
        {needsReason && (
          <div className="mt-4">
            <Field label="Reason">
              <select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Select a reason…</option>
                {(meta.data?.reasons || []).map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 @min-[700px]:grid-cols-2 gap-3.5">
          <Field label="Deal stage">
            <select className={inputCls} value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">Leave as is</option>
              {Object.entries(STAGE_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Feedback / comments"><textarea className={cx(inputCls, "min-h-[120px]")} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What went well, what was missing, what should the SDR do differently?" /></Field>
        </div>
        {err && <p className="mt-3 text-[12.5px] text-rose-600">{err}</p>}
        <div className="mt-4 flex justify-end"><Btn primary busy={busy} onClick={() => void save()}>Save feedback</Btn></div>
      </Panel>
      <Panel icon={<Quote size={18} />} tone="slate" title="Currently recorded">
        <dl className="space-y-3 text-[13.5px]">
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Outcome</dt><dd className="font-semibold text-slate-900">{m.outcome ? OUTCOME_TEXT[m.outcome] : "Not set"}</dd></div>
          {m.disqualReason && <div className="flex justify-between gap-3"><dt className="text-slate-500">Reason</dt><dd className="font-semibold text-slate-900 text-right">{m.disqualReason}</dd></div>}
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Stage</dt><dd>{m.stage ? <StageBadge stage={m.stage} /> : "—"}</dd></div>
          <div><dt className="text-slate-500 mb-1">Feedback</dt><dd className="text-slate-700 whitespace-pre-wrap">{m.feedback || <span className="text-slate-400">None yet</span>}</dd></div>
        </dl>
      </Panel>
    </div>
  );
}
