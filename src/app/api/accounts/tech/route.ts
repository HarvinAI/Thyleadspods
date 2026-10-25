import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { normalizeScanDomain, scanSingleUrl } from "@/lib/techscan";
import { techIconUrl } from "@/lib/techscan/tech-icons";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; domain?: string; force?: boolean };
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  await connectDB();
  const user = await UserModel.findOne({ email: actor }).select("_id").lean();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const domain = normalizeScanDomain(String(body.domain || ""));
  if (!domain || !domain.includes(".")) return NextResponse.json({ error: "This account has no website to scan." }, { status: 400 });
  try {
    const r = await Promise.race([
      scanSingleUrl(domain, { forceRefresh: !!body.force }),
      new Promise<null>((res) => setTimeout(() => res(null), 75_000)),
    ]);
    if (!r) return NextResponse.json({ error: "The website took too long to respond. Try again in a minute." }, { status: 504 });
    const technologies = (r.technologies || []).filter((t) => t.name).slice(0, 60).map((t) => ({ name: String(t.name), category: String(t.category || ""), icon: techIconUrl(String(t.name)) }));
    return NextResponse.json({ ok: true, technologies, blocked: !!r.blocked, message: r.blocked ? "This website blocks automated scans, so only some technologies could be detected." : "" });
  } catch {
    return NextResponse.json({ error: "Could not scan this website. It may be blocking automated requests." }, { status: 502 });
  }
}
