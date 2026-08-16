import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { PORTAL_EMAIL_DOMAIN } from "@/lib/client-portal-user";

export const dynamic = "force-dynamic";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

function mapStatus(s: string): string {
  const v = (s || "").toUpperCase();
  if (v.includes("COMPLET")) return "completed";
  if (v.includes("ACTIVE") || v.includes("RUNNING") || v.includes("START")) return "active";
  if (v.includes("PAUSE") || v.includes("STOP")) return "paused";
  if (v.includes("DRAFT")) return "planning";
  return "planning";
}

const PROJECT_ID = "p1";
const CLIENT_EMAIL = `thyleads@${PORTAL_EMAIL_DOMAIN}`;
const CLIENT_NAME = "Thyleads";
const DEFAULT_PASSWORD = "client123";
const PORTAL_TABS = ["meetings", "campaigns", "inbox", "accounts", "leads", "watchlist", "reports", "onboarding", "team", "orgmembers"];

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isSuperadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const out: Record<string, unknown> = {};

  // 1. Recover the 38 campaigns from the surviving master-leads:p1 cache.
  const cache = await SmartleadCache.findOne({ path: `master-leads:${PROJECT_ID}` }).lean<{ data?: { campaigns?: Array<{ id?: number; name?: string; status?: string }> } }>();
  const campaigns = Array.isArray(cache?.data?.campaigns) ? cache!.data!.campaigns! : [];
  out.campaignsFromCache = campaigns.length;

  // 2. Lift the tombstone on the portal login so it can be recreated.
  const del = await DeletedSeedEmail.deleteOne({ email: CLIENT_EMAIL });
  out.tombstoneRemoved = del.deletedCount || 0;

  // 3. Recreate the project (upsert bypasses required-field validators).
  await Project.updateOne(
    { id: PROJECT_ID },
    {
      $set: { clientName: CLIENT_NAME, clientPortalTabs: PORTAL_TABS, archived: false },
      $setOnInsert: { id: PROJECT_ID, clientId: "thyleads", assignedPod: "" },
    },
    { upsert: true },
  );
  out.projectRestored = true;

  // 4. Recreate the portal login (org admin). Keep an existing password if present.
  const existing = await UserModel.findOne({ email: CLIENT_EMAIL }).select("_id password").lean<{ _id: unknown; password?: string }>();
  const pwHash = existing?.password || await bcrypt.hash(DEFAULT_PASSWORD, 10);
  await UserModel.updateOne(
    { email: CLIENT_EMAIL },
    {
      $set: { name: CLIENT_NAME, role: "client", projectId: PROJECT_ID, orgId: PROJECT_ID, orgRole: "org_admin", status: "approved", verified: true, password: pwHash },
    },
    { upsert: true },
  );
  out.loginRestored = CLIENT_EMAIL;
  out.passwordSet = existing?.password ? "kept-existing" : DEFAULT_PASSWORD;

  // 5. Re-link every campaign and queue a snapshot sync from Smartlead.
  let linked = 0;
  for (const c of campaigns) {
    const sid = Number(c.id);
    if (!sid) continue;
    const localId = `${PROJECT_ID}-c${sid}`;
    await ClientCampaign.updateOne(
      { id: localId },
      {
        $set: { projectId: PROJECT_ID, clientName: CLIENT_NAME, name: c.name || `Campaign ${sid}`, status: mapStatus(c.status || ""), smartleadCampaignId: sid, archived: false, createdBy: "recovery" },
      },
      { upsert: true },
    );
    await CampaignSnapshot.updateOne(
      { localId },
      { $set: { localId, smartleadCampaignId: sid, projectId: PROJECT_ID, requestedAt: new Date() } },
      { upsert: true },
    );
    linked++;
  }
  out.campaignsLinked = linked;

  return NextResponse.json({ ok: true, ...out, note: "Campaign snapshots + inbox will populate from Smartlead via background sync over the next few minutes." });
}
