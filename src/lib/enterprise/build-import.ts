import { connectDB } from "@/lib/mongodb";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { ACCOUNT_FIELDS, LEAD_FIELDS, normDomain, type BuildField } from "@/lib/enterprise/build-fields";
import { nameKey } from "@/lib/enterprise/reveal";
import { cleanCompanyName, splitPersonName } from "@/lib/enterprise/normalize";

type Col = { key: string; label: string; type?: string; needles?: string[]; system?: boolean; custom?: boolean; sourceHeader?: string };

const slug = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\boptional\b/g, "").trim();

function resolveColumns(fields: BuildField[], used: string[], columns: Col[]): { map: Map<string, string>; columns: Col[] } {
  const map = new Map<string, string>();
  const next = [...columns];
  const taken = new Set<string>();
  for (const key of used) {
    const f = fields.find((x) => x.key === key);
    if (!f) continue;
    const want = new Set([norm(f.label), ...f.aliases.map(norm), norm(key.replace(/_/g, " "))]);
    let col = next.find((c) => !taken.has(c.key) && (c.key === key || want.has(norm(c.label))));
    if (!col) {
      let k = slug(f.label);
      while (next.some((c) => c.key === k)) k = `${k}_x`;
      col = { key: k, label: f.label, type: /url|linkedin/i.test(f.label) ? "url" : "text", needles: [norm(f.label)], system: false, custom: true, sourceHeader: f.label };
      next.push(col);
    }
    taken.add(col.key);
    map.set(key, col.key);
  }
  return { map, columns: next };
}

export type ImportAccount = { domain: string; company: string; fields: Record<string, string> };

export async function mergeAccounts(projectId: string, input: ImportAccount[], extraFields: BuildField[] = []): Promise<{ added: number; updated: number; filled: number }> {
  await connectDB();
  const doc = await AccountsSheet.findOne({ projectId }).select("rows columns manualDnc removedDomains")
    .lean<{ rows?: Array<{ domain: string; company?: string; dnc?: boolean; rootKey?: string; extras?: Record<string, unknown> }>; columns?: Col[]; manualDnc?: string[]; removedDomains?: string[] } | null>();
  const rows = (doc?.rows || []).map((r) => ({ ...r, extras: { ...(r.extras || {}) } }));
  const byDomain = new Map(rows.map((r, i) => [normalizeDomain(r.domain), i]));
  const used = Array.from(new Set(input.flatMap((r) => Object.keys(r.fields).filter((k) => String(r.fields[k] || "").trim()))));
  const { map, columns } = resolveColumns([...ACCOUNT_FIELDS, ...extraFields], Array.from(new Set(["company_name", "domain", ...extraFields.map((f) => f.key), ...used])), doc?.columns || []);
  const dnc = new Set((doc?.manualDnc || []).map(normalizeDomain));
  const removed = new Set((doc?.removedDomains || []).map(normalizeDomain));
  let added = 0, updated = 0, filled = 0;
  for (const a of input) {
    const domain = normalizeDomain(a.domain);
    if (!domain || !domain.includes(".")) continue;
    removed.delete(domain);
    const values: Record<string, string> = { ...a.fields, domain, company_name: cleanCompanyName(a.fields.company_name || a.company || "") };
    const i = byDomain.get(domain);
    if (i === undefined) {
      const extras: Record<string, string> = {};
      for (const [k, v] of Object.entries(values)) { const ck = map.get(k); const s = String(v || "").trim(); if (ck && s) extras[ck] = s; }
      rows.push({ domain, company: cleanCompanyName(a.company || values.company_name || "") || domain, dnc: dnc.has(domain), rootKey: rootKeyFor(domain), extras });
      byDomain.set(domain, rows.length - 1);
      added += 1;
      continue;
    }
    const row = rows[i];
    let touched = false;
    for (const [k, v] of Object.entries(values)) {
      const ck = map.get(k);
      const s = String(v || "").trim();
      if (!ck || !s) continue;
      if (String(row.extras?.[ck] ?? "").trim()) continue;
      row.extras = { ...(row.extras || {}), [ck]: s };
      touched = true;
      filled += 1;
    }
    if (!row.company && a.company) { row.company = a.company; touched = true; }
    if (touched) updated += 1;
  }
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { rows, columns, removedDomains: Array.from(removed), updatedAt: new Date() }, $setOnInsert: { projectId, source: "upload" } },
    { upsert: true },
  );
  await rebuildProjectAccounts(projectId).catch(() => 0);
  return { added, updated, filled };
}

export type ImportLead = { fields: Record<string, string> };

export function leadKeyOf(f: Record<string, string>): string {
  const email = String(f.email || "").trim().toLowerCase();
  if (email) return `e:${email}`;
  const name = String(f.full_name || `${f.first_name || ""} ${f.last_name || ""}`).trim().toLowerCase().replace(/\s+/g, " ");
  const dom = normalizeDomain(f.company_domain || "");
  const li = String(f.linkedin_url || "").trim().toLowerCase().replace(/\/+$/, "");
  if (li) return `l:${li}`;
  return name ? `n:${name}|${dom}` : "";
}

