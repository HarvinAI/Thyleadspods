import type { EmployeeInput, PlainField, SealedField } from "@/lib/payroll/employees";
import type { Components } from "@/lib/payroll/structure";

type RateKey = "rate:basic" | "rate:da" | "rate:hra" | "rate:conveyance" | "rate:special";
type Target = PlainField | SealedField | RateKey | "firstName" | "lastName" | "annualCTC" | "monthlyCTC" | "salaryFrom" | "payMonth" | "leftFlag";

const ALIASES: Array<[Target, string[]]> = [
  ["code", ["employee id", "employee code", "emp id", "emp code", "employee number", "employee no"]],
  ["name", ["employee name", "name", "full name", "legal name", "display name"]],
  ["firstName", ["first name"]],
  ["lastName", ["last name", "surname"]],
  ["email", ["work email", "email", "email id", "email address", "official email"]],
  ["phone", ["mobile", "mobile number", "phone", "phone number", "contact number", "work phone"]],
  ["designation", ["designation", "title", "job title", "role"]],
  ["department", ["department", "team"]],
  ["gender", ["gender"]],
  ["dateOfJoining", ["date of joining", "doj", "joining date", "date joined"]],
  ["dateOfBirth", ["date of birth", "dob", "birth date"]],
  ["workState", ["work state", "state", "work location state"]],
  ["status", ["employee status", "status"]],
  ["exitDate", ["date of exit", "exit date", "last working day", "relieving date"]],
  ["pan", ["pan", "pan number", "pan no"]],
  ["uan", ["uan", "uan number", "pf uan"]],
  ["esiNumber", ["esi number", "esi no", "esic number", "ip number"]],
  ["bankAccount", ["account number", "bank account number", "bank account no", "bank account", "a/c number", "account no"]],
  ["bankHolder", ["account holder name", "beneficiary name", "account holder", "name as per bank"]],
  ["bankName", ["bank name", "bank"]],
  ["ifsc", ["ifsc", "ifsc code", "bank ifsc"]],
  ["annualCTC", ["annual ctc", "ctc", "ctc annual", "ctc (annual)", "yearly ctc", "ctc per annum"]],
  ["monthlyCTC", ["monthly ctc", "ctc monthly", "ctc (monthly)", "monthly salary", "ctc per month"]],
  ["salaryFrom", ["salary effective from", "ctc effective from", "effective from", "revision date"]],
];

const REGISTER: Record<string, Target> = {
  CODE: "code", NAME: "name", FNAME: "fatherName", SEX: "gender", UAN: "uan", DOB: "dateOfBirth", JDATE: "dateOfJoining", TDATE: "exitDate",
  ACNO: "bankAccount", BANK: "ifsc", NW: "designation", IN: "esiNumber", BRRATE: "rate:basic", DARATE: "rate:da", HRRATE: "rate:hra",
  CVRATE: "rate:conveyance", SPRATE: "rate:special", MONTH: "payMonth", L_S_A: "leftFlag",
  PFN: "pfNumber", DOJEPF: "pfJoinDate", DOJESI: "esiJoinDate",
};

export const isRegister = (headers: string[]) => headers.includes("BRRATE") && headers.includes("ACNO");

const norm = (h: string) => h.toLowerCase().replace(/[_\s]+/g, " ").replace(/\s*\.\s*/g, "").trim();

