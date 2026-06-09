import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxAttachment from "@/lib/models/inbox-attachment";

export const dynamic = "force-dynamic";

// Public (no auth) so Smartlead's servers can fetch the file via file_url. The id
// is an unguessable random token and the record auto-expires after 7 days.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connectDB();
  const a = await InboxAttachment.findOne({ id }).select("name type dataBase64").lean<{ name?: string; type?: string; dataBase64?: string } | null>();
  if (!a || !a.dataBase64) return new NextResponse("Not found", { status: 404 });
  const buf = Buffer.from(a.dataBase64, "base64");
  const safeName = (a.name || "attachment").replace(/[^\w.\-() ]+/g, "_");
  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": a.type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Content-Length": String(buf.length),
      "Cache-Control": "private, max-age=600",
    },
  });
}
