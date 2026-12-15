import { NextResponse, type NextRequest } from "next/server";
import { employeesCol, salaryCol } from "@/lib/payroll/db";
import { addSalary, findDuplicate, saveEmployee, serialize, validate, type EmployeeInput } from "@/lib/payroll/employees";
import { bad, requirePayroll } from "@/lib/payroll/session";
import { suggestSplit } from "@/lib/payroll/structure";

export async function GET(req: NextRequest) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const [emps, versions] = await Promise.all([(await employeesCol()).find({}).sort({ code: 1 }).toArray(), (await salaryCol()).find({}).toArray()]);
  const byEmp = new Map<string, typeof versions>();
  for (const v of versions) {
    const k = String(v.employeeId);
    byEmp.set(k, [...(byEmp.get(k) || []), v]);
  }
  return NextResponse.json({ employees: emps.map((e) => serialize(e, byEmp.get(String(e._id)) || [])) });
}

export async function POST(req: NextRequest) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const body = (await req.json().catch(() => ({}))) as { employee?: EmployeeInput; salary?: { effectiveFrom?: string; monthlyCTC?: number; note?: string } };
  const { values, errors } = validate({ ...(body.employee || {}), name: body.employee?.name || "" });
  if (Object.keys(errors).length) return bad(Object.values(errors)[0], 400, { errors });
  const dup = await findDuplicate(values);
  if (dup) return bad(dup, 409);
  const { id } = await saveEmployee(s.email, values);
  const ctc = Math.round(Number(body.salary?.monthlyCTC) || 0);
  const from = String(body.salary?.effectiveFrom || "");
  if (ctc > 0 && /^\d{4}-\d{2}$/.test(from)) await addSalary(s.email, id, from, suggestSplit(ctc), 0, String(body.salary?.note || "Starting salary"));
  return NextResponse.json({ id: String(id) });
}
