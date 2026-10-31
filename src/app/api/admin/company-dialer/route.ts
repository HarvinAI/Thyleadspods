import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { adminDialerView, allocateNumber, resolveNumberRequest, setSeatLimit } from "@/lib/enterprise/company-dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  if ((await actorRole(sp.get("actor") || "")) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const companyId = String(sp.get("companyId") || "").trim();
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });
  return NextResponse.json(await adminDialerView(companyId));
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = String(b.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const companyId = String(b.companyId || "").trim();
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });
  const action = String(b.action || "");
  const r = action === "limit" ? await setSeatLimit(companyId, Number(b.limit))
    : action === "allocate" ? await allocateNumber({ numberId: String(b.numberId || ""), companyId, actor })
    : action === "release" ? await allocateNumber({ numberId: String(b.numberId || ""), companyId: "", actor })
    : action === "resolve" ? await resolveNumberRequest(String(b.id || ""), actor, companyId)
    : { ok: false as const, error: "Unknown action", status: 400 };
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
}
