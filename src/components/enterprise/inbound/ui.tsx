"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, Info, Loader2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge, cx, type Tone } from "@/components/enterprise/head/kit";
import { LEAD_FIELDS, REGIONS, SENIORITY } from "@/lib/enterprise/inbound/fields";

export function Btn({ children, variant = "outline", icon: Icon, onClick, disabled, busy, className, size = "md", title, type = "button" }: {
  children?: ReactNode; variant?: "primary" | "outline" | "soft" | "ghost" | "danger" | "dark"; icon?: LucideIcon; onClick?: () => void; disabled?: boolean; busy?: boolean; className?: string; size?: "sm" | "md"; title?: string; type?: "button" | "submit";
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy} title={title}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
        size === "sm" ? "h-8 px-3 text-[12.5px]" : "h-10 px-4 text-[13.5px]",
        variant === "primary" && "bg-[#C94C1E] text-white hover:bg-[#A93D18] shadow-sm",
        variant === "dark" && "bg-slate-900 text-white hover:bg-slate-800 shadow-sm",
        variant === "outline" && "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50",
        variant === "soft" && "bg-[#FEF3EE] border border-[#FDDECB] text-[#C94C1E] hover:bg-[#FDDECB]/60",
        variant === "ghost" && "text-slate-600 hover:bg-slate-100",
        variant === "danger" && "bg-white border border-rose-200 text-rose-600 hover:bg-rose-50",
        className,
      )}>
      {busy ? <Loader2 size={size === "sm" ? 13 : 15} className="animate-spin" /> : Icon ? <Icon size={size === "sm" ? 13 : 15} /> : null}
      {children}
    </button>
  );
}

const STATUS: Record<string, { tone: Tone; label: string }> = {
  draft: { tone: "slate", label: "Draft" },
  active: { tone: "green", label: "Active" },
  inactive: { tone: "amber", label: "Inactive" },
  enabled: { tone: "green", label: "Active" },
  disabled: { tone: "amber", label: "Inactive" },
  connected: { tone: "green", label: "Connected" },
  pending: { tone: "amber", label: "Waiting for first event" },
  failed: { tone: "red", label: "Failed" },
  paused: { tone: "slate", label: "Paused" },
  received: { tone: "sky", label: "Received" },
  qualified: { tone: "green", label: "Qualified" },
  review: { tone: "amber", label: "Needs review" },
  disqualified: { tone: "slate", label: "Not qualified" },
  error: { tone: "red", label: "Evaluation error" },
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] || { tone: "slate" as Tone, label: status };
  return <Badge tone={s.tone} dot>{label || s.label}</Badge>;
}

export function Label({ children, hint, required }: { children: ReactNode; hint?: string; required?: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-700 mb-1.5">
      {children}{required && <span className="text-[#C94C1E]">*</span>}
      {hint && <span title={hint} className="text-slate-400 cursor-help"><Info size={12} /></span>}
    </span>
  );
}

export const inputCls = "w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15 disabled:bg-slate-50 disabled:text-slate-500";

export function Input({ value, onChange, placeholder, type = "text", className, invalid, disabled, autoFocus, ariaLabel }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string; invalid?: boolean; disabled?: boolean; autoFocus?: boolean; ariaLabel?: string }) {
  return <input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} aria-label={ariaLabel}
    className={cx(inputCls, invalid && "border-rose-300 focus:border-rose-400 focus:ring-rose-100", className)} />;
}

export function TextArea({ value, onChange, placeholder, rows = 3, className, mono }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; className?: string; mono?: boolean }) {
  return <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows}
    className={cx(inputCls, "h-auto py-2.5 leading-relaxed", mono && "font-mono text-[12.5px]", className)} />;
}

export function Select({ value, onChange, options, placeholder, className, invalid, ariaLabel, disabled }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string; className?: string; invalid?: boolean; ariaLabel?: string; disabled?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={ariaLabel} disabled={disabled}
      className={cx(inputCls, "pr-8 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2394a3b8%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-no-repeat bg-[right_10px_center]", invalid && "border-rose-300", !value && "text-slate-400", className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value} className="text-slate-800">{o.label}</option>)}
    </select>
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cx("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-[#C94C1E]" : "bg-slate-300")}>
      <span className={cx("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 560 }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-h-[90vh] flex flex-col" style={{ maxWidth: width }}>
        <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
        </header>
        <div className="px-6 py-4 overflow-y-auto">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 px-6 py-4 border-t border-slate-100">{footer}</footer>}
      </div>
    </div>
  );
}

export function Confirm({ open, title, body, confirm, tone = "primary", busy, onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; confirm: string; tone?: "primary" | "danger"; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title} width={460}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant={tone === "danger" ? "danger" : "primary"} busy={busy} onClick={onConfirm}>{confirm}</Btn></>}>
      <div className="text-[13.5px] text-slate-600 leading-relaxed">{body}</div>
    </Modal>
  );
}

