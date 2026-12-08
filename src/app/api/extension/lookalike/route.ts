import { NextRequest, NextResponse } from "next/server";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { normalizeScanDomain } from "@/lib/techscan";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { extensionCors, extensionEmail } from "@/lib/extension-auth";
import { buildFingerprint } from "@/lib/search/lookalike-fingerprint";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: extensionCors(req) });
}

type Evidence = { url?: string; title?: string; meta?: Record<string, string>; html?: string };

export async function POST(req: NextRequest) {
  const cors = extensionCors(req);
  const email = await extensionEmail(req);
  if (!email) return NextResponse.json({ error: "Sign in to Harvin AI to find similar companies." }, { status: 401, headers: cors });
  const allowed = (await actorIsStaff(email)) || !!(await enterpriseActor(email))?.companyId;
  if (!allowed) return NextResponse.json({ error: "This account can't build lists." }, { status: 403, headers: cors });
  const body = await req.json().catch(() => ({})) as { evidence?: Evidence };
  const ev = body.evidence;
  if (!ev?.url || !/^https?:/i.test(ev.url)) return NextResponse.json({ error: "No page to read." }, { status: 400, headers: cors });
  const domain = normalizeScanDomain(ev.url);
  const fp = await buildFingerprint(domain, { pages: [{ url: ev.url, title: ev.title, meta: ev.meta, html: String(ev.html || "").slice(0, 600_000) }] }).catch(() => null);
  return NextResponse.json({ ok: !!fp, domain, name: fp?.name || "" }, { headers: cors });
}
