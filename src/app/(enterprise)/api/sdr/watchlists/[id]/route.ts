import { NextRequest, NextResponse } from "next/server";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import Watchlist from "@/lib/models/watchlist";
import { accountDemoScore } from "@/lib/account-score";
import { DEMO_WATCHLISTS, DEMO_WL_ACCOUNTS, DEMO_WL_PROJECT, isDemoWatchlistId } from "@/lib/enterprise/sdr-demo-watchlists";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { extraColsOf, extraValues, takenSlugs, type Col } from "@/lib/enterprise/export-columns";
import {
  countryOf, employeesNum, employeesOf, industryOf, inScope, iso, itemsOf, itemsUpdate, loadAccounts, mergeItems,
  pageArgs, parseRef, pick, refOf, resolveRefs, wlName, type WlDoc, type WlItem,
} from "../shared";

export const dynamic = "force-dynamic";

const WL_ACCOUNT_COLS: Col[] = [
  { key: "company", label: "Account" }, { key: "domain", label: "Domain" }, { key: "industry", label: "Industry / Segment" }, { key: "country", label: "Country" },
  { key: "employees", label: "Employee Count" }, { key: "leads", label: "Total Leads" }, { key: "fit", label: "Fit Score" }, { key: "status", label: "Status" }, { key: "added", label: "Date Added" },
];

type Row = {
  ref: string; projectId: string; domain: string; company: string; industry: string; country: string;
  employees: string; employeesNum: number; leads: number; fit: number; status: "In Progress" | "Not Started"; addedAt: string | null;
};

function sortRows(rows: Row[], sort: string, dir: number): Row[] {
  const key = (r: Row): string | number => {
    switch (sort) {
      case "name": return r.company.toLowerCase();
      case "domain": return r.domain;
      case "industry": return r.industry.toLowerCase();
      case "country": return r.country.toLowerCase();
      case "employees": return r.employeesNum;
      case "leads": return r.leads;
      case "status": return r.status;
      case "added": return r.addedAt ? new Date(r.addedAt).getTime() : 0;
      default: return r.fit;
    }
  };
  return [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.company.localeCompare(b.company); });
}

