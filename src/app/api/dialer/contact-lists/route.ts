import { NextRequest, NextResponse } from "next/server";
import { listContactLists, createContactList, deleteContactList, defaultDialerUser, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

/**
 * Whose lists this request is allowed to touch.
 *
 * Lists hang off a calling user, so every operation here needs an owner — and the owner
 * used to come straight off the query string, which made the whole account's lists
 * readable, and deletable, by anyone who could guess an email. It is resolved from the
 * caller's identity now: a member gets their own seat and nothing else, and somebody
 * viewing a colleague's seat gets that seat read-only.
 */
async function owner(rawActor: string, asked: string): Promise<
  { ok: true; email: string; readOnly: boolean } | { ok: false; status: number; error: string }
> {
  const actor = (rawActor || "").trim().toLowerCase();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return { ok: false, status: scope.status, error: scope.error };
  // Contact lists belong to the agency's calling seats; a client has no seat to read.
  if (scope.scope === "client") return { ok: false, status: 403, error: "No access to contact lists." };

  if (scope.scope === "seat") {
    // Somebody else's seat is theirs to read; it becomes theirs to build lists on only
    // once the seat has been shared for calling, since that is what the lists feed.
    return { ok: true, email: scope.seatEmail, readOnly: scope.seatEmail !== actor && !scope.seatCanCall };
  }
  const email = (asked || "").trim().toLowerCase() || await defaultDialerUser();
  if (!email) return { ok: false, status: 400, error: "No calling user to read lists for" };
  return { ok: true, email, readOnly: false };
}

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, lists: [], count: 0 });
  const page = Number(req.nextUrl.searchParams.get("page")) || 1;
  const sp = req.nextUrl.searchParams;
  const who = await owner(sp.get("actor") || "", sp.get("email") || "");
  if (!who.ok) return NextResponse.json({ configured: true, error: who.error, lists: [], count: 0 }, { status: who.status });
  const email = who.email;
  const res = await listContactLists(email, page);
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, lists: [], count: 0 }, { status: res.status });
  return NextResponse.json({ configured: true, owner: email, count: res.data.count, lists: res.data.results });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const who = await owner(String(body.actor || ""), String(body.user || ""));
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status });
  if (who.readOnly) return NextResponse.json({ error: "You're viewing someone else's lists — you can't add to them." }, { status: 403 });
  const title = String(body.title || "").trim();
  const user = who.email;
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
  const who = await owner(req.nextUrl.searchParams.get("actor") || "", req.nextUrl.searchParams.get("email") || "");
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status });
  if (who.readOnly) return NextResponse.json({ error: "You're viewing someone else's lists — you can't delete them." }, { status: 403 });
  const email = who.email;
  const res = await deleteContactList(email, listId);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
