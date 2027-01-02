import { NextResponse } from "next/server";
import { logAudit } from "@/lib/enterprise/audit-log";
import { connectDB } from "@/lib/mongodb";
import { LeadExportCharge } from "@/lib/models/reveal-credits";
import { normDomain } from "@/lib/enterprise/build-fields";
import { BuildAccount, BuildRun, HarvinFound } from "@/lib/models/build-run";
import ProjectAccount from "@/lib/models/project-account";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";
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

export async function leadExportQuote(companyId: string, leads: ExportLead[]): Promise<number> {
  const rate = CREDIT_RATES.leadExport;
  const due = leadExportDue(leads);
  if (rate <= 0 || due.length === 0) return 0;
  await connectDB();
  const already = new Set<string>();
  for (let i = 0; i < due.length; i += 5000) {
    for (const k of await LeadExportCharge.find({ companyId, leadKey: { $in: due.slice(i, i + 5000) } }).distinct("leadKey")) already.add(String(k));
  }
  return due.filter((k) => !already.has(k)).length * rate;
}

export type ExportCharge = { denied: NextResponse; keep?: undefined; skipped?: undefined } | { denied?: undefined; keep: boolean[]; skipped: number };

async function chargeLeadExportInner(companyId: string, actor: string, leads: ExportLead[], opts: { partial?: boolean } = {}): Promise<ExportCharge> {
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
  const { balance } = await walletOf(companyId, actor);
  let pay = fresh;
  if (balance < fresh.length * rate) {
    if (!opts.partial) return tooFew(balance);
    pay = fresh.slice(0, Math.floor(balance / rate));
  }
  if (pay.length > 0) {
    const paid = await spendExactly(companyId, pay.length * rate, actor, { feature: "Exports", action: "Contact export", description: `${pay.length.toLocaleString("en-US")} contact${pay.length === 1 ? "" : "s"}` });
    if (!paid.ok) return tooFew((await walletOf(companyId, actor)).balance);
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
      await refundCredits(companyId, over - fromTopup, fromTopup, actor);
    }
  }
  const keep = keepFor(new Set(pay));
  return { keep, skipped: keep.filter((k) => !k).length };
}

export type ExportGroup = { domain?: string; company?: string; leads: ExportLead[] };
export type ExportOpts = { partial?: boolean; confirmed?: boolean; withLeads?: boolean; source?: string };
export type GroupCharge = { denied: NextResponse; keepAccount?: undefined; keepLead?: undefined } | { denied?: undefined; keepAccount: boolean[]; keepLead: boolean[][] };

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

const companyProjects = async (companyId: string) => (await BuildRun.distinct("projectId", { companyId })).map(String);

const cleanDomains = (domains: string[]) => Array.from(new Set(domains.map((d) => normDomain(d)).filter(Boolean)));

export async function foundByHarvin(companyId: string, domains: string[]): Promise<Set<string>> {
  const list = cleanDomains(domains);
  const found = new Set<string>();
  if (!companyId || list.length === 0) return found;
  await connectDB();
  const projectIds = await companyProjects(companyId);
  for (let i = 0; i < list.length; i += 5000) {
    const part = { $in: list.slice(i, i + 5000) };
    const [built, kept] = await Promise.all([
      BuildAccount.aggregate<{ _id: string; source: string }>([
        { $match: { projectId: { $in: projectIds }, companyId, domain: part } },
        { $project: { domain: 1, source: 1, createdAt: 1 } },
        { $sort: { createdAt: 1, _id: 1 } },
        { $group: { _id: "$domain", source: { $first: "$source" } } },
      ]).allowDiskUse(true),
      HarvinFound.find({ companyId, domain: part }).distinct("domain"),
    ]);
    for (const b of built) if (b.source === "discovered") found.add(b._id);
    for (const d of kept) found.add(String(d));
  }
  return found;
}

