import { NextRequest, NextResponse } from "next/server";
import { invoicesCol } from "@/lib/subtrack/db";
import { isMonth, viewType } from "@/lib/subtrack/invoice-files";
import { bad, oid, subtrackGuard } from "@/lib/subtrack/access";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).invoiceId);
  if (!_id) return bad("Invalid id");
  const doc = await (await invoicesCol()).findOne({ _id });
  if (!doc) return bad("Not found", 404);
  const bytes = Buffer.from(doc.data, "base64");
  const type = req.nextUrl.searchParams.get("view") === "1" ? viewType(doc.filename, doc.contentType || "") : null;
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": type || doc.contentType || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${type ? "inline" : "attachment"}; filename="${doc.filename.replace(/["\\\r\n]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      "Content-Length": String(bytes.length),
    },
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const body = await req.json().catch(() => ({})) as { actor?: string; month?: string };
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  const _id = oid((await params).invoiceId);
  if (!_id) return bad("Invalid id");
  if (!isMonth(body.month)) return bad("Choose a month.");
  const res = await (await invoicesCol()).updateOne({ _id }, { $set: { month: body.month } });
  if (!res.matchedCount) return bad("Not found", 404);
  return NextResponse.json({ ok: true, month: body.month });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).invoiceId);
  if (!_id) return bad("Invalid id");
  const res = await (await invoicesCol()).deleteOne({ _id });
  if (!res.deletedCount) return bad("Not found", 404);
  return NextResponse.json({ ok: true });
}
