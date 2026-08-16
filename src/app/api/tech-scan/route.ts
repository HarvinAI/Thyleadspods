import { NextRequest, NextResponse } from "next/server";
import https from "https";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { scanSingleUrl, lookupKnownBrand, getScanDb, normalizeScanDomain, type ScanResult } from "@/lib/techscan";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const ALLOWED = ["superadmin", "admin", "pod"];

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const fmtVisits = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}K` : String(n);

// MAU / traffic: stored value first, else estimate from Chrome UX Report field data.
// (The standalone scanner also falls back to a 22MB Tranco rank list; that file is not
// shipped here, so we use it only if it happens to be present.)
async function enrichMonthlyVisits(domain: string, meta: ScanResult["companyMeta"]): Promise<void> {
  let db: Awaited<ReturnType<typeof getScanDb>> | null = null;
  try { db = await getScanDb(); } catch { db = null; }

  if (db) {
    try {
      const doc = await db.collection("company_meta").findOne({ normalizedDomain: domain });
      const stored = Number(doc?.monthlyVisits || 0);
      if (stored > 0) {
        meta.monthlyVisits = stored;
        meta.monthlyVisitsFormatted = String(doc?.monthlyVisitsFormatted || fmtVisits(stored));
        return;
      }
    } catch { /* fall through to estimation */ }
  }

  const cruxKey = process.env.GOOGLE_API_KEY;
  if (!cruxKey) return;
  // CrUX is keyed by EXACT origin: https://flipkart.com has no record while
  // https://www.flipkart.com does. We normalise domains with www stripped, so query both
  // or MAU comes back empty for most large sites.
  const estimate = await cruxEstimate(cruxKey, `https://${domain}`)
    ?? await cruxEstimate(cruxKey, `https://www.${domain}`);

  if (estimate == null) return;
  meta.monthlyVisits = estimate;
  meta.monthlyVisitsFormatted = fmtVisits(estimate);
  if (db) {
    await db.collection("company_meta").updateOne(
      { normalizedDomain: domain },
      { $set: { monthlyVisits: estimate, monthlyVisitsFormatted: fmtVisits(estimate), trafficSource: "crux", trafficUpdatedAt: new Date() } },
      { upsert: true },
    ).catch(() => undefined);
  }
}

function cruxEstimate(cruxKey: string, origin: string): Promise<number | null> {
  return new Promise<number | null>((resolve) => {
    const postData = JSON.stringify({ origin });
    const req = https.request({
      hostname: "chromeuxreport.googleapis.com",
      path: `/v1/records:queryRecord?key=${cruxKey}`,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(postData) },
      timeout: 5000,
    }, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error || !parsed.record) { resolve(null); return; }
          const phone = parsed.record.metrics?.form_factors?.fractions?.phone || 0;
          resolve(phone > 0.7 ? 50000 : phone > 0.5 ? 20000 : phone > 0.3 ? 10000 : 5000);
        } catch { resolve(null); }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
    req.write(postData);
    req.end();
  });
}

async function handle(req: NextRequest, rawUrl: string, actor: string, forceRefresh: boolean) {
  const role = await actorRole(actor);
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const url = (rawUrl || "").trim();
  if (!url) return NextResponse.json({ error: "url required" }, { status: 400 });
  const domain = normalizeScanDomain(url);
  if (!domain || !domain.includes(".")) return NextResponse.json({ error: "Enter a valid website domain" }, { status: 400 });

  try {
    const result = await scanSingleUrl(url, { forceRefresh });
    result.companyMeta = result.companyMeta || {};
    await enrichMonthlyVisits(domain, result.companyMeta).catch(() => undefined);

    // The curated brand list stays authoritative over inferred classification.
    const known = lookupKnownBrand(domain);
    if (known?.category) {
      result.companyMeta.category = known.category;
      result.companyMeta.subCategory = known.subCategory || result.companyMeta.subCategory || "General";
    }
    return NextResponse.json({ ...result, domain });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to scan this website";
    // Never surface browser/runtime internals to the user.
    const safe = /puppeteer|chromium|browser engine|runtime/i.test(msg)
      ? "Could not fully scan this site — it may be blocking automated requests."
      : msg;
    return NextResponse.json({ error: safe }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return handle(req, sp.get("url") || "", sp.get("actor") || "", sp.get("refresh") === "1");
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  return handle(req, String(body.url || ""), String(body.actor || ""), !!body.refresh);
}
