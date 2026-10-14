import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { busyFor, connectionFor } from "@/lib/enterprise/ae-calendar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const aeEmail = String(sp.get("ae") || "").toLowerCase().trim();
  await connectDB();
  const ae = await UserModel.findOne({ email: aeEmail, companyId: me.companyId, entRole: "ae" }).select("email name").lean<{ email: string; name?: string } | null>();
  if (!ae) return NextResponse.json({ error: "That AE isn't part of your company" }, { status: 404 });
  const from = Number(sp.get("from")) || Date.now();
  const to = Math.min(Number(sp.get("to")) || from + 14 * 86_400_000, from + 62 * 86_400_000);
  const conn = await connectionFor(ae.email);
  if (!conn) return NextResponse.json({ connected: false, busy: [] });
  try {
    const busy = await busyFor(ae.email, from, to);
    return NextResponse.json({ connected: true, busy: busy || [] });
  } catch (e) {
    return NextResponse.json({ connected: true, busy: [], error: e instanceof Error ? e.message : "Calendar unavailable" });
  }
}
