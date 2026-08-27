import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerViewGrant from "@/lib/models/dialer-view-grant";
import { resolveDialerScope, viewableMembers } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";

/**
 * Who may look at whose calling.
 *
 * Separate from a seat grant on purpose: that hands somebody a line to work, this only
 * lets them read a colleague's. It is additive — a person keeps their own line and can be
 * given a view of any number of others — and always read-only.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  await connectDB();

  // Anyone can ask what THEY are allowed to see — that is what fills their own picker.
  if (sp.get("mine") === "1") {
    const subjects = scope.scope === "all" ? [] : await viewableMembers(actor);
    const people = await UserModel.find(
      scope.scope === "all"
        ? { role: { $in: ["superadmin", "admin", "pod"] } }
        : { email: { $in: subjects } },
    ).select("name email").sort({ name: 1 }).lean<Array<{ name?: string; email?: string }>>().catch(() => []);
    return NextResponse.json({
      canSee: people
        .map((p) => ({ email: (p.email || "").toLowerCase(), name: p.name || (p.email || "").split("@")[0] }))
        .filter((p) => p.email && p.email !== actor),
    });
  }

  // The full map is an admin's business.
  if (scope.scope !== "all") return NextResponse.json({ manageable: false, members: [], grants: [] });

  const [staff, grants] = await Promise.all([
    UserModel.find({ role: { $in: ["superadmin", "admin", "pod"] } })
      .select("name email role").sort({ name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string }>>(),
    DialerViewGrant.find({}).select("viewerEmail subjectEmail")
      .lean<Array<{ viewerEmail: string; subjectEmail: string }>>().catch(() => []),
  ]);

  return NextResponse.json({
    manageable: true,
    members: staff.filter((u) => u.email).map((u) => ({
      email: (u.email || "").toLowerCase(),
      name: u.name || (u.email || "").split("@")[0],
      role: u.role || "",
      // An admin already sees the whole account, so a grant would add nothing.
      accountWide: ["superadmin", "admin"].includes(u.role || ""),
    })),
    grants: grants.map((g) => ({ viewer: g.viewerEmail, subject: g.subjectEmail })),
  });
}

/** Allow or withdraw one person's view of another. */
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope !== "all") {
    return NextResponse.json({ error: "Only an admin can decide who sees whose calls." }, { status: 403 });
  }

  const viewer = String(body.viewer || "").toLowerCase().trim();
  const subject = String(body.subject || "").toLowerCase().trim();
  const allow = !!body.allow;
  if (!viewer || !subject) return NextResponse.json({ error: "Both people are required." }, { status: 400 });
  if (viewer === subject) {
    return NextResponse.json({ error: "Everyone can already see their own calls." }, { status: 400 });
  }

  await connectDB();
  if (!allow) {
    await DialerViewGrant.deleteOne({ viewerEmail: viewer, subjectEmail: subject });
    return NextResponse.json({ ok: true, allow: false });
  }
  await DialerViewGrant.updateOne(
    { viewerEmail: viewer, subjectEmail: subject },
    { $set: { viewerEmail: viewer, subjectEmail: subject, grantedBy: actor } },
    { upsert: true },
  );
  return NextResponse.json({ ok: true, allow: true });
}
