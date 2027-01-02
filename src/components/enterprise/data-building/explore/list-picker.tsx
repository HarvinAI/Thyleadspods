"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Download, ListChecks, Loader2, Pencil, Play, Send, Square, Star, Trash2 } from "lucide-react";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { Btn } from "@/components/enterprise/data-building/shared";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { EXPORT_RATE_TEXT } from "@/lib/enterprise/pricing";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import { stagesOf } from "@/components/enterprise/data-building/build-stages";
import { live, type Run } from "@/components/enterprise/data-building/build-progress";
import { forgetRun } from "@/components/enterprise/data-building/builds-list";
import { SendToCrm } from "@/components/enterprise/crm/send-to-crm";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

const isDraft = (status: string) => status === "draft" || status === "cancelled" || status === "error";
const iconBtn = "grid place-items-center h-9 flex-1 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900 disabled:opacity-50";

function progressOf(run: Run) {
  if (run.columnJob) return { text: run.columnJob.finishing ? "Finishing up" : `Finding ${run.columnJob.labels.join(", ").toLowerCase()}`, pct: run.columnJob.finishing ? 100 : run.columnJob.pct };
  const stages = stagesOf(run);
  const done = stages.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "paused").length;
  const current = stages.find((s) => s.status === "running") || stages.find((s) => s.status === "pending");
  return { text: run.status === "queued" ? "Queued" : current?.label || "Finishing up", pct: Math.round((done / Math.max(1, stages.length)) * 100) };
}

