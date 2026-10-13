import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import ProjectAccount from "@/lib/models/project-account";

export const dynamic = "force-dynamic";

const PRIORITY_TAG = "Priority";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; projectId?: string; domain?: string; priority?: boolean };
  const me = await sdrIdentity(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = String(body.projectId || "");
  const domain = String(body.domain || "").trim().toLowerCase();
  if (!projectId || !domain) return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });
  if (!me.projectIds.includes(projectId)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const doc = await ProjectAccount.findOne({ projectId, domain }).select("tags").lean<{ tags?: string[] } | null>();
  if (!doc) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  const rest = (doc.tags || []).filter((t) => t.toLowerCase() !== PRIORITY_TAG.toLowerCase());
  const tags = body.priority ? [...rest, PRIORITY_TAG] : rest;
  await ProjectAccount.updateOne({ projectId, domain }, { $set: { tags } });
  return NextResponse.json({ ok: true, tags });
}
