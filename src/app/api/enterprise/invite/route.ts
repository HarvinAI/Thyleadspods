import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { sendMail } from "@/lib/mailer";
import { canAdministerCompany, canInviteToCompany, enterpriseActor, tabsForEnterpriseRole, ensureSdrProject, type EnterpriseRole } from "@/lib/enterprise";

export const maxDuration = 30;

// The sales/SDR head adding people to their own workspace.
//
// Distinct from the agency's /api/org/invite, which adds a viewer to a CLIENT project.
// Here the invitee becomes a member of the company itself, with their own targets and
// their own book of meetings.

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

  // Two kinds of person get added here, and they are added by different people. The head
  // of sales adds SDRs; an SDR adds the AEs who work the meetings they book. Anything
  // else — an SDR minting another SDR, or an admin — is refused.
  const requested = String(body.role || "sdr").trim().toLowerCase();
  const targetRole: EnterpriseRole = requested === "ae" ? "ae" : "sdr";
  const actor = await canInviteToCompany(String(body.actor || "").toLowerCase().trim(), targetRole);
  if (!actor) {
    return NextResponse.json({
      error: targetRole === "ae"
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
  // An AE's region is not decoration — it IS the filter deciding which meetings they can
  // open. Without one they would either see everything or nothing, and both are wrong.
  if (targetRole === "ae" && !region) {
    return NextResponse.json({ error: "An account executive needs a region — it decides which meetings they can see" }, { status: 400 });
  }

  await connectDB();
  const existing = await UserModel.findOne({ email }).lean<{ email: string; companyId?: string; accountType?: string } | null>();
  if (existing && existing.companyId && existing.companyId !== actor.companyId) {
    return NextResponse.json({ error: "That person already belongs to another workspace" }, { status: 409 });
  }

  const token = crypto.randomBytes(24).toString("hex");
  await UserModel.updateOne(
    { email },
    {
      $set: {
        name,
        accountType: "enterprise",
        companyId: actor.companyId,
        entRole: targetRole,
        accessTabs: tabsForEnterpriseRole(targetRole),
        // Who put them on this patch. An AE added by an SDR reports to that SDR; it is
        // how the SDR's own Members view knows which AEs are theirs to manage.
        reportsTo: targetRole === "ae" ? actor.email : "",
        region,
        monthlyTarget,
        weeklyTarget,
        role: "pod",
        status: "approved",
        inviteToken: token,
        invitedBy: actor.email,
        invitedAt: new Date(),
      },
      // An invited SDR sets their own password on first sign-in; nothing is issued here.
      $setOnInsert: { verified: false, password: "" },
    },
    { upsert: true },
  );

  // Only an SDR gets a project. An AE works meetings that already exist inside their
  // region — giving them a book of their own would put them among their own SDR's reports
  // on the Team Overview, which is not what they are.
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
    <div style="background:#C94C1E;padding:24px 28px;color:#fff">
      <p style="margin:0;font-size:12px;opacity:.85;letter-spacing:.04em;text-transform:uppercase;font-weight:700">${escapeHtml(companyName)}</p>
      <h1 style="margin:6px 0 0;font-size:22px;font-weight:700">You've been added to the team</h1>
    </div>
    <div style="padding:24px 28px">
      <p style="margin:0 0 12px">${escapeHtml(actor.name || actor.email)} has added you to <strong>${escapeHtml(companyName)}</strong> on Harvin as ${targetRole === "ae" ? "an Account Executive" : "an SDR"}${region ? ` for ${escapeHtml(region)}` : ""}.</p>
      ${monthlyTarget ? `<p style="margin:0 0 12px">Your monthly target is <strong>${monthlyTarget}</strong> meetings${region ? ` for <strong>${escapeHtml(region)}</strong>` : ""}.</p>` : ""}
      <p style="margin:0 0 18px"><a href="${url}" style="display:inline-block;background:#C94C1E;color:#fff;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:8px">Set up your account &rarr;</a></p>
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

/** Update an SDR's region or targets — or move an AE onto a different region. */
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  await connectDB();

  // The head of sales may change anything about anyone. An SDR may change the region of
  // an AE they added — reassigning their patch is the whole point of the relationship —
  // and nothing else: not targets, not roles, not somebody else's AE.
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
      // Promotion must move the tab grant with it, or a new head keeps an SDR's surface.
      set.accessTabs = tabsForEnterpriseRole(body.entRole);
    }
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: "nothing to update" }, { status: 400 });

  const r = await UserModel.updateOne({ email, companyId: actor.companyId }, { $set: set });
  if (!r.matchedCount) return NextResponse.json({ error: "Not part of your company" }, { status: 404 });

  // Mirror the change onto their project row, which is what the table actually reads.
  const after = await UserModel.findOne({ email }).select("name region monthlyTarget weeklyTarget entRole")
    .lean<{ name?: string; region?: string; monthlyTarget?: number; weeklyTarget?: number; entRole?: string } | null>();
  // An AE has no project to mirror onto, and creating one here would file them among their
  // own SDR's reports on the Team Overview.
  if (after && after.entRole !== "ae") {
    await ensureSdrProject({
      companyId: actor.companyId, email, name: after.name || email.split("@")[0],
      region: after.region, monthlyTarget: after.monthlyTarget, weeklyTarget: after.weeklyTarget,
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, email, updated: Object.keys(set) });
}
