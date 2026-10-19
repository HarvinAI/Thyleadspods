import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { aeIdentity } from "@/lib/enterprise/ae-scope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await aeIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  await connectDB();
  const [sdrs, projects] = await Promise.all([
    UserModel.find({ companyId: me.companyId, accountType: "enterprise", entRole: "sdr" })
      .select("email name jobTitle reportsToAes").sort({ name: 1 })
      .lean<Array<{ email: string; name?: string; jobTitle?: string; reportsToAes?: string[] }>>(),
    Project.find({ companyId: me.companyId, sdrEmail: { $ne: "" } }).select("id clientName sdrEmail")
      .lean<Array<{ id: string; clientName?: string; sdrEmail?: string }>>(),
  ]);
  const byEmail = new Map<string, string[]>();
  for (const p of projects) {
    const k = String(p.sdrEmail || "").toLowerCase();
    if (!k) continue;
    const list = byEmail.get(k) || [];
    list.push(p.clientName || p.id);
    byEmail.set(k, list);
  }
  const workspaces = sdrs.map((s) => {
    const email = s.email.toLowerCase();
    const clients = (byEmail.get(email) || []).sort((a, b) => a.localeCompare(b));
    const mine = (s.reportsToAes || []).some((e) => String(e).toLowerCase() === me.email);
    return { email, name: s.name || email.split("@")[0], title: s.jobTitle || "SDR", clients, mine };
  }).sort((a, b) => Number(b.mine) - Number(a.mine));
  return NextResponse.json({ workspaces });
}
