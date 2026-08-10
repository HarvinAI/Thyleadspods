import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

// Re-enable a specific portal password for a client without changing the current one.
// Used to restore an earlier-shared credential that was overwritten before we started
// keeping prior passwords valid. Accepts projectId OR the portal email.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; email?: string; password?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const role = await actorRole(String(body.actor || ""));
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }

  const password = String(body.password || "");
  if (password.length < 4) return NextResponse.json({ error: "valid password required" }, { status: 400 });

  await connectDB();
  const projectId = String(body.projectId || "").trim();
  const email = String(body.email || "").trim().toLowerCase();

  let portalUser = null;
  if (projectId) {
    portalUser = await UserModel.findOne({ projectId, role: "client", orgRole: { $ne: "member" } });
  }
  if (!portalUser && email) {
    portalUser = await UserModel.findOne({ email, role: "client" });
  }
  if (!portalUser) {
    // Fall back to the project's stored portalEmail.
    if (projectId) {
      const p = await Project.findOne({ id: projectId }).select("portalEmail").lean<{ portalEmail?: string }>();
      if (p?.portalEmail) portalUser = await UserModel.findOne({ email: p.portalEmail.toLowerCase(), role: "client" });
    }
  }
  if (!portalUser) return NextResponse.json({ error: "portal user not found for this client" }, { status: 404 });

  // Idempotent: if this password already works, do nothing.
  const already = await bcrypt.compare(password, portalUser.password || "").catch(() => false);
  const extras: string[] = Array.isArray(portalUser.extraPasswordHashes) ? portalUser.extraPasswordHashes : [];
  if (!already) {
    for (const h of extras) { if (h && (await bcrypt.compare(password, h).catch(() => false))) { return NextResponse.json({ ok: true, alreadyValid: true }); } }
  }
  if (already) return NextResponse.json({ ok: true, alreadyValid: true });

  const hash = await bcrypt.hash(password, 10);
  await UserModel.updateOne(
    { _id: portalUser._id },
    { $push: { extraPasswordHashes: { $each: [hash], $slice: -10 } } },
  );
  return NextResponse.json({ ok: true, email: portalUser.email });
}
