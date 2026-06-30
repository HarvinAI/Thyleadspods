import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import {
  heyreachConfigured,
  heyreachCampaigns,
  heyreachCreateCampaign,
  heyreachCreateList,
  heyreachPauseCampaign,
  heyreachResumeCampaign,
  HEYREACH_DEFAULT_SCHEDULE,
  type HeyreachSeqStep,
  type HeyreachSchedule,
} from "@/lib/heyreach";
import { invalidateCached } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function isStaff(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return ["superadmin", "admin", "pod"].includes(u?.role || "");
}

async function role(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const STEP_TYPES = new Set(["CONNECTION_REQUEST", "MESSAGE", "INMAIL", "VIEW_PROFILE", "FOLLOW"]);

export async function GET(req: NextRequest) {
  if (!(await isStaff(req.nextUrl.searchParams.get("actor") || ""))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, items: [] });
  const offset = Number(req.nextUrl.searchParams.get("offset") || 0);
  const limit = Number(req.nextUrl.searchParams.get("limit") || 50);
  try {
    const data = await heyreachCampaigns({ offset, limit });
    return NextResponse.json({ configured: true, ...(data as object) });
  } catch (e) {
    return NextResponse.json({ configured: true, items: [], error: e instanceof Error ? e.message : "HeyReach error" });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const r = await role(actor);
  if (r !== "superadmin" && r !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!heyreachConfigured()) return NextResponse.json({ error: "HeyReach not connected" }, { status: 400 });

  const action = String(body.action || "create");

  if (action === "pause" || action === "resume") {
    const campaignId = Number(body.campaignId);
    if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "campaignId required" }, { status: 400 });
    try {
      await (action === "pause" ? heyreachPauseCampaign(campaignId) : heyreachResumeCampaign(campaignId));
      invalidateCached("heyreach-all-campaigns");
      invalidateCached("heyreach-client-summary");
      return NextResponse.json({ ok: true });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
    }
  }

  if (action === "createList") {
    const name = String(body.name || "").trim();
    if (!name) return NextResponse.json({ error: "List name required" }, { status: 400 });
    try {
      const list = await heyreachCreateList(name);
      invalidateCached("heyreach-lists");
      return NextResponse.json({ ok: true, list });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
    }
  }

  const name = String(body.name || "").trim();
  const linkedInAccountIds = Array.isArray(body.linkedInAccountIds)
    ? body.linkedInAccountIds.map(Number).filter((n: number) => Number.isFinite(n))
    : [];
  const linkedInUserListId = Number(body.linkedInUserListId);
  const rawSteps = Array.isArray(body.steps) ? body.steps : [];

  if (!name) return NextResponse.json({ error: "Campaign name is required" }, { status: 400 });
  if (linkedInAccountIds.length === 0) return NextResponse.json({ error: "Select at least one LinkedIn sender account" }, { status: 400 });
  if (!Number.isFinite(linkedInUserListId)) return NextResponse.json({ error: "Select a lead list" }, { status: 400 });

  const steps: HeyreachSeqStep[] = rawSteps
    .filter((s: { type?: string }) => s && STEP_TYPES.has(String(s.type)))
    .map((s: { type: string; message?: string; subject?: string; delayDays?: number }) => ({
      type: s.type as HeyreachSeqStep["type"],
      message: typeof s.message === "string" ? s.message : undefined,
      subject: typeof s.subject === "string" ? s.subject : undefined,
      delayDays: Number.isFinite(Number(s.delayDays)) ? Number(s.delayDays) : 0,
    }));
  if (steps.length === 0) return NextResponse.json({ error: "Add at least one sequence step" }, { status: 400 });

  const schedule: HeyreachSchedule = body.schedule && typeof body.schedule === "object"
    ? { ...HEYREACH_DEFAULT_SCHEDULE, ...body.schedule }
    : HEYREACH_DEFAULT_SCHEDULE;

  try {
    const created = await heyreachCreateCampaign({
      name,
      linkedInAccountIds,
      linkedInUserListId,
      steps,
      schedule,
      excludeContactedFromOtherCampaigns: !!body.excludeContactedFromOtherCampaigns,
      excludeHasOtherAccConversations: !!body.excludeHasOtherAccConversations,
      excludeContactedFromSenderInOtherCampaign: !!body.excludeContactedFromSenderInOtherCampaign,
    });

    const newId = Number((created as { id?: number })?.id);
    const projectId = String(body.projectId || "").trim();
    if (Number.isFinite(newId) && projectId) {
      await connectDB();
      await HeyreachLink.updateOne(
        { projectId },
        { $addToSet: { campaignIds: newId }, $set: { updatedAt: new Date(), updatedBy: actor } },
        { upsert: true },
      );
      invalidateCached(`heyreach-client-summary:${projectId}`);
    }
    invalidateCached("heyreach-all-campaigns");

    return NextResponse.json({ ok: true, campaign: created, id: Number.isFinite(newId) ? newId : null });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create campaign" }, { status: 400 });
  }
}
