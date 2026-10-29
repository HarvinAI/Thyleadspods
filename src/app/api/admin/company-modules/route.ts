import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { cleanModules, resolveModules } from "@/lib/enterprise/modules";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const rows = await EnterpriseCompany.find({}).select("companyId modules").lean<Array<{ companyId: string; modules?: unknown }>>();
  return NextResponse.json({ modules: Object.fromEntries(rows.map((r) => [r.companyId, resolveModules(r.modules)])) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const companyId = String(body.companyId || "").trim();
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });
  await connectDB();
  const modules = cleanModules(body.modules);
  const r = await EnterpriseCompany.updateOne({ companyId }, { $set: { modules } });
  if (r.matchedCount === 0) return NextResponse.json({ error: "Company not found" }, { status: 404 });
  return NextResponse.json({ ok: true, modules });
}
