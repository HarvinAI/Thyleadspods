import { NextRequest, NextResponse } from "next/server";
import { invoicesCol } from "@/lib/subtrack/db";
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
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": doc.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${doc.filename.replace(/["\\\r\n]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      "Content-Length": String(bytes.length),
    },
  });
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
