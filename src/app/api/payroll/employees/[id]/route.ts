import { NextResponse, type NextRequest } from "next/server";
import { ObjectId } from "mongodb";
import { auditCol, employeesCol, salaryCol } from "@/lib/payroll/db";
import { findDuplicate, saveEmployee, serialize, validate, type EmployeeInput } from "@/lib/payroll/employees";
import { bad, requirePayroll } from "@/lib/payroll/session";
import { REGISTER_COLUMNS, registerCol, serializeRegister } from "@/lib/payroll/register";
import { payslipsCol, serializePayslips } from "@/lib/payroll/payslips";

const oid = (id: string) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const id = oid((await ctx.params).id);
  const e = id ? await (await employeesCol()).findOne({ _id: id }) : null;
  if (!e || !id) return bad("Employee not found", 404);
  const [versions, log, reg, slips] = await Promise.all([
    (await salaryCol()).find({ employeeId: id }).toArray(),
    (await auditCol()).find({ entityId: String(id) }).sort({ at: -1 }).limit(100).toArray(),
    (await registerCol()).find({ employeeId: id }).toArray(),
    (await payslipsCol()).find({ employeeId: id }, { projection: { "pdf.enc": 0 } }).toArray(),
  ]);
  return NextResponse.json({
    employee: serialize(e, versions),
    register: serializeRegister(reg),
    registerColumns: REGISTER_COLUMNS,
    payslips: serializePayslips(slips.map((x) => ({ ...x, pdf: x.pdf ?? null }))),
    history: log.map((a) => ({ at: a.at.toISOString(), actor: a.actor, action: a.action, entity: a.entity, changes: a.changes })),
  });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const id = oid((await ctx.params).id);
  if (!id || !(await (await employeesCol()).findOne({ _id: id }))) return bad("Employee not found", 404);
  const body = (await req.json().catch(() => ({}))) as { employee?: EmployeeInput };
  const { values, errors } = validate(body.employee || {});
  if ("name" in values && !values.name) errors.name = "Legal name is required.";
  if ("code" in values && !values.code) errors.code = "Employee code is required.";
  if (Object.keys(errors).length) return bad(Object.values(errors)[0], 400, { errors });
  const dup = await findDuplicate(values, id);
  if (dup) return bad(dup, 409);
  const r = await saveEmployee(s.email, values, id);
  return NextResponse.json({ changed: r.changed });
}
