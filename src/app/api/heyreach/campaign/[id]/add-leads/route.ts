import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { heyreachConfigured, heyreachAllLists, heyreachAddLeadsToList, normalizeLinkedInProfileUrl, type HeyreachLeadInput } from "@/lib/heyreach";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function canManage(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if ((await tenancyOf(e)).kind === "enterprise") return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  const r = u?.role || "";
  if (r === "superadmin" || r === "admin" || r === "pod") return true;
  return clientOwnsProject(e, projectId);
}

function splitName(full: string): { firstName: string; lastName: string } {
  const parts = String(full || "").trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaignId = Number(id);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = String(body.actor || "");
  const projectId = String(body.projectId || "").trim();
  if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "Invalid campaign id" }, { status: 400 });
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(await canManage(actor, projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!heyreachConfigured()) return NextResponse.json({ error: "LinkedIn engine not connected" }, { status: 400 });

  await connectDB();
  const link = await HeyreachLink.findOne({ projectId }).select("campaignIds").lean<{ campaignIds?: number[] }>();
  const campaignIds = (link?.campaignIds || []).filter((n) => Number.isFinite(n));
  if (!campaignIds.includes(campaignId)) return NextResponse.json({ error: "Campaign not assigned to this client" }, { status: 404 });

  const rawLeads = Array.isArray(body.leads) ? (body.leads as Array<Record<string, unknown>>) : [];
  const seen = new Set<string>();
  const leads: HeyreachLeadInput[] = [];
  let invalidCount = 0;
  for (const r of rawLeads) {
    const url = normalizeLinkedInProfileUrl(String(r.url || r.linkedin || r.profileUrl || ""));
    if (!url) { invalidCount++; continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    const { firstName, lastName } = splitName(String(r.name || ""));
    leads.push({ profileUrl: url, firstName, lastName });
  }
  if (leads.length === 0) return NextResponse.json({ error: "No valid LinkedIn profile URLs in the selected leads.", invalidCount }, { status: 400 });

  const lists = await heyreachAllLists();
  const list = lists.find((l) => (l.campaignIds || []).includes(campaignId));
  if (!list?.id) return NextResponse.json({ error: "This campaign has no lead list to add to. Open it in the LinkedIn engine first." }, { status: 400 });

  try {
    const res = await heyreachAddLeadsToList(list.id, leads);
    return NextResponse.json({ ok: true, listId: list.id, requested: leads.length, invalidCount, ...res });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to add leads" }, { status: 400 });
  }
}
