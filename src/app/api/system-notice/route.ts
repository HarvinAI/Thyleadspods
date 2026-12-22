import { createHash, randomUUID, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import SystemNoticeModel from "@/lib/models/system-notice";
import { DEFAULT_NOTICE_MINUTES, isNoticeReason, type SystemNotice } from "@/lib/system-notice";

export const dynamic = "force-dynamic";

const KEY = "deploy";
const TTL = 10_000;
const MAX_MINUTES = 120;
let held: { at: number; notice: SystemNotice | null } | null = null;
let loading: Promise<SystemNotice | null> | null = null;

const live = (n: SystemNotice | null) => (n && Date.parse(n.until) > Date.now() ? n : null);

async function load(): Promise<SystemNotice | null> {
  await connectDB();
  const d = await SystemNoticeModel.findOne({ key: KEY }).maxTimeMS(3_000).lean<{ noticeId?: string; reason?: string; until?: Date | null } | null>();
  const notice = d?.until && d.noticeId ? { id: d.noticeId, reason: isNoticeReason(d.reason) ? d.reason : "update" as const, until: new Date(d.until).toISOString() } : null;
  held = { at: Date.now(), notice };
  return notice;
}

function fromDeployScript(req: NextRequest): boolean {
  const uri = process.env.MONGO_URI;
  const given = req.headers.get("x-deploy-key") || "";
  if (!uri || !given) return false;
  const want = createHash("sha256").update(`deploy-notice:${uri}`).digest();
  const got = Buffer.from(given, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET() {
  if (held && Date.now() - held.at < TTL) return NextResponse.json({ notice: live(held.notice) });
  loading ||= load().finally(() => { loading = null; });
  try {
    return NextResponse.json({ notice: live(await loading) });
  } catch {
    return NextResponse.json({ error: "Couldn't check for notices." }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; on?: boolean; reason?: string; minutes?: number };
  const script = fromDeployScript(req);
  const actor = script ? "deploy script" : String(body.actor || "").toLowerCase().trim();
  if (!script && (await actorRole(actor)) !== "superadmin") return NextResponse.json({ error: "Only a superadmin can change this notice." }, { status: 403 });
  if (typeof body.on !== "boolean") return NextResponse.json({ error: "Say whether to show or hide the notice." }, { status: 400 });
  const minutes = Math.max(1, Math.min(MAX_MINUTES, Math.round(Number(body.minutes) || DEFAULT_NOTICE_MINUTES)));
  const now = new Date();
  const set = body.on
    ? { noticeId: randomUUID(), reason: isNoticeReason(body.reason) ? body.reason : "update", startedAt: now, until: new Date(now.getTime() + minutes * 60_000), by: actor }
    : { until: null, by: actor };
  try {
    await connectDB();
    await SystemNoticeModel.updateOne({ key: KEY }, { $set: set }, { upsert: true });
    return NextResponse.json({ ok: true, notice: live(await load()) });
  } catch {
    return NextResponse.json({ error: "Couldn't save the notice. Try again." }, { status: 503 });
  }
}
