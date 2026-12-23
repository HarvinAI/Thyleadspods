import { NextRequest, NextResponse } from "next/server";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import Watchlist from "@/lib/models/watchlist";
import UserModel from "@/lib/models/user";
import { DEMO_WATCHLISTS, isDemoWatchlistId } from "@/lib/enterprise/sdr-demo-watchlists";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { entriesFrom } from "./entries";
import { capturedOf, inScope, itemsOf, iso, listTypeOf, pageArgs, parseType, resolveRefs, scopeFilter, wlCount, wlName, type CapturedItem, type WlDoc, type WlItem } from "./shared";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; description: string; count: number; listType: "accounts" | "people"; updatedAt: string | null; createdBy: string; createdByEmail: string; starred: boolean; mine: boolean };

async function namesFor(emails: string[]): Promise<Map<string, string>> {
  const list = Array.from(new Set(emails.filter(Boolean)));
  if (list.length === 0) return new Map();
  const users = await UserModel.find({ email: { $in: list } }).select("email name").lean<Array<{ email: string; name?: string }>>();
  return new Map(users.map((u) => [u.email, u.name || u.email]));
}

function sortRows(rows: Row[], sort: string, dir: number): Row[] {
  const key = (r: Row): string | number => sort === "accounts" ? r.count : sort === "creator" ? r.createdBy.toLowerCase() : sort === "name" ? r.name.toLowerCase() : (r.updatedAt ? new Date(r.updatedAt).getTime() : 0);
  return [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const { page, limit } = pageArgs(sp);
  const sort = sp.get("sort") || "updated";
  const dir = sp.get("dir") === "asc" ? 1 : -1;
  const q = (sp.get("q") || "").trim().toLowerCase();
  const type = parseType(sp.get("type"));

  await connectDB();
  const docs = await Watchlist.find(scopeFilter(me)).lean<WlDoc[]>();
  const all = docs.filter((w) => inScope(w, me));
  const lists = type ? all.filter((w) => listTypeOf(w) === type) : all;
  const counts = { accounts: all.filter((w) => listTypeOf(w) === "accounts").length, people: all.filter((w) => listTypeOf(w) === "people").length };
  let rows: Row[];
  let demo = false;
  if (all.length === 0 && type !== "people" && isDemoIdentity(me)) {
    demo = true;
    rows = DEMO_WATCHLISTS.map((d) => ({
      id: d.id, name: d.name, description: d.description, count: d.domains.length, listType: "accounts" as const,
      updatedAt: new Date(Date.now() - d.daysAgo * 86_400_000).toISOString(), createdBy: d.createdBy, createdByEmail: "", starred: d.id === "demo-saas-fintech", mine: false,
    }));
  } else {
    const names = await namesFor(lists.map((w) => (w.ownerEmail || w.createdBy || "").toLowerCase()));
    rows = lists.map((w) => {
      const email = (w.ownerEmail || w.createdBy || "").toLowerCase();
      return {
        id: String(w._id), name: wlName(w), description: w.description || "", count: wlCount(w, me), listType: listTypeOf(w),
        updatedAt: iso(w.updatedAt || w.createdAt), createdBy: w.createdByName || names.get(email) || email || "—", createdByEmail: email,
        starred: !!w.starred, mine: email === me.email,
      };
    });
  }
  if (q) rows = rows.filter((r) => `${r.name} ${r.description} ${r.createdBy}`.toLowerCase().includes(q));
  rows = sortRows(rows, sort, dir);
  const total = rows.length;
  return NextResponse.json({ demo, total, page, limit, counts, watchlists: rows.slice((page - 1) * limit, page * limit) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  let name = String(body.name || "").trim().slice(0, 120);
  let description = String(body.description || "").trim().slice(0, 400);
  let items: WlItem[] = [];
  let captured: CapturedItem[] = [];
  let listType = parseType(body.listType) || "accounts";
  const dupId = String(body.duplicateOf || "").trim();
  if (dupId) {
    if (isDemoWatchlistId(dupId)) return NextResponse.json({ error: "Sample watchlists can't be duplicated. Create your own with New Watchlist." }, { status: 409 });
    const src = await Watchlist.findById(dupId).lean<WlDoc | null>().catch(() => null);
    if (!src || !inScope(src, me)) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });
    name = name || `${wlName(src)} (copy)`;
    description = description || src.description || "";
    items = itemsOf(src, me).map((i) => ({ projectId: i.projectId, acctKey: i.acctKey, addedAt: new Date() }));
    captured = capturedOf(src).map((c) => ({ key: c.key, addedAt: new Date(), data: c.data || {} }));
    listType = listTypeOf(src);
  } else if (listType === "accounts") {
    items = await resolveRefs(me, body.refs);
  }
  if (!dupId && (Array.isArray(body.companies) || Array.isArray(body.people))) {
    const r = await entriesFrom(me, null, listType, body);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    items = [...items, ...r.items];
    captured = r.captured;
  }
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  const doc = await Watchlist.create({
    projectId: `sdr:${me.companyId}`,
    kind: "list",
    companyId: me.companyId,
    ownerEmail: me.email,
    createdBy: me.email,
    createdByName: me.name,
    name,
    description,
    items,
    acctKeys: [],
    listType,
    captured,
  });
  return NextResponse.json({ ok: true, id: String(doc._id), name, listType, count: items.length + captured.length });
}
