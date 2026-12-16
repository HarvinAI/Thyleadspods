import { ObjectId } from "mongodb";
import { structureOf, suggestSplit, type Components } from "@/lib/payroll/structure";
import { audit, employeesCol, salaryCol, type EmployeeDoc, type SalaryVersionDoc } from "@/lib/payroll/db";
import { mask, seal, unseal } from "@/lib/payroll/crypto";

export const SEALED_FIELDS = ["pan", "aadhaar", "uan", "esiNumber", "bankAccount"] as const;
export type SealedField = (typeof SEALED_FIELDS)[number];
export const PLAIN_FIELDS = ["code", "name", "fatherName", "email", "phone", "designation", "department", "gender", "dateOfJoining", "dateOfBirth", "workState", "status", "exitDate", "pfNumber", "pfAccount", "zohoCode", "pfJoinDate", "epsMember", "esiJoinDate", "bankHolder", "bankName", "ifsc", "notes"] as const;
export type PlainField = (typeof PLAIN_FIELDS)[number];

export type EmployeeInput = Partial<Record<PlainField | SealedField, string>>;

export const LABELS: Record<PlainField | SealedField, string> = {
  code: "Employee code", name: "Legal name", fatherName: "Father's name", email: "Work email", phone: "Phone", designation: "Designation", department: "Department",
  gender: "Gender", dateOfJoining: "Date of joining", dateOfBirth: "Date of birth", workState: "Work state", status: "Status", exitDate: "Exit date",
  bankHolder: "Account holder", bankName: "Bank", ifsc: "IFSC", notes: "Notes", pan: "PAN", aadhaar: "Aadhaar", pfNumber: "PF member number", pfAccount: "PF account number", zohoCode: "Zoho employee ID", pfJoinDate: "PF joining date", epsMember: "Pension (EPS) member", esiJoinDate: "ESI joining date", uan: "UAN", esiNumber: "ESI number", bankAccount: "Bank account",
};

const ymd = /^\d{4}-\d{2}-\d{2}$/;

export function clean(field: PlainField | SealedField, v: unknown): string {
  let s = String(v ?? "").trim();
  if (["pan", "ifsc", "code", "zohoCode"].includes(field)) s = s.toUpperCase().replace(/\s+/g, "");
  if (["uan", "aadhaar", "esiNumber", "bankAccount"].includes(field)) s = s.replace(/[\s-]/g, "");
  if (field === "email") s = s.toLowerCase();
  if (field === "epsMember") s = /^(y|yes|true|1)$/i.test(s) ? "yes" : /^(n|no|false|0)$/i.test(s) ? "no" : "";
  if (field === "status") s = s.toLowerCase() === "exited" ? "exited" : "active";
  return s;
}

export function fieldError(field: PlainField | SealedField, v: string): string | null {
  if (!v) return field === "name" ? "Legal name is required." : null;
  switch (field) {
    case "pan": return /^[A-Z]{5}\d{4}[A-Z]$/.test(v) ? null : "PAN should look like ABCDE1234F.";
    case "ifsc": return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v) ? null : "IFSC should look like IDFB0080101.";
    case "aadhaar": return /^\d{12}$/.test(v) ? null : "Aadhaar is 12 digits.";
    case "uan": return /^\d{12}$/.test(v) ? null : "UAN is 12 digits.";
    case "esiNumber": return /^\d{10}(\d{7})?$/.test(v) ? null : "ESI number is 10 or 17 digits.";
    case "bankAccount": return /^\d{9,18}$/.test(v) ? null : "Bank account is 9 to 18 digits.";
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Email doesn't look right.";
    case "dateOfJoining": case "dateOfBirth": case "exitDate": case "pfJoinDate": case "esiJoinDate": return ymd.test(v) ? null : "Use a date like 2026-04-01.";
    default: return null;
  }
}

export function validate(input: EmployeeInput): { values: EmployeeInput; errors: Record<string, string> } {
  const values: EmployeeInput = {};
  const errors: Record<string, string> = {};
  for (const f of [...PLAIN_FIELDS, ...SEALED_FIELDS]) {
    if (!(f in input)) continue;
    const v = clean(f, input[f]);
    const e = fieldError(f, v);
    if (e) errors[f] = e;
    values[f] = v;
  }
  return { values, errors };
}

export function currentMonth(): string {
  const d = new Date(Date.now() + 5.5 * 3600_000);
  return d.toISOString().slice(0, 7);
}

export function versionInForce(versions: SalaryVersionDoc[], month = currentMonth()): SalaryVersionDoc | null {
  return versions.filter((v) => v.effectiveFrom <= month).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null;
}

export function missingFor(e: EmployeeDoc, hasSalary: boolean): string[] {
  const m: string[] = [];
  if (!e.pan) m.push("PAN");
  if (!e.bankAccount || !e.ifsc) m.push("Bank");
  if (!e.uan) m.push("UAN");
  if (!e.dateOfJoining) m.push("Joining date");
  if (!hasSalary) m.push("Salary");
  return m;
}

