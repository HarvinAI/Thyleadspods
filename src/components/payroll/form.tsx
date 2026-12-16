"use client";

import { Field, inputCls } from "@/components/subtrack/ui";
import type { Employee } from "@/components/payroll/api";

export type FormValues = Record<string, string>;

export const SEALED = ["pan", "aadhaar", "uan", "esiNumber", "bankAccount"] as const;

export function initialValues(e?: Employee | null): FormValues {
  return {
    name: e?.name || "", fatherName: e?.fatherName || "", code: e?.code || "", email: e?.email || "", phone: e?.phone || "", designation: e?.designation || "", department: e?.department || "",
    gender: e?.gender || "", dateOfJoining: e?.dateOfJoining || "", dateOfBirth: e?.dateOfBirth || "", workState: e?.workState || "Karnataka",
    status: e?.status || "active", exitDate: e?.exitDate || "", bankHolder: e?.bankHolder || "", bankName: e?.bankName || "IDFC First Bank", ifsc: e?.ifsc || "",
    notes: e?.notes || "", pfNumber: e?.pfNumber || "", pfAccount: e?.pfAccount || "", zohoCode: e?.zohoCode || "", pfJoinDate: e?.pfJoinDate || "", epsMember: e?.epsMember || "", esiJoinDate: e?.esiJoinDate || "", pan: "", aadhaar: "", uan: "", esiNumber: "", bankAccount: "",
  };
}

export function changedValues(v: FormValues, e?: Employee | null): FormValues {
  const base = initialValues(e);
  const out: FormValues = {};
  for (const [k, val] of Object.entries(v)) {
    if ((SEALED as readonly string[]).includes(k)) { if (val.trim()) out[k] = val; continue; }
    if (!e || val !== base[k]) out[k] = val;
  }
  return out;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

export default function EmployeeForm({ v, set, e, errors }: { v: FormValues; set: (k: string, val: string) => void; e?: Employee | null; errors?: Record<string, string> }) {
  const text = (k: string, label: string, opts: { type?: string; placeholder?: string; hint?: string } = {}) => (
    <Field label={label} hint={errors?.[k] || opts.hint}>
      <input type={opts.type || "text"} value={v[k] || ""} placeholder={opts.placeholder} onChange={(ev) => set(k, ev.target.value)} className={`${inputCls} ${errors?.[k] ? "border-rose-400" : ""}`} />
    </Field>
  );
  const secret = (k: (typeof SEALED)[number], label: string, placeholder: string) => {
    const current = e?.[k] || "";
    return text(k, label, { placeholder: current ? `Saved ${current} · type to replace` : placeholder, hint: current ? "Stored encrypted. Leave blank to keep it." : "Stored encrypted." });
  };
  return (
    <div>
      <Section title="Employee">
        {text("name", "Legal name (as on PAN)")}
        {text("code", "Employee code", { placeholder: e ? "" : "Auto: TL001, TL002…" })}
        {text("fatherName", "Father's name", { hint: "Needed for PF and Form 16." })}
        {text("zohoCode", "Zoho employee ID", { placeholder: "TPL001" })}
        {text("email", "Work email", { type: "email" })}
        {text("phone", "Phone")}
        {text("designation", "Designation")}
        {text("department", "Department")}
        <Field label="Gender">
          <select value={v.gender} onChange={(ev) => set("gender", ev.target.value)} className={inputCls}>
            <option value="">Not set</option><option>Female</option><option>Male</option><option>Other</option>
          </select>
        </Field>
        {text("workState", "Work state", { hint: "Decides professional tax." })}
        {text("dateOfJoining", "Date of joining", { type: "date" })}
        {text("dateOfBirth", "Date of birth", { type: "date" })}
        <Field label="Status">
          <select value={v.status} onChange={(ev) => set("status", ev.target.value)} className={inputCls}>
            <option value="active">Active</option><option value="exited">Exited</option>
          </select>
        </Field>
        {v.status === "exited" ? text("exitDate", "Last working day", { type: "date" }) : <div />}
      </Section>
      <Section title="Statutory">
        {secret("pan", "PAN", "ABCDE1234F")}
        {secret("aadhaar", "Aadhaar", "12 digits")}
        {secret("uan", "UAN (PF)", "12 digits")}
        {text("pfNumber", "PF member number")}
        {text("pfAccount", "PF account number", { placeholder: "PY/BOM/…" })}
        {text("pfJoinDate", "PF joining date", { type: "date" })}
        <Field label="Pension (EPS) member">
          <select value={v.epsMember} onChange={(ev) => set("epsMember", ev.target.value)} className={inputCls}>
            <option value="">Not set</option><option value="yes">Yes</option><option value="no">No (joined PF after Sep 2014 above ₹15,000)</option>
          </select>
        </Field>
        {secret("esiNumber", "ESI number", "Only for salaries up to ₹21,000")}
        {text("esiJoinDate", "ESI joining date", { type: "date" })}
      </Section>
      <Section title="Bank">
        {text("bankHolder", "Account holder name")}
        {secret("bankAccount", "Account number", "9 to 18 digits")}
        {text("ifsc", "IFSC", { placeholder: "IDFB0080101" })}
        {text("bankName", "Bank")}
      </Section>
      <Field label="Notes"><textarea value={v.notes} onChange={(ev) => set("notes", ev.target.value)} rows={2} className={`${inputCls} h-auto py-2`} /></Field>
    </div>
  );
}
