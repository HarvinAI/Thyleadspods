import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { resolveAccountAndLead } from "@/lib/thyleads/master-registry";

export const maxDuration = 30;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  const detailId = String(body.detailId || "").trim();
  if (!projectId || !detailId) {
    return NextResponse.json({ error: "projectId and detailId required" }, { status: 400 });
  }

  const resolved = await resolveAccountAndLead({
    email: String(body.email || ""),
    firstName: String(body.firstName || ""),
    lastName: String(body.lastName || ""),
    fullName: String(body.fullName || ""),
    jobTitle: String(body.jobTitle || ""),
    phone: String(body.phone || ""),
    linkedinUrl: String(body.linkedinUrl || ""),
    companyName: String(body.companyName || ""),
    companyLinkedinUrl: String(body.companyLinkedinUrl || ""),
    domain: String(body.domain || ""),
  });

  await connectDB();
  await ClientDetail.updateOne(
    { projectId, id: detailId },
    { $set: { accountId: resolved.accountId, leadId: resolved.leadId } },
  );

  return NextResponse.json({ ok: true, ...resolved });
}
