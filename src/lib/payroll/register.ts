import type { ObjectId } from "mongodb";
import { payrollDb, type RegisterRowDoc } from "@/lib/payroll/db";
import { mask, seal } from "@/lib/payroll/crypto";
import { toYmd } from "@/lib/payroll/import";

export type RegisterColumn = { key: string; label: string; meaning: string; group: string };

const C = (group: string, key: string, label: string, meaning: string): RegisterColumn => ({ key, label, meaning, group });

export const REGISTER_COLUMNS: RegisterColumn[] = [
  C("Identity", "CODE", "Employee code", "Code in the payroll processor's system."),
  C("Identity", "NAME", "Name", "Legal name, as on PF records."),
  C("Identity", "FNAME", "Father / spouse name", "Name shown on PF and ESI forms."),
  C("Identity", "FS", "Father or spouse", "F = FNAME is the father, S = it is the spouse."),
  C("Identity", "SEX", "Gender", "M or F."),
  C("Identity", "DOB", "Date of birth", "Date of birth."),
  C("Identity", "NW", "Designation", "Job title, cut to 12 characters by the processor."),
  C("Identity", "DEPT", "Department", "Department (blank for everyone)."),
  C("Statutory", "IN", "ESI insurance number", "ESIC IP number. Only for people whose gross is ₹21,000 or less."),
  C("Statutory", "PFN", "PF member number", "Member serial number under Thyleads' PF establishment code."),
  C("Statutory", "UAN", "UAN", "Universal Account Number, the person's lifelong PF account."),
  C("Statutory", "E_P_F", "Scheme flags", "Four Y/N flags: 1 ESI applies, 2 PF applies, 3 pension (EPS) applies, 4 professional tax applies."),
  C("Dates", "DOJESI", "ESI joining date", "Date the person was registered with ESI."),
  C("Dates", "DOJEPF", "PF joining date", "Date PF started under Thyleads. 1 Jan 2026 for people who were on payroll before the processor took over."),
  C("Dates", "DOJEPS", "Pension joining date", "Date pension (EPS) started."),
  C("Dates", "JDATE", "Joined this month", "Filled only for people who joined in this month."),
  C("Dates", "TDATE", "Left on", "Last working day, for people who left."),
  C("Dates", "J_DATE", "Joining date (report)", "Joining date as printed on the register."),
  C("Dates", "L_DATE", "Leaving date (report)", "Leaving date as printed on the register."),
  C("Dates", "L_S_A", "Left status", "LEFT when the person exited this month."),
  C("Dates", "MONTH", "Pay month", "Month and year, e.g. 112026 = November 2026."),
  C("Bank", "ACNO", "Bank account", "Salary account number."),
  C("Bank", "BANK", "IFSC", "Bank branch IFSC code."),
  C("Attendance", "DW", "Days worked", "Days present."),
  C("Attendance", "LWW", "Paid leave", "Leave with wages."),
  C("Attendance", "LWSP", "Special leave", "Special paid leave days."),
  C("Attendance", "FHD", "Holidays", "Festival and national holidays paid."),
  C("Attendance", "WH", "Weekly offs", "Paid weekly offs."),
  C("Attendance", "TDW", "Days paid", "Total days paid for."),
  C("Attendance", "MTDW", "Days employed", "Days the person was on the rolls this month. Pay is always worked out on 30 days."),
  C("Attendance", "NCPD", "Unpaid days (PF)", "Non-contributory period days reported to PF."),
  C("Attendance", "CL", "Casual leave", "Casual leave balance."),
  C("Monthly rate", "BRRATE", "Basic (full month)", "Basic for a full month."),
  C("Monthly rate", "DARATE", "DA (full month)", "Dearness allowance for a full month."),
  C("Monthly rate", "HRRATE", "HRA (full month)", "House rent allowance for a full month."),
  C("Monthly rate", "CVRATE", "Conveyance (full month)", "Conveyance for a full month."),
  C("Monthly rate", "LARATE", "Leave allowance (full month)", "Leave allowance for a full month."),
  C("Monthly rate", "SPRATE", "Special allowance (full month)", "Special allowance for a full month. Left blank in the file; the earned amount is in SP."),
  C("Monthly rate", "WARATE", "Washing allowance (full month)", "Washing allowance for a full month."),
  C("Monthly rate", "CFARATE", "Other allowance (full month)", "Any other fixed allowance for a full month."),
  C("Contribution wage", "BASPF", "PF wage", "Wage PF is charged on. 25001 is the processor's marker for \"above the ceiling, charge on ₹25,000\"."),
  C("Contribution wage", "BASPNS", "Pension wage", "Wage pension (EPS) is charged on. 0 = not a pension member."),
  C("Contribution wage", "BASAC21", "EDLI wage", "Wage for PF insurance (account 21)."),
  C("Contribution wage", "BASESI", "ESI wage", "Wage ESI is charged on. 0 = not under ESI."),
  C("Earned", "BAS", "Basic earned", "Basic paid this month (rate × days paid ÷ 30)."),
  C("Earned", "D_A", "DA earned", "DA paid this month."),
  C("Earned", "HRA", "HRA earned", "HRA paid this month."),
  C("Earned", "CV", "Conveyance earned", "Conveyance paid this month."),
  C("Earned", "LA", "Leave allowance earned", "Leave allowance paid this month."),
  C("Earned", "SP", "Special allowance earned", "Special allowance paid this month."),
  C("Earned", "WA", "Washing allowance earned", "Washing allowance paid this month."),
  C("Earned", "CFA", "Other allowance earned", "Other allowance paid this month."),
  C("Earned", "O_T", "Overtime", "Overtime pay."),
  C("Earned", "PI", "Incentive", "Performance incentive."),
  C("Earned", "CLW", "Leave encashment", "Cash paid for leave."),
  C("Earned", "AREAR", "Basic arrears", "Back pay of basic from earlier months."),
  C("Earned", "ARALW", "Allowance arrears", "Back pay of allowances (Pranesh's ₹23,402 / ₹6,734 is here)."),
  C("Earned", "ARWA", "Washing arrears", "Back pay of washing allowance."),
  C("Earned", "TOT_A", "Gross earned", "Total earnings this month."),
  C("Deduction", "DESI", "Employee ESI", "0.75% of ESI wage."),
  C("Deduction", "DPF", "Employee PF", "12% of PF wage."),
  C("Deduction", "ARDPF", "PF on arrears", "Employee PF on back pay."),
  C("Deduction", "VPF", "Voluntary PF", "Extra PF the employee chose to put in."),
  C("Deduction", "DAD", "Other deduction", "Other deductions."),
  C("Deduction", "ADV", "Advance recovery", "Salary advance being recovered."),
  C("Deduction", "TDS", "Income tax (TDS)", "Income tax deducted."),
  C("Deduction", "TAX", "Professional tax", "Karnataka PT, ₹200 when gross is ₹25,000 or more."),
  C("Deduction", "TOT_D", "Total deductions", "All deductions."),
  C("Deduction", "NET", "Net pay", "Amount paid to the bank."),
  C("Employer", "EPF", "Employer PF (account 1)", "Employer share that goes to the PF account: 3.67%, or all 12% when not a pension member."),
  C("Employer", "EFPF", "Employer pension (account 10)", "Employer share that goes to pension: 8.33% of the pension wage."),
  C("Employer", "AREPF", "Employer PF on arrears", "Employer PF share on back pay."),
  C("Employer", "AREFPF", "Employer pension on arrears", "Employer pension share on back pay."),
];

