import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

function bytesOf(v: unknown): number {
  try { return JSON.stringify(v).length; } catch { return -1; }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  if (!(await isSuperadmin(sp.get("actor") || ""))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const mode = sp.get("mode") || "manifest";
  const projectId = (sp.get("projectId") || "p1").trim();

  // ── Cache manifest: every SmartleadCache key + when it was cached + size ──
  if (mode === "manifest") {
    const all = await SmartleadCache.find({}).select("path fetchedAt data").lean<{ path?: string; fetchedAt?: Date; data?: unknown }[]>();
    const rows = all.map((r) => ({ path: r.path || "", fetchedAt: r.fetchedAt, bytes: bytesOf(r.data) }));
    const rx = new RegExp(`(^|[:_/])${projectId}([:_/]|$)`);
    const matched = rows.filter((r) => rx.test(r.path));
    return NextResponse.json({
      ok: true, mode, total: rows.length, matchedForProject: matched.length,
      matched: matched.sort((a, b) => (a.path < b.path ? -1 : 1)),
      allPaths: rows.map((r) => r.path).sort(),
    });
  }

  // ── Dump full cached data for a pattern (or exact key) ──
  if (mode === "dump") {
    const key = sp.get("key");
    if (key) {
      const doc = await SmartleadCache.findOne({ path: key }).lean<{ path?: string; fetchedAt?: Date; data?: unknown }>();
      return NextResponse.json({ ok: true, mode, doc });
    }
    const pattern = sp.get("pattern") || `(^|[:_/])${projectId}([:_/]|$)`;
    const rx = new RegExp(pattern);
    const all = await SmartleadCache.find({}).lean<{ path?: string; fetchedAt?: Date; data?: unknown }[]>();
    const matched = all.filter((r) => rx.test(r.path || ""));
    return NextResponse.json({ ok: true, mode, count: matched.length, docs: matched });
  }

  // ── Oplog mining: recent full/partial copies of purged project docs ──
  if (mode === "oplog") {
    try {
      const client = mongoose.connection.getClient();
      const local = client.db("local");
      const oplog = local.collection("oplog.rs");
      const first = await oplog.find({}).sort({ $natural: 1 }).limit(1).toArray().catch(() => []);
      const last = await oplog.find({}).sort({ $natural: -1 }).limit(1).toArray().catch(() => []);
      const window = {
        firstTs: first[0]?.ts ? new Date(first[0].ts.getHighBits() * 1000).toISOString() : null,
        lastTs: last[0]?.ts ? new Date(last[0].ts.getHighBits() * 1000).toISOString() : null,
      };
      // Ops whose written document carries this projectId (inserts + upserts + $set diffs).
      const q = {
        $or: [
          { "o.projectId": projectId },
          { "o.diff.u.projectId": projectId },
          { "o.$set.projectId": projectId },
        ],
      };
      const ops = await oplog.find(q).limit(20000).toArray();
      const byNs: Record<string, number> = {};
      for (const op of ops) { const ns = String(op.ns || "?"); byNs[ns] = (byNs[ns] || 0) + 1; }
      return NextResponse.json({ ok: true, mode, window, matchedOps: ops.length, byNamespace: byNs, ops });
    } catch (e) {
      return NextResponse.json({ ok: false, mode, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return NextResponse.json({ error: "unknown mode" }, { status: 400 });
}