export function serialize(e: EmployeeDoc, versions: SalaryVersionDoc[]) {
  const now = versionInForce(versions);
  const ctc = now?.monthlyCTC || 0;
  const structure = now ? structureOf(now.components || suggestSplit(ctc), now.variableMonthly || 0) : null;
  const missing = missingFor(e, !!now);
  if (structure && structure.employeeEsi > 0 && !e.esiNumber) missing.push("ESI number");
  return {
    id: String(e._id),
    code: e.code, name: e.name, fatherName: e.fatherName || "", email: e.email, phone: e.phone, designation: e.designation, department: e.department, gender: e.gender,
    dateOfJoining: e.dateOfJoining, dateOfBirth: e.dateOfBirth, workState: e.workState, status: e.status, exitDate: e.exitDate,
    bankHolder: e.bankHolder, bankName: e.bankName, ifsc: e.ifsc, notes: e.notes,
    pfNumber: e.pfNumber || "", pfAccount: e.pfAccount || "", zohoCode: e.zohoCode || "", pfJoinDate: e.pfJoinDate || "", epsMember: e.epsMember || "", esiJoinDate: e.esiJoinDate || "",
    pan: mask(e.pan), aadhaar: mask(e.aadhaar || null), uan: mask(e.uan), esiNumber: mask(e.esiNumber), bankAccount: mask(e.bankAccount),
    monthlyCTC: ctc,
    salaryFrom: now?.effectiveFrom || "",
    structure,
    componentsEstimated: !!now && !now.components,
    missing,
    salaryVersions: versions.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom)).map((v) => ({ id: String(v._id), effectiveFrom: v.effectiveFrom, monthlyCTC: v.monthlyCTC, variableMonthly: v.variableMonthly || 0, components: v.components || null, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt.toISOString() })),
  };
}

export async function nextCode(): Promise<string> {
  const col = await employeesCol();
  const all = await col.find({}, { projection: { code: 1 } }).toArray();
  const n = all.map((d) => Number(/^TL(\d+)$/.exec(d.code || "")?.[1] || 0)).reduce((a, b) => Math.max(a, b), 0);
  return `TL${String(n + 1).padStart(3, "0")}`;
}

export async function findDuplicate(values: EmployeeInput, exceptId?: ObjectId): Promise<string | null> {
  const col = await employeesCol();
  const others = await col.find(exceptId ? { _id: { $ne: exceptId } } : {}).toArray();
  for (const o of others) {
    if (values.code && o.code === values.code) return `Employee code ${values.code} is already used by ${o.name}.`;
    if (values.email && o.email && o.email === values.email) return `${values.email} is already used by ${o.name}.`;
    if (values.pan && o.pan && unseal(o.pan) === values.pan) return `This PAN is already on ${o.name}.`;
  }
  return null;
}

export async function saveEmployee(actor: string, values: EmployeeInput, id?: ObjectId): Promise<{ id: ObjectId; changed: number }> {
  const col = await employeesCol();
  const before = id ? await col.findOne({ _id: id }) : null;
  if (id && !before) throw new Error("Employee not found");
  const set: Partial<EmployeeDoc> = {};
  const changes: Array<{ field: string; from: string; to: string }> = [];
  for (const f of PLAIN_FIELDS) {
    if (!(f in values)) continue;
    const to = values[f] || "";
    const from = String(before?.[f] ?? "");
    if (to === from) continue;
    (set as Record<string, unknown>)[f] = to;
    changes.push({ field: f, from, to });
  }
  for (const f of SEALED_FIELDS) {
    if (!(f in values)) continue;
    const to = values[f] || "";
    const prev = before?.[f] || null;
    if ((prev ? unseal(prev) : "") === to) continue;
    (set as Record<string, unknown>)[f] = to ? seal(to) : null;
    changes.push({ field: f, from: mask(prev), to: to ? `•••• ${to.slice(-4)}` : "" });
  }
  if (!id) {
    const doc = { createdAt: new Date(), updatedAt: new Date() } as EmployeeDoc;
    const d = doc as unknown as Record<string, unknown>;
    for (const f of PLAIN_FIELDS) d[f] = values[f] || "";
    for (const f of SEALED_FIELDS) d[f] = values[f] ? seal(values[f] as string) : null;
    doc.code = values.code || (await nextCode());
    doc.workState = values.workState || "Karnataka";
    doc.status = values.status === "exited" ? "exited" : "active";
    const r = await col.insertOne(doc);
    await audit({ actor, entity: "employee", entityId: String(r.insertedId), action: "create", changes: changes.map((c) => ({ ...c, field: LABELS[c.field as PlainField] || c.field })) });
    return { id: r.insertedId, changed: changes.length };
  }
  if (!changes.length) return { id, changed: 0 };
  await col.updateOne({ _id: id }, { $set: { ...set, updatedAt: new Date() } });
  await audit({ actor, entity: "employee", entityId: String(id), action: "update", changes: changes.map((c) => ({ ...c, field: LABELS[c.field as PlainField] || c.field })) });
  return { id, changed: changes.length };
}

export async function addSalary(actor: string, employeeId: ObjectId, effectiveFrom: string, components: Components, variableMonthly: number, note: string): Promise<number> {
  const st = structureOf(components, variableMonthly);
  const col = await salaryCol();
  const prev = await col.findOne({ employeeId, effectiveFrom });
  await col.updateOne(
    { employeeId, effectiveFrom },
    { $set: { monthlyCTC: st.monthlyCTC, components: st.components, variableMonthly: st.variableMonthly, note, createdBy: actor, createdAt: new Date() }, $setOnInsert: { employeeId, effectiveFrom } },
    { upsert: true },
  );
  const parts = `Basic ${st.components.basic}, DA ${st.components.da}, HRA ${st.components.hra}, Conveyance ${st.components.conveyance}, Special ${st.components.special}${st.variableMonthly ? `, PLI ${st.variableMonthly}/month` : ""}`;
  await audit({ actor, entity: "salary", entityId: String(employeeId), action: prev ? "replace" : "add", changes: [{ field: `Salary from ${effectiveFrom}`, from: prev ? `CTC ${prev.monthlyCTC}` : "", to: `CTC ${st.monthlyCTC} (${parts})` }] });
  return st.monthlyCTC;
}