async function rememberFound(companyId: string, domains: string[]) {
  for (let i = 0; i < domains.length; i += 1000) {
    await HarvinFound.bulkWrite(domains.slice(i, i + 1000).map((domain) => ({
      updateOne: { filter: { _id: `${companyId}|${domain}` }, update: { $setOnInsert: { companyId, domain } }, upsert: true },
    })), { ordered: false });
  }
}

export async function keepFoundByHarvin(companyId: string, runId: string) {
  const domains = (await BuildAccount.find({ runId, source: "discovered" }).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain);
  if (domains.length) await rememberFound(companyId, Array.from(await foundByHarvin(companyId, domains)));
}

export async function rememberPicked(companyId: string, projectIds: string[], domains: string[]) {
  const list = cleanDomains(domains);
  if (!companyId || list.length === 0) return;
  await connectDB();
  const projects = Array.from(new Set([...projectIds, ...(await companyProjects(companyId))]));
  const [owned, built] = await Promise.all([
    ProjectAccount.find({ projectId: { $in: projects }, domain: { $in: list } }).distinct("domain"),
    BuildAccount.find({ projectId: { $in: projects }, domain: { $in: list } }).distinct("domain"),
  ]);
  const have = new Set([...owned, ...built].map(String));
  await rememberFound(companyId, list.filter((d) => !have.has(d)));
}

export function accountExportKey(g: { domain?: string; company?: string }): string {
  const d = normDomain(clean(g.domain));
  if (d) return `acct:${d}`;
  const c = clean(g.company).toLowerCase();
  return c ? `acct:name:${c}` : "";
}

