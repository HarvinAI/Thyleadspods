import { NextRequest, NextResponse } from "next/server";
import { invoicesCol, type InvoiceDoc } from "@/lib/subtrack/db";
import { invoiceJSON } from "@/lib/subtrack/serialize";
import { monthOf } from "@/lib/subtrack/invoice-files";
import { bad, oid, subtrackGuard } from "@/lib/subtrack/access";

export const dynamic = "force-dynamic";
const MAX_BYTES = 4 * 1024 * 1024;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const docs = await (await invoicesCol()).find({ subscriptionId: _id }, { projection: { data: 0 } }).sort({ uploadedAt: -1 }).toArray();
  return NextResponse.json({ invoices: docs.map((d) => invoiceJSON(d as InvoiceDoc)) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Upload a file.");
  const denied = await subtrackGuard(form.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return bad("Upload a file.");
  if (file.size > MAX_BYTES) return bad("That file is larger than 4 MB.", 413);
  const doc: InvoiceDoc = {
    subscriptionId: _id, filename: file.name || "invoice", contentType: file.type || "application/octet-stream", size: file.size,
    data: Buffer.from(await file.arrayBuffer()).toString("base64"), uploadedAt: new Date(), month: monthOf(new Date()),
  };
  const res = await (await invoicesCol()).insertOne(doc);
  return NextResponse.json(invoiceJSON({ ...doc, _id: res.insertedId }), { status: 201 });
}
