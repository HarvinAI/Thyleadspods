import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { companyById } from "@/lib/enterprise/enterprise";
import { NUMBER_REQUEST_KIND, requestNumber } from "@/lib/enterprise/company-dialer";

export const dynamic = "force-dynamic";

type Row = { createdAt?: Date; resolvedBy?: string[]; meta?: { country?: string } };

async function latest(email: string): Promise<Row | null> {
  return Notification.findOne({ kind: NUMBER_REQUEST_KIND, $or: [{ "meta.byEmail": email }, { "meta.aeEmail": email }] }).sort({ createdAt: -1 }).lean<Row | null>();
}

export async function GET(req: NextRequest) {
  const me = await aeIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  await connectDB();
  const r = await latest(me.email);
  const open = !!r && !(r.resolvedBy || []).length;
  return NextResponse.json({ pending: open, requestedAt: open && r?.createdAt ? new Date(r.createdAt).toISOString() : null, country: open ? r?.meta?.country || "" : "" });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  if (me.viaImpersonation) return NextResponse.json({ error: "You're viewing this workspace as the AE — requests are turned off" }, { status: 403 });
  const company = await companyById(me.companyId).catch(() => null);
  const r = await requestNumber({ companyId: me.companyId, companyName: company?.name || "", email: me.email, name: me.name, country: String(b.country || ""), note: String(b.note || "") });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, pending: true, already: r.already, requestedAt: r.request.at, country: r.request.country });
}
