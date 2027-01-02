import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { chargeExport } from "@/lib/enterprise/export-credits";

export const dynamic = "force-dynamic";

const MAX_COMPANIES = 10000;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true, allowAe: true });
  if (!me) return NextResponse.json({ error: "You don't have access to this export." }, { status: 403 });
  const raw = Array.isArray(body.companies) ? (body.companies as Array<Record<string, unknown>>) : [];
  if (raw.length === 0) return NextResponse.json({ error: "There are no companies to export." }, { status: 400 });
  if (raw.length > MAX_COMPANIES) return NextResponse.json({ error: `Export up to ${MAX_COMPANIES.toLocaleString()} companies at a time.` }, { status: 400 });
  const groups = raw.map((c) => ({ domain: String(c?.domain || "").slice(0, 300), company: String(c?.name || "").slice(0, 200), leads: [] }));
  const paid = await chargeExport(me.companyId, me.email, groups, { partial: body.partial === true, confirmed: body.confirmed === true, source: String(body.source || "").slice(0, 120) });
  if (paid.denied) return paid.denied;
  return NextResponse.json({ keep: paid.keepAccount });
}
