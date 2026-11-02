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

export type ExportCharge = { denied: NextResponse; keep?: undefined; skipped?: undefined } | { denied?: undefined; keep: boolean[]; skipped: number };

export async function chargeLeadExport(companyId: string, actor: string, leads: ExportLead[], opts: { partial?: boolean } = {}): Promise<ExportCharge> {
  const rate = CREDIT_RATES.leadExport;
  const all = { keep: leads.map(() => true), skipped: 0 };
  const due = leadExportDue(leads);
  if (rate <= 0 || due.length === 0) return all;
  await connectDB();
  const already = new Set<string>();
  for (let i = 0; i < due.length; i += 5000) {
    const hit = await LeadExportCharge.find({ companyId, leadKey: { $in: due.slice(i, i + 5000) } }).distinct("leadKey");
    for (const k of hit) already.add(String(k));
  }
  const fresh = due.filter((k) => !already.has(k));
  if (fresh.length === 0) return all;
  const keepFor = (paid: Set<string>) => leads.map((l) => {
    if (hasContactData(l)) return true;
    const k = exportLeadKey(l);
    return !k || already.has(k) || paid.has(k);
  });
  const tooFew = (have: number) => {
    const affordable = Math.max(0, Math.floor(have / rate));
    const keep = keepFor(new Set(fresh.slice(0, affordable)));
    const exportable = keep.filter(Boolean).length;
    return {
      denied: NextResponse.json({
        error: `You have insufficient credits. Only ${exportable.toLocaleString()} of ${leads.length.toLocaleString()} contact${leads.length === 1 ? "" : "s"} will be exported. Please add more credits to export the entire list.`,
        code: "insufficient_credits", need: fresh.length * rate, balance: Math.floor(have), exportable, total: leads.length,
      }, { status: 402 }),
    };
  };
  const { balance } = await walletOf(companyId);
  let pay = fresh;
  if (balance < fresh.length * rate) {
    if (!opts.partial) return tooFew(balance);
    pay = fresh.slice(0, Math.floor(balance / rate));
  }
  if (pay.length > 0) {
    const paid = await spendExactly(companyId, pay.length * rate);
    if (!paid.ok) return tooFew((await walletOf(companyId)).balance);
    let claimed = 0;
    for (let i = 0; i < pay.length; i += 1000) {
      const res = await LeadExportCharge.bulkWrite(pay.slice(i, i + 1000).map((leadKey) => ({
        updateOne: { filter: { companyId, leadKey }, update: { $setOnInsert: { companyId, leadKey, credits: rate, actor } }, upsert: true },
      })), { ordered: false });
      claimed += res.upsertedCount || 0;
    }
    const over = (pay.length - claimed) * rate;
    if (over > 0) {
      const fromTopup = Math.min(over, paid.fromTopup);
      await refundCredits(companyId, over - fromTopup, fromTopup);
    }
  }
  const keep = keepFor(new Set(pay));
  return { keep, skipped: keep.filter((k) => !k).length };
}
