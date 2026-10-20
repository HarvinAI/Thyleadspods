import { NextRequest, NextResponse } from "next/server";
import { completePhone } from "@/lib/enterprise/reveal";
import { saveRevealToWorkspace } from "@/lib/enterprise/reveal-store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = String(req.nextUrl.searchParams.get("t") || "").trim();
  if (!/^[a-f0-9]{36}$/.test(token)) return NextResponse.json({ ok: false }, { status: 400 });
  const payload = await req.json().catch(() => ({}));
  const done = await completePhone(token, payload);
  if (done.phone && done.projectId) await saveRevealToWorkspace(done.companyId, done.projectId, "phone", done.input, done.phone).catch(() => undefined);
  return NextResponse.json({ ok: done.handled });
}
