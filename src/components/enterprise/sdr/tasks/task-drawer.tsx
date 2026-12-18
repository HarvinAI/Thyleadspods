"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Loader2, Search, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { PRIORITY_META, STATUS_META, STATUS_ORDER, TYPE_META, TYPE_ORDER, TypeIcon, type Task, type TaskPriority, type TaskScope, type TaskStatus, type TaskType } from "./task-meta";

type AccountHit = { projectId: string; domain: string; company: string; contacts: string[] };

export type TaskDraft = {
  id?: string; title: string; description: string; type: TaskType; priority: TaskPriority; status: TaskStatus;
  date: string; time: string; relatedDomain: string; relatedCompany: string; relatedContact: string; projectId: string;
  scope: TaskScope; campaignName: string;
};

const pad = (n: number) => String(n).padStart(2, "0");

export function draftFrom(t?: Partial<Task> & { type?: TaskType }): TaskDraft {
  const due = t?.dueAt ? new Date(t.dueAt) : null;
  const fallback = new Date(Date.now() + 86_400_000);
  const d = due || fallback;
  return {
    id: t?.id,
    title: t?.title || "",
    description: t?.description || "",
    type: t?.type || "email",
    priority: t?.priority || "medium",
    status: t?.status || "pending",
    date: t?.id && !due ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: t?.id && !due ? "" : due ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "10:00",
    relatedDomain: t?.relatedDomain || "",
    relatedCompany: t?.relatedCompany || "",
    relatedContact: t?.relatedContact || "",
    projectId: t?.projectId || "",
    scope: t?.scope || "mine",
    campaignName: t?.campaignName || "",
  };
}

export function payloadFrom(d: TaskDraft): Record<string, unknown> {
  const dueAt = d.date ? new Date(`${d.date}T${d.time || "09:00"}:00`).toISOString() : null;
  return {
    title: d.title, description: d.description, type: d.type, priority: d.priority, status: d.status, dueAt,
    relatedDomain: d.relatedDomain, relatedCompany: d.relatedCompany, relatedContact: d.relatedContact,
    projectId: d.projectId, scope: d.scope, campaignName: d.campaignName,
  };
}

const label = "block text-[12.5px] font-semibold text-slate-700 mb-1.5";
const input = "w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10";

