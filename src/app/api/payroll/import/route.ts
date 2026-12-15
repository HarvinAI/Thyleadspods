import { NextResponse, type NextRequest } from "next/server";
import type { ObjectId } from "mongodb";
import { audit, employeesCol, salaryCol } from "@/lib/payroll/db";
import { unseal } from "@/lib/payroll/crypto";
import { addSalary, saveEmployee, validate } from "@/lib/payroll/employees";
import { isRegister, mapHeaders, rowToInput } from "@/lib/payroll/import";
import { saveRegisterRow } from "@/lib/payroll/register";
import { structureOf, suggestSplit } from "@/lib/payroll/structure";
import { bad, requirePayroll } from "@/lib/payroll/session";

type Result = { row: number; name: string; action: "create" | "update" | "unchanged" | "skip"; issues: string[]; salary: string };

export async function POST(req: NextRequest) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const body = (await req.json().catch(() => ({}))) as { headers?: string[]; rows?: Array<Record<string, unknown>>; apply?: boolean };
  const headers = (body.headers || []).map(String);
  const rows = (body.rows || []).slice(0, 500);
  if (!headers.length || !rows.length) return bad("The file has no rows.");
  const map = mapHeaders(headers);
  if (!Object.values(map).some((t) => t === "name" || t === "firstName")) return bad("Couldn't find a name column. Use a header like \"Employee Name\".");

  const emps = await (await employeesCol()).find({}).toArray();
  const byCode = new Map(emps.map((e) => [e.code, e]));
  const byEmail = new Map(emps.filter((e) => e.email).map((e) => [e.email, e]));
  const byPan = new Map(emps.filter((e) => e.pan).map((e) => [unseal(e.pan), e]));
  const versions = await (await salaryCol()).find({}).toArray();

  const results: Result[] = [];
  let created = 0, updated = 0;
  for (let i = 0; i < rows.length; i++) {
    const parsed = rowToInput(rows[i], map);
    const { input, salaryFrom } = parsed;
    const components = parsed.components || (parsed.monthlyCTC > 0 ? suggestSplit(parsed.monthlyCTC) : null);
    const monthlyCTC = components ? structureOf(components).monthlyCTC : 0;
    const { values, errors } = validate(input);
    const issues = Object.entries(errors).filter(([f]) => f !== "name").map(([, e]) => e);
    for (const f of Object.keys(errors)) delete values[f as keyof typeof values];
    const name = values.name || "";
    if (!name) { results.push({ row: i + 2, name: "", action: "skip", issues: ["No name"], salary: "" }); continue; }
    const match = (values.code && byCode.get(values.code)) || (values.email && byEmail.get(values.email)) || (values.pan && byPan.get(values.pan)) || null;
    const salary = monthlyCTC > 0 && /^\d{4}-\d{2}$/.test(salaryFrom) ? `₹${monthlyCTC.toLocaleString("en-IN")}/month CTC from ${salaryFrom}${parsed.components ? "" : " (split estimated)"}` : monthlyCTC > 0 ? "CTC found, but no joining or effective month" : "";
    const hasSameSalary = !!match && versions.some((v) => String(v.employeeId) === String(match._id) && v.effectiveFrom === salaryFrom && v.monthlyCTC === monthlyCTC);
    if (match && values.code && match.code !== values.code) delete values.code;
    let action: Result["action"] = match ? "update" : "create";
    if (body.apply) {
      let id: ObjectId;
      if (match) {
        const r = await saveEmployee(s.email, values, match._id as ObjectId);
        id = r.id;
        if (!r.changed && (hasSameSalary || !salary.startsWith("₹"))) action = "unchanged";
      } else {
        id = (await saveEmployee(s.email, values)).id;
      }
      if (salary.startsWith("₹") && !hasSameSalary && components) await addSalary(s.email, id, salaryFrom, components, 0, "Imported");
      if (isRegister(headers) && (await saveRegisterRow(s.email, id, rows[i], "Payroll register upload")) && action === "unchanged") action = "update";
      if (action === "create") created++;
      if (action === "update") updated++;
    }
    results.push({ row: i + 2, name, action, issues, salary });
  }
  if (body.apply) await audit({ actor: s.email, entity: "import", entityId: "employees", action: "import", changes: [{ field: "Rows", from: "", to: `${rows.length} rows, ${created} added, ${updated} updated` }] });
  return NextResponse.json({ columns: map, results, created, updated });
}
