import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import LeadsSheet from "@/lib/models/leads-sheet";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addLeadsToCampaign, type SmartleadLeadInput } from "@/lib/smartlead";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function findFirstByPattern(extras: Record<string, unknown>, patterns: RegExp[]): string {
  for (const [k, v] of Object.entries(extras || {})) {
    if (v == null) continue;
    for (const p of patterns) {
      if (p.test(k)) return String(v);
    }
  }
  return "";
}

function detectEmail(extras: Record<string, unknown>): string {
  const guess = findFirstByPattern(extras, [/email/i]);
  if (guess && EMAIL_RE.test(guess.trim())) return guess.trim().toLowerCase();
  for (const v of Object.values(extras || {})) {
    const s = String(v || "").trim();
    if (EMAIL_RE.test(s)) return s.toLowerCase();
  }
  return "";
}

function domainOf(email: string): string {
  const at = email.indexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase();
}

function normalizeDomain(d: string): string {
  return d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim();
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const smartleadCampaignId = String(body.smartleadCampaignId || "").trim();
  const rawDomains: string[] = Array.isArray(body.domains) ? body.domains : [];
  const domains = new Set(rawDomains.map((d) => normalizeDomain(String(d))).filter(Boolean));
  const rawEmails: string[] = Array.isArray(body.emails) ? body.emails : [];
  const emailFilter = new Set(rawEmails.map((e) => String(e).toLowerCase().trim()).filter(Boolean));
  if (!projectId || !smartleadCampaignId || (domains.size === 0 && emailFilter.size === 0)) {
    return NextResponse.json({ error: "projectId, smartleadCampaignId, and at least one domain or email are required" }, { status: 400 });
  }

  await connectDB();
  const sheet = await LeadsSheet.findOne({ projectId }).lean<{
    rows?: Array<{ id: string; extras?: Record<string, unknown> }>;
  }>();
  const rows = sheet?.rows || [];

  const leads: SmartleadLeadInput[] = [];
  const seen = new Set<string>();
  const matchedDomains = new Set<string>();
  const matchedRowIds: string[] = [];
  for (const r of rows) {
    const extras = (r.extras || {}) as Record<string, unknown>;
    const email = detectEmail(extras);
    if (!email) continue;
    const d = domainOf(email);
    if (domains.size > 0 && !domains.has(d)) continue;
    if (emailFilter.size > 0 && !emailFilter.has(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    matchedDomains.add(d);
    if (r.id) matchedRowIds.push(r.id);
    const first = findFirstByPattern(extras, [/first.?name/i, /^fname$/i, /given/i]);
    const last = findFirstByPattern(extras, [/last.?name/i, /^lname$/i, /surname/i]);
    const company = findFirstByPattern(extras, [/company.?name/i, /^company$/i, /organi[sz]ation/i, /account/i]);
    const phone = findFirstByPattern(extras, [/phone/i]);
    const website = findFirstByPattern(extras, [/website/i, /^url$/i, /^domain$/i]);
    const linkedin = findFirstByPattern(extras, [/linkedin/i]);
    leads.push({
      email,
      first_name: first || undefined,
      last_name: last || undefined,
      company_name: company || undefined,
      phone_number: phone || undefined,
      website: website || undefined,
      linkedin_profile: linkedin || undefined,
    });
  }

  if (leads.length === 0) {
    return NextResponse.json({
      ok: false,
      error: "No leads found in this client's leads list that match the selected account domains. Upload or sync leads for these accounts first.",
      matchedDomains: 0,
      requestedDomains: domains.size,
      pushed: 0,
    }, { status: 422 });
  }

  try {
    const result = await addLeadsToCampaign(smartleadCampaignId, leads);

    // Mark the matched accounts + leads as in-campaign so the Lead Building tabs
    // reflect real launches (not just a sheet column). Stored durably so a sheet
    // re-sync keeps it (account-lead-map preserves the per-lead campaign data).
    const campaignName = String(body.campaignName || "").trim();
    const nameSet = campaignName ? { [`campaignNames.${smartleadCampaignId}`]: campaignName } : {};
    await Promise.all([
      ProjectAccount.updateMany(
        { projectId, domain: { $in: Array.from(matchedDomains) } },
        { $addToSet: { campaignIds: smartleadCampaignId }, $set: { inCampaignAt: new Date(), ...nameSet } },
      ).catch(() => {}),
      matchedRowIds.length > 0
        ? AccountLeadLink.updateMany(
            { projectId, leadRowId: { $in: matchedRowIds } },
            { $addToSet: { campaignIds: smartleadCampaignId }, $set: { inCampaignAt: new Date(), ...nameSet } },
          ).catch(() => {})
        : Promise.resolve(),
    ]);

    return NextResponse.json({
      ok: true,
      matchedDomains: matchedDomains.size,
      requestedDomains: domains.size,
      pushed: leads.length,
      result,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