export default function TaskDrawer({ actor, initial, onClose, onSave, types = TYPE_ORDER, hideScope = false }: {
  actor: string; initial: TaskDraft; onClose: () => void; onSave: (d: TaskDraft) => Promise<boolean>; types?: TaskType[]; hideScope?: boolean;
}) {
  const [d, setD] = useState<TaskDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [acctQ, setAcctQ] = useState("");
  const [acctOpen, setAcctOpen] = useState(false);
  const [hits, setHits] = useState<AccountHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [contacts, setContacts] = useState<string[]>([]);
  const [campaigns, setCampaigns] = useState<string[]>([]);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const set = <K extends keyof TaskDraft>(k: K, v: TaskDraft[K]) => setD((p) => ({ ...p, [k]: v }));

  useEffect(() => { titleRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!acctOpen) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`/api/sdr/tasks?mode=accounts&actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(acctQ)}`, { cache: "no-store" });
        const j = await r.json();
        if (!cancelled) setHits(r.ok ? j.accounts || [] : []);
      } catch { if (!cancelled) setHits([]); }
      if (!cancelled) setSearching(false);
    }, 220);
    return () => { cancelled = true; clearTimeout(t); };
  }, [acctQ, acctOpen, actor]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/tasks?mode=campaigns&actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
        const j = await r.json();
        if (!cancelled && r.ok) setCampaigns(j.campaigns || []);
      } catch { }
    })();
    return () => { cancelled = true; };
  }, [actor]);

  useEffect(() => {
    if (!d.relatedDomain) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/tasks?mode=accounts&actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(d.relatedDomain)}`, { cache: "no-store" });
        const j = await r.json();
        const hit = (j.accounts as AccountHit[] | undefined)?.find((a) => a.domain === d.relatedDomain);
        if (!cancelled) setContacts(hit?.contacts || []);
      } catch { }
    })();
    return () => { cancelled = true; };
  }, [d.relatedDomain, actor]);

  const editing = !!d.id;
  const canSave = d.title.trim().length > 0 && !saving;
  const contactList = useMemo(() => Array.from(new Set(contacts)), [contacts]);

  async function submit() {
    if (!d.title.trim()) { setErr("Add a title for this task."); return; }
    setSaving(true); setErr("");
    const ok = await onSave(d);
    setSaving(false);
    if (!ok) setErr("Couldn't save the task. Try again.");
  }

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/30" onClick={onClose} />
      <aside className="fixed z-[81] top-0 right-0 h-full w-full max-w-[480px] bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <header className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900">{editing ? "Edit task" : "Add task"}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">{editing ? "Update the details of this task." : "Plan your next action so no follow-up slips."}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div>
            <label className={label}>Title <span className="text-rose-500">*</span></label>
            <input ref={titleRef} value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Follow up with Sarah on pricing" className={input}
              onKeyDown={(e) => { if (e.key === "Enter" && canSave) void submit(); }} />
          </div>
          <div>
            <label className={label}>Description</label>
            <textarea value={d.description} onChange={(e) => set("description", e.target.value)} rows={3} placeholder="Add context, talking points or next steps"
              className={cx(input, "h-auto py-2.5 resize-none")} />
          </div>

          <div>
            <label className={label}>Task type</label>
            <div className="grid grid-cols-3 gap-2">
              {types.map((t) => (
                <button key={t} type="button" onClick={() => set("type", t)}
                  className={cx("inline-flex items-center gap-2 h-9 px-2.5 rounded-lg border text-[12.5px] font-medium transition-colors",
                    d.type === t ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                  <TypeIcon type={t} size={14} />{TYPE_META[t].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={label}>Priority</label>
            <div className="grid grid-cols-3 gap-2">
              {(["high", "medium", "low"] as TaskPriority[]).map((p) => (
                <button key={p} type="button" onClick={() => set("priority", p)}
                  className={cx("inline-flex items-center justify-center gap-2 h-9 rounded-lg border text-[13px] font-semibold",
                    d.priority === p ? PRIORITY_META[p].cls : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                  <span className="w-2 h-2 rounded-full" style={{ background: PRIORITY_META[p].dot }} />{PRIORITY_META[p].label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Due date</label>
              <input type="date" value={d.date} onChange={(e) => set("date", e.target.value)} className={input} />
            </div>
            <div>
              <label className={label}>Time</label>
              <input type="time" value={d.time} onChange={(e) => set("time", e.target.value)} className={input} disabled={!d.date} />
            </div>
          </div>

          <div className="relative">
            <label className={label}>Related account</label>
            {d.relatedDomain ? (
              <div className="flex items-center gap-3 h-11 px-3 rounded-xl border border-slate-200">
                <Logo domain={d.relatedDomain} name={d.relatedCompany || d.relatedDomain} size={26} rounded="rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-800 truncate">{d.relatedCompany || d.relatedDomain}</p>
                  <p className="text-[11.5px] text-slate-500 truncate">{d.relatedDomain}</p>
                </div>
                <button type="button" onClick={() => { setContacts([]); setD((p) => ({ ...p, relatedDomain: "", relatedCompany: "", projectId: "", relatedContact: "" })); }}
                  className="p-1 rounded-md text-slate-400 hover:bg-slate-100"><X size={14} /></button>
              </div>
            ) : (
              <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 focus-within:border-[#8B2E3A]">
                <Search size={15} className="text-slate-400" />
                <input value={acctQ} onChange={(e) => { setAcctQ(e.target.value); setAcctOpen(true); }} onFocus={() => setAcctOpen(true)}
                  placeholder="Search your accounts" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
                {searching && acctOpen && <Loader2 size={14} className="animate-spin text-slate-400" />}
              </label>
            )}
            {acctOpen && !d.relatedDomain && (
              <>
                <div className="fixed inset-0 z-[82]" onClick={() => setAcctOpen(false)} />
                <div className="absolute z-[83] left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-64 overflow-auto">
                  {hits.length === 0 && !searching && (
                    <p className="px-3.5 py-3 text-[12.5px] text-slate-500 flex items-center gap-2"><Building2 size={14} />No matching accounts found.</p>
                  )}
                  {hits.map((a) => (
                    <button key={`${a.projectId}:${a.domain}`} type="button"
                      onClick={() => { setD((p) => ({ ...p, relatedDomain: a.domain, relatedCompany: a.company, projectId: a.projectId, scope: p.scope === "mine" ? "account" : p.scope })); setContacts(a.contacts); setAcctOpen(false); setAcctQ(""); }}
                      className="w-full flex items-center gap-3 px-3.5 py-2 hover:bg-slate-50 text-left">
                      <Logo domain={a.domain} name={a.company} size={24} rounded="rounded-md" />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium text-slate-800 truncate">{a.company}</span>
                        <span className="block text-[11.5px] text-slate-500 truncate">{a.domain}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <label className={label}>Contact</label>
            <input list="sdr-task-contacts" value={d.relatedContact} onChange={(e) => set("relatedContact", e.target.value)} placeholder={contactList.length ? "Choose or type a contact" : "Contact name (optional)"} className={input} />
            <datalist id="sdr-task-contacts">{contactList.map((c) => <option key={c} value={c} />)}</datalist>
          </div>

          {!hideScope && <div>
            <label className={label}>Scope</label>
            <div className="grid grid-cols-3 gap-2">
              {([["mine", "My task"], ["account", "Account"], ["campaign", "Campaign"]] as Array<[TaskScope, string]>).map(([k, l]) => (
                <button key={k} type="button" onClick={() => set("scope", k)}
                  className={cx("h-9 rounded-lg border text-[13px] font-semibold", d.scope === k ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{l}</button>
              ))}
            </div>
          </div>}

          {!hideScope && (d.scope === "campaign" || d.type === "campaign" || d.campaignName) && (
            <div>
              <label className={label}>Campaign</label>
              <input list="sdr-task-campaigns" value={d.campaignName} onChange={(e) => set("campaignName", e.target.value)} placeholder="Campaign name" className={input} />
              <datalist id="sdr-task-campaigns">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
          )}

          {editing && (
            <div>
              <label className={label}>Status</label>
              <div className="grid grid-cols-2 gap-2">
                {STATUS_ORDER.map((s) => (
                  <button key={s} type="button" onClick={() => set("status", s)}
                    className={cx("h-9 rounded-lg border text-[13px] font-semibold", d.status === s ? STATUS_META[s].cls : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{STATUS_META[s].label}</button>
                ))}
              </div>
            </div>
          )}
          {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
        </div>

        <footer className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={!canSave}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-50">
            {saving && <Loader2 size={15} className="animate-spin" />}{editing ? "Save changes" : "Create task"}
          </button>
        </footer>
      </aside>
    </>
  );
}
