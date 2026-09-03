import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { visibleProjectIds } from "@/lib/tenancy";
import { getMasterSnapshot } from "@/lib/master-snapshot";

export const maxDuration = 60;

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
  if (!(await actorTabAccess(actor, "accounts"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const snap = await getMasterSnapshot("accounts");

  /**
   * The snapshot spans every project on the platform, which is what makes it useful to us
   * and unforgivable to hand to anyone else: it answered a company admin with 3,000 of the
   * agency's accounts. Each row records the clients it appears under, so the tenant's own
   * projects are the filter — and the clients list on a surviving row is trimmed too,
   * because "which other companies also have this account" is not theirs to read either.
   */
  const mine = new Set(await visibleProjectIds(actor));
  type SnapRow = { clients?: Array<{ projectId: string; clientName: string }>; clientCount?: number };
  const rows = (snap.rows as SnapRow[]).reduce<SnapRow[]>((keep, r) => {
    const clients = (r.clients || []).filter((c) => mine.has(c.projectId));
    if (clients.length > 0) keep.push({ ...r, clients, clientCount: clients.length });
    return keep;
  }, []);

  const totals = {
    ...(snap.totals || {}),
    accounts: rows.length,
    shown: rows.length,
    clientsRepresented: new Set(rows.flatMap((r) => (r.clients || []).map((c) => c.projectId))).size,
  };
  return NextResponse.json({
    accounts: rows,
    columns: snap.columns,
    totals,
    truncated: false,
    builtAt: snap.builtAt,
    cleared: snap.cleared,
    building: snap.building,
  });
}
