import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import ProjectAccount from "@/lib/models/project-account";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { countryOf, industryOf, refOf, type PaDoc } from "../shared";

export const dynamic = "force-dynamic";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (me.projectIds.length === 0) return NextResponse.json({ total: 0, rows: [] });
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit")) || 30));
  const offset = Math.max(0, Number(sp.get("offset")) || 0);
  const q = (sp.get("q") || "").trim();

  await connectDB();
  const filter: Record<string, unknown> = { projectId: { $in: me.projectIds }, junk: { $ne: true } };
  if (q) {
    const re = new RegExp(escapeRe(q), "i");
    filter.$or = [{ company: re }, { domain: re }];
  }
  const [total, docs] = await Promise.all([
    ProjectAccount.countDocuments(filter),
    ProjectAccount.find(filter).sort({ score: -1, company: 1, _id: 1 }).skip(offset).limit(limit).select("projectId domain acctKey company extras leadCount score").lean<PaDoc[]>(),
  ]);
  const clientOf = new Map(me.projects.map((p) => [p.id, p.clientName]));
  return NextResponse.json({
    total,
    rows: docs.map((d) => ({
      ref: refOf(d.projectId, d.acctKey || d.domain),
      projectId: d.projectId,
      domain: d.domain,
      company: d.company || d.domain,
      industry: industryOf(d.extras),
      country: countryOf(d.extras),
      leads: Number(d.leadCount || 0),
      client: clientOf.get(d.projectId) || "",
    })),
  });
}
