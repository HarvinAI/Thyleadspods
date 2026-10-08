import { NextRequest, NextResponse } from "next/server";
import { listContactLists, createContactList, deleteContactList, contactListDetail, defaultDialerUser, dialerConfigured } from "@/lib/dialer";
import { connectDB } from "@/lib/mongodb";
import DialerListCopy from "@/lib/models/dialer-list-copy";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { ownAccountTokenFor, ownAccountStatus, RECONNECT_MESSAGE } from "@/lib/dialer-oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

async function owner(rawActor: string, asked: string): Promise<
  { ok: true; email: string; readOnly: boolean } | { ok: false; status: number; error: string }
> {
  const actor = (rawActor || "").trim().toLowerCase();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return { ok: false, status: scope.status, error: scope.error };
  if (scope.scope === "client") return { ok: false, status: 403, error: "No access to contact lists." };

  if (scope.scope === "seat") {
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
  const listId = (sp.get("listId") || "").trim();
  if (listId) return listContacts(email, listId, (sp.get("title") || "").trim());
  const ownState = await ownAccountStatus(email);
  if (ownState.own && !ownState.token) return NextResponse.json({ configured: true, needsReconnect: true, error: RECONNECT_MESSAGE, lists: [], count: 0 });
  const res = await listContactLists(email, page, 50, ownState.token);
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
  const res = await createContactList({ user, title, contacts, token: await ownAccountTokenFor(user) });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  const made = (res.data as { data?: { list_id?: string; id?: string } } | null)?.data;
  await connectDB();
  await DialerListCopy.create({ owner: user, listId: String(made?.list_id || made?.id || ""), title, contacts, createdBy: String(body.actor || "").toLowerCase() }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}

type ListContact = { name: string; number: string; role: string; company: string };

function pickContacts(raw: unknown): ListContact[] {
  const found: unknown[] = [];
  const walk = (o: unknown, depth: number) => {
    if (!o || depth > 4 || found.length) return;
    if (Array.isArray(o)) {
      if (o.length && typeof o[0] === "object" && o[0] && ("contact" in (o[0] as object) || "number" in (o[0] as object) || "phone" in (o[0] as object))) { found.push(...o); return; }
      for (const v of o) walk(v, depth + 1);
      return;
    }
    if (typeof o === "object") for (const v of Object.values(o as Record<string, unknown>)) walk(v, depth + 1);
  };
  walk(raw, 0);
  return found.map((c) => {
    const r = c as Record<string, unknown>;
    const custom = (r.custom_data || {}) as Record<string, unknown>;
    const cc = String(r.country_code || "").trim();
    const num = String(r.contact || r.number || r.phone || "").trim();
    const number = num.startsWith("+") ? num : `${cc}${num}`;
    return { name: String(r.name || "").trim(), number, role: String(custom.role || r.notes || "").trim(), company: String(custom.company_name || "").trim() };
  }).filter((c) => c.number.replace(/\D/g, "").length >= 8);
}

async function listContacts(owner: string, listId: string, title: string) {
  const token = await ownAccountTokenFor(owner);
  const detail = await contactListDetail(owner, listId, token).catch(() => null);
  const fromProvider = detail && detail.ok ? pickContacts(detail.data) : [];
  if (fromProvider.length) return NextResponse.json({ source: "provider", contacts: fromProvider });
  await connectDB();
  const copy = await DialerListCopy.findOne(listId ? { owner, $or: [{ listId }, ...(title ? [{ title }] : [])] } : { owner, title })
    .sort({ createdAt: -1 }).lean<{ contacts?: ListContact[] } | null>();
  if (copy?.contacts?.length) return NextResponse.json({ source: "saved", contacts: copy.contacts });
  return NextResponse.json({ source: "none", contacts: [], note: "This list was made before its contacts were kept here. Delete it and create it again from Import contacts to call from it." });
}

export async function DELETE(req: NextRequest) {
  const listId = req.nextUrl.searchParams.get("listId") || "";
  if (!listId) return NextResponse.json({ error: "listId required" }, { status: 400 });
  const who = await owner(req.nextUrl.searchParams.get("actor") || "", req.nextUrl.searchParams.get("email") || "");
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status });
  if (who.readOnly) return NextResponse.json({ error: "You're viewing someone else's lists — you can't delete them." }, { status: 403 });
  const email = who.email;
  const res = await deleteContactList(email, listId, await ownAccountTokenFor(email));
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
