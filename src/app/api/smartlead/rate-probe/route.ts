import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { probeSmartleadRateHeaders, probeSmartleadBurst } from "@/lib/smartlead";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  const burst = Number(req.nextUrl.searchParams.get("burst") || 0);
  try {
    if (burst > 0) {
      const result = await probeSmartleadBurst(burst);
      return NextResponse.json({ ok: true, mode: "burst", result });
    }
    const path = req.nextUrl.searchParams.get("path") || undefined;
    const { status, headers, bodySnippet } = await probeSmartleadRateHeaders(path);
    const rateHeaders = Object.fromEntries(
      Object.entries(headers).filter(([k]) => /ratelimit|rate-limit|retry|quota|x-rate/i.test(k)),
    );
    return NextResponse.json({ ok: true, mode: "headers", status, rateHeaders, bodySnippet, allHeaders: headers });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "probe failed" }, { status: 502 });
  }
}
