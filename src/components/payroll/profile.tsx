"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Plus, Trash2 } from "lucide-react";
import { COMPONENT_KEYS, COMPONENT_LABELS, structureOf, suggestSplit, type Components } from "@/lib/payroll/structure";
import { Btn, Card, CardHeader, ErrorNote, Field, Loading, Modal, inputCls, inr, useToast } from "@/components/subtrack/ui";
import type { Employee, HistoryItem, Payslip, RegisterColumn, RegisterRow } from "@/components/payroll/api";
import { PayrollHeader, usePayroll } from "@/components/payroll/shell";
import EmployeeForm, { changedValues, initialValues } from "@/components/payroll/form";

const monthLabel = (ym: string) => (ym ? new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "");

export default function Profile({ id }: { id: string }) {
  const api = usePayroll();
  const toast = useToast();
  const [e, setE] = useState<Employee | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [register, setRegister] = useState<{ rows: RegisterRow[]; columns: RegisterColumn[] }>({ rows: [], columns: [] });
  const [slips, setSlips] = useState<Payslip[]>([]);
  const [v, setV] = useState(initialValues());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [revising, setRevising] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ employee: Employee; history: HistoryItem[]; register: RegisterRow[]; registerColumns: RegisterColumn[]; payslips: Payslip[] }>(`/employees/${id}`);
      setSlips(r.payslips || []); setE(r.employee); setHistory(r.history); setRegister({ rows: r.register || [], columns: r.registerColumns || [] }); setV(initialValues(r.employee)); setErr("");
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't load."); }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  const changes = useMemo(() => (e ? changedValues(v, e) : {}), [v, e]);
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    setBusy(true); setErr("");
    try { await api.send(`/employees/${id}`, "PATCH", { employee: changes }); toast.say("Saved"); await load(); }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn't save."); }
    setBusy(false);
  };
  const removeVersion = async (vid: string) => {
    try { await api.send(`/employees/${id}/salary?version=${vid}`, "DELETE"); toast.say("Salary version removed"); load(); }
    catch (x) { toast.say(x instanceof Error ? x.message : "Couldn't remove.", false); }
  };

  if (!e) return err ? <ErrorNote>{err}</ErrorNote> : <Loading />;
  const st = e.structure;
  return (
    <>
      {toast.node}
      <Link href="/subscriptions/payroll" className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"><ArrowLeft size={12} /> Employees</Link>
      <PayrollHeader title={e.name} subtitle={[e.code, e.designation, e.status === "exited" ? `Exited ${e.exitDate}` : ""].filter(Boolean).join(" · ")}
        actions={<Btn onClick={save} disabled={!dirty || busy}>Save changes</Btn>} />
      {err && <ErrorNote>{err}</ErrorNote>}
      {e.missing.length > 0 && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Missing before payroll can run: {e.missing.join(", ")}</div>}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_360px]">
        <Card className="p-5"><EmployeeForm v={v} set={(k, val) => setV((p) => ({ ...p, [k]: val }))} e={e} /></Card>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Salary" subtitle={e.monthlyCTC ? `${inr(e.monthlyCTC)} CTC a month since ${monthLabel(e.salaryFrom)}` : "No salary yet"} right={<Btn kind="secondary" onClick={() => setRevising(true)}><Plus size={14} /> {e.monthlyCTC ? "Revise" : "Add"}</Btn>} />
            {st && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-5 py-4 text-sm">
                {COMPONENT_KEYS.filter((k) => st.components[k] > 0).map((k) => (
                  <Fragment key={k}><dt className="text-slate-500">{COMPONENT_LABELS[k]}</dt><dd className="text-right tabular-nums">{inr(st.components[k])}</dd></Fragment>
                ))}
                <dt className="font-medium text-slate-700">Gross</dt><dd className="text-right font-medium tabular-nums">{inr(st.gross)}</dd>
                <dt className="text-slate-500">Employer PF</dt><dd className="text-right tabular-nums">{inr(st.employerPf)}</dd>
                {st.employerEsi > 0 && <><dt className="text-slate-500">Employer ESI</dt><dd className="text-right tabular-nums">{inr(st.employerEsi)}</dd></>}
                <dt className="text-slate-500">Employee PF</dt><dd className="text-right tabular-nums">−{inr(st.employeePf)}</dd>
                {st.employeeEsi > 0 && <><dt className="text-slate-500">Employee ESI</dt><dd className="text-right tabular-nums">−{inr(st.employeeEsi)}</dd></>}
                {st.professionalTax > 0 && <><dt className="text-slate-500">Professional tax</dt><dd className="text-right tabular-nums">−{inr(st.professionalTax)}</dd></>}
                <dt className="font-medium text-slate-700">Net before TDS</dt><dd className="text-right font-semibold tabular-nums">{inr(st.netBeforeTds)}</dd>
                {st.variableMonthly > 0 && <><dt className="text-slate-500">Variable (PLI)</dt><dd className="text-right tabular-nums">up to {inr(st.variableMonthly)}/month</dd></>}
                {e.componentsEstimated && <p className="col-span-2 mt-1 text-xs text-amber-700">Split estimated from CTC. Revise to enter the real components.</p>}
              </dl>
            )}
            <ul className="border-t border-slate-100">
              {e.salaryVersions.map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-5 py-2.5 text-sm">
                  <span className="w-20 text-slate-500">{monthLabel(s.effectiveFrom)}</span>
                  <span className="flex-1 tabular-nums font-medium">{inr(s.monthlyCTC)}{s.variableMonthly ? <span className="ml-1 text-xs font-normal text-slate-500">+ PLI {inr(s.variableMonthly)}</span> : null}<span className="ml-2 text-xs font-normal text-slate-400">{s.note}</span></span>
                  <button type="button" onClick={() => removeVersion(s.id)} title="Remove this salary version" className="text-slate-300 hover:text-rose-600"><Trash2 size={13} /></button>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Change history" subtitle="Every change, who made it and when" />
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {history.map((h, i) => (
                <li key={i} className="px-5 py-2.5 text-xs">
                  <p className="text-slate-500">{new Date(h.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {h.actor}</p>
                  <p className="mt-0.5 text-slate-800">{h.changes.length ? h.changes.map((c) => `${c.field}: ${c.from || "—"} → ${c.to || "—"}`).join("; ") : h.action}</p>
                </li>
              ))}
              {!history.length && <li className="px-5 py-3 text-xs text-slate-400">No changes yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
      {slips.length > 0 && <Payslips id={id} slips={slips} />}
      {register.rows.length > 0 && <Register rows={register.rows} columns={register.columns} />}
      {revising && <Revise id={id} current={e} onClose={() => setRevising(false)} onSaved={() => { setRevising(false); toast.say("Salary saved"); load(); }} />}
    </>
  );
}

function Revise({ id, current, onClose, onSaved }: { id: string; current: Employee; onClose: () => void; onSaved: () => void }) {
  const api = usePayroll();
  const start: Components = current.structure?.components || { basic: 0, da: 0, hra: 0, conveyance: 0, special: 0 };
  const [c, setC] = useState<Record<keyof Components, string>>(() => Object.fromEntries(COMPONENT_KEYS.map((k) => [k, start[k] ? String(start[k]) : ""])) as Record<keyof Components, string>);
  const [pli, setPli] = useState(current.structure?.variableMonthly ? String(current.structure.variableMonthly) : "");
  const [ctc, setCtc] = useState("");
  const [from, setFrom] = useState("");
  const [note, setNote] = useState(current.monthlyCTC ? "Revision" : "Starting salary");
  const [err, setErr] = useState("");
  const comps = Object.fromEntries(COMPONENT_KEYS.map((k) => [k, Number(c[k]) || 0])) as Components;
  const st = structureOf(comps, Number(pli) || 0);
  const split = () => {
    const s = suggestSplit(Number(ctc) || 0);
    setC(Object.fromEntries(COMPONENT_KEYS.map((k) => [k, s[k] ? String(s[k]) : ""])) as Record<keyof Components, string>);
  };
  const save = async () => {
    try { await api.send(`/employees/${id}/salary`, "POST", { components: comps, variableMonthly: Number(pli) || 0, effectiveFrom: from, note }); onSaved(); }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn't save."); }
  };
  const was = current.monthlyCTC;
  return (
    <Modal wide title={was ? "Revise salary" : "Add salary"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={st.gross < 1000 || !from}>Save</Btn></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts from"><input type="month" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
        <Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
      </div>
      <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Monthly components (as on the salary letter)</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {COMPONENT_KEYS.map((k) => (
          <Field key={k} label={`${COMPONENT_LABELS[k]} (₹)`}><input inputMode="numeric" value={c[k]} onChange={(e) => setC((p) => ({ ...p, [k]: e.target.value.replace(/\D/g, "") }))} className={inputCls} /></Field>
        ))}
        <Field label="Variable PLI per month (₹)" hint="Paid only when earned"><input inputMode="numeric" value={pli} onChange={(e) => setPli(e.target.value.replace(/\D/g, ""))} className={inputCls} /></Field>
      </div>
      <div className="mt-3 flex items-end gap-2">
        <Field label="Or split a monthly CTC (₹)"><input inputMode="numeric" value={ctc} onChange={(e) => setCtc(e.target.value.replace(/\D/g, ""))} className={inputCls} /></Field>
        <Btn kind="secondary" onClick={split} disabled={(Number(ctc) || 0) < 1000}>Split</Btn>
      </div>
      {st.gross > 0 && (
        <p className="mt-3 text-xs text-slate-600">Gross {inr(st.gross)} + employer PF {inr(st.employerPf)}{st.employerEsi ? ` + ESI ${inr(st.employerEsi)}` : ""} = <b>CTC {inr(st.monthlyCTC)}</b> a month ({inr(st.monthlyCTC * 12)} a year) · net before TDS {inr(st.netBeforeTds)}{was ? ` · ${st.monthlyCTC >= was ? "+" : ""}${(((st.monthlyCTC - was) / was) * 100).toFixed(1)}%` : ""}</p>
      )}
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
    </Modal>
  );
}

function Register({ rows, columns }: { rows: RegisterRow[]; columns: RegisterColumn[] }) {
  const [month, setMonth] = useState(rows[0].month);
  const [all, setAll] = useState(false);
  const row = rows.find((r) => r.month === month) || rows[0];
  const groups = [...new Set(columns.map((c) => c.group))];
  const shown = (c: RegisterColumn) => all || (row.values[c.key] !== undefined && !/^0(\.0+)?$/.test(row.values[c.key]));
  return (
    <Card className="mt-5">
      <CardHeader title="Payroll register" subtitle={`Every column from the processor's register (${row.source}). Hover a name for what it means.`}
        right={<div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-500"><input type="checkbox" checked={all} onChange={(ev) => setAll(ev.target.checked)} /> Show blanks and zeros</label>
          <select value={month} onChange={(ev) => setMonth(ev.target.value)} className={`${inputCls} h-8 w-36`}>{rows.map((r) => <option key={r.month} value={r.month}>{monthLabel(r.month)}</option>)}</select>
        </div>} />
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 px-5 py-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const cols = columns.filter((c) => c.group === g && shown(c));
          if (!cols.length) return null;
          return (
            <div key={g}>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g}</p>
              <dl className="space-y-1 text-sm">
                {cols.map((c) => (
                  <div key={c.key} className="flex justify-between gap-3" title={c.meaning}>
                    <dt className="text-slate-500"><span className="mr-1.5 font-mono text-[10px] text-slate-400">{c.key}</span>{c.label}</dt>
                    <dd className="text-right tabular-nums text-slate-800">{row.values[c.key] ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Payslips({ id, slips }: { id: string; slips: Payslip[] }) {
  const [month, setMonth] = useState(slips[0].month);
  const p = slips.find((x) => x.month === month) || slips[0];
  const amt = (n: number | null) => (n == null ? "—" : inr(n));
  const table = (title: string, lines: Payslip["earnings"], total: number | null, totalLabel: string) => (
    <div>
      <div className="mb-1.5 grid grid-cols-[1fr_auto_auto] gap-x-6 text-[11px] font-semibold uppercase tracking-wider text-slate-400"><span>{title}</span><span className="text-right">Amount</span><span className="w-24 text-right">Year to date</span></div>
      <dl className="space-y-1 text-sm">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto_auto] gap-x-6"><dt className="text-slate-600">{l.label}</dt><dd className="text-right tabular-nums text-slate-800">{amt(l.amount)}</dd><dd className="w-24 text-right tabular-nums text-slate-500">{amt(l.ytd)}</dd></div>
        ))}
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 border-t border-slate-100 pt-1"><dt className="font-medium text-slate-700">{totalLabel}</dt><dd className="text-right font-medium tabular-nums">{amt(total)}</dd><dd className="w-24" /></div>
      </dl>
    </div>
  );
  return (
    <Card className="mt-5">
      <CardHeader title="Payslips" subtitle={`${p.source}${p.payDate ? ` · paid ${p.payDate}` : ""}${p.paidDays != null ? ` · ${p.paidDays} days paid, ${p.lopDays ?? 0} unpaid` : ""}`}
        right={<div className="flex items-center gap-2">
          {p.hasPdf && <a href={`/dashboard/api/payroll/employees/${id}/payslips/${p.month}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:border-slate-300"><FileText size={13} /> PDF</a>}
          <select value={month} onChange={(ev) => setMonth(ev.target.value)} className={`${inputCls} h-8 w-36`}>{slips.map((s) => <option key={s.month} value={s.month}>{monthLabel(s.month)}</option>)}</select>
        </div>} />
      <div className="grid grid-cols-1 gap-x-10 gap-y-5 px-5 py-4 md:grid-cols-2">
        {table("Earnings", p.earnings, p.gross, "Gross earnings")}
        {table("Deductions", p.deductions, p.totalDeductions, "Total deductions")}
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm"><span className="font-medium text-slate-700">Net pay</span><span className="text-base font-semibold tabular-nums">{amt(p.net)}</span></div>
    </Card>
  );
}
