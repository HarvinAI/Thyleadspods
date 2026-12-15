import { NextResponse, type NextRequest } from "next/server";
import { ObjectId } from "mongodb";
import { audit, employeesCol, salaryCol } from "@/lib/payroll/db";
import { addSalary } from "@/lib/payroll/employees";
import { cleanComponents, suggestSplit, type Components } from "@/lib/payroll/structure";
import { bad, requirePayroll } from "@/lib/payroll/session";

const oid = (id: string) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const id = oid((await ctx.params).id);
  if (!id || !(await (await employeesCol()).findOne({ _id: id }))) return bad("Employee not found", 404);
  const body = (await req.json().catch(() => ({}))) as { effectiveFrom?: string; monthlyCTC?: number; components?: Partial<Components>; variableMonthly?: number; note?: string };
  const from = String(body.effectiveFrom || "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) return bad("Pick the month the salary starts.");
  const comps = body.components ? cleanComponents(body.components) : suggestSplit(Math.round(Number(body.monthlyCTC) || 0));
  const gross = Object.values(comps).reduce((a, b) => a + b, 0);
  if (Object.values(comps).some((v) => v < 0)) return bad("Amounts can't be negative.");
  if (gross < 1000 || gross > 10_000_000) return bad("Enter the monthly salary components in rupees.");
  const variable = Math.max(0, Math.round(Number(body.variableMonthly) || 0));
  await addSalary(s.email, id, from, comps, variable, String(body.note || "").slice(0, 300));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const id = oid((await ctx.params).id);
  const vid = oid(req.nextUrl.searchParams.get("version") || "");
  if (!id || !vid) return bad("Salary version not found", 404);
  const col = await salaryCol();
  const v = await col.findOne({ _id: vid, employeeId: id });
  if (!v) return bad("Salary version not found", 404);
  await col.deleteOne({ _id: vid });
  await audit({ actor: s.email, entity: "salary", entityId: String(id), action: "delete", changes: [{ field: `Monthly CTC from ${v.effectiveFrom}`, from: String(v.monthlyCTC), to: "" }] });
  return NextResponse.json({ ok: true });
}
