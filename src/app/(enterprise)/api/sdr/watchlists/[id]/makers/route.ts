import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { SENIORITY_ORDER } from "@/lib/enterprise/sdr-watchlist-icp";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { companyLabels, extraColsOf, extraValues, takenSlugs, type Col } from "@/lib/enterprise/export-columns";
import { loadContactSet, type Contact } from "../../contacts";

export const dynamic = "force-dynamic";

const MAKER_COLS: Col[] = [
  { key: "full_name", label: "Name" }, { key: "first_name", label: "First Name" }, { key: "last_name", label: "Last Name" }, { key: "job_title", label: "Title" },
  { key: "seniority", label: "Seniority" }, { key: "company_name", label: "Company" }, { key: "domain", label: "Domain" }, { key: "email", label: "Email" },
  { key: "location", label: "Location" }, { key: "linkedin_url", label: "LinkedIn" }, { key: "fit", label: "Fit Score" }, { key: "signals", label: "Signals" },
];

function facet(values: string[]): Array<{ value: string; count: number }> {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) || 0) + 1);
  return Array.from(m.entries()).map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

function sortContacts(rows: Contact[], sort: string, dir: number): Contact[] {
  const key = (c: Contact): string | number => {
    switch (sort) {
      case "name": return c.name.toLowerCase();
      case "title": return c.title.toLowerCase();
      case "company": return c.company.toLowerCase();
      case "location": return c.location.toLowerCase();
      case "seniority": return -SENIORITY_ORDER.indexOf(c.seniority);
      default: return c.fit;
    }
  };
  return [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.name.localeCompare(b.name); });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();
  const set = await loadContactSet(me, id, body.icp || undefined);
  if (!set) return NextResponse.json({ error: "Watchlist not found" }, { status: 404 });

  const q = String(body.q || "").trim().toLowerCase();
  const title = String(body.title || "");
  const seniority = String(body.seniority || "");
  const location = String(body.location || "");
  const account = String(body.account || "");
  const withEmail = !!body.withEmail;
  const withLinkedin = !!body.withLinkedin;
  const minFit = Number(body.minFit) || 0;
  const signal = String(body.signal || "");

  const base = set.contacts;
  const facets = {
    titles: facet(base.map((c) => c.title)),
    seniorities: facet(base.map((c) => c.seniority)).sort((a, b) => SENIORITY_ORDER.indexOf(a.value) - SENIORITY_ORDER.indexOf(b.value)),
    locations: facet(base.map((c) => c.location)),
    accounts: facet(base.map((c) => c.company)),
  };
  let rows = base.filter((c) => {
    if (q && !`${c.name} ${c.title} ${c.company} ${c.domain} ${c.location}`.toLowerCase().includes(q)) return false;
    if (title && c.title !== title) return false;
    if (seniority && c.seniority !== seniority) return false;
    if (location && c.location !== location) return false;
    if (account && c.company !== account) return false;
    if (withEmail && !c.email) return false;
    if (withLinkedin && !c.linkedin) return false;
    if (minFit && c.fit < minFit) return false;
    if (signal && !c.signals.includes(signal)) return false;
    return true;
  });
  rows = sortContacts(rows, String(body.sort || "fit"), body.dir === "asc" ? 1 : -1);
  const total = rows.length;
  const meta = { demo: set.demo, watchlist: set.watchlist, icp: set.icp, scopeCount: set.scopeCount, matched: base.length, total, facets };
  if (body.all) {
    const list = rows.slice(0, 5000);
    const rawOf = (c: Contact) => set.raw?.get(c.key);
    const leadCols = extraColsOf(list.map((c) => rawOf(c)?.lead), takenSlugs(MAKER_COLS), "l:");
    const acctCols = companyLabels(extraColsOf(list.map((c) => rawOf(c)?.account), takenSlugs(MAKER_COLS, leadCols), "a:"));
    const columns = [...leadCols, ...acctCols];
    const withFields = list.map((c) => {
      const v = { ...extraValues(rawOf(c)?.lead, "l:"), ...extraValues(rawOf(c)?.account, "a:") };
      return { ...c, fields: Object.fromEntries(columns.map((k) => [k.key, v[k.key] ?? ""])) };
    });
    return NextResponse.json({ ...meta, rows: withFields, columns });
  }
  const limit = Math.max(1, Math.min(100, Number(body.limit) || 10));
  const page = Math.max(1, Number(body.page) || 1);
  return NextResponse.json({ ...meta, page, limit, rows: rows.slice((page - 1) * limit, page * limit) });
}
