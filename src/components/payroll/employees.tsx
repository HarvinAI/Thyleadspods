"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, FileText, Plus, Upload, Users } from "lucide-react";
import { Btn, Card, Empty, ErrorNote, Field, Loading, Modal, SearchBox, Segmented, Stat, Toolbar, inputCls, inr, thCls, useToast } from "@/components/subtrack/ui";
import type { Employee } from "@/components/payroll/api";
import { PayrollHeader, usePayroll } from "@/components/payroll/shell";
import EmployeeForm, { changedValues, initialValues } from "@/components/payroll/form";
import ImportModal from "@/components/payroll/import";
import ImportPayslips from "@/components/payroll/import-payslips";

export default function Employees() {
  const api = usePayroll();
  const toast = useToast();
  const [rows, setRows] = useState<Employee[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [view, setView] = useState<"active" | "exited" | "all">("active");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [slipping, setSlipping] = useState(false);

  const load = useCallback(async () => {
    try { setRows((await api.get<{ employees: Employee[] }>("/employees")).employees); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load employees."); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => (rows || []).filter((e) => (view === "all" || e.status === view) && (!q || `${e.name} ${e.code} ${e.email} ${e.designation}`.toLowerCase().includes(q.toLowerCase()))), [rows, view, q]);
  const active = (rows || []).filter((e) => e.status === "active");
  const monthly = active.reduce((a, e) => a + e.monthlyCTC, 0);
  const incomplete = active.filter((e) => e.missing.length).length;

  return (
    <>
      <PayrollHeader title="Employees" subtitle="Everyone on Thyleads payroll, their salary and the details payroll needs."
        actions={<><Btn kind="secondary" onClick={() => setSlipping(true)}><FileText size={14} /> Import payslips</Btn><Btn kind="secondary" onClick={() => setImporting(true)}><Upload size={14} /> Import</Btn><Btn onClick={() => setAdding(true)}><Plus size={14} /> Add employee</Btn></>} />
      {toast.node}
      {err && <ErrorNote>{err}</ErrorNote>}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Active employees" value={active.length} icon={<Users size={16} />} />
        <Stat label="Monthly CTC" value={inr(monthly)} sub={`${inr(monthly * 12)} a year`} />
        <Stat label="Missing details" value={incomplete} tone={incomplete ? "warn" : "good"} sub={incomplete ? "Fix before the first run" : "Everyone is complete"} icon={<AlertTriangle size={16} />} />
      </div>
      <Card>
        <Toolbar right={<Segmented value={view} onChange={setView} options={[{ value: "active", label: "Active" }, { value: "exited", label: "Exited" }, { value: "all", label: "All" }]} />}>
          <SearchBox value={q} onChange={setQ} placeholder="Search name, code, email" />
        </Toolbar>
        {!rows ? <Loading /> : !shown.length ? (
          <Empty icon={<Users size={20} />} title={rows.length ? "No one matches" : "No employees yet"} action={rows.length ? undefined : <Btn onClick={() => setImporting(true)}><Upload size={14} /> Import from Zoho or a sheet</Btn>}>
            {rows.length ? "Try another search or view." : "Import your Zoho Payroll export or add people one by one."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={thCls}>Code</th><th className={thCls}>Name</th><th className={thCls}>Designation</th><th className={thCls}>Joined</th><th className={`${thCls} text-right`}>Monthly CTC</th><th className={thCls}>Bank</th><th className={thCls}>Missing</th></tr></thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-500">{e.code}</td>
                    <td className="px-3 py-2.5"><Link href={`/subscriptions/payroll/${e.id}`} className="font-medium text-slate-900 hover:text-[#8B2E3A]">{e.name}</Link><div className="text-xs text-slate-400">{e.email}</div></td>
                    <td className="px-3 py-2.5 text-slate-600">{e.designation || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600">{e.dateOfJoining || "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{e.monthlyCTC ? inr(e.monthlyCTC) : "—"}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{e.bankAccount ? `${e.bankAccount}` : "—"}</td>
                    <td className="px-3 py-2.5">{e.missing.length ? <span className="text-xs font-medium text-amber-700">{e.missing.join(", ")}</span> : <span className="text-xs text-emerald-600">Complete</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && <AddEmployee onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.say("Employee added"); load(); }} />}
      {slipping && <ImportPayslips onClose={() => setSlipping(false)} onDone={(m) => { setSlipping(false); toast.say(m); load(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); toast.say(m); load(); }} />}
    </>
  );
}

function AddEmployee({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const api = usePayroll();
  const [v, setV] = useState(initialValues());
  const [ctc, setCtc] = useState("");
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await api.send("/employees", "POST", { employee: changedValues(v), salary: ctc ? { monthlyCTC: Number(ctc), effectiveFrom: from || v.dateOfJoining.slice(0, 7) } : undefined });
      onSaved();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Couldn't save.";
      setErr(m);
    }
    setBusy(false);
  };
  return (
    <Modal wide title="Add employee" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !v.name.trim()}>Add employee</Btn></>}>
      <EmployeeForm v={v} set={(k, val) => setV((p) => ({ ...p, [k]: val }))} />
      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Monthly CTC (₹)" hint="Optional now; can be added on the profile."><input inputMode="numeric" value={ctc} onChange={(e) => setCtc(e.target.value.replace(/\D/g, ""))} className={inputCls} /></Field>
        <Field label="Salary starts from" hint="Defaults to the joining month."><input type="month" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
      </div>
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
    </Modal>
  );
}
