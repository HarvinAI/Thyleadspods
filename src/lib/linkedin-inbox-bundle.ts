import { connectDB } from "@/lib/mongodb";
import HeyreachLink from "@/lib/models/heyreach-link";
import { wrap } from "@/lib/server-cache";
import { heyreachConfigured, heyreachConversationsFor } from "@/lib/heyreach";
import { isDemoEnterpriseProject, demoLinkedInConversations } from "@/lib/enterprise/demo-linkedin";

export type Item = Record<string, unknown>;
export type Bundle = { items: Item[]; configured: boolean; linked: boolean; warming: boolean };

export const MAX_WAIT_MS = 2500;
export const SENT = new Map<string, { at: number; byConvo: Record<string, Item[]> }>();
const SENT_TTL_MS = 6 * 60 * 60_000;

export function sentFor(email: string): Record<string, Item[]> {
  const hit = SENT.get(email);
  if (!hit || Date.now() - hit.at > SENT_TTL_MS) return {};
  return hit.byConvo;
}

export function idOf(c: Item): string {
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

export async function bundleFor(projectIds: string[]): Promise<Bundle> {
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


export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}
