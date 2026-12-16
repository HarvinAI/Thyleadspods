import { NextResponse, type NextRequest } from "next/server";
import { bad, requirePayroll } from "@/lib/payroll/session";
import { importPayslips, type IncomingPayslip } from "@/lib/payroll/payslips";

export async function POST(req: NextRequest) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const body = (await req.json().catch(() => null)) as { kind?: string; source?: string; payslips?: IncomingPayslip[]; apply?: boolean } | null;
  if (!body || body.kind !== "payslips" || !Array.isArray(body.payslips) || !body.payslips.length) return bad("This isn't a payslip file. Use the converted payslips .json file.");
  const results = await importPayslips(s.email, body.payslips, !!body.apply, String(body.source || "Payslip import").slice(0, 80));
  return NextResponse.json({ results });
}
