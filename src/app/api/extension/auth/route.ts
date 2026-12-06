import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { extensionCors, extensionEmail, revokeExtensionToken } from "@/lib/extension-auth";

export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: extensionCors(req) });
}

export async function POST(req: NextRequest) {
  const headers = extensionCors(req);
  const body = await req.json().catch(() => ({})) as { action?: string };

  if (body.action === "signout") {
    await revokeExtensionToken(req);
    return NextResponse.json({ ok: true }, { headers });
  }

  const email = await extensionEmail(req);
  if (!email) return NextResponse.json({ error: "Signed out" }, { status: 401, headers });
  await connectDB();
  const [me, staff, u] = await Promise.all([
    enterpriseActor(email),
    actorIsStaff(email),
    UserModel.findOne({ email }).select("name status").lean<{ name?: string; status?: string } | null>(),
  ]);
  if (!u || u.status === "rejected") {
    await revokeExtensionToken(req);
    return NextResponse.json({ error: "Signed out" }, { status: 401, headers });
  }
  return NextResponse.json({ email, name: me?.name || u.name || "", reveals: !!me?.companyId, scan: staff || !!me?.companyId }, { headers });
}
