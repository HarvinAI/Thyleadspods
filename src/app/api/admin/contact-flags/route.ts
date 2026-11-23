import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { connectDB } from "@/lib/mongodb";
import { RevealRecord } from "@/lib/models/reveal-credits";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { resolveFlag } from "@/lib/enterprise/reveal";

export const dynamic = "force-dynamic";

type Row = { _id: { toString(): string }; companyId: string; kind: string; value: string; name?: string; title?: string; company?: string; domain?: string; linkedin?: string; credits: number; freeReveal?: boolean; source?: string; actor?: string; flagStatus: string; flaggedBy?: string; flaggedAt?: Date; flagResolvedBy?: string; flagResolvedAt?: Date; flagNote?: string; createdAt?: Date };

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const show = req.nextUrl.searchParams.get("show") === "settled" ? "settled" : "review";
  const rows = await RevealRecord.find(show === "review" ? { flagStatus: "review" } : { flagStatus: { $in: ["refunded", "kept"] } })
    .sort(show === "review" ? { flaggedAt: 1 } : { flagResolvedAt: -1 }).limit(300).lean<Row[]>();
  const names = new Map((await EnterpriseCompany.find({ companyId: { $in: Array.from(new Set(rows.map((r) => r.companyId))) } }).select("companyId name").lean<Array<{ companyId: string; name: string }>>()).map((c) => [c.companyId, c.name]));
  const pending = await RevealRecord.countDocuments({ flagStatus: "review" });
  return NextResponse.json({
    pending,
    flags: rows.map((r) => ({
      id: r._id.toString(), workspace: names.get(r.companyId) || r.companyId, kind: r.kind, value: r.value, name: r.name || "", title: r.title || "", company: r.company || "", domain: r.domain || "", linkedin: r.linkedin || "",
      credits: r.credits, freeReveal: !!r.freeReveal, source: r.source || "", flaggedBy: r.flaggedBy || r.actor || "", flaggedAt: r.flaggedAt || null, status: r.flagStatus, resolvedBy: r.flagResolvedBy || "", resolvedAt: r.flagResolvedAt || null, note: r.flagNote || "", revealedAt: r.createdAt || null,
    })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = String(body.id || "");
  const decision = body.decision === "refund" ? "refund" : body.decision === "keep" ? "keep" : "";
  if (!id || !decision) return NextResponse.json({ error: "Pick refund or keep." }, { status: 400 });
  const r = await resolveFlag(id, decision, actor.toLowerCase(), String(body.note || "").trim().slice(0, 300));
  return NextResponse.json(r.ok ? r : { error: r.message }, { status: r.ok ? 200 : 409 });
}