export default function ListPicker({ ctx, runs, values, onChange }: { ctx: Ctx; runs: Run[] | null; values: string[]; onChange: (ids: string[]) => void }) {
  const [ask, setAsk] = useState<"" | "delete" | "rename" | "export" | "crm">("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  const lists = [...(runs || [])].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
  const cur = values.length === 1 ? lists.find((r) => r.id === values[0]) : undefined;
  const working = !!cur && live(cur.status);
  const draft = !!cur && isDraft(cur.status);
  const unnamed = !!cur && cur.saved === false;
  const step = cur && working ? progressOf(cur) : null;

  async function send(action: string, fail: string, extra: Record<string, unknown> = {}) {
    if (!cur) return false;
    setBusy(action);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action, id: cur.id, ...extra }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) as { message?: string; error?: string } : {};
    setBusy("");
    if (!r?.ok) { ctx.say(false, j.error || fail); return false; }
    if (j.message) ctx.say(true, j.message);
    if (action === "delete") { forgetRun(cur.id); onChange([]); }
    setAsk("");
    ctx.refresh(true);
    return true;
  }
  async function download(view: "results" | "leads") {
    if (!cur) return;
    setAsk(""); setBusy("export");
    const q = new URLSearchParams({ actor: ctx.actor, view, id: cur.id, format: "csv", ...(view === "results" ? { filter: "all" } : {}) });
    await creditExport.run((partial, confirmed) => fetch(`/api/data-building/builds?${q}${partial ? "&partial=1" : ""}${confirmed ? "&confirmed=1" : ""}`, { cache: "no-store" }), `${cur.name || "list"}-${view === "results" ? "companies" : "people"}.csv`);
    setBusy("");
  }
  const rename = () => { if (name.trim()) void send(unnamed ? "save" : "rename", "Couldn't rename this list. Try again.", { name: name.trim() }); };

  return (
    <div>
      <span className="flex items-center gap-2 text-[13px] font-medium text-slate-800 mb-2.5"><span className="grid place-items-center w-6 h-6 rounded-md bg-slate-100 text-slate-600"><ListChecks size={13} /></span>Lists{values.length > 1 && <span className="ml-auto text-[12px] font-normal text-slate-500">{values.length} selected</span>}</span>
      <div className="relative">
        <Dropdown value="" onChange={() => undefined} ariaLabel="Lists" searchable={lists.length > 6} multi={{ values, onChange, allValue: "" }}
          options={[{ value: "", label: "All lists" }, ...lists.map((r) => ({ value: r.id, label: r.name || "Untitled list", hint: r.forCompanyId && r.forCompanyId !== "own" && r.forCompany ? `For ${r.forCompany}` : undefined, count: r.counts?.resultAccounts || 0, tag: live(r.status) ? "Running" : isDraft(r.status) ? "Draft" : undefined }))]} />
      </div>
      {runs !== null && lists.length === 0 && <p className="mt-2 text-[12.5px] text-slate-500">No lists yet. Select companies in Find companies and choose Save to list.</p>}
      {cur && (
        <div role="group" aria-label={`Actions for ${cur.name || "this list"}`} className="mt-2 flex items-center gap-1.5">
          <button type="button" onClick={() => { setName(unnamed ? "" : cur.name); setAsk("rename"); }} title="Rename list" aria-label="Rename list" className={iconBtn}><Pencil size={14} /></button>
          <button type="button" onClick={() => void send("favorite", "Couldn't update favourites. Try again.", { on: !cur.favorite })} disabled={busy === "favorite"} aria-pressed={!!cur.favorite} title={cur.favorite ? "Remove from favourites" : "Add to favourites"} aria-label="Favourite" className={iconBtn}>
            <Star size={14} className={cur.favorite ? "fill-[#C9A47E] text-[#C9A47E]" : ""} />
          </button>
          <button type="button" onClick={() => setAsk("export")} disabled={busy === "export"} title="Export list" aria-label="Export list" className={iconBtn}>{busy === "export" ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}</button>
          {!cur.id.startsWith("crm_") && <button type="button" onClick={() => setAsk("crm")} disabled={working} title="Send to CRM" aria-label="Send to CRM" className={iconBtn}><Send size={14} /></button>}
          <button type="button" onClick={() => setAsk("delete")} disabled={working} title={working ? "Stop this list before deleting it" : "Delete list"} aria-label="Delete list" className={iconBtn}><Trash2 size={14} /></button>
        </div>
      )}
      {step && (
        <div role="status" className="mt-2 rounded-lg border border-slate-200 px-3 py-2.5">
          <div className="flex items-center gap-2 text-[12.5px] text-slate-700">
            <Loader2 size={13} className="shrink-0 animate-spin text-[var(--primary)]" /><span className="min-w-0 flex-1 truncate" title={step.text}>{step.text}</span>
            <button type="button" onClick={() => void send("cancel", "Couldn't stop this list. Try again.")} disabled={busy === "cancel"} className="shrink-0 inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-900 disabled:opacity-50"><Square size={10} />Stop</button>
          </div>
          <div className="mt-2 h-1 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[var(--primary)] transition-all duration-700" style={{ width: `${Math.max(3, step.pct)}%` }} /></div>
        </div>
      )}
      {draft && (
        <div className="mt-2 rounded-lg border border-slate-200 px-3 py-2.5">
          <p className="text-[12.5px] text-slate-500">{(!cur.stoppedByUser && cur.message) || "This list stopped before it finished."}</p>
          <button type="button" onClick={() => void send("resume", "Couldn't resume this list. Try again.")} disabled={busy === "resume"} className="mt-2 w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg bg-[var(--primary)] text-white text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50">
            {busy === "resume" ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} />}Resume
          </button>
        </div>
      )}
      {creditExport.modal && createPortal(creditExport.modal, document.body)}
      {cur && ask === "crm" && <SendToCrm actor={ctx.actor} listId={cur.id} listName={cur.name || "Untitled list"} onClose={() => setAsk("")} say={ctx.say} />}
      {cur && ask === "delete" && createPortal(
        <Modal title="Delete this list?" subtitle={cur.name} onClose={() => setAsk("")} width={480}
          footer={<><Btn onClick={() => setAsk("")}>Cancel</Btn><Btn variant="danger" onClick={() => void send("delete", "Couldn't delete this list. Try again.")} busy={busy === "delete"} icon={<Trash2 size={14} />}>Delete list</Btn></>}>
          <p className="text-[13.5px] text-slate-700">This removes the list along with its companies and people. Companies already in your Target List aren&apos;t affected. This can&apos;t be undone.</p>
        </Modal>, document.body)}
      {cur && ask === "rename" && createPortal(
        <Modal title="Rename list" onClose={() => setAsk("")} width={440}
          footer={<><Btn onClick={() => setAsk("")}>Cancel</Btn><Btn variant="primary" onClick={rename} disabled={!name.trim()} busy={busy === "rename" || busy === "save"}>Save name</Btn></>}>
          <label className="block text-[12.5px] text-slate-700" htmlFor="rename-list">List name</label>
          <input id="rename-list" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(); }} maxLength={120}
            className="mt-1.5 w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[14px] text-slate-900 focus:outline-none focus:border-slate-400" />
        </Modal>, document.body)}
      {cur && ask === "export" && createPortal(
        <Modal title="Export list" subtitle={cur.name} onClose={() => setAsk("")} width={440}
          footer={<><Btn onClick={() => void download("results")} icon={<Download size={14} />}>Companies</Btn><Btn onClick={() => void download("leads")} icon={<Download size={14} />}>People</Btn></>}>
          <p className="text-[13.5px] text-slate-700">{`Choose what to download as a CSV file. Companies Harvin found use ${EXPORT_RATE_TEXT}, charged once. You'll see the total before anything is charged. People use no credits.`}</p>
        </Modal>, document.body)}
    </div>
  );
}
