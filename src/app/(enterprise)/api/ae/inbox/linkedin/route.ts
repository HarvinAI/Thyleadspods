import { NextRequest, NextResponse } from "next/server";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { aeKnownContacts, matchContact } from "@/lib/enterprise/ae-contacts";
import { isDemoEnterpriseProject } from "@/lib/enterprise/demo-linkedin";
import { SENT, bundleFor, idOf, sentFor, type Item } from "@/lib/linkedin-inbox-bundle";

export const dynamic = "force-dynamic";

function str(o: unknown, keys: string[]): string {
  if (!o || typeof o !== "object") return "";
  const r = o as Item;
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function probeOf(c: Item) {
  const corr = (c.correspondentProfile || c.lead || c.profile || {}) as Item;
  const name = str(corr, ["name", "fullName"]) || [str(corr, ["firstName"]), str(corr, ["lastName"])].filter(Boolean).join(" ");
  return {
    name,
    email: str(corr, ["emailAddress", "email", "enrichedEmailAddress", "customEmailAddress"]),
    linkedin: str(corr, ["profileUrl", "linkedinUrl", "linkedInUrl", "url", "publicProfileUrl"]),
    company: str(corr, ["companyName", "company"]),
  };
}

async function scoped(actor: string) {
  const me = await aeIdentity(actor);
  if (!me) return null;
  const [bundle, known] = await Promise.all([bundleFor(me.projectIds), aeKnownContacts(me)]);
  const items = bundle.items.filter((c) => {
    const demo = typeof c.projectId === "string" && isDemoEnterpriseProject(c.projectId);
    return demo || !!matchContact(known, probeOf(c));
  });
  return { me, bundle, items };
}

export async function GET(req: NextRequest) {
  const s = await scoped(req.nextUrl.searchParams.get("actor") || "");
  if (!s) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const extra = sentFor(`ae:${s.me.email}`);
  const items = s.items.map((c) => {
    const base = Array.isArray(c.messages) ? (c.messages as Item[]) : [];
    const add = extra[idOf(c)] || [];
    if (!add.length) return c;
    const last = add[add.length - 1];
    return { ...c, messages: [...base, ...add], lastMessageAt: last.createdAt, lastMessageText: last.body };
  });
  const real = s.items.some((c) => !(typeof c.projectId === "string" && isDemoEnterpriseProject(c.projectId)));
  return NextResponse.json({
    configured: s.bundle.configured,
    linked: s.bundle.linked,
    warming: s.bundle.warming,
    items,
    sender: { name: s.me.name, email: s.me.email },
    sendBlocked: real ? "These conversations run on your SDR's LinkedIn account, so replies have to go from their seat. Ask the SDR to reply, or message the prospect from your own LinkedIn." : "",
  });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Item;
  const s = await scoped(String(body.actor || ""));
  if (!s) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const message = String(body.message || "").trim();
  const conversationId = String(body.conversationId || "");
  if (!message) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  const convo = s.items.find((c) => idOf(c) === conversationId);
  if (!convo) return NextResponse.json({ error: "This conversation isn't in your inbox." }, { status: 403 });
  const demo = typeof convo.projectId === "string" && isDemoEnterpriseProject(convo.projectId);
  if (!demo) {
    return NextResponse.json({ error: "Replies on this conversation go from your SDR's LinkedIn seat — ask them to reply, or message from your own LinkedIn." }, { status: 403 });
  }
  const sent: Item = { id: `local-${Date.now()}`, body: message, createdAt: new Date().toISOString(), isFromMe: true };
  const key = `ae:${s.me.email}`;
  const store = sentFor(key);
  store[conversationId] = [...(store[conversationId] || []), sent];
  SENT.set(key, { at: Date.now(), byConvo: store });
  return NextResponse.json({ ok: true, message: sent });
}