export function Empty({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-14 px-6">
      <span className="w-12 h-12 rounded-2xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center mb-4"><Icon size={22} /></span>
      <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
      <p className="text-[13px] text-slate-500 mt-1.5 max-w-md leading-relaxed">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700"><AlertTriangle size={15} className="mt-0.5 shrink-0" /><div>{children}</div></div>;
}

export function Note({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "amber" | "green" | "blue" }) {
  return (
    <div className={cx("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[12.5px] leading-relaxed",
      tone === "amber" && "border-amber-200 bg-amber-50 text-amber-800", tone === "green" && "border-emerald-200 bg-emerald-50 text-emerald-800",
      tone === "blue" && "border-sky-200 bg-sky-50 text-sky-800", tone === "slate" && "border-slate-200 bg-slate-50 text-slate-600")}>
      <Info size={14} className="mt-0.5 shrink-0" /><div className="min-w-0">{children}</div>
    </div>
  );
}

export function CopyBtn({ text, label = "Copy", size = "sm", variant = "outline" }: { text: string; label?: string; size?: "sm" | "md"; variant?: "outline" | "primary" | "dark" }) {
  const [done, setDone] = useState(false);
  return (
    <Btn size={size} variant={variant} icon={done ? Check : Copy} onClick={() => {
      navigator.clipboard?.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1800); }).catch(() => null);
    }}>{done ? "Copied" : label}</Btn>
  );
}

export function Code({ children, copy, label }: { children: string; copy?: boolean; label?: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
      {(label || copy) && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-800">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-400">{label}</span>
          {copy && <CopyBtn text={children} label="Copy code" variant="dark" />}
        </div>
      )}
      <pre className="px-4 py-3.5 text-[12.5px] leading-relaxed text-emerald-200 font-mono overflow-x-auto whitespace-pre">{children}</pre>
    </div>
  );
}

export function ago(iso?: string | null): string {
  if (!iso) return "Never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function stamp(iso?: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function Section({ title, subtitle, action, children, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-100">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

export type LeadInput = Record<string, string>;

export const TEST_FIELDS = ["name", "email", "company", "domain", "title", "seniority", "employees", "industry", "revenue", "country", "state", "region", "phone", "source"];

export const SAMPLES: Array<{ label: string; lead: LeadInput }> = [
  { label: "Marketing director, Bengaluru SaaS", lead: { name: "Priya Raman", email: "priya.raman@cloudnine-saas.com", company: "CloudNine SaaS", title: "Marketing Director", employees: "450", industry: "Software", revenue: "40000000", country: "India", state: "Karnataka" } },
  { label: "VP Sales, Delhi fintech", lead: { name: "Arjun Mehta", email: "arjun@paylane.in", company: "PayLane", title: "VP Sales", employees: "1200", industry: "Financial Services", revenue: "120000000", country: "India", state: "Delhi" } },
  { label: "Student with Gmail", lead: { name: "Rohit K", email: "rohitk1999@gmail.com", company: "", title: "Student", country: "India", state: "Maharashtra" } },
  { label: "US operations manager", lead: { name: "Dana Fisher", email: "dana.fisher@northwind.com", company: "Northwind Logistics", title: "Operations Manager", employees: "80", industry: "Logistics", country: "United States", state: "Texas" } },
];

export function LeadForm({ value, onChange, fields = TEST_FIELDS, highlight = [] }: { value: LeadInput; onChange: (v: LeadInput) => void; fields?: string[]; highlight?: string[] }) {
  const set = (k: string, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
      {fields.map((k) => {
        const f = LEAD_FIELDS.find((x) => x.key === k);
        if (!f) return null;
        const hl = highlight.includes(k);
        return (
          <label key={k} className="block">
            <Label hint={f.hint}>{f.label}{hl && <span className="ml-1 text-[10.5px] font-bold uppercase tracking-wide text-[#C94C1E]">Used by rules</span>}</Label>
            {k === "region" ? <Select value={value[k] || ""} onChange={(v) => set(k, v)} placeholder="Work it out from country and state" options={REGIONS.map((r) => ({ value: r, label: r }))} />
              : k === "seniority" ? <Select value={value[k] || ""} onChange={(v) => set(k, v)} placeholder="Work it out from the job title" options={SENIORITY.map((r) => ({ value: r, label: r }))} />
                : <Input value={value[k] || ""} onChange={(v) => set(k, v)} type={f.type === "number" ? "text" : "text"} placeholder={f.type === "number" ? "e.g. 250" : ""} />}
          </label>
        );
      })}
    </div>
  );
}
