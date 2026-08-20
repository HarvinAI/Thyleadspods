import { NextRequest, NextResponse } from "next/server";
import { agencyScoped } from "@/lib/agency-scope";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { heyreachConfigured, heyreachAllCampaigns } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function role(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const r = await role(req.nextUrl.searchParams.get("actor") || "");
  if (r !== "superadmin" && r !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const [links, projects] = await Promise.all([
    HeyreachLink.find({}).select("projectId campaignIds").lean<Array<{ projectId: string; campaignIds: number[] }>>(),
    Project.find(agencyScoped({ archived: { $ne: true } })).select("id clientName").sort({ clientName: 1 }).lean<Array<{ id: string; clientName?: string }>>(),
  ]);
  const campaigns = heyreachConfigured()
    ? await wrap("heyreach-all-campaigns", 60_000, () => heyreachAllCampaigns())
    : [];
  return NextResponse.json({
    configured: heyreachConfigured(),
    campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, status: c.status })),
    links: links.map((l) => ({ projectId: l.projectId, campaignIds: l.campaignIds || [] })),
    projects: projects.map((p) => ({ id: p.id, clientName: p.clientName || p.id })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const r = await role(String(body.actor || ""));
  if (r !== "superadmin" && r !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();

  // Reassign a single campaign to a client (and detach from any other client).
  if (body.campaignId != null) {
    const campaignId = Number(body.campaignId);
    const projectId = String(body.projectId || "").trim();
    await HeyreachLink.updateMany({ campaignIds: campaignId }, { $pull: { campaignIds: campaignId } });
    if (projectId) {
      await HeyreachLink.updateOne(
        { projectId },
        { $addToSet: { campaignIds: campaignId }, $set: { updatedAt: new Date(), updatedBy: String(body.actor || "") } },
        { upsert: true },
      );
    }
    return NextResponse.json({ ok: true });
  }

  // Bulk-set a project's campaign list.
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const campaignIds = Array.isArray(body.campaignIds) ? body.campaignIds.map(Number).filter((n: number) => Number.isFinite(n)) : [];
  await HeyreachLink.updateOne(
    { projectId },
    { $set: { campaignIds, updatedAt: new Date(), updatedBy: String(body.actor || "") } },
    { upsert: true },
  );
  return NextResponse.json({ ok: true });
}
