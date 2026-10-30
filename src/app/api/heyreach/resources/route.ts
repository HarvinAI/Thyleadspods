import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { heyreachConfigured, heyreachAllSenders, heyreachAllLists } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function role(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if ((await tenancyOf(e)).kind === "enterprise") return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (actor && (await tenancyOf(actor)).kind === "enterprise") return NextResponse.json({ configured: false, senders: [], lists: [] });
  const r = await role(actor);
  if (r !== "superadmin" && r !== "admin" && r !== "pod") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, senders: [], lists: [] });

  const [senders, lists] = await Promise.all([
    wrap("heyreach-senders", 60_000, () => heyreachAllSenders()),
    wrap("heyreach-lists", 60_000, () => heyreachAllLists()),
  ]);
  return NextResponse.json({
    configured: true,
    senders: senders.map((s) => ({
      id: s.id,
      name: [s.firstName, s.lastName].filter(Boolean).join(" ") || s.emailAddress || `Account ${s.id}`,
      email: s.emailAddress || "",
      isActive: !!s.isActive,
      authIsValid: !!s.authIsValid,
      activeCampaigns: s.activeCampaigns || 0,
      profileUrl: s.profileUrl || "",
    })),
    lists: lists.map((l) => ({ id: l.id, name: l.name, count: l.totalItemsCount || 0 })),
  });
}
