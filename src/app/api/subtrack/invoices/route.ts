import { NextRequest, NextResponse } from "next/server";
import { invoicesCol, subscriptionsCol, type InvoiceDoc } from "@/lib/subtrack/db";
import { invoiceJSON } from "@/lib/subtrack/serialize";
import { isMonth, monthOf } from "@/lib/subtrack/invoice-files";
import { bad, subtrackGuard } from "@/lib/subtrack/access";

export const dynamic = "force-dynamic";
const MAX_BYTES = 4 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const docs = await (await invoicesCol()).find({}, { projection: { data: 0 } }).sort({ uploadedAt: -1 }).toArray();
  const ids = Array.from(new Set(docs.map((d) => d.subscriptionId).filter(Boolean).map(String)));
  const subs = ids.length ? await (await subscriptionsCol()).find({ _id: { $in: docs.map((d) => d.subscriptionId!).filter(Boolean) } }).project<{ _id: unknown; name: string }>({ name: 1 }).toArray() : [];
  const names = new Map(subs.map((s) => [String(s._id), s.name]));
  return NextResponse.json({ invoices: docs.map((d) => invoiceJSON(d as InvoiceDoc, d.subscriptionId ? names.get(String(d.subscriptionId)) ?? null : null)) });
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Upload at least one file.");
  const denied = await subtrackGuard(form.get("actor"));
  if (denied) return denied;
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) return bad("Upload at least one file.");
  const chosen = form.get("month");
  const month = isMonth(chosen) ? chosen : monthOf(new Date());
  const docs: InvoiceDoc[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    if (file.size === 0 || file.size > MAX_BYTES) { skipped.push(file.name || "file"); continue; }
    docs.push({ subscriptionId: null, filename: file.name || "invoice", contentType: file.type || "application/octet-stream", size: file.size, data: Buffer.from(await file.arrayBuffer()).toString("base64"), uploadedAt: new Date(), month });
  }
  if (docs.length) await (await invoicesCol()).insertMany(docs);
  return NextResponse.json({ created: docs.length, skipped }, { status: docs.length ? 201 : 400 });
}