function demoDetail(id: string) {
  const d = DEMO_WATCHLISTS.find((w) => w.id === id);
  if (!d) return null;
  const rows: Row[] = d.domains.map((dom, i) => {
    const a = DEMO_WL_ACCOUNTS.find((x) => x.domain === dom)!;
    return {
      ref: refOf(DEMO_WL_PROJECT, dom), projectId: DEMO_WL_PROJECT, domain: dom, company: a.company, industry: a.industry, country: a.country,
      employees: a.employees.toLocaleString("en-US"), employeesNum: a.employees, leads: a.leads, fit: a.fit,
      status: a.inProgress ? "In Progress" : "Not Started", addedAt: new Date(Date.now() - (a.addedDaysAgo + i) * 86_400_000).toISOString(),
    };
  });
  return {
    watchlist: { id: d.id, name: d.name, description: d.description, starred: d.id === "demo-saas-fintech", count: rows.length, icp: null, mine: false, createdAt: null },
    rows,
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });

  let demo = false;
  let meta: { id: string; name: string; description: string; starred: boolean; count: number; icp: unknown; mine: boolean; createdAt: string | null };
  let rows: Row[];
  const rawBy = new Map<string, Record<string, unknown>>();
  if (isDemoWatchlistId(id)) {
    const d = isDemoIdentity(me) ? demoDetail(id) : null;
    if (!d) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });
    demo = true;
    meta = d.watchlist;
    rows = d.rows;
  } else {
    await connectDB();
    const w = await Watchlist.findById(id).lean<WlDoc | null>().catch(() => null);
    if (!w || !inScope(w, me)) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });
    const items = itemsOf(w, me);
    const accts = await loadAccounts(items);
    rows = [];
    for (const it of items) {
      const pa = accts.get(refOf(it.projectId, it.acctKey));
      const ex = (pa?.extras || {}) as Record<string, unknown>;
      const leads = Number(pa?.leadCount || 0);
      const fit = Math.round(Number(pa?.score ?? pa?.signalScore ?? NaN));
      const emp = employeesOf(ex);
      rawBy.set(refOf(it.projectId, it.acctKey), ex);
      rows.push({
        ref: refOf(it.projectId, it.acctKey),
        projectId: it.projectId,
        domain: pa?.domain || it.acctKey,
        company: pa?.company || pa?.domain || it.acctKey,
        industry: industryOf(ex),
        country: countryOf(ex),
        employees: emp,
        employeesNum: employeesNum(emp),
        leads,
        fit: Number.isFinite(fit) && fit > 0 ? fit : accountDemoScore({ mau: pick(ex, ["mau", "monthlyactiveusers"]), category: industryOf(ex), subCategory: pick(ex, ["subcategory", "subsegment"]), leadCount: leads }),
        status: (pa?.campaignIds || []).length > 0 || pa?.inCampaignAt ? "In Progress" : "Not Started",
        addedAt: iso(it.addedAt || w.createdAt),
      });
    }
    const owner = (w.ownerEmail || w.createdBy || "").toLowerCase();
    meta = { id: String(w._id), name: wlName(w), description: w.description || "", starred: !!w.starred, count: rows.length, icp: w.icp || null, mine: owner === me.email, createdAt: iso(w.createdAt) };
  }

  const countries = Array.from(new Set(rows.map((r) => r.country).filter(Boolean))).sort();
  const industries = Array.from(new Set(rows.map((r) => r.industry).filter(Boolean))).sort();
  const q = (sp.get("q") || "").trim().toLowerCase();
  const country = sp.get("country") || "";
  const industry = sp.get("industry") || "";
  const status = sp.get("status") || "";
  const minFit = Number(sp.get("minFit")) || 0;
  let shown = rows.filter((r) => {
    if (q && !`${r.company} ${r.domain} ${r.industry} ${r.country}`.toLowerCase().includes(q)) return false;
    if (country && r.country !== country) return false;
    if (industry && r.industry !== industry) return false;
    if (status && r.status !== status) return false;
    if (minFit && r.fit < minFit) return false;
    return true;
  });
  shown = sortRows(shown, sp.get("sort") || "fit", sp.get("dir") === "asc" ? 1 : -1);
  const total = shown.length;
  if (sp.get("all") === "1") {
    const list = shown.slice(0, 5000);
    const columns = extraColsOf(list.map((r) => rawBy.get(r.ref)), takenSlugs(WL_ACCOUNT_COLS), "");
    const withFields = list.map((r) => { const v = extraValues(rawBy.get(r.ref), ""); return { ...r, fields: Object.fromEntries(columns.map((c) => [c.key, v[c.key] ?? ""])) }; });
    return NextResponse.json({ demo, watchlist: meta, total, rows: withFields, columns, facets: { countries, industries } });
  }
  const { page, limit } = pageArgs(sp);
  return NextResponse.json({ demo, watchlist: meta, total, page, limit, rows: shown.slice((page - 1) * limit, page * limit), facets: { countries, industries } });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });

  if (isDemoWatchlistId(id)) {
    const onlySoft = ["starred", "icp"].some((k) => k in body) && !["name", "description", "add", "remove", "set"].some((k) => k in body);
    if (onlySoft) return NextResponse.json({ ok: true, demo: true });
    return NextResponse.json({ error: "This is a sample watchlist. Create your own with New Watchlist to edit it." }, { status: 409 });
  }

  await connectDB();
  const w = await Watchlist.findById(id).lean<WlDoc | null>().catch(() => null);
  if (!w || !inScope(w, me)) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });

  const set: Record<string, unknown> = {};
  if (typeof body.name === "string") {
    const name = body.name.trim().slice(0, 120);
    if (!name) return NextResponse.json({ error: "Name can't be empty" }, { status: 400 });
    set.name = name;
  }
  if (typeof body.description === "string") set.description = body.description.trim().slice(0, 400);
  if (typeof body.starred === "boolean") set.starred = body.starred;
  if (body.icp && typeof body.icp === "object") {
    const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);
    set.icp = { categories: arr(body.icp.categories).slice(0, 20), titles: arr(body.icp.titles).slice(0, 100), refs: arr(body.icp.refs).filter((r) => { const p = parseRef(r); return !!p && me.projectIds.includes(p.projectId); }).slice(0, 5000), updatedAt: new Date() };
  }
  if (Array.isArray(body.add) || Array.isArray(body.remove) || Array.isArray(body.set)) {
    let mine: WlItem[] = itemsOf(w, me);
    if (Array.isArray(body.set)) {
      const keep = new Map(mine.map((i) => [refOf(i.projectId, i.acctKey), i]));
      const fresh = await resolveRefs(me, body.set);
      mine = fresh.map((i) => keep.get(refOf(i.projectId, i.acctKey)) || i);
    }
    if (Array.isArray(body.remove)) {
      const drop = new Set(body.remove.map(String));
      mine = mine.filter((i) => !drop.has(refOf(i.projectId, i.acctKey)));
    }
    if (Array.isArray(body.add)) {
      const have = new Set(mine.map((i) => refOf(i.projectId, i.acctKey)));
      const fresh = await resolveRefs(me, body.add);
      mine = [...mine, ...fresh.filter((i) => !have.has(refOf(i.projectId, i.acctKey)))];
    }
    Object.assign(set, itemsUpdate(w, mergeItems(w, me, mine)));
  }
  if (Object.keys(set).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  await Watchlist.updateOne({ _id: id }, { $set: set });
  const fresh = await Watchlist.findById(id).lean<WlDoc | null>();
  return NextResponse.json({ ok: true, count: fresh ? itemsOf(fresh, me).length : 0, name: fresh?.name, description: fresh?.description || "", starred: !!fresh?.starred });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "", { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (isDemoWatchlistId(id)) return NextResponse.json({ error: "Sample watchlists can't be deleted." }, { status: 409 });
  await connectDB();
  const w = await Watchlist.findById(id).lean<WlDoc | null>().catch(() => null);
  if (!w || !inScope(w, me)) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });
  const owner = (w.ownerEmail || w.createdBy || "").toLowerCase();
  if (owner !== me.email) return NextResponse.json({ error: "Only the person who created this watchlist can delete it." }, { status: 403 });
  await Watchlist.deleteOne({ _id: id });
  return NextResponse.json({ ok: true });
}
