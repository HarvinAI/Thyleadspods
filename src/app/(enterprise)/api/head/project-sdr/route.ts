import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me || me.entRole !== "ent_admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  await connectDB();
  const project = await Project.findOne({ id: projectId, companyId: me.companyId }).select("sdrEmail").lean<{ sdrEmail?: string } | null>();
  const email = String(project?.sdrEmail || "").toLowerCase().trim();
  if (!email) return NextResponse.json({ error: "This workspace has no SDR assigned." }, { status: 404 });
  const sdr = await UserModel.findOne({ email, companyId: me.companyId, accountType: "enterprise", entRole: "sdr" }).select("email name").lean<{ email: string; name?: string } | null>();
  if (!sdr) return NextResponse.json({ error: "That SDR is no longer in your team." }, { status: 404 });
  return NextResponse.json({ email: sdr.email.toLowerCase(), name: sdr.name || sdr.email });
}
