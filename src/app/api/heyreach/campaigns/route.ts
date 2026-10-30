import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import {
  heyreachConfigured,
  heyreachCampaigns,
  heyreachCreateCampaign,
  heyreachCreateList,
  heyreachAddLeadsToList,
  parseLeadLine,
  heyreachStartCampaign,
  heyreachPauseCampaign,
  heyreachResumeCampaign,
  HEYREACH_DEFAULT_SCHEDULE,
  type HeyreachSeqStep,
  type HeyreachSchedule,
  type HeyreachLeadInput,
} from "@/lib/heyreach";
import { invalidateCached } from "@/lib/server-cache";
import { isDemoProject } from "@/lib/thyleads/demo-data";
import { demoLinkedInCampaignList } from "@/lib/enterprise/demo-linkedin";

export const dynamic = "force-dynamic";

async function isStaff(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if ((await tenancyOf(e)).kind === "enterprise") return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return ["superadmin", "admin", "pod"].includes(u?.role || "");
}

async function role(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if ((await tenancyOf(e)).kind === "enterprise") return "";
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
  if (isDemoProject(req.nextUrl.searchParams.get("projectId"))) {
    return NextResponse.json(demoLinkedInCampaignList());
  }
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, items: [] });
  const offset = Number(req.nextUrl.searchParams.get("offset") || 0);
  const limit = Number(req.nextUrl.searchParams.get("limit") || 50);
  try {
    const data = await heyreachCampaigns({ offset, limit });
    return NextResponse.json({ configured: true, ...(data as object) });
  } catch (e) {
    return NextResponse.json({ configured: true, items: [], error: e instanceof Error ? e.message : "LinkedIn platform error" });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const r = await role(actor);
  const action = String(body.action || "create");
  const isAdmin = r === "superadmin" || r === "admin";
  const canCreate = isAdmin || r === "pod";
  const isCreateFlow = action === "create" || action === "createList" || action === "addLeads";
  if (!(isCreateFlow ? canCreate : isAdmin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!heyreachConfigured()) return NextResponse.json({ error: "LinkedIn is not connected" }, { status: 400 });

  if (action === "pause" || action === "resume" || action === "start") {
    const campaignId = Number(body.campaignId);
    if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "campaignId required" }, { status: 400 });
    try {
      if (action === "pause") await heyreachPauseCampaign(campaignId);
      else if (action === "resume") await heyreachResumeCampaign(campaignId);
      else await heyreachStartCampaign(campaignId);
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

  if (action === "addLeads") {
    const listId = Number(body.listId);
    if (!Number.isFinite(listId)) return NextResponse.json({ error: "listId required" }, { status: 400 });
    const lines = String(body.profileUrls || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const seen = new Set<string>();
    const leads: HeyreachLeadInput[] = [];
    let invalidCount = 0;
    let noNameCount = 0;
    for (const line of lines) {
      const parsed = parseLeadLine(line);
      if (!parsed) continue;
      if ("error" in parsed) { if (parsed.error === "nourl") invalidCount++; else noNameCount++; continue; }
      if (seen.has(parsed.profileUrl)) continue;
      seen.add(parsed.profileUrl);
      leads.push(parsed);
    }
    if (leads.length === 0) {
      const why = noNameCount > 0
        ? "Add a name to each line: First Last, https://www.linkedin.com/in/username"
        : "No valid LinkedIn profile URLs found. Use full links like https://www.linkedin.com/in/username";
      return NextResponse.json({ error: why, invalidCount, noNameCount }, { status: 400 });
    }
    try {
      const res = await heyreachAddLeadsToList(listId, leads);
      invalidateCached("heyreach-lists");
      return NextResponse.json({ ok: true, ...res, requested: leads.length, invalidCount, noNameCount });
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

    const c = created as { campaignId?: number; id?: number };
    const newId = Number(c?.campaignId ?? c?.id);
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

    let launched = false;
    let launchError = "";
    if (body.launch && Number.isFinite(newId)) {
      try { await heyreachStartCampaign(newId); launched = true; }
      catch (e) { launchError = e instanceof Error ? e.message : "Could not start campaign"; }
    }

    return NextResponse.json({ ok: true, campaign: created, id: Number.isFinite(newId) ? newId : null, launched, launchError });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create campaign" }, { status: 400 });
  }
}
