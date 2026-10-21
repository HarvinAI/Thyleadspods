import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { countProjectAccountLeads, deleteProjectAccounts } from "@/lib/enterprise/sdr-delete";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") {
    return NextResponse.json({ error: "Only the superadmin can delete accounts." }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d: unknown) => String(d || "").trim()).filter(Boolean))) as string[];
  if (!projectId || domains.length === 0) return NextResponse.json({ error: "Pick at least one account." }, { status: 400 });
  if (domains.length > 5000) return NextResponse.json({ error: "Delete at most 5,000 accounts at a time." }, { status: 400 });
  if (body.preview) return NextResponse.json({ accounts: domains.length, leads: await countProjectAccountLeads(projectId, domains) });
  const res = await deleteProjectAccounts(projectId, domains, body.alsoLeads === true);
  return NextResponse.json({ ok: true, ...res });
}
