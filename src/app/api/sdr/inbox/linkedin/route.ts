import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import HeyreachLink from "@/lib/models/heyreach-link";
import { wrap } from "@/lib/server-cache";
import { heyreachConfigured, heyreachConversationsFor, heyreachSendMessage } from "@/lib/heyreach";
import { isDemoEnterpriseProject, demoLinkedInConversations } from "@/lib/demo-linkedin";
import { sdrIdentity } from "@/lib/sdr-scope";
import { withTimeout } from "../scope";

export const dynamic = "force-dynamic";

type Item = Record<string, unknown>;
type Bundle = { items: Item[]; configured: boolean; linked: boolean; warming: boolean };

const MAX_WAIT_MS = 2500;
const SENT = new Map<string, { at: number; byConvo: Record<string, Item[]> }>();
const SENT_TTL_MS = 6 * 60 * 60_000;

function sentFor(email: string): Record<string, Item[]> {
  const hit = SENT.get(email);
  if (!hit || Date.now() - hit.at > SENT_TTL_MS) return {};
  return hit.byConvo;
}

function idOf(c: Item): string {
  for (const k of ["id", "conversationId", "threadId", "chatId"]) {
    const v = c[k];
    if (typeof v === "string" && v) return v;
    if (typeof v === "number") return String(v);
  }
  return "";
}

function stamp(c: Item): number {
  const v = c.lastMessageAt || c.lastMessageDate || c.updatedAt;
  const t = v ? new Date(String(v)).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
}

async function bundleFor(projectIds: string[]): Promise<Bundle> {
  const demo = projectIds.filter((p) => isDemoEnterpriseProject(p));
  const real = projectIds.filter((p) => !isDemoEnterpriseProject(p));
  const items: Item[] = [];
  let linked = demo.length > 0;
  let warming = false;
  if (demo.length) {
    for (const c of demoLinkedInConversations().items) items.push({ ...c, projectId: demo[0] });
  }
  if (real.length) {
    await connectDB();
    const links = await HeyreachLink.find({}).select("projectId campaignIds").lean<Array<{ projectId: string; campaignIds?: number[] }>>();
    const nums = (l?: number[]) => (l || []).map(Number).filter((n) => Number.isFinite(n));
    const mine = new Set(real);
    const campaignIds = links.filter((l) => mine.has(l.projectId)).flatMap((l) => nums(l.campaignIds));
    const foreignCampaignIds = links.filter((l) => !mine.has(l.projectId)).flatMap((l) => nums(l.campaignIds));
    if (campaignIds.length && heyreachConfigured()) {
      linked = true;
      const key = `sdr-li-inbox:${real.slice().sort().join(",")}`;
      const loader = wrap(key, 30_000, () => heyreachConversationsFor({ campaignIds, foreignCampaignIds }, 0, 100));
      const got = await withTimeout(loader, MAX_WAIT_MS);
      if (got) items.push(...got.items);
      else warming = true;
    }
  }
  const seen = new Set<string>();
  const unique = items.filter((c) => {
    const id = idOf(c);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  unique.sort((a, b) => stamp(b) - stamp(a));
  return { items: unique, configured: heyreachConfigured() || demo.length > 0, linked, warming };
}

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "");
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
  const me = await sdrIdentity(String(body.actor || ""));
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
