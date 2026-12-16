import type { ObjectId } from "mongodb";
import { audit, employeesCol, payrollDb, type EmployeeDoc, type PayslipDoc, type PayslipLine } from "@/lib/payroll/db";
import { mask, seal, unseal } from "@/lib/payroll/crypto";
import { saveEmployee, validate, type EmployeeInput } from "@/lib/payroll/employees";

export type IncomingPayslip = {
  file?: string; month?: string; zohoCode?: string; name?: string; designation?: string; dateOfJoining?: string; payDate?: string;
  paidDays?: number | null; lopDays?: number | null; pfAccount?: string; uan?: string; esiNumber?: string; bankAccount?: string;
  earnings?: PayslipLine[]; deductions?: PayslipLine[]; gross?: number | null; totalDeductions?: number | null; net?: number | null; pdf?: string;
};

export type PayslipResult = {
  file: string; name: string; month: string; employee: string; action: "create" | "update" | "replace" | "skip";
  net: number | null; filled: string[]; issues: string[];
};

const MAX_PDF = 3 * 1024 * 1024;

export async function payslipsCol() {
  return (await payrollDb()).collection<PayslipDoc>("payslips");
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const text = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
const lines = (v: unknown): PayslipLine[] => (Array.isArray(v) ? v : []).slice(0, 40)
  .map((l) => ({ label: text((l as PayslipLine)?.label, 80), amount: num((l as PayslipLine)?.amount), ytd: num((l as PayslipLine)?.ytd) }))
  .filter((l) => l.label);
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
const open = (s: EmployeeDoc["uan"] | undefined) => (s ? unseal(s) : "");

export function cleanPayslip(p: IncomingPayslip): { slip: IncomingPayslip & { earnings: PayslipLine[]; deductions: PayslipLine[] }; problem: string } {
  const slip = {
    ...p, file: text(p.file, 80), month: text(p.month, 7), zohoCode: text(p.zohoCode, 20).toUpperCase(), name: text(p.name), designation: text(p.designation),
    dateOfJoining: text(p.dateOfJoining, 10), payDate: text(p.payDate, 10), pfAccount: text(p.pfAccount, 40),
    uan: text(p.uan, 20).replace(/\s/g, ""), esiNumber: text(p.esiNumber, 20).replace(/\s/g, ""), bankAccount: text(p.bankAccount, 20).replace(/\s/g, ""),
    paidDays: num(p.paidDays), lopDays: num(p.lopDays), gross: num(p.gross), totalDeductions: num(p.totalDeductions), net: num(p.net),
    earnings: lines(p.earnings), deductions: lines(p.deductions), pdf: typeof p.pdf === "string" ? p.pdf : "",
  };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(slip.month)) return { slip, problem: "No pay month on the payslip" };
  if (!slip.name) return { slip, problem: "No employee name on the payslip" };
  if (!slip.earnings.length) return { slip, problem: "No earnings on the payslip" };
  if (slip.pdf && (slip.pdf.length > MAX_PDF * 1.4 || !slip.pdf.startsWith("JVBER"))) return { slip, problem: "The attached file isn't a PDF" };
  return { slip, problem: "" };
}

