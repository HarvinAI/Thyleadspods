import { NextRequest, NextResponse } from "next/server";
import { ownAccountTokenFor } from "@/lib/dialer-oauth";
import { listContactLists, createContactList, listUsers, dialerConfigured } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";
import { sdrDialerContext } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ctx = await sdrDialerContext(sp.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  const kind = sp.get("kind") || "lists";
  if (ctx.demo || !dialerConfigured()) {
    return NextResponse.json({ configured: !ctx.demo ? false : true, demo: ctx.demo, seat: ctx.seat, lists: [], numbers: [], users: [] });
  }
  if (kind === "lists") {
    const r = await listContactLists(ctx.seat.seat, 1, 50, await ownAccountTokenFor(ctx.seat.seat));
    if (!r.ok) return NextResponse.json({ error: r.error, lists: [] }, { status: r.status });
    return NextResponse.json({ configured: true, seat: ctx.seat, lists: r.data.results, count: r.data.count });
  }
  const users = await listUsers();
  if (!users.ok) return NextResponse.json({ error: users.error, numbers: [], users: [] }, { status: users.status });
  const mine = users.data.filter((u) => (u.email || "").toLowerCase() === ctx.seat.seat);
  return NextResponse.json({
    configured: true,
    seat: ctx.seat,
    users: mine.map((u) => ({
      name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email,
      email: u.email, phone: u.phone || "", active: !!u.is_active, status: u.status || "",
      numbers: (u.virtual_numbers || []).map((n) => `+${n.country_code || ""} ${n.number}`.trim()),
    })),
    numbers: mine.flatMap((u) => (u.virtual_numbers || []).map((n) => ({ name: n.name || "", number: `+${n.country_code || ""} ${n.number}`.trim(), pinned: !!ctx.seat.number && String(n.number).endsWith(ctx.seat.number.replace(/\D/g, "").slice(-10)) }))),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await sdrDialerContext(String(body.actor || ""));
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.demo) return NextResponse.json({ error: "Sample workspace: lists are not created." }, { status: 400 });
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  if (!ctx.seat.canCall) return NextResponse.json({ error: "You can't add lists to this line." }, { status: 403 });
  const title = String(body.title || "").trim().slice(0, 120);
  if (!title) return NextResponse.json({ error: "A list needs a name" }, { status: 400 });
  const contacts = (Array.isArray(body.contacts) ? body.contacts : [])
    .map((c: { name?: string; number?: string; role?: string; company?: string }) => ({
      name: String(c?.name || "").trim(), number: toE164(String(c?.number || "")),
      role: String(c?.role || "").trim(), company: String(c?.company || "").trim(),
    }))
    .filter((c: { number: string }) => c.number.replace(/\D/g, "").length >= 10)
    .slice(0, 500);
  if (contacts.length === 0) return NextResponse.json({ error: "No contacts with a phone number to add." }, { status: 400 });
  const r = await createContactList({ user: ctx.seat.seat, title, contacts, token: await ownAccountTokenFor(ctx.seat.seat) });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, added: contacts.length });
}