const SEAL = new Set(["ACNO", "UAN", "IN"]);
const DATES = new Set(["DOB", "DOJESI", "DOJEPF", "DOJEPS", "JDATE", "TDATE", "J_DATE", "L_DATE"]);

export async function registerCol() {
  return (await payrollDb()).collection<RegisterRowDoc>("register_rows");
}

export function monthOf(raw: unknown): string {
  const m = /^(\d{1,2})(\d{4})$/.exec(String(raw ?? "").trim());
  return m ? `${m[2]}-${m[1].padStart(2, "0")}` : "";
}

export async function saveRegisterRow(actor: string, employeeId: ObjectId, row: Record<string, unknown>, source: string): Promise<string> {
  const month = monthOf(row.MONTH);
  if (!month) return "";
  const columns: Record<string, string> = {};
  const sealed: Record<string, { enc: string; last4: string }> = {};
  for (const [k, v] of Object.entries(row)) {
    const s = String(v ?? "").trim();
    if (!s) continue;
    if (SEAL.has(k)) sealed[k] = seal(s);
    else columns[k] = DATES.has(k) ? toYmd(typeof v === "number" ? v : s, true) || s : s;
  }
  await (await registerCol()).updateOne(
    { employeeId, month },
    { $set: { source, columns, sealed, importedBy: actor, importedAt: new Date() }, $setOnInsert: { employeeId, month } },
    { upsert: true },
  );
  return month;
}

export function serializeRegister(rows: RegisterRowDoc[]) {
  return rows.sort((a, b) => b.month.localeCompare(a.month)).map((r) => ({
    month: r.month,
    source: r.source,
    values: Object.fromEntries([
      ...Object.entries(r.columns),
      ...Object.entries(r.sealed || {}).map(([k, v]) => [k, mask(v)]),
    ]) as Record<string, string>,
  }));
}