export async function importPayslips(actor: string, incoming: IncomingPayslip[], apply: boolean, source: string): Promise<PayslipResult[]> {
  const emps = await (await employeesCol()).find({}).toArray();
  const col = await payslipsCol();
  const results: PayslipResult[] = [];
  for (const raw of incoming.slice(0, 200)) {
    const { slip, problem } = cleanPayslip(raw);
    const base = { file: slip.file || "", name: slip.name || "", month: slip.month || "", net: slip.net ?? null };
    if (problem) { results.push({ ...base, employee: "", action: "skip", filled: [], issues: [problem] }); continue; }
    const match =
      (slip.zohoCode && emps.find((e) => (e.zohoCode || "") === slip.zohoCode)) ||
      (slip.uan && emps.find((e) => open(e.uan) === slip.uan)) ||
      (slip.bankAccount && emps.find((e) => open(e.bankAccount) === slip.bankAccount)) ||
      emps.find((e) => tokens(e.name) === tokens(slip.name || "")) ||
      null;
    const issues: string[] = [];
    const filled: string[] = [];
    const sumE = slip.earnings.reduce((a, l) => a + (l.amount || 0), 0);
    const sumD = slip.deductions.reduce((a, l) => a + (l.amount || 0), 0);
    if (slip.gross != null && Math.round(sumE) !== Math.round(slip.gross)) issues.push(`Earnings add up to ₹${sumE.toLocaleString("en-IN")}, the payslip says ₹${slip.gross.toLocaleString("en-IN")}`);
    if (slip.net != null && slip.gross != null && Math.round(slip.gross - (slip.totalDeductions ?? sumD)) !== Math.round(slip.net)) issues.push("Net pay doesn't equal gross minus deductions");

    const values: EmployeeInput = {};
    const fill = (k: keyof EmployeeInput, v: string, label: string) => { if (v) { values[k] = v; filled.push(label); } };
    if (match) {
      if (slip.zohoCode && !match.zohoCode) fill("zohoCode", slip.zohoCode, "Zoho ID");
      if (slip.designation && !match.designation) fill("designation", slip.designation, "designation");
      if (slip.pfAccount && !match.pfAccount) fill("pfAccount", slip.pfAccount, "PF account");
      if (slip.dateOfJoining && (!match.dateOfJoining || slip.dateOfJoining < match.dateOfJoining)) fill("dateOfJoining", slip.dateOfJoining, `joining date ${slip.dateOfJoining}`);
      for (const [k, label] of [["uan", "UAN"], ["bankAccount", "bank account"], ["esiNumber", "ESI number"]] as const) {
        const v = slip[k] || "";
        if (!v) continue;
        const cur = open(match[k]);
        if (!cur) fill(k, v, label);
        else if (v.length > cur.length && cur.replace(/^0+/, "") === v.replace(/^0+/, "")) fill(k, v, `${label} (leading zero restored)`);
        else if (cur !== v) issues.push(`${label} on the payslip (•••• ${v.slice(-4)}) differs from the one on file (${mask(match[k])}); kept the one on file`);
      }
    } else {
      Object.assign(values, {
        name: slip.name, code: emps.some((e) => e.code === slip.zohoCode) ? "" : slip.zohoCode, zohoCode: slip.zohoCode, designation: slip.designation,
        dateOfJoining: slip.dateOfJoining, pfAccount: slip.pfAccount, uan: slip.uan, bankAccount: slip.bankAccount, esiNumber: slip.esiNumber,
      });
      issues.push("Not on payroll yet: will be added as a new employee");
    }
    const { values: clean, errors } = validate(values);
    for (const [f, e] of Object.entries(errors)) { delete clean[f as keyof EmployeeInput]; issues.push(e); }
    const existing = match ? await col.findOne({ employeeId: match._id as ObjectId, month: slip.month! }, { projection: { _id: 1 } }) : null;
    const action: PayslipResult["action"] = !match ? "create" : existing ? "replace" : "update";
    if (apply) {
      const id = (await saveEmployee(actor, clean, match?._id as ObjectId | undefined)).id;
      const doc: Omit<PayslipDoc, "_id"> = {
        employeeId: id, month: slip.month!, source, file: slip.file || "", zohoCode: slip.zohoCode || "", name: slip.name || "", designation: slip.designation || "",
        payDate: slip.payDate || "", paidDays: slip.paidDays ?? null, lopDays: slip.lopDays ?? null, earnings: slip.earnings, deductions: slip.deductions,
        gross: slip.gross ?? null, totalDeductions: slip.totalDeductions ?? null, net: slip.net ?? null, pdf: slip.pdf ? seal(slip.pdf) : null, importedBy: actor, importedAt: new Date(),
      };
      await col.updateOne({ employeeId: id, month: doc.month }, { $set: doc }, { upsert: true });
      await audit({ actor, entity: "payslip", entityId: String(id), action: existing ? "replace" : "add", changes: [{ field: `Payslip ${doc.month}`, from: "", to: `Net ₹${(doc.net ?? 0).toLocaleString("en-IN")} from ${doc.file || source}` }] });
      if (!match) emps.push({ ...(clean as unknown as EmployeeDoc), _id: id });
    }
    results.push({ ...base, employee: match ? `${match.name} (${match.code})` : "New employee", action, filled, issues });
  }
  if (apply) await audit({ actor, entity: "import", entityId: "payslips", action: "import", changes: [{ field: "Payslips", from: "", to: `${results.filter((r) => r.action !== "skip").length} of ${incoming.length} imported from ${source}` }] });
  return results;
}

export function serializePayslips(list: PayslipDoc[]) {
  return list.sort((a, b) => b.month.localeCompare(a.month)).map((p) => ({
    month: p.month, source: p.source, file: p.file, payDate: p.payDate, paidDays: p.paidDays, lopDays: p.lopDays,
    earnings: p.earnings, deductions: p.deductions, gross: p.gross, totalDeductions: p.totalDeductions, net: p.net, hasPdf: !!p.pdf,
  }));
}
