import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";
import { aeIdentity } from "@/lib/enterprise/ae-scope";

export const dynamic = "force-dynamic";

const KIND = "dialer-number-request";

type Row = { createdAt?: Date; resolvedBy?: string[]; meta?: { country?: string; aeEmail?: string } };

async function latest(email: string): Promise<Row | null> {
  return Notification.findOne({ kind: KIND, "meta.aeEmail": email }).sort({ createdAt: -1 }).lean<Row | null>();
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
  const country = String(b.country || "").trim().slice(0, 60);
  const note = String(b.note || "").trim().slice(0, 500);
  if (!country) return NextResponse.json({ error: "Pick the country the number should be in" }, { status: 400 });
  await connectDB();
  const prev = await latest(me.email);
  if (prev && !(prev.resolvedBy || []).length) {
    return NextResponse.json({ ok: true, pending: true, already: true, requestedAt: prev.createdAt ? new Date(prev.createdAt).toISOString() : null, country: prev.meta?.country || country });
  }
  const now = new Date();
  await Notification.create({
    forRole: "superadmin",
    message: `${me.name} (${me.email}) asked for a ${country} calling number${note ? `: ${note}` : ""}`,
    important: true,
    kind: KIND,
    actionLabel: "Open Dialer",
    actionUrl: "/dialer",
    meta: { aeEmail: me.email, aeName: me.name, companyId: me.companyId, country, note },
    createdAt: now,
  });
  return NextResponse.json({ ok: true, pending: true, requestedAt: now.toISOString(), country });
}