async function chargeExportInner(companyId: string, actor: string, groups: ExportGroup[], opts: ExportOpts = {}): Promise<GroupCharge> {
  const acctRate = CREDIT_RATES.accountExport;
  const leadRate = CREDIT_RATES.leadExport;
  const due: Array<{ key: string; rate: number }> = [];
  const seen = new Set<string>();
  const add = (key: string, rate: number) => { if (key && rate > 0 && !seen.has(key)) { seen.add(key); due.push({ key, rate }); } };
  const found = acctRate > 0 ? await foundByHarvin(companyId, groups.map((g) => clean(g.domain))) : new Set<string>();
  const acctKey = (g: ExportGroup) => (found.has(normDomain(clean(g.domain))) ? accountExportKey(g) : "");
  for (const g of groups) {
    add(acctKey(g), acctRate);
    for (const l of g.leads) if (!hasContactData(l)) add(exportLeadKey(l), leadRate);
  }
  const plan = (paid: Set<string>, already: Set<string>) => {
    const ok = (key: string) => !key || already.has(key) || paid.has(key);
    const keepAccount = groups.map((g) => acctRate <= 0 || ok(acctKey(g)));
    const keepLead = groups.map((g, i) => g.leads.map((l) => keepAccount[i] && (hasContactData(l) || leadRate <= 0 || ok(exportLeadKey(l)))));
    return { keepAccount, keepLead };
  };
  if (due.length === 0) return plan(new Set(), new Set());
  await connectDB();
  const already = new Set<string>();
  const keys = due.map((d) => d.key);
  for (let i = 0; i < keys.length; i += 5000) {
    const hit = await LeadExportCharge.find({ companyId, leadKey: { $in: keys.slice(i, i + 5000) } }).distinct("leadKey");
    for (const k of hit) already.add(String(k));
  }
  const fresh = due.filter((d) => !already.has(d.key));
  const affordable = (have: number) => {
    const out: typeof fresh = [];
    let left = have;
    for (const d of fresh) { if (d.rate > left) break; left -= d.rate; out.push(d); }
    return out;
  };
  const need = fresh.reduce((n, d) => n + d.rate, 0);
  const tooFew = (have: number) => {
    const { keepAccount, keepLead } = plan(new Set(affordable(have).map((d) => d.key)), already);
    const accts = keepAccount.filter(Boolean).length;
    const leads = keepLead.flat().filter(Boolean).length;
    const totalLeads = groups.reduce((n, g) => n + g.leads.length, 0);
    const parts = [`${accts.toLocaleString()} of ${plural(groups.length, "account")}`];
    if (opts.withLeads) parts.push(`${leads.toLocaleString()} of ${plural(totalLeads, "lead")}`);
    return {
      denied: NextResponse.json({
        error: `You have insufficient credits. Only ${parts.join(" and ")} will be exported. Please add more credits to export the entire list.`,
        code: "insufficient_credits", need, balance: Math.floor(have), exportable: accts, total: groups.length,
        exportLabel: accts > 0 ? `Export ${plural(accts, "account")}` : "",
      }, { status: 402 }),
    };
  };
  if (fresh.length === 0) return plan(new Set(), already);
  const { balance } = await walletOf(companyId, actor);
  let pay = fresh;
  if (balance < need) {
    if (!opts.partial) return tooFew(balance);
    pay = affordable(balance);
  } else if (!opts.partial && !opts.confirmed) {
    return {
      denied: NextResponse.json({
        error: `Exporting ${fresh.length.toLocaleString()} compan${fresh.length === 1 ? "y" : "ies"} uses ${creditsLabel(need)}.`,
        code: "confirm_export", need, balance: Math.floor(balance), exportable: groups.length, total: groups.length,
      }, { status: 402 }),
    };
  }
  const cost = pay.reduce((n, d) => n + d.rate, 0);
  if (cost > 0) {
    const paid = await spendExactly(companyId, cost, actor, { feature: "Exports", action: "Company export", description: `${pay.length.toLocaleString("en-US")} compan${pay.length === 1 ? "y" : "ies"}` });
    if (!paid.ok) return tooFew((await walletOf(companyId, actor)).balance);
    let over = 0;
    for (let i = 0; i < pay.length; i += 1000) {
      const chunk = pay.slice(i, i + 1000);
      const res = await LeadExportCharge.bulkWrite(chunk.map((d) => ({
        updateOne: { filter: { companyId, leadKey: d.key }, update: { $setOnInsert: { companyId, leadKey: d.key, credits: d.rate, actor } }, upsert: true },
      })), { ordered: false });
      const ids = new Set(Object.keys(res.upsertedIds || {}).map(Number));
      chunk.forEach((d, j) => { if (!ids.has(j)) over += d.rate; });
    }
    if (over > 0) {
      const fromTopup = Math.min(over, paid.fromTopup);
      await refundCredits(companyId, over - fromTopup, fromTopup, actor);
    }
  }
  return plan(new Set(pay.map((d) => d.key)), already);
}

const plural2 = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

export async function chargeLeadExport(companyId: string, actor: string, leads: ExportLead[], opts: { partial?: boolean; source?: string } = {}): Promise<ExportCharge> {
  const r = await chargeLeadExportInner(companyId, actor, leads, opts);
  if (!r.denied) {
    const n = r.keep.filter(Boolean).length;
    const emails = leads.filter((l, i) => r.keep[i] && l.email).length, phones = leads.filter((l, i) => r.keep[i] && l.phone).length;
    void logAudit({ companyId, actor, kind: "export", title: `Exported ${plural2(n, "lead")}`, detail: [opts.source, `${plural2(emails, "email")} · ${plural2(phones, "phone number")}`].filter(Boolean).join(" · "), count: n });
  }
  return r;
}

export async function chargeExport(companyId: string, actor: string, groups: ExportGroup[], opts: ExportOpts = {}): Promise<GroupCharge> {
  const r = await chargeExportInner(companyId, actor, groups, opts);
  if (!r.denied) {
    const accts = r.keepAccount.filter(Boolean).length;
    const leads = r.keepLead.flat().filter(Boolean).length;
    void logAudit({ companyId, actor, kind: "export", title: `Exported ${plural2(accts, "account")}${opts.withLeads && leads ? ` and ${plural2(leads, "lead")}` : ""}`, detail: opts.source || "", count: accts + leads });
  }
  return r;
}
