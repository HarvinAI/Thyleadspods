import { NextRequest, NextResponse } from "next/server";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { contactKeyOf, refundInvalidContact, reveal, revealedFor, walletOf, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal";
import { connectDB } from "@/lib/mongodb";
import { RevealRecord } from "@/lib/models/reveal-credits";
import { saveRevealToWorkspace } from "@/lib/enterprise/reveal-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const keys = (sp.get("keys") || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 500);
  const [wallet, rows] = await Promise.all([walletOf(me.companyId, me.email), keys.length ? revealedFor(me.companyId, keys) : Promise.resolve([])]);
  return NextResponse.json({ wallet, revealed: rows });
}

const REPORT_WINDOW_DAYS = 30;
const REPORTS_PER_MONTH = 25;

async function reportInvalid(companyId: string, actor: string, kind: RevealKind, input: RevealInput) {
  await connectDB();
  const key = contactKeyOf(input);
  const rec = key ? await RevealRecord.findOne({ companyId, contactKey: key, kind }).lean<{ status: string; value: string; updatedAt: Date } | null>() : null;
  if (!rec || rec.status !== "revealed" || !rec.value) return NextResponse.json({ error: "Only a revealed email or phone can be reported." }, { status: 400 });
  if (Date.now() - new Date(rec.updatedAt).getTime() > REPORT_WINDOW_DAYS * 86_400_000) return NextResponse.json({ error: `Contacts can be reported within ${REPORT_WINDOW_DAYS} days of being revealed.` }, { status: 400 });
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const used = await RevealRecord.countDocuments({ companyId, status: "invalid", refundedAt: { $gte: monthStart } });
  if (used >= REPORTS_PER_MONTH) return NextResponse.json({ error: `You've reported ${REPORTS_PER_MONTH} contacts this month. Raise a ticket from the help widget for more.` }, { status: 429 });
  const n = await refundInvalidContact({ kind, value: rec.value, companyId, reason: `reported by ${actor}` });
  return NextResponse.json({ ok: n > 0, refunded: n > 0, wallet: await walletOf(companyId, actor), message: n > 0 ? "Marked invalid and refunded." : "Already refunded." });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const me = await enterpriseActor(String(body.actor || ""));
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const kind: RevealKind = body.kind === "phone" ? "phone" : "email";
  const input = (body.contact || {}) as RevealInput;
  if (body.action === "report_invalid") return reportInvalid(me.companyId, me.email, kind, input);
  const projectId = String(body.projectId || "");
  const result = await reveal({ companyId: me.companyId, actor: me.email, projectId, kind, input, retry: body.retry === true, webhookBase: req.nextUrl.origin.includes("localhost") ? "" : req.nextUrl.origin });
  if (result.status === "revealed" && result.value && projectId) {
    await saveRevealToWorkspace(me.companyId, projectId, kind, input, result.value).catch(() => undefined);
  }
  return NextResponse.json({ ...result, key: contactKeyOf(input) }, { status: result.status === "error" ? 400 : 200 });
}
