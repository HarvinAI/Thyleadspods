import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addLeadsToCampaign, fetchCampaignLeads, type SmartleadLeadInput } from "@/lib/smartlead";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { seedEnrolments } from "@/lib/execution/enrolment";
import { filterSuppressed } from "@/lib/execution/suppression";
import { harvinCampaignFor } from "@/lib/execution/spec-writer";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function isEmail(s: unknown): s is string {
  return typeof s === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

function normalizeLeads(raw: unknown): SmartleadLeadInput[] {
  if (!Array.isArray(raw)) return [];
  const out: SmartleadLeadInput[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const email = String(o.email || "").trim().toLowerCase();
    if (!isEmail(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({
      email,
      first_name: o.first_name ? String(o.first_name) : undefined,
      last_name: o.last_name ? String(o.last_name) : undefined,
      company_name: o.company_name ? String(o.company_name) : undefined,
      phone_number: o.phone_number ? String(o.phone_number) : undefined,
      website: o.website ? String(o.website) : undefined,
      location: o.location ? String(o.location) : undefined,
      linkedin_profile: o.linkedin_profile ? String(o.linkedin_profile) : undefined,
      company_url: o.company_url ? String(o.company_url) : undefined,
      custom_fields: o.custom_fields && typeof o.custom_fields === "object" ? (o.custom_fields as Record<string, string>) : undefined,
    });
  }
  return out;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role) && !(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const limit = Number(req.nextUrl.searchParams.get("limit")) || 100;
  const offset = Number(req.nextUrl.searchParams.get("offset")) || 0;
  try {
    const resp = await fetchCampaignLeads(id, { limit, offset });
    return NextResponse.json(resp);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", data: [] }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role) && !(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const leads = normalizeLeads(body.leads);
  if (leads.length === 0) {
    return NextResponse.json({ error: "No valid leads (email is required)" }, { status: 400 });
  }

  // Suppression is checked here, in Harvin, before anything reaches a provider — an
  // unsubscribe has to be honoured whichever vendor is doing the sending.
  const owner = await harvinCampaignFor(id);
  const { allowed, blocked } = await filterSuppressed(leads, owner?.projectId);
  if (allowed.length === 0) {
    return NextResponse.json({ error: `All ${blocked.length} lead(s) are on the suppression list.`, suppressed: blocked.length }, { status: 400 });
  }

  // Record the enrolment in Harvin first: if the provider call fails, or the provider is
  // replaced tomorrow, Harvin still knows who belongs to this campaign.
  if (owner) {
    void seedEnrolments({
      harvinId: owner.id,
      projectId: owner.projectId,
      leads: allowed.map((l) => ({
        email: l.email,
        firstName: (l as { first_name?: string }).first_name || "",
        lastName: (l as { last_name?: string }).last_name || "",
        companyName: (l as { company_name?: string }).company_name || "",
      })),
    }).catch(() => undefined);
  }
  // Push to the sending platform in the BACKGROUND and return immediately, so
  // importing thousands of leads is instant for the user and never times out
  // (which previously returned an HTML 502 → "Unexpected token '<'" in the UI).
  // addLeadsToCampaign batches by 1000 and retries through the rate limiter.
  const settings = body.settings || undefined;
  void addLeadsToCampaign(id, allowed, settings)
    .then((r) => console.log(`[import] campaign ${id}: pushed ${allowed.length} leads`, JSON.stringify(r).slice(0, 200)))
    .catch((e) => console.error(`[import] campaign ${id} push failed:`, e instanceof Error ? e.message : e));
  return NextResponse.json({ ok: true, submitted: allowed.length, suppressed: blocked.length, background: true });
}
