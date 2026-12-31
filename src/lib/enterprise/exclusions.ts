import { connectDB } from "@/lib/mongodb";
import { Exclusion, ExclusionRule, type ExclusionKind } from "@/lib/models/exclusion";
import { BuildContext } from "@/lib/models/build-run";
import Opportunity from "@/lib/models/opportunity";
import { normalizeDomain } from "@/lib/accounts-domain";

export type Facts = { domain: string; name?: string; industry?: string; country?: string; employees?: string | number; revenue?: string | number };
export type Rule = { id: string; field: string; op: string; value: string; active: boolean };

export const KIND_LABEL: Record<ExclusionKind, string> = { customer: "Active customer", existing: "Already in your data", opportunity: "Active opportunity", dnc: "Do Not Contact", competitor: "Competitor", rejected: "Rejected company" };

export const LIST_EXCLUDED = [KIND_LABEL.dnc, KIND_LABEL.customer, KIND_LABEL.existing, KIND_LABEL.competitor, KIND_LABEL.opportunity, KIND_LABEL.rejected];

export const nameKey = (s: string) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ")
  .replace(/\b(private|pvt|limited|ltd|inc|llc|llp|corp|corporation|co|company|technologies|technology|solutions|services)\b/g, " ").replace(/\s+/g, " ").trim();

export function entryKey(raw: string): { key: string; domain: string; name: string } | null {
  const t = String(raw || "").trim();
  if (!t) return null;
  const d = normalizeDomain(t);
  if (d && d.includes(".") && !/\s/.test(t)) return { key: `d:${d}`, domain: d, name: "" };
  const n = nameKey(t);
  return n ? { key: `n:${n}`, domain: "", name: t } : null;
}

const num = (v: unknown) => { const m = String(v ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/g); return m ? Math.max(...m.map(Number)) : null; };

export function ruleMatches(r: Rule, f: Facts): boolean {
  if (!r.active) return false;
  const raw = r.field === "employees" ? f.employees : r.field === "revenue" ? f.revenue : (f as Record<string, unknown>)[r.field];
  const have = String(raw ?? "").toLowerCase().trim();
  const want = String(r.value || "").toLowerCase().trim();
  if (!want) return false;
  if (r.op === "lt" || r.op === "gt") {
    const a = num(raw), b = num(want);
    if (a == null || b == null) return false;
    return r.op === "lt" ? a < b : a > b;
  }
  if (!have) return false;
  if (r.op === "equals") return have === want;
  if (r.op === "ends_with") return have.endsWith(want);
  if (r.op === "not_contains") return !have.includes(want);
  return have.includes(want);
}

export function describeRule(r: Rule): string {
  const field = { industry: "Industry", country: "Country", employees: "Employees", revenue: "Revenue", domain: "Domain", name: "Company name" }[r.field] || r.field;
  const op = { contains: "contains", equals: "is", not_contains: "does not contain", ends_with: "ends with", lt: "is less than", gt: "is more than" }[r.op] || r.op;
  return `${field} ${op} ${r.value}`;
}

const tokens = (s?: string) => String(s || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
const OPEN = ["discovery", "qualification", "evaluation", "solutioning", "proposal", "negotiation"];

export async function loadExclusions(companyId: string, opts: { profileLists?: boolean; rejected?: boolean } = {}) {
  await connectDB();
  const [entries, rules, ctx, opps] = await Promise.all([
    Exclusion.find({ companyId }).lean<Array<{ kind: ExclusionKind; key: string; domain: string; name: string }>>(),
    ExclusionRule.find({ companyId, active: true }).lean<Rule[]>(),
    BuildContext.findOne({ companyId }).select("clients dnc").lean<{ clients?: string; dnc?: string } | null>(),
    Opportunity.find({ companyId, stage: { $in: OPEN } }).select("company domain").lean<Array<{ company?: string; domain?: string }>>().catch(() => []),
  ]);
  const byDomain = new Map<string, string>();
  const byName = new Map<string, string>();
  const put = (raw: string, reason: string) => { const k = entryKey(raw); if (!k) return; if (k.domain) { if (!byDomain.has(k.domain)) byDomain.set(k.domain, reason); } else if (!byName.has(nameKey(k.name))) byName.set(nameKey(k.name), reason); };
  for (const e of entries) { if (e.kind === "rejected" && opts.rejected === false) continue; const reason = KIND_LABEL[e.kind]; if (e.domain) { if (!byDomain.has(e.domain)) byDomain.set(e.domain, reason); } else if (e.name) put(e.name, reason); }
  if (opts.profileLists !== false) {
    for (const t of tokens(ctx?.clients)) put(t, KIND_LABEL.customer);
    for (const t of tokens(ctx?.dnc)) put(t, KIND_LABEL.dnc);
  }
  for (const o of opps) { if (o.domain) put(o.domain, KIND_LABEL.opportunity); else if (o.company) put(o.company, KIND_LABEL.opportunity); }
  return {
    reasonFor(f: Facts): string {
      const d = normalizeDomain(f.domain || "");
      if (d && byDomain.has(d)) return byDomain.get(d)!;
      const n = nameKey(f.name || "");
      if (n && byName.has(n)) return byName.get(n)!;
      const r = rules.find((x) => ruleMatches(x, { ...f, domain: d }));
      return r ? `Rule: ${describeRule(r)}` : "";
    },
    size: byDomain.size + byName.size + rules.length,
  };
}
