import { NextRequest, NextResponse } from "next/server";
import { listContactLists, createContactList, deleteContactList, defaultDialerUser, dialerConfigured } from "@/lib/dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, lists: [], count: 0 });
  const page = Number(req.nextUrl.searchParams.get("page")) || 1;
  // Lists hang off a user, not the account, so a read needs an owner.
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase() || await defaultDialerUser();
  if (!email) return NextResponse.json({ configured: true, error: "No calling user to read lists for", lists: [], count: 0 }, { status: 400 });
  const res = await listContactLists(email, page);
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, lists: [], count: 0 }, { status: res.status });
  return NextResponse.json({ configured: true, owner: email, count: res.data.count, lists: res.data.results });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const title = String(body.title || "").trim();
  const user = String(body.user || "").trim().toLowerCase();
  const contacts = (Array.isArray(body.contacts) ? body.contacts : [])
    .map((c: { name?: string; number?: string; role?: string; company?: string }) => ({
      name: String(c?.name || "").trim(),
      number: String(c?.number || "").trim(),
      role: String(c?.role || "").trim(),
      company: String(c?.company || "").trim(),
    }))
    .filter((c: { number: string }) => c.number);
  if (!title) return NextResponse.json({ error: "A list needs a name" }, { status: 400 });
  if (!user) return NextResponse.json({ error: "Pick the user this list belongs to" }, { status: 400 });
  if (contacts.length === 0) return NextResponse.json({ error: "Add at least one contact" }, { status: 400 });
  const res = await createContactList({ user, title, contacts });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const listId = req.nextUrl.searchParams.get("listId") || "";
  if (!listId) return NextResponse.json({ error: "listId required" }, { status: 400 });
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase() || await defaultDialerUser();
  if (!email) return NextResponse.json({ error: "No calling user to delete for" }, { status: 400 });
  const res = await deleteContactList(email, listId);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
