import { NextRequest, NextResponse } from "next/server";
import { isFreePlan } from "@/lib/enterprise/free-plan";
import { FREE_PLAN } from "@/lib/enterprise/pricing";
import MemberTarget from "@/lib/models/member-target";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { monthKeyOf } from "@/lib/enterprise/member-targets";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { sendMail } from "@/lib/mailer";
import { canAdministerCompany, canInviteToCompany, enterpriseActor, tabsForEnterpriseRole, ensureSdrProject, type EnterpriseRole } from "@/lib/enterprise/enterprise";

export const maxDuration = 30;


function escapeHtml(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function originFrom(req: NextRequest): string {
  const fromEnv = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const actor = await enterpriseActor((req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const pending = await UserModel.find({ companyId: actor.companyId, verified: false })
    .select("email name entRole createdAt").lean<Array<{ email: string; name?: string; entRole?: string; createdAt?: Date }>>();
  return NextResponse.json({ ok: true, pending, canInvite: actor.entRole === "ent_admin" });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  const requested = String(body.role || "sdr").trim().toLowerCase();
  const targetRole: EnterpriseRole = DATA_BUILDING_ONLY ? (requested === "ent_admin" ? "ent_admin" : "sdr") : requested === "ae" ? "ae" : "sdr";
  const actor = await canInviteToCompany(String(body.actor || "").toLowerCase().trim(), targetRole);
  if (!actor) {
    return NextResponse.json({
      error: targetRole === "ent_admin" || DATA_BUILDING_ONLY
        ? "Only a workspace admin can invite people"
        : targetRole === "ae"
        ? "Only the workspace admin or an SDR can add an account executive"
        : "Only the workspace admin can invite an SDR",
    }, { status: 403 });
  }

  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "").trim() || email.split("@")[0];
  const region = String(body.region || "").trim();
  const monthlyTarget = Number(body.monthlyTarget) || 0;
  const weeklyTarget = Number(body.weeklyTarget) || 0;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  }
  if (targetRole === "ae" && !region) {
    return NextResponse.json({ error: "An account executive needs a region — it decides which meetings they can see" }, { status: 400 });
  }

  await connectDB();
  const existing = await UserModel.findOne({ email }).lean<{ email: string; companyId?: string; accountType?: string; role?: string } | null>();
  if (!(existing && existing.companyId === actor.companyId) && await isFreePlan(actor.companyId)) {
    return NextResponse.json({ error: `The free plan includes ${FREE_PLAN.seats} seat. Upgrade to any paid plan for unlimited seats.`, code: "upgrade_required" }, { status: 402 });
  }
  if (existing && existing.companyId && existing.companyId !== actor.companyId) {
    return NextResponse.json({ error: "That person already belongs to another workspace" }, { status: 409 });
  }
  if (existing && existing.accountType !== "enterprise" && existing.role && existing.role !== "pod") {
    return NextResponse.json({ error: "That email is already used by another account and can't be added to this workspace" }, { status: 409 });
  }

  let reportsToAes: string[] | null = null;
  if (targetRole === "sdr") {
    const wanted = Array.from(new Set((Array.isArray(body.aes) ? body.aes : []).map((e: unknown) => String(e || "").toLowerCase().trim()).filter(Boolean))) as string[];
    if (wanted.length > 0) {
      const found = await UserModel.find({ email: { $in: wanted }, companyId: actor.companyId, accountType: "enterprise", entRole: "ae" })
        .select("email").lean<Array<{ email: string }>>();
      if (found.length !== wanted.length) {
        return NextResponse.json({ error: "Pick account executives from this company" }, { status: 400 });
      }
      reportsToAes = wanted;
    } else if (!existing && !DATA_BUILDING_ONLY) {
      const anyAe = await UserModel.exists({ companyId: actor.companyId, accountType: "enterprise", entRole: "ae" });
      if (anyAe) return NextResponse.json({ error: "Choose at least one account executive this SDR reports to" }, { status: 400 });
    }
  }

  const token = crypto.randomBytes(24).toString("hex");
  await DeletedSeedEmail.deleteOne({ email });
  await UserModel.updateOne(
    { email },
    {
      $set: {
        name,
        accountType: "enterprise",
        companyId: actor.companyId,
        entRole: targetRole,
        accessTabs: tabsForEnterpriseRole(targetRole),
        reportsTo: targetRole === "ae" ? actor.email : "",
        region,
        monthlyTarget,
        weeklyTarget,
        role: "pod",
        status: "approved",
        inviteToken: token,
        invitedBy: actor.email,
        invitedAt: new Date(),
        ...(reportsToAes ? { reportsToAes } : {}),
      },
      $setOnInsert: { verified: false, password: "" },
    },
    { upsert: true },
  );

  if (targetRole === "sdr") {
    await ensureSdrProject({ companyId: actor.companyId, email, name, region, monthlyTarget, weeklyTarget });
  }

  const url = `${originFrom(req)}/?invite=${token}`;
  const companyName = actor.company?.name || "your team";
  try {
    await sendMail({
      to: email,
      subject: `Join ${companyName} on Harvin`,
      html: `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5;color:#0f172a;background:#f8fafc;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
    <div style="background:#8B2E3A;padding:24px 28px;color:#fff">
      <p style="margin:0;font-size:12px;opacity:.85;letter-spacing:.04em;text-transform:uppercase;font-weight:700">${escapeHtml(companyName)}</p>
      <h1 style="margin:6px 0 0;font-size:22px;font-weight:700">You've been added to the team</h1>
    </div>
    <div style="padding:24px 28px">
      <p style="margin:0 0 12px">${escapeHtml(actor.name || actor.email)} has added you to <strong>${escapeHtml(companyName)}</strong> on Harvin as ${targetRole === "ent_admin" ? "an admin" : DATA_BUILDING_ONLY ? "a member" : targetRole === "ae" ? "an Account Executive" : "an SDR"}${region && targetRole !== "ent_admin" && !DATA_BUILDING_ONLY ? ` for ${escapeHtml(region)}` : ""}.</p>
      ${monthlyTarget && targetRole !== "ent_admin" && !DATA_BUILDING_ONLY ? `<p style="margin:0 0 12px">Your monthly target is <strong>${monthlyTarget}</strong> meetings${region ? ` for <strong>${escapeHtml(region)}</strong>` : ""}.</p>` : ""}
      <p style="margin:0 0 18px"><a href="${url}" style="display:inline-block;background:#8B2E3A;color:#fff;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:8px">Set up your account &rarr;</a></p>
      <p style="margin:0;font-size:11px;font-family:ui-monospace,Menlo,monospace;color:#475569;word-break:break-all">${url}</p>
    </div>
  </div></body></html>`,
    });
  } catch (e) {
    return NextResponse.json({
      error: `Saved the team member, but the invite email failed: ${e instanceof Error ? e.message : "send error"}`,
      invited: true,
    }, { status: 502 });
  }

  return NextResponse.json({ ok: true, invited: email, role: targetRole, companyId: actor.companyId });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  await connectDB();

  const admin = await canAdministerCompany(String(body.actor || "").toLowerCase().trim());
  const actor = admin || await enterpriseActor(String(body.actor || "").toLowerCase().trim());
  if (!actor) return NextResponse.json({ error: "Only the workspace admin can change targets" }, { status: 403 });

  const target = await UserModel.findOne({ email, companyId: actor.companyId })
    .select("entRole reportsTo")
    .lean<{ entRole?: string; reportsTo?: string } | null>();
  if (!target) return NextResponse.json({ error: "Not part of your company" }, { status: 404 });

  const managesThisAe = actor.entRole === "sdr"
    && target.entRole === "ae"
    && String(target.reportsTo || "").toLowerCase() === actor.email.toLowerCase();
  if (!admin && !managesThisAe) {
    return NextResponse.json({ error: "You can only change the region of an AE you added" }, { status: 403 });
  }

  const set: Record<string, unknown> = {};
  if (body.region !== undefined) set.region = String(body.region || "").trim();
  if (admin) {
    if (body.monthlyTarget !== undefined) set.monthlyTarget = Number(body.monthlyTarget) || 0;
    if (body.weeklyTarget !== undefined) set.weeklyTarget = Number(body.weeklyTarget) || 0;
    if (body.entRole === "ent_admin" || body.entRole === "sdr" || body.entRole === "ae") {
      set.entRole = body.entRole;
      set.accessTabs = tabsForEnterpriseRole(body.entRole);
    }
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: "nothing to update" }, { status: 400 });

  const r = await UserModel.updateOne({ email, companyId: actor.companyId }, { $set: set });
  if (!r.matchedCount) return NextResponse.json({ error: "Not part of your company" }, { status: 404 });

  if (admin && body.monthlyTarget !== undefined) {
    const role = await UserModel.findOne({ email, companyId: actor.companyId }).select("entRole").lean<{ entRole?: string } | null>();
    if (role?.entRole === "sdr" || role?.entRole === "ae") {
      const month = monthKeyOf();
      const existing = await MemberTarget.findOne({ companyId: actor.companyId, email, month }).select("revenue").lean<{ revenue?: number } | null>();
      await MemberTarget.updateOne(
        { companyId: actor.companyId, email, month },
        { $set: { role: role.entRole, meetings: Number(body.monthlyTarget) || 0, revenue: Number(existing?.revenue) || 0, updatedBy: actor.email } },
        { upsert: true },
      ).catch(() => undefined);
    }
  }

  const after = await UserModel.findOne({ email }).select("name region monthlyTarget weeklyTarget entRole")
    .lean<{ name?: string; region?: string; monthlyTarget?: number; weeklyTarget?: number; entRole?: string } | null>();
  if (after && after.entRole !== "ae") {
    await ensureSdrProject({
      companyId: actor.companyId, email, name: after.name || email.split("@")[0],
      region: after.region, monthlyTarget: after.monthlyTarget, weeklyTarget: after.weeklyTarget,
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, email, updated: Object.keys(set) });
}
