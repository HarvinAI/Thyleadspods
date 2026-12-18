"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, ClipboardPaste, Download, FileText, Info, Plus, Save, Trash2, Upload, X } from "lucide-react";
import { inr } from "@/lib/hr-letters/format";
import {
  CONTRACT_TEMPLATES, PLACEHOLDERS, contractDocx, contractFileName, contractFromSource, contractFromTemplate,
  docxParagraphs, feeTotals, placeholderValues, sectionId, textParagraphs,
  type Contract, type ContractTemplate,
} from "@/lib/hr-letters/contract";
import { ContractPages } from "./contract-doc";
import type { Assets } from "./documents";

const STORE_KEY = "hr-letters:contract:v1";
const DRAFTS_KEY = "hr-letters:contract-drafts:v1";
const INPUT = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]";
const GST_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

type Draft = { id: string; name: string; savedAt: string; contract: Contract };

function load<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function Group({ title, open, onToggle, children, right }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200">
      <div className="flex items-center justify-between px-3.5 py-2.5">
        <button type="button" onClick={onToggle} className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {title}
        </button>
        {right}
      </div>
      {open && <div className="space-y-3 border-t border-slate-100 px-3.5 py-3">{children}</div>}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

function NumberInput({ value, onChange, placeholder }: { value: number; onChange: (n: number) => void; placeholder?: string }) {
  return (
    <input
      inputMode="numeric"
      value={value ? String(value) : ""}
      placeholder={placeholder || "0"}
      onChange={(e) => onChange(Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
      className={`${INPUT} tabular-nums`}
    />
  );
}

export default function ContractWorkspace({ assets }: { assets: Assets }) {
  const [c, setC] = useState<Contract>(() => load<Contract>(STORE_KEY) || contractFromTemplate("standard"));
  const [drafts, setDrafts] = useState<Draft[]>(() => load<Draft[]>(DRAFTS_KEY) || []);
  const [open, setOpen] = useState<Record<string, boolean>>({ agreement: true, client: true, commercials: true });
  const [openSec, setOpenSec] = useState<Record<string, boolean>>({});
  const [withSign, setWithSign] = useState(true);
  const [notes, setNotes] = useState<string[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState<ContractTemplate>("standard");
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.6);
  const mounted = typeof document !== "undefined";

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(c)); } catch {}
  }, [c]);
  useEffect(() => {
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts)); } catch {}
  }, [drafts]);

  useLayoutEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 48) / 794));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const patch = (p: Partial<Contract>) => setC((prev) => ({ ...prev, ...p }));
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const { fee, withGst } = feeTotals(c);
  const a: Assets = withSign ? assets : {};

  const checks = useMemo(() => {
    const out: string[] = [];
    if (!c.client.name.trim()) out.push("Client legal name is empty.");
    if (!c.client.address.trim()) out.push("Client address is empty.");
    if (!c.client.gst.trim()) out.push("Client GST number is empty.");
    else if (!GST_RE.test(c.client.gst.trim())) out.push(`Client GST "${c.client.gst}" doesn't look like a valid 15 character GSTIN.`);
    if (c.contractor.gst.trim() && !GST_RE.test(c.contractor.gst.trim())) out.push(`Contractor GST "${c.contractor.gst}" doesn't look like a valid GSTIN.`);
    if (!(c.meetings > 0)) out.push("Number of meetings is not set.");
    if (!(c.price > 0)) out.push("Price per meeting is not set.");
    if (!(c.months > 0)) out.push("Delivery period (months) is not set.");
    const text = c.sections.map((s) => s.body).join("\n");
    const values = placeholderValues(c);
    const used = new Set(Array.from(text.matchAll(/\{\{(\w+)\}\}/g)).map((m) => m[1]));
    for (const k of used) {
      if (!(k in values)) out.push(`Unknown placeholder {{${k}}}. It will print as written.`);
    }
    if (/\bShortfall\b/i.test(text) && !c.sections.some((s) => /shortfall/i.test(s.heading))) {
      out.push("A clause refers to a \"Shortfall\" clause, but there is no section with that heading.");
    }
    if (/\bSales Qualified (Appointments?|Meetings?)\b|\bQualified Appointments?\b/i.test(text)) {
      out.push("Mixes \"Sales Qualified Meeting/Appointment\" with \"Qualified Meeting\". Use one defined term.");
    }
    if (/\bin written\b/i.test(text)) out.push("\"in written\" should read \"in writing\".");
    if (/will ensure to the benefit/i.test(text)) out.push("\"ensure to the benefit\" should read \"enure to the benefit\".");
    const lit = Array.from(text.matchAll(/\b(deliver|total of|commitment of)\s+(\d+)\s+(Sales\s+)?Qualified/gi)).map((m) => Number(m[2]));
    if (lit.some((n) => c.meetings > 0 && n !== c.meetings)) out.push(`The text states ${lit.join(" / ")} meetings, but the commercials say ${c.meetings}.`);
    if (c.client.gst.trim() && c.client.gst.trim() === c.contractor.gst.trim()) out.push("Client and Contractor have the same GST number.");
    return out;
  }, [c]);

  function applyTemplate() {
    setC(contractFromTemplate(template));
    setNotes([]);
    setOpenSec({});
  }

  async function onFile(file: File) {
    setBusy(true);
    setNotes([]);
    try {
      const lower = file.name.toLowerCase();
      let paras;
      if (lower.endsWith(".docx")) paras = await docxParagraphs(await file.arrayBuffer());
      else if (lower.endsWith(".txt") || lower.endsWith(".md")) paras = textParagraphs(await file.text());
      else throw new Error("Upload a Word (.docx) or text (.txt) file. For a PDF or Google Doc, copy the text and use Paste text.");
      const { contract, notes: n } = contractFromSource(paras);
      setC(contract);
      setOpenSec({});
      setNotes([`Imported "${file.name}". Every section is editable on the left. Check the highlighted checks above the preview.`, ...n]);
    } catch (e) {
      setNotes([e instanceof Error ? e.message : "Couldn't read that file."]);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function importPaste() {
    if (!pasteText.trim()) return;
    const { contract, notes: n } = contractFromSource(textParagraphs(pasteText));
    setC(contract);
    setOpenSec({});
    setNotes(["Imported the pasted text. Every section is editable on the left.", ...n]);
    setPasteOpen(false);
    setPasteText("");
  }

  function saveDraft() {
    const name = contractFileName(c);
    const now = new Date().toISOString();
    setDrafts((list) => {
      const same = list.find((d) => d.name === name);
      const copy = JSON.parse(JSON.stringify(c)) as Contract;
      if (same) return list.map((d) => (d.id === same.id ? { ...d, savedAt: now, contract: copy } : d));
      return [{ id: sectionId(), name, savedAt: now, contract: copy }, ...list].slice(0, 30);
    });
  }

  function downloadPdf() {
    const prev = document.title;
    document.title = contractFileName(c);
    const restore = () => { document.title = prev; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
  }

  function downloadWord() {
    const blob = contractDocx(c);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${contractFileName(c)}.docx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const setSection = (id: string, p: Partial<{ heading: string; body: string }>) =>
    setC((prev) => ({ ...prev, sections: prev.sections.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const moveSection = (i: number, dir: -1 | 1) => setC((prev) => {
    const list = [...prev.sections];
    const j = i + dir;
    if (j < 0 || j >= list.length) return prev;
    [list[i], list[j]] = [list[j], list[i]];
    return { ...prev, sections: list };
  });
  const addSection = (i: number) => {
    const id = sectionId();
    setC((prev) => {
      const list = [...prev.sections];
      list.splice(i + 1, 0, { id, heading: "NEW SECTION", body: "1. " });
      return { ...prev, sections: list };
    });
    setOpenSec((o) => ({ ...o, [id]: true }));
  };
  const removeSection = (id: string) => setC((prev) => ({ ...prev, sections: prev.sections.filter((s) => s.id !== id) }));
  const allOpen = c.sections.length > 0 && c.sections.every((s) => openSec[s.id]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <select value={template} onChange={(e) => setTemplate(e.target.value as ContractTemplate)} className={`${INPUT} !w-auto`} aria-label="Template">
          {CONTRACT_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <button onClick={applyTemplate} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">
          <FileText size={15} /> Start from template
        </button>
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <input ref={fileRef} type="file" accept=".docx,.txt,.md" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
        <button onClick={() => fileRef.current?.click()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-60">
          <Upload size={15} /> {busy ? "Reading…" : "Upload contract"}
        </button>
        <button onClick={() => setPasteOpen((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">
          <ClipboardPaste size={15} /> Paste text
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={saveDraft} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">
            <Save size={15} /> Save draft
          </button>
          <button onClick={downloadWord} className="inline-flex items-center gap-1.5 rounded-lg border border-[#70232E] px-3 py-2 text-sm font-semibold text-[#70232E] hover:bg-[#FAEFF1]">
            <Download size={15} /> Word
          </button>
          <button onClick={downloadPdf} className="inline-flex items-center gap-1.5 rounded-lg bg-[#70232E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#561C24]">
            <Download size={15} /> Download PDF
          </button>
        </div>
      </div>

      {pasteOpen && (
        <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-800">Paste a contract</p>
            <button onClick={() => setPasteOpen(false)} className="text-slate-400 hover:text-slate-700" aria-label="Close"><X size={16} /></button>
          </div>
          <p className="mb-2 text-xs text-slate-500">Copy the whole contract from a PDF, Google Doc or email and paste it here. Headings in capitals become sections; numbered clauses and bullets are kept.</p>
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={10} className={`${INPUT} font-mono text-xs`} placeholder="GENERAL SERVICE AGREEMENT…" />
          <div className="mt-2 flex justify-end">
            <button onClick={importPaste} disabled={!pasteText.trim()} className="rounded-lg bg-[#70232E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#561C24] disabled:opacity-50">Import text</button>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <div className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-y-auto">
          {drafts.length > 0 && (
            <Group title={`Saved drafts (${drafts.length})`} open={!!open.drafts} onToggle={() => toggle("drafts")}>
              <ul className="space-y-1.5">
                {drafts.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                    <button onClick={() => { setC(d.contract); setNotes([]); setOpenSec({}); }} className="min-w-0 truncate text-left text-slate-700 hover:text-[#8B2E3A]" title="Open this draft">
                      {d.name}
                      <span className="ml-1.5 text-[11px] text-slate-400">{new Date(d.savedAt).toLocaleDateString()}</span>
                    </button>
                    <button onClick={() => setDrafts((l) => l.filter((x) => x.id !== d.id))} className="text-slate-300 hover:text-rose-600" aria-label="Remove draft"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            </Group>
          )}

          <Group title="Agreement" open={!!open.agreement} onToggle={() => toggle("agreement")}>
            <Field label="Title"><input value={c.title} onChange={(e) => patch({ title: e.target.value.toUpperCase() })} className={INPUT} /></Field>
            <Field label="Agreement date" hint="Leave empty to print “[__] day of <this month>” and fill it in on signing.">
              <input type="date" value={c.date} onChange={(e) => patch({ date: e.target.value })} className={INPUT} />
            </Field>
          </Group>

          <Group title="Client" open={!!open.client} onToggle={() => toggle("client")}>
            <Field label="Legal name"><input value={c.client.name} placeholder="Semusi Technologies Private Limited" onChange={(e) => patch({ client: { ...c.client, name: e.target.value } })} className={INPUT} /></Field>
            <Field label="Operating as (brand, optional)"><input value={c.client.operatingAs} placeholder="Appice" onChange={(e) => patch({ client: { ...c.client, operatingAs: e.target.value } })} className={INPUT} /></Field>
            <Field label="GST number"><input value={c.client.gst} placeholder="07AANCS3664E1Z5" onChange={(e) => patch({ client: { ...c.client, gst: e.target.value.toUpperCase().replace(/\s/g, "") } })} className={INPUT} /></Field>
            <Field label="Registered address"><textarea value={c.client.address} rows={2} onChange={(e) => patch({ client: { ...c.client, address: e.target.value } })} className={`${INPUT} resize-y`} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Signatory name (optional)"><input value={c.clientSigner.name} onChange={(e) => patch({ clientSigner: { ...c.clientSigner, name: e.target.value } })} className={INPUT} /></Field>
              <Field label="Designation (optional)"><input value={c.clientSigner.designation} onChange={(e) => patch({ clientSigner: { ...c.clientSigner, designation: e.target.value } })} className={INPUT} /></Field>
            </div>
          </Group>

          <Group title="Commercials" open={!!open.commercials} onToggle={() => toggle("commercials")}>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Qualified meetings"><NumberInput value={c.meetings} onChange={(n) => patch({ meetings: n })} placeholder="15" /></Field>
              <Field label="Price per meeting (INR)"><NumberInput value={c.price} onChange={(n) => patch({ price: n })} placeholder="10000" /></Field>
              <Field label="GST %"><NumberInput value={c.gstPct} onChange={(n) => patch({ gstPct: n })} placeholder="18" /></Field>
              <Field label="Delivery period (months)"><NumberInput value={c.months} onChange={(n) => patch({ months: n })} placeholder="3" /></Field>
              <Field label="Warm up (weeks)"><NumberInput value={c.warmupWeeks} onChange={(n) => patch({ warmupWeeks: n })} placeholder="2" /></Field>
              <Field label="Warm up is">
                <select value={c.warmupIncluded ? "in" : "ex"} onChange={(e) => patch({ warmupIncluded: e.target.value === "in" })} className={INPUT}>
                  <option value="ex">Excluded from period</option>
                  <option value="in">Included in period</option>
                </select>
              </Field>
              <Field label="Shortfall extension (days)"><NumberInput value={c.extensionDays} onChange={(n) => patch({ extensionDays: n })} placeholder="15" /></Field>
              <Field label="Refund within (days)"><NumberInput value={c.refundDays} onChange={(n) => patch({ refundDays: n })} placeholder="15" /></Field>
            </div>
            <Field label="Client website"><input value={c.website} placeholder="https://" onChange={(e) => patch({ website: e.target.value.trim() })} className={INPUT} /></Field>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Engagement value <b className="tabular-nums text-slate-900">INR {inr(fee)}</b> + {c.gstPct}% GST = <b className="tabular-nums text-slate-900">INR {inr(withGst)}</b>
            </p>
          </Group>

          <Group title="Contractor (Thyleads)" open={!!open.contractor} onToggle={() => toggle("contractor")}>
            <Field label="Legal name"><input value={c.contractor.name} onChange={(e) => patch({ contractor: { ...c.contractor, name: e.target.value } })} className={INPUT} /></Field>
            <Field label="GST number"><input value={c.contractor.gst} onChange={(e) => patch({ contractor: { ...c.contractor, gst: e.target.value.toUpperCase().replace(/\s/g, "") } })} className={INPUT} /></Field>
            <Field label="Address"><textarea value={c.contractor.address} rows={2} onChange={(e) => patch({ contractor: { ...c.contractor, address: e.target.value } })} className={`${INPUT} resize-y`} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Signed by"><input value={c.signer.name} onChange={(e) => patch({ signer: { ...c.signer, name: e.target.value } })} className={INPUT} /></Field>
              <Field label="Designation"><input value={c.signer.designation} onChange={(e) => patch({ signer: { ...c.signer, designation: e.target.value } })} className={INPUT} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={withSign} onChange={(e) => setWithSign(e.target.checked)} className="accent-[var(--select)]" />
              Add Thyleads signature and seal
            </label>
          </Group>

          <Group
            title={`Clauses (${c.sections.length} sections)`}
            open={!!open.sections}
            onToggle={() => toggle("sections")}
            right={open.sections ? (
              <button type="button" onClick={() => setOpenSec(allOpen ? {} : Object.fromEntries(c.sections.map((s) => [s.id, true])))} className="text-[11px] font-medium text-slate-500 hover:text-slate-800">
                {allOpen ? "Collapse all" : "Expand all"}
              </button>
            ) : undefined}
          >
            <details className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
              <summary className="cursor-pointer font-medium text-slate-700">How to write clauses</summary>
              <p className="mt-1.5"><code>1. text</code> numbered clause (numbers are recounted for you) · <code>A. text</code> lettered line · <code>- text</code> bullet · <code>{"  - text"}</code> sub-bullet · <code>### Title</code> bold criterion · <code>**bold**</code></p>
              <p className="mt-1.5">Placeholders fill in from the fields above:</p>
              <ul className="mt-1 space-y-0.5">
                {PLACEHOLDERS.map((p) => <li key={p.key}><code>{`{{${p.key}}}`}</code> {p.label}</li>)}
              </ul>
            </details>
            {c.sections.map((s, i) => (
              <div key={s.id} className="rounded-lg border border-slate-200">
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <button type="button" onClick={() => setOpenSec((o) => ({ ...o, [s.id]: !o[s.id] }))} className="text-slate-500" aria-label="Toggle section">
                    {openSec[s.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  <input value={s.heading} placeholder="(no heading)" onChange={(e) => setSection(s.id, { heading: e.target.value })} className="min-w-0 flex-1 rounded px-1.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#8B2E3A]/30" />
                  <button type="button" onClick={() => moveSection(i, -1)} disabled={i === 0} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move up"><ArrowUp size={13} /></button>
                  <button type="button" onClick={() => moveSection(i, 1)} disabled={i === c.sections.length - 1} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move down"><ArrowDown size={13} /></button>
                  <button type="button" onClick={() => addSection(i)} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Add section below"><Plus size={13} /></button>
                  <button type="button" onClick={() => removeSection(s.id)} className="p-1 text-slate-300 hover:text-rose-600" aria-label="Delete section"><Trash2 size={13} /></button>
                </div>
                {openSec[s.id] && (
                  <div className="border-t border-slate-100 p-2">
                    <textarea
                      value={s.body}
                      onChange={(e) => setSection(s.id, { body: e.target.value })}
                      rows={Math.min(22, Math.max(4, s.body.split("\n").length + Math.ceil(s.body.length / 70)))}
                      className={`${INPUT} resize-y font-mono !text-[11.5px] leading-relaxed`}
                    />
                  </div>
                )}
              </div>
            ))}
            {c.sections.length === 0 && (
              <button type="button" onClick={() => addSection(-1)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B2E3A]"><Plus size={13} /> Add a section</button>
            )}
          </Group>
        </div>

        <div className="min-w-0 space-y-4">
          {notes.length > 0 && (
            <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              <Info size={16} className="mt-0.5 shrink-0" />
              <div className="space-y-1">{notes.map((n, i) => <p key={i}>{n}</p>)}</div>
              <button onClick={() => setNotes([])} className="ml-auto self-start text-sky-400 hover:text-sky-700" aria-label="Dismiss"><X size={15} /></button>
            </div>
          )}
          {checks.length > 0 && (
            <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Check before sending</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">{checks.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            </div>
          )}
          <div ref={previewRef} className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 py-6">
            <div className="flex flex-col items-center gap-6 [&_.hr-sheet]:shadow-[0_4px_24px_rgba(0,0,0,0.12)]" style={{ zoom }}>
              <ContractPages c={c} a={a} />
            </div>
          </div>
        </div>
      </div>

      {mounted && createPortal(
        <div className="hr-print-root"><ContractPages c={c} a={a} /></div>,
        document.body,
      )}
    </>
  );
}
