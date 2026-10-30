import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { heyreachConfigured, heyreachCampaignLeads, heyreachAllSenders } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function canRead(email: string, projectId: string): Promise<boolean> {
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

function pick(o: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) { const v = o[k]; if (typeof v === "string" && v.trim()) return v.trim(); if (typeof v === "number" && Number.isFinite(v)) return String(v); }
  return "";
}
function pickObj(o: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  for (const k of keys) { const v = o[k]; if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>; }
  return {};
}
function humanize(s: string): string {
  if (!s) return "";
  return s.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
const ACTION_LABELS: Record<string, string> = {
  CONNECTION_REQUEST: "Connection Request sent",
  MESSAGE: "Message sent",
  INMAIL: "InMail sent",
  VIEW_PROFILE: "Profile viewed",
  FOLLOW: "Followed",
  LIKE_POST: "Post liked",
};
const ISSUE_RE = /already connect|failed|fail|skip|error|excluded|exclude|bounce|invalid|blocked|not sent|declined|withdrawn|unable/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaignId = Number(id);
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const offset = Math.max(0, Number(req.nextUrl.searchParams.get("offset") || 0));
  const limit = Math.min(50, Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 25)));
  if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "Invalid campaign id" }, { status: 400 });
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(await canRead(actor, projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const link = await HeyreachLink.findOne({ projectId }).lean<{ campaignIds?: number[] }>();
  const campaignIds = (link?.campaignIds || []).filter((n) => Number.isFinite(n));
  if (!campaignIds.includes(campaignId)) return NextResponse.json({ error: "Campaign not assigned to this client" }, { status: 404 });
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, items: [], totalCount: 0 });

  const payload = await wrap(`heyreach-campaign-leads:${campaignId}:${offset}:${limit}`, 45_000, async () => {
    const [page, senders] = await Promise.all([
      heyreachCampaignLeads(campaignId, offset, limit),
      wrap("heyreach-all-senders", 60_000, () => heyreachAllSenders()),
    ]);
    const senderName = (aid: number): string => {
      const s = senders.find((x) => x.id === aid);
      return s ? ([s.firstName, s.lastName].filter(Boolean).join(" ") || s.emailAddress || `#${aid}`) : "";
    };

    const items = page.items.map((raw) => {
      const profile = pickObj(raw, ["correspondentProfile", "profile", "lead", "linkedInUserProfile"]);
      const p = Object.keys(profile).length ? profile : raw;
      const first = pick(p, ["firstName", "first_name"]);
      const last = pick(p, ["lastName", "last_name"]);
      const name = [first, last].filter(Boolean).join(" ") || pick(p, ["fullName", "name"]) || "LinkedIn lead";
      const aid = Number(pick(raw, ["linkedInAccountId", "senderId", "accountId"]) || 0);

      const actionType = pick(raw, ["lastActionType", "lastStepType", "currentStepType", "lastAction"]);
      const lastAction = ACTION_LABELS[actionType] || humanize(actionType) || pick(raw, ["lastActionName", "lastActivity"]);
      const lastActionAt = pick(raw, ["lastActionTime", "lastActionAt", "lastActivityTime", "lastActivityAt", "updatedTime", "creationTime"]);

      const reason = pick(raw, ["failReason", "skipReason", "statusReason", "reason", "note", "errorMessage"]);
      const statusRaw = pick(raw, ["status", "leadStatus", "campaignLeadStatus", "progressStatus", "connectionStatus", "state"]);
      const progress = reason || humanize(statusRaw);
      const tagsArr = Array.isArray(raw.tags) ? (raw.tags as unknown[]).map((t) => (typeof t === "string" ? t : pick((t || {}) as Record<string, unknown>, ["name", "tag"]))).filter(Boolean) as string[] : [];

      return {
        name,
        headline: pick(p, ["headline", "occupation", "position", "title"]),
        company: pick(p, ["companyName", "company", "organizationName"]),
        profileUrl: pick(p, ["profileUrl", "linkedInUrl", "linkedin_url", "publicUrl"]),
        imageUrl: pick(p, ["profilePictureUrl", "imageUrl", "avatarUrl", "profileImageUrl"]),
        sender: aid ? senderName(aid) : "",
        progress,
        issue: ISSUE_RE.test(`${reason} ${statusRaw}`),
        lastAction,
        lastActionAt: lastActionAt || null,
        tags: tagsArr,
      };
    });

    return { configured: true, items, totalCount: page.totalCount || items.length, offset, limit };
  });

  return NextResponse.json(payload);
}