export function withNames(f: Record<string, string>): Record<string, string> {
  const out = { ...f };
  const raw = String(out.full_name || "").trim() || `${out.first_name || ""} ${out.last_name || ""}`.trim();
  if (raw) {
    const nm = splitPersonName(raw);
    out.full_name = nm.full;
    const firstClean = out.first_name ? splitPersonName(out.first_name).full : "";
    if (!out.first_name || !firstClean || firstClean.split(" ")[0] !== String(out.first_name).trim()) out.first_name = nm.first;
    if (!out.last_name) out.last_name = nm.last;
  }
  if (out.company_name) out.company_name = cleanCompanyName(out.company_name);
  return out;
}

export async function mergeLeads(projectId: string, raw: ImportLead[], extraFields: BuildField[] = []): Promise<{ added: number; updated: number; filled: number }> {
  const input = raw.map((l) => ({ fields: withNames(l.fields) }));
  await connectDB();
  const doc = await LeadsSheet.findOne({ projectId }).select("rows columns").lean<{ rows?: Array<{ id: string; extras?: Record<string, unknown>; importedAt?: Date | null }>; columns?: Col[] } | null>();
  const rows = (doc?.rows || []).map((r) => ({ ...r, extras: { ...(r.extras || {}) } }));
  const used = Array.from(new Set(input.flatMap((r) => Object.keys(r.fields).filter((k) => String(r.fields[k] || "").trim()))));
  const { map, columns } = resolveColumns([...LEAD_FIELDS, ...extraFields], Array.from(new Set([...extraFields.map((f) => f.key), ...used])), doc?.columns || []);
  const reverse = (row: { extras?: Record<string, unknown> }) => {
    const f: Record<string, string> = {};
    for (const [fk, ck] of map) f[fk] = String(row.extras?.[ck] ?? "").trim();
    return f;
  };
  const byKey = new Map<string, number>();
  rows.forEach((r, i) => { const k = leadKeyOf(reverse(r)); if (k) byKey.set(k, i); });
  let seq = rows.reduce((m, r) => Math.max(m, Number(String(r.id).replace(/\D/g, "")) || 0), 0);
  let added = 0, updated = 0, filled = 0;
  const now = new Date();
  for (const l of input) {
    const k = leadKeyOf(l.fields);
    if (!k) continue;
    const i = byKey.get(k);
    if (i === undefined) {
      const extras: Record<string, string> = {};
      for (const [fk, v] of Object.entries(l.fields)) { const ck = map.get(fk); const s = String(v || "").trim(); if (ck && s) extras[ck] = s; }
      seq += 1;
      rows.push({ id: `r${seq}`, extras, importedAt: now });
      byKey.set(k, rows.length - 1);
      added += 1;
      continue;
    }
    const row = rows[i];
    let touched = false;
    for (const [fk, v] of Object.entries(l.fields)) {
      const ck = map.get(fk);
      const s = String(v || "").trim();
      if (!ck || !s || String(row.extras?.[ck] ?? "").trim()) continue;
      row.extras = { ...(row.extras || {}), [ck]: s };
      touched = true;
      filled += 1;
    }
    if (touched) updated += 1;
  }
  await LeadsSheet.updateOne(
    { projectId },
    { $set: { rows, columns, updatedAt: now, "totals.uploaded": rows.length }, $setOnInsert: { projectId, source: "upload" } },
    { upsert: true },
  );
  await buildAccountLeadLinks(projectId).then(() => rebuildProjectAccounts(projectId)).catch(() => 0);
  return { added, updated, filled };
}

const liSlug = (u: string) => (String(u || "").toLowerCase().match(/linkedin\.com\/(?:in|pub)\/([^/?#\s]+)/) || [])[1] || "";

export async function relinkProjectAccounts(projectId: string): Promise<void> {
  await buildAccountLeadLinks(projectId).then(() => rebuildProjectAccounts(projectId)).catch(() => 0);
}

export async function fillLeadContact(projectId: string, person: Record<string, string>, field: "email" | "phone", value: string, opts: { relink?: boolean } = {}): Promise<"filled" | "exists" | "added"> {
  await connectDB();
  const doc = await LeadsSheet.findOne({ projectId }).select("rows columns").lean<{ rows?: Array<{ id: string; extras?: Record<string, unknown>; importedAt?: Date | null }>; columns?: Col[] } | null>();
  const rows = doc?.rows || [];
  const { map, columns } = resolveColumns(LEAD_FIELDS, ["full_name", "linkedin_url", "company_domain", field], doc?.columns || []);
  const get = (r: { extras?: Record<string, unknown> }, fk: string) => { const ck = map.get(fk); return ck ? String(r.extras?.[ck] ?? "").trim() : ""; };
  const want = withNames(person);
  const li = liSlug(want.linkedin_url || "");
  const nm = nameKey(want.full_name || "");
  const dom = normDomain(want.company_domain || "");
  const idx = rows.findIndex((r) => {
    if (li && liSlug(get(r, "linkedin_url")) === li) return true;
    const rn = nameKey(get(r, "full_name") || `${get(r, "first_name")} ${get(r, "last_name")}`);
    return !!nm && rn === nm && !!dom && normDomain(get(r, "company_domain") || get(r, "email")) === dom;
  });
  if (idx < 0) { await mergeLeads(projectId, [{ fields: { ...want, [field]: value } }]); return "added"; }
  const ck = map.get(field);
  if (!ck || get(rows[idx], field)) return "exists";
  await LeadsSheet.updateOne({ projectId, "rows.id": rows[idx].id }, { $set: { [`rows.$.extras.${ck}`]: value, columns, updatedAt: new Date() } });
  if (field === "email" && opts.relink !== false) await relinkProjectAccounts(projectId);
  return "filled";
}
