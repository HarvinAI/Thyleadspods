import { NextRequest, NextResponse } from "next/server";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { revealedSignals, startMonitoring, stopMonitoring } from "@/lib/enterprise/signal-reveal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const domains = (req.nextUrl.searchParams.get("domains") || "").split(",").map((d) => d.trim()).filter(Boolean);
  return NextResponse.json({ revealed: await revealedSignals(me.companyId, domains) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await enterpriseActor(String(body.actor || ""));
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const domain = String(body.domain || "").slice(0, 200);
  if (body.action === "stop") return NextResponse.json(await stopMonitoring({ companyId: me.companyId, domain, actor: me.email }));
  const r = await startMonitoring({ companyId: me.companyId, actor: me.email, domain, name: String(body.name || "").slice(0, 200) });
  return NextResponse.json(r, { status: r.status === "error" ? 502 : r.status === "no_credits" ? 402 : 200 });
}
