import { MongoClient, type Collection, type Db, type ObjectId } from "mongodb";
import { connectDB } from "@/lib/mongodb";

export const PAYROLL_DB = (process.env.PAYROLL_DB || "payroll").trim();

export type Sealed = { enc: string; last4: string };

export type EmployeeDoc = {
  _id?: ObjectId;
  code: string;
  name: string;
  fatherName: string;
  email: string;
  phone: string;
  designation: string;
  department: string;
  gender: string;
  dateOfJoining: string;
  dateOfBirth: string;
  workState: string;
  status: "active" | "exited";
  exitDate: string;
  pfNumber?: string;
  pfAccount?: string;
  zohoCode?: string;
  pfJoinDate?: string;
  epsMember?: string;
  esiJoinDate?: string;
  aadhaar?: Sealed | null;
  pan: Sealed | null;
  uan: Sealed | null;
  esiNumber: Sealed | null;
  bankAccount: Sealed | null;
  bankHolder: string;
  bankName: string;
  ifsc: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
};

export type SalaryVersionDoc = {
  _id?: ObjectId;
  employeeId: ObjectId;
  effectiveFrom: string;
  monthlyCTC: number;
  components?: { basic: number; da: number; hra: number; conveyance: number; special: number };
  variableMonthly?: number;
  note: string;
  createdBy: string;
  createdAt: Date;
};

export type RegisterRowDoc = {
  _id?: ObjectId;
  employeeId: ObjectId;
  month: string;
  source: string;
  columns: Record<string, string>;
  sealed: Record<string, Sealed>;
  importedBy: string;
  importedAt: Date;
};

export type PayslipLine = { label: string; amount: number | null; ytd: number | null };

export type PayslipDoc = {
  _id?: ObjectId;
  employeeId: ObjectId;
  month: string;
  source: string;
  file: string;
  zohoCode: string;
  name: string;
  designation: string;
  payDate: string;
  paidDays: number | null;
  lopDays: number | null;
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  gross: number | null;
  totalDeductions: number | null;
  net: number | null;
  pdf: Sealed | null;
  importedBy: string;
  importedAt: Date;
};

export type AuditDoc = {
  _id?: ObjectId;
  at: Date;
  actor: string;
  entity: "employee" | "salary" | "session" | "import" | "payslip";
  entityId: string;
  action: string;
  changes: Array<{ field: string; from: string; to: string }>;
};

export type CodeDoc = { _id?: ObjectId; email: string; hash: string; attempts: number; expiresAt: Date; createdAt: Date };

const holder = globalThis as unknown as { __payrollClient?: Promise<MongoClient> | null; __payrollIndexes?: Promise<void> | null };

export async function payrollDb(): Promise<Db> {
  const uri = (process.env.PAYROLL_MONGO_URI || process.env.HARVEST_MONGO_URI || "").trim();
  let db: Db;
  if (!uri) db = (await connectDB()).connection.getClient().db(PAYROLL_DB);
  else {
    if (!holder.__payrollClient) {
      holder.__payrollClient = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 }).connect().catch((e) => { holder.__payrollClient = null; throw e; });
    }
    db = (await holder.__payrollClient).db(PAYROLL_DB);
  }
  if (!holder.__payrollIndexes) {
    holder.__payrollIndexes = Promise.all([
      db.collection("employees").createIndex({ code: 1 }, { unique: true }),
      db.collection("salary_versions").createIndex({ employeeId: 1, effectiveFrom: 1 }, { unique: true }),
      db.collection("payslips").createIndex({ employeeId: 1, month: 1 }, { unique: true }),
      db.collection("register_rows").createIndex({ employeeId: 1, month: 1 }, { unique: true }),
      db.collection("audit").createIndex({ entityId: 1, at: -1 }),
      db.collection("codes").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]).then(() => undefined).catch(() => { holder.__payrollIndexes = null; });
  }
  return db;
}

export const employeesCol = async (): Promise<Collection<EmployeeDoc>> => (await payrollDb()).collection<EmployeeDoc>("employees");
export const salaryCol = async (): Promise<Collection<SalaryVersionDoc>> => (await payrollDb()).collection<SalaryVersionDoc>("salary_versions");
export const auditCol = async (): Promise<Collection<AuditDoc>> => (await payrollDb()).collection<AuditDoc>("audit");
export const codesCol = async (): Promise<Collection<CodeDoc>> => (await payrollDb()).collection<CodeDoc>("codes");

export async function audit(entry: Omit<AuditDoc, "_id" | "at">): Promise<void> {
  await (await auditCol()).insertOne({ ...entry, at: new Date() });
}
