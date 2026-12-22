import { NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/enterprise/audit-log";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { contactKeyOf, flagContact, reveal, revealedFor, walletOf, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal";
import { saveRevealToWorkspace } from "@/lib/enterprise/reveal-store";
import { UPGRADE_CODE } from "@/lib/enterprise/upgrade-event";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const keys = (sp.get("keys") || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 500);
  const [wallet, rows] = await Promise.all([walletOf(me.companyId, me.email), keys.length ? revealedFor(me.companyId, keys) : Promise.resolve([])]);
  return NextResponse.json({ wallet, revealed: rows });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const me = await enterpriseActor(String(body.actor || ""));
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const kind: RevealKind = body.kind === "phone" ? "phone" : "email";
  const input = (body.contact || {}) as RevealInput;
  if (body.action === "report_invalid") {
    const r = await flagContact(me.companyId, me.email, kind, input);
    return NextResponse.json(r.ok ? { ok: true, flag: "review", message: r.message } : { error: r.message }, { status: r.status });
  }
  const projectId = String(body.projectId || "");
  const result = await reveal({ companyId: me.companyId, actor: me.email, projectId, kind, input, retry: body.retry === true, webhookBase: req.nextUrl.origin.includes("localhost") ? "" : req.nextUrl.origin });
  if ((result.status === "revealed" && result.source !== "history") || result.status === "pending") {
    const who = [input.name, input.company || input.domain].filter(Boolean).join(" at ") || input.linkedin || "a contact";
    void logAudit({ companyId: me.companyId, actor: me.email, kind: "reveal", title: `${result.status === "pending" ? "Requested" : "Revealed"} ${kind === "phone" ? "phone number" : "email"} for ${who}`, detail: result.status === "pending" ? "Still searching" : result.credits ? `${result.credits} credit${result.credits === 1 ? "" : "s"}` : "Free reveal", count: 1, credits: result.credits || 0, projectIds: projectId ? [projectId] : [] });
  }
  if (result.status === "revealed" && result.value && projectId) {
    await saveRevealToWorkspace(me.companyId, projectId, kind, input, result.value).catch(() => undefined);
  }
  if (result.status === "locked") return NextResponse.json({ ...result, error: result.message, code: UPGRADE_CODE, key: contactKeyOf(input) }, { status: 402 });
  return NextResponse.json({ ...result, key: contactKeyOf(input) }, { status: result.status === "error" ? 400 : 200 });
}
