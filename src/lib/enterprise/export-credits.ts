import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { LeadExportCharge } from "@/lib/models/reveal-credits";
import { normDomain } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES } from "@/lib/enterprise/pricing";
import { contactKeyOf } from "@/lib/enterprise/reveal-rules";
import { refundCredits, spendExactly, walletOf } from "@/lib/enterprise/reveal";

export type ExportLead = { linkedin?: string; name?: string; firstName?: string; lastName?: string; domain?: string; company?: string; email?: string; phone?: string };

const clean = (v: unknown) => String(v ?? "").trim();

export function hasContactData(l: ExportLead): boolean {
  return !!(clean(l.email) || clean(l.phone));
}

export function exportLeadKey(l: ExportLead): string {
  const key = contactKeyOf({ linkedin: l.linkedin, name: l.name, firstName: l.firstName, lastName: l.lastName, domain: l.domain });
  if (key) return key;
  const name = clean(l.name || `${l.firstName || ""} ${l.lastName || ""}`).toLowerCase().replace(/\s+/g, " ");
  const where = normDomain(clean(l.domain)) || clean(l.company).toLowerCase();
  return name && where ? `nc:${name}@${where}` : "";
}

export function fromBuildLead(l: { accountDomain?: string; input?: Record<string, unknown>; enriched?: Record<string, unknown> }): ExportLead {
  const v = (k: string) => clean(l.input?.[k] || l.enriched?.[k]);
  return {
    linkedin: v("linkedin_url"), name: v("full_name"), firstName: v("first_name"), lastName: v("last_name"),
    domain: l.accountDomain || v("company_domain"), company: v("company_name"),
    email: v("email"), phone: v("phone") || v("mobile_phone") || v("direct_phone"),
  };
}

export function leadExportDue(leads: ExportLead[]): string[] {
  const keys = new Set<string>();
  for (const l of leads) {
    if (hasContactData(l)) continue;
    const k = exportLeadKey(l);
    if (k) keys.add(k);
  }
  return Array.from(keys);
}

export async function chargeLeadExport(companyId: string, actor: string, leads: ExportLead[]): Promise<NextResponse | null> {
  const rate = CREDIT_RATES.leadExport;
  const due = leadExportDue(leads);
  if (rate <= 0 || due.length === 0) return null;
  await connectDB();
  const already = new Set<string>();
  for (let i = 0; i < due.length; i += 5000) {
    const hit = await LeadExportCharge.find({ companyId, leadKey: { $in: due.slice(i, i + 5000) } }).distinct("leadKey");
    for (const k of hit) already.add(String(k));
  }
  const fresh = due.filter((k) => !already.has(k));
  if (fresh.length === 0) return null;
  const need = fresh.length * rate;
  const { balance } = await walletOf(companyId);
  const tooFew = (have: number) => NextResponse.json({
    error: `${fresh.length.toLocaleString()} of these leads have no email or phone. Exporting each costs ${rate} credit, once per lead, so this export needs ${need.toLocaleString()} credits. Your team has ${Math.floor(have).toLocaleString()}. Re-exports and leads with an email or phone are free.`,
    code: "insufficient_credits", need, balance: Math.floor(have),
  }, { status: 402 });
  if (balance < need) return tooFew(balance);
  const paid = await spendExactly(companyId, need);
  if (!paid.ok) return tooFew((await walletOf(companyId)).balance);
  let claimed = 0;
  for (let i = 0; i < fresh.length; i += 1000) {
    const res = await LeadExportCharge.bulkWrite(fresh.slice(i, i + 1000).map((leadKey) => ({
      updateOne: { filter: { companyId, leadKey }, update: { $setOnInsert: { companyId, leadKey, credits: rate, actor } }, upsert: true },
    })), { ordered: false });
    claimed += res.upsertedCount || 0;
  }
  const over = (fresh.length - claimed) * rate;
  if (over > 0) {
    const fromTopup = Math.min(over, paid.fromTopup);
    await refundCredits(companyId, over - fromTopup, fromTopup);
  }
  return null;
}
