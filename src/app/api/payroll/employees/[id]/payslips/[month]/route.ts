import { NextResponse, type NextRequest } from "next/server";
import { ObjectId } from "mongodb";
import { audit } from "@/lib/payroll/db";
import { unseal } from "@/lib/payroll/crypto";
import { payslipsCol } from "@/lib/payroll/payslips";
import { bad, requirePayroll } from "@/lib/payroll/session";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; month: string }> }) {
  const s = await requirePayroll(req);
  if (s instanceof NextResponse) return s;
  const { id, month } = await ctx.params;
  if (!ObjectId.isValid(id) || !/^\d{4}-\d{2}$/.test(month)) return bad("Payslip not found", 404);
  const p = await (await payslipsCol()).findOne({ employeeId: new ObjectId(id), month });
  if (!p?.pdf) return bad("No PDF stored for this payslip", 404);
  const bytes = Buffer.from(unseal(p.pdf), "base64");
  await audit({ actor: s.email, entity: "payslip", entityId: id, action: "download", changes: [{ field: `Payslip ${month}`, from: "", to: "PDF downloaded" }] });
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="payslip-${(p.zohoCode || "employee").replace(/[^A-Za-z0-9-]/g, "")}-${month}.pdf"`, "Cache-Control": "no-store" },
  });
}
