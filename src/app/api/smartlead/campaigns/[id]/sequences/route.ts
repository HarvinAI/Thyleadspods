import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addSmartleadSequences, fetchCampaignSequences, invalidateSmartleadCache } from "@/lib/smartlead";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const sequences = await fetchCampaignSequences(id);
    return NextResponse.json({ sequences });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error", sequences: [] }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const steps = Array.isArray(body.steps) ? body.steps : [];
  const cleaned = steps
    .map((s: Record<string, unknown>, i: number) => ({
      step: Number(s.step) || i + 1,
      delayDays: Math.max(0, Number(s.delayDays) || 0),
      subject: String(s.subject || "").trim(),
      body: String(s.body || "").trim(),
    }))
    .filter((s: { subject: string; body: string }) => s.subject || s.body);
  if (cleaned.length === 0) {
    return NextResponse.json({ error: "At least one sequence step with subject or body is required" }, { status: 400 });
  }
  try {
    await addSmartleadSequences(Number(id), cleaned);
    void invalidateSmartleadCache(`/campaigns/${id}/sequences`).catch(() => undefined);
    try {
      await connectDB();
      await CampaignSnapshot.updateOne({ smartleadCampaignId: Number(id) }, { $set: { requestedAt: new Date() } });
    } catch { /* snapshot re-sync is best-effort */ }
    return NextResponse.json({ ok: true, saved: cleaned.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error" }, { status: 502 });
  }
}
