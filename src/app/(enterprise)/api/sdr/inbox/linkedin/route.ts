import { NextRequest, NextResponse } from "next/server";
import { heyreachSendMessage } from "@/lib/heyreach";
import { isDemoEnterpriseProject } from "@/lib/enterprise/demo-linkedin";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { SENT, bundleFor, idOf, sentFor, type Item } from "@/lib/linkedin-inbox-bundle";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "", { allowHead: true });
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const bundle = await bundleFor(me.projectIds);
  const extra = sentFor(me.email);
  const items = bundle.items.map((c) => {
    const base = Array.isArray(c.messages) ? (c.messages as Item[]) : [];
    const known = new Set(base.map((m) => String(m.body || m.text || m.message || "").trim()));
    const add = (extra[idOf(c)] || []).filter((m) => !known.has(String(m.body || "").trim()));
    if (!add.length) return c;
    const last = add[add.length - 1];
    return { ...c, messages: [...base, ...add], lastMessageAt: last.createdAt, lastMessageText: last.body };
  });
  return NextResponse.json({ ...bundle, items, sender: { name: me.name, email: me.email } });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const message = String(body.message || "").trim();
  const conversationId = String(body.conversationId || "");
  if (!message) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  if (!conversationId) return NextResponse.json({ error: "Pick a conversation first." }, { status: 400 });

  const bundle = await bundleFor(me.projectIds);
  const convo = bundle.items.find((c) => idOf(c) === conversationId);
  if (!convo) return NextResponse.json({ error: "This conversation isn't in your inbox." }, { status: 403 });

  const sent: Item = { id: `local-${Date.now()}`, body: message, createdAt: new Date().toISOString(), isFromMe: true };
  const isDemo = typeof convo.projectId === "string" && isDemoEnterpriseProject(convo.projectId);
  if (!isDemo) {
    try {
      const corr = (convo.correspondentProfile || {}) as Item;
      await heyreachSendMessage({
        conversationId,
        accountId: (convo.linkedInAccountId as string | number | undefined) ?? undefined,
        profileUrl: typeof corr.profileUrl === "string" ? corr.profileUrl : undefined,
        message,
      });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't send the message." }, { status: 502 });
    }
  }
  const store = sentFor(me.email);
  store[conversationId] = [...(store[conversationId] || []), sent];
  SENT.set(me.email, { at: Date.now(), byConvo: store });
  return NextResponse.json({ ok: true, message: sent });
}