export function mapHeaders(headers: string[]): Record<string, Target> {
  const out: Record<string, Target> = {};
  if (isRegister(headers)) {
    for (const h of headers) if (REGISTER[h]) out[h] = REGISTER[h];
    return out;
  }
  const used = new Set<Target>();
  for (const [target, names] of ALIASES) {
    const h = headers.find((x) => !out[x] && names.includes(norm(x)));
    if (h && !used.has(target)) { out[h] = target; used.add(target); }
  }
  return out;
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

export function toYmd(v: unknown, us = false): string {
  if (v == null || v === "") return "";
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400_000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = us ? /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s) : null;
  if (m) {
    const yy = Number(m[3]);
    return `${yy > 40 ? 1900 + yy : 2000 + yy}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s,-]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return s;
}

const num = (v: unknown) => Number(String(v ?? "").replace(/[₹,\s]/g, "")) || 0;

export type ImportRow = { input: EmployeeInput; monthlyCTC: number; salaryFrom: string; components: Components | null };

const IFSC_BANKS: Record<string, string> = {
  IDFB: "IDFC First Bank", HDFC: "HDFC Bank", SBIN: "State Bank of India", ICIC: "ICICI Bank", UTIB: "Axis Bank", KKBK: "Kotak Mahindra Bank",
  PUNB: "Punjab National Bank", CNRB: "Canara Bank", SCBL: "Standard Chartered", BARB: "Bank of Baroda", UBIN: "Union Bank of India", YESB: "Yes Bank", INDB: "IndusInd Bank",
};
export const bankFromIfsc = (ifsc: string) => IFSC_BANKS[String(ifsc || "").slice(0, 4).toUpperCase()] || "";

export function rowToInput(row: Record<string, unknown>, map: Record<string, Target>): ImportRow {
  const input: EmployeeInput = {};
  const register = Object.values(map).includes("rate:basic");
  const comps: Components = { basic: 0, da: 0, hra: 0, conveyance: 0, special: 0 };
  let first = "", last = "", annual = 0, monthly = 0, salaryFrom = "", left = false;
  for (const [h, t] of Object.entries(map)) {
    const raw = row[h];
    if (raw == null || String(raw).trim() === "") continue;
    if (t === "firstName") first = String(raw).trim();
    else if (t === "lastName") last = String(raw).trim();
    else if (t === "annualCTC") annual = num(raw);
    else if (t === "monthlyCTC") monthly = num(raw);
    else if (t === "salaryFrom") salaryFrom = toYmd(raw).slice(0, 7);
    else if (t === "payMonth") { const m = /^(\d{1,2})(\d{4})$/.exec(String(raw).trim()); if (m) salaryFrom = `${m[2]}-${m[1].padStart(2, "0")}`; }
    else if (t === "leftFlag") left = /left/i.test(String(raw));
    else if (t.startsWith("rate:")) comps[t.slice(5) as keyof Components] = Math.round(num(raw));
    else if (t === "dateOfJoining" || t === "dateOfBirth" || t === "exitDate" || t === "pfJoinDate" || t === "esiJoinDate") input[t] = toYmd(raw, register);
    else if (t === "gender") input.gender = /^m/i.test(String(raw)) ? "Male" : /^f/i.test(String(raw)) ? "Female" : String(raw).trim();
    else if (register && t === "name") input.name = String(raw).trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    else if (register && t === "fatherName") input.fatherName = String(raw).trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    else input[t as PlainField | SealedField] = String(raw).trim();
  }
  if (!input.name && (first || last)) input.name = `${first} ${last}`.trim();
  if (register) {
    if (input.ifsc && !input.bankName) input.bankName = bankFromIfsc(input.ifsc);
    if (input.exitDate || left) input.status = "exited";
    const flags = String(row.E_P_F || "");
    if (flags.length >= 3) input.epsMember = flags[2] === "Y" ? "yes" : "no";
    const factor = num(row.BRRATE) > 0 && num(row.BAS) > 0 ? num(row.BAS) / num(row.BRRATE) : 1;
    for (const [k, earned] of [["special", "SP"], ["conveyance", "CV"], ["hra", "HRA"], ["da", "D_A"]] as const) {
      const paid = num(row[earned]);
      if (!comps[k] && paid > 0) {
        let full = Math.floor(paid / factor);
        while (Math.round(full * factor) < paid) full++;
        comps[k] = full;
      }
    }
    const gross = Object.values(comps).reduce((a, b) => a + b, 0);
    return { input, monthlyCTC: 0, salaryFrom, components: gross > 0 ? comps : null };
  }
  const monthlyCTC = Math.round(monthly || annual / 12);
  return { input, monthlyCTC, salaryFrom: salaryFrom || (input.dateOfJoining || "").slice(0, 7), components: null };
}
