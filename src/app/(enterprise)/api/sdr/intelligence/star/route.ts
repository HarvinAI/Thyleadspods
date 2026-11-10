import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import Watchlist from "@/lib/models/watchlist";
import { DEMO_INTEL_PROJECT } from "@/lib/enterprise/sdr-demo-intel";
import { parseRef, resolveRefs } from "../../watchlists/shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const me = await sdrIdentity(String(body.actor || ""), { allowAe: true, allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const ref = String(body.ref || "");
  const p = parseRef(ref);
  if (!p) return NextResponse.json({ error: "Account required" }, { status: 400 });
  const starred = !!body.starred;
  if (p.projectId === DEMO_INTEL_PROJECT) return NextResponse.json({ ok: true, demo: true, starred });
  if (!me.projectIds.includes(p.projectId)) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  await connectDB();
  const filter = { kind: "starred", companyId: me.companyId, ownerEmail: me.email };
  if (starred) {
    const [item] = await resolveRefs(me, [ref]);
    if (!item) return NextResponse.json({ error: "Account not found" }, { status: 404 });
    await Watchlist.updateOne(filter, {
      $setOnInsert: { projectId: `sdr:${me.companyId}`, name: "Starred accounts", createdBy: me.email, createdByName: me.name },
      $pull: { items: { projectId: item.projectId, acctKey: item.acctKey } },
    }, { upsert: true });
    await Watchlist.updateOne(filter, { $push: { items: item } });
  } else {
    await Watchlist.updateOne(filter, { $pull: { items: { projectId: p.projectId, acctKey: p.acctKey } } });
  }
  return NextResponse.json({ ok: true, starred });
}
