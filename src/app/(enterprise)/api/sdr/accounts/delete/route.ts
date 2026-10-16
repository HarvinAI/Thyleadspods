import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook } from "@/lib/enterprise/sdr-book";
import { isDemoCompanyId } from "@/lib/enterprise/demo-company";
import { countLeadsOfAccounts, deleteAccounts } from "@/lib/enterprise/sdr-delete";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Item = { projectId: string; domain: string };

function itemsOf(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).slice(0, 5000)
    .map((r) => ({ projectId: String(r.projectId || "").trim(), domain: String(r.domain || "").trim() }))
    .filter((r) => r.projectId && r.domain);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { actor?: string; items?: unknown; alsoLeads?: boolean; preview?: boolean };
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (isDemoCompanyId(me.companyId)) return NextResponse.json({ error: "These are sample accounts in the demo workspace, so they can't be deleted." }, { status: 400 });
  const items = itemsOf(body.items);
  if (items.length === 0) return NextResponse.json({ error: "Pick at least one account" }, { status: 400 });
  const allowed = new Set(me.projectIds);
  const mine = items.filter((i) => allowed.has(i.projectId));
  if (mine.length === 0) return NextResponse.json({ error: "Those accounts aren't in your workspaces" }, { status: 403 });
  if (body.preview) {
    return NextResponse.json({ accounts: mine.length, leads: await countLeadsOfAccounts(me, mine) });
  }
  const res = await deleteAccounts(me, mine, !!body.alsoLeads);
  invalidateSdrBook(me);
  return NextResponse.json({ ok: true, ...res });
}
