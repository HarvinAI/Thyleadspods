import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/portal-access";
import { heyreachConfigured, heyreachConversationsFor } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";
import { isDemoEnterpriseProject, demoLinkedInConversations } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";

async function canRead(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  const r = u?.role || "";
  if (r === "superadmin" || r === "admin" || r === "pod") return true;
  return clientOwnsProject(e, projectId);
}

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(await canRead(actor, projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // The demo workspace answers for itself: these screens read straight through to the
  // outreach platform, so there is no row anywhere that seeding could put in front of them.
  if (isDemoEnterpriseProject(projectId)) return NextResponse.json(demoLinkedInConversations());

  await connectDB();
  // Every mapping, not just this client's: the ones belonging to other clients are what
  // keep the sender-account fallback from letting their replies through.
  const links = await HeyreachLink.find({}).select("projectId campaignIds").lean<Array<{ projectId: string; campaignIds?: number[] }>>();
  const num = (list?: number[]) => (list || []).map(Number).filter((n) => Number.isFinite(n));
  const campaignIds = num(links.find((l) => l.projectId === projectId)?.campaignIds);
  const foreignCampaignIds = links.filter((l) => l.projectId !== projectId).flatMap((l) => num(l.campaignIds));
  if (!heyreachConfigured() || campaignIds.length === 0) {
    return NextResponse.json({ configured: heyreachConfigured(), linked: campaignIds.length > 0, items: [], totalCount: 0 });
  }
  const data = await wrap(`heyreach-client-inbox:${projectId}`, 30_000, () =>
    heyreachConversationsFor({ campaignIds, foreignCampaignIds }, 0, 50));
  return NextResponse.json({ configured: true, linked: true, ...data });
}
