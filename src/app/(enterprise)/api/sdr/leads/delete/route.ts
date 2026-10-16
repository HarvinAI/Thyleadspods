import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook } from "@/lib/enterprise/sdr-book";
import { isDemoCompanyId } from "@/lib/enterprise/demo-company";
import { deleteLeads } from "@/lib/enterprise/sdr-delete";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { actor?: string; items?: unknown };
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (isDemoCompanyId(me.companyId)) return NextResponse.json({ error: "These are sample leads in the demo workspace, so they can't be deleted." }, { status: 400 });
  const items = Array.isArray(body.items)
    ? (body.items as Array<Record<string, unknown>>).slice(0, 10000).map((r) => ({ projectId: String(r.projectId || "").trim(), id: String(r.id || "").trim() })).filter((r) => r.projectId && r.id)
    : [];
  if (items.length === 0) return NextResponse.json({ error: "Pick at least one lead" }, { status: 400 });
  const allowed = new Set(me.projectIds);
  const mine = items.filter((i) => allowed.has(i.projectId));
  if (mine.length === 0) return NextResponse.json({ error: "Those leads aren't in your workspaces" }, { status: 403 });
  const removed = await deleteLeads(me, mine);
  invalidateSdrBook(me);
  return NextResponse.json({ ok: true, leads: removed });
}
