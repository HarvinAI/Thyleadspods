"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Layers, Link2, Triangle, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { aeSend, STAGE_TEXT } from "@/components/enterprise/ae/ae-ui";
import type { Opp } from "./types";

export function Modal({ title, subtitle, onClose, children, footer, width = 560 }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="fixed z-[81] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col"
        style={{ width: `min(${width}px, 94vw)` }}>
        <div className="px-6 pt-5 pb-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[13px] text-slate-500 mt-1">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-6 pb-4 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </>
  );
}

export function Btn({ children, onClick, primary, disabled, danger, className, type = "button" }: {
  children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; danger?: boolean; className?: string; type?: "button" | "submit";
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={cx("inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-[13.5px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        primary ? "bg-[#C94C1E] text-white hover:bg-[#A93D18] shadow-sm" : danger ? "bg-rose-600 text-white hover:bg-rose-700" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50",
        className)}>
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-[12.5px] font-semibold text-slate-700 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11.5px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = "w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]/50";

export function PlatformMark({ platform, size = 40 }: { platform: string; size?: number }) {
  const p = platform.toLowerCase();
  const tone = p === "aligned" ? "bg-violet-50 text-violet-600" : p === "highspot" ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-600";
  const Icon = p === "aligned" ? Triangle : p === "highspot" ? Layers : Link2;
  return (
    <span className={cx("rounded-xl grid place-items-center shrink-0", tone)} style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.48)} strokeWidth={2.2} />
    </span>
  );
}

export function useToast(): [string, (m: string) => void] {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg, setMsg];
}

export function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-[13px] shadow-lg">{msg}</div>;
}

type Contact = { name: string; title: string; email: string; role: string };

export function CreateOpportunityModal({ actor, stages, onClose, onCreated }: {
  actor: string; stages: string[]; onClose: () => void; onCreated: (o: Opp) => void;
}) {
  const [f, setF] = useState({ name: "", company: "", domain: "", stage: "discovery", amount: "", closeDate: "", description: "" });
  const [contacts, setContacts] = useState<Contact[]>([{ name: "", title: "", email: "", role: "" }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  async function save() {
    setErr("");
    if (!f.name.trim() || !f.company.trim()) { setErr("Enter an opportunity name and account."); return; }
    setBusy(true);
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "POST", actor, {
      ...f, amount: Number(String(f.amount).replace(/[^\d.]/g, "")) || 0,
      website: f.domain ? `https://${f.domain.replace(/^https?:\/\//, "")}` : "",
      contacts: contacts.filter((c) => c.name.trim() || c.email.trim()),
    });
    setBusy(false);
    if (!r.ok || !r.data.opportunity) { setErr(r.error || "Couldn't create the opportunity. Try again."); return; }
    onCreated(r.data.opportunity);
  }
  return (
    <Modal title="Create opportunity" subtitle="Track a deal from first meeting to close." onClose={onClose} width={640}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary onClick={save} disabled={busy}>{busy ? "Creating…" : "Create opportunity"}</Btn></>}>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2"><Field label="Opportunity name"><input className={inputCls} value={f.name} onChange={up("name")} placeholder="e.g. SDR platform expansion" autoFocus /></Field></div>
        <Field label="Account"><input className={inputCls} value={f.company} onChange={up("company")} placeholder="Globex Corp" /></Field>
        <Field label="Website or domain"><input className={inputCls} value={f.domain} onChange={up("domain")} placeholder="globex.com" /></Field>
        <Field label="Stage">
          <select className={inputCls} value={f.stage} onChange={up("stage")}>
            {stages.filter((s) => s !== "closed_won" && s !== "closed_lost").map((s) => <option key={s} value={s}>{STAGE_TEXT[s] || s}</option>)}
          </select>
        </Field>
        <Field label="Amount (₹)"><input className={inputCls} value={f.amount} onChange={up("amount")} inputMode="numeric" placeholder="5000000" /></Field>
        <Field label="Expected close date"><input type="date" className={inputCls} value={f.closeDate} onChange={up("closeDate")} /></Field>
        <div />
        <div className="col-span-2"><Field label="Description"><textarea className={cx(inputCls, "h-20 py-2 resize-none")} value={f.description} onChange={up("description")} placeholder="What is the buyer trying to achieve?" /></Field></div>
        <div className="col-span-2">
          <span className="block text-[12.5px] font-semibold text-slate-700 mb-1.5">Key contacts</span>
          <div className="space-y-2">
            {contacts.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                <input className={inputCls} placeholder="Name" value={c.name} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className={inputCls} placeholder="Title" value={c.title} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                <input className={inputCls} placeholder="Email" value={c.email} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
                <button type="button" onClick={() => setContacts((cs) => (cs.length > 1 ? cs.filter((_, j) => j !== i) : [{ name: "", title: "", email: "", role: "" }]))}
                  className="w-10 h-10 rounded-xl border border-slate-200 grid place-items-center text-slate-400 hover:text-rose-600 hover:bg-rose-50"><X size={15} /></button>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setContacts((cs) => [...cs, { name: "", title: "", email: "", role: "" }])} className="mt-2 text-[12.5px] font-semibold text-[#C94C1E] hover:underline">+ Add contact</button>
        </div>
      </div>
      {err && <p className="mt-4 text-[12.5px] text-rose-600">{err}</p>}
    </Modal>
  );
}
