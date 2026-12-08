import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Watchlist from "@/lib/models/watchlist";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { normalizeScanDomain } from "@/lib/techscan";
import { extensionCors, extensionEmail } from "@/lib/extension-auth";
import { capturedOf, inScope, listTypeOf, parseType, scopeFilter, wlCount, wlName, type WlDoc, type WlType } from "@/app/(enterprise)/api/sdr/watchlists/shared";

export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: extensionCors(req) });
}

const cut = (v: unknown, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function liKey(url: string): string {
  const m = String(url || "").match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : "";
}

function itemOf(type: WlType, raw: Record<string, unknown>): { key: string; data: Record<string, unknown> } | null {
  if (type === "people") {
    const key = liKey(String(raw.linkedin || ""));
    if (!key) return null;
    const domain = cut(raw.companyDomain, 200);
    return {
      key,
      data: {
        linkedin: `https://www.linkedin.com/in/${encodeURIComponent(key)}/`, name: cut(raw.name, 160), headline: cut(raw.headline), title: cut(raw.title, 200),
        company: cut(raw.company, 200), companyDomain: domain ? normalizeScanDomain(domain) : "", companyLinkedin: cut(raw.companyLinkedin, 300),
        location: cut(raw.location, 200), email: cut(raw.email, 200), phone: cut(raw.phone, 60), photo: /^https:\/\//i.test(String(raw.photo || "")) ? cut(raw.photo, 600) : "",
      },
    };
  }
  const domain = raw.domain ? normalizeScanDomain(String(raw.domain)) : "";
  if (!domain || !domain.includes(".")) return null;
  const tech = Array.isArray(raw.tech) ? Array.from(new Set(raw.tech.map((t) => cut(t, 80)).filter(Boolean))).slice(0, 300) : [];
  return {
    key: domain,
    data: {
      name: cut(raw.name, 200), knownFor: cut(raw.knownFor, 600), category: cut(raw.category, 120), subCategory: cut(raw.subCategory, 120),
      businessModel: cut(raw.businessModel, 120), appPresence: cut(raw.appPresence, 120), offlineStores: cut(raw.offlineStores, 120), region: cut(raw.region, 120), tech,
    },
  };
}

export async function POST(req: NextRequest) {
  const cors = extensionCors(req);
  const email = await extensionEmail(req);
  if (!email) return NextResponse.json({ error: "Sign in to Harvin AI to use watchlists." }, { status: 401, headers: cors });
  const me = await sdrIdentity(email, { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Watchlists need a Harvin AI workspace account." }, { status: 403, headers: cors });
  const body = await req.json().catch(() => ({})) as { action?: string; type?: string; id?: string; name?: string; item?: Record<string, unknown> };
  const type = parseType(body.type);
  if (!type) return NextResponse.json({ error: "Unknown watchlist type." }, { status: 400, headers: cors });
  const item = body.item && typeof body.item === "object" ? itemOf(type, body.item) : null;

  await connectDB();
  if (body.action === "list") {
    const docs = (await Watchlist.find(scopeFilter(me)).lean<WlDoc[]>()).filter((w) => inScope(w, me) && listTypeOf(w) === type);
    docs.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
    const watchlists = docs.slice(0, 200).map((w) => ({
      id: String(w._id), name: wlName(w), count: wlCount(w, me),
      has: !!item && capturedOf(w).some((c) => c.key === item.key),
    }));
    return NextResponse.json({ ok: true, watchlists }, { headers: cors });
  }

  if (body.action !== "add") return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: cors });
  if (!item) return NextResponse.json({ error: type === "people" ? "Open a LinkedIn profile to add this person." : "Scan a website to add its company." }, { status: 400, headers: cors });
  const entry = { key: item.key, addedAt: new Date(), data: item.data };

  if (!body.id) {
    const name = cut(body.name, 120);
    if (!name) return NextResponse.json({ error: "Enter a name for the new watchlist." }, { status: 400, headers: cors });
    const doc = await Watchlist.create({
      projectId: `sdr:${me.companyId}`, kind: "list", companyId: me.companyId, ownerEmail: me.email, createdBy: me.email, createdByName: me.name,
      name, description: "", items: [], acctKeys: [], listType: type, captured: [entry],
    });
    return NextResponse.json({ ok: true, id: String(doc._id), name, count: 1, created: true }, { headers: cors });
  }

  const w = await Watchlist.findById(body.id).lean<WlDoc | null>().catch(() => null);
  if (!w || !inScope(w, me) || listTypeOf(w) !== type) return NextResponse.json({ error: "That watchlist isn't available any more." }, { status: 404, headers: cors });
  const rest = capturedOf(w).filter((c) => c.key !== item.key);
  const existed = rest.length !== capturedOf(w).length;
  await Watchlist.updateOne({ _id: w._id }, { $set: { captured: [...rest, entry] } });
  const fresh = await Watchlist.findById(w._id).lean<WlDoc | null>();
  return NextResponse.json({ ok: true, id: String(w._id), name: wlName(w), count: fresh ? wlCount(fresh, me) : 0, updated: existed }, { headers: cors });
}
