import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import { presetColumns } from "@/lib/client-column-presets";

type Col = { key: string; label: string; type?: string; custom?: boolean; system?: boolean; sourceHeader?: string; needles?: string[] };

const slugKey = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
const normLabel = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\boptional\b/g, "").trim();

export async function excludedFormatKeys(projectId: string, kind: "leads" | "accounts"): Promise<Set<string>> {
  const acc = await AccountsSheet.findOne({ projectId })
    .select("templateExcludedLeadsCols templateExcludedAccountsCols templateDeletedLeadsCols templateDeletedAccountsCols")
    .lean<{
      templateExcludedLeadsCols?: string[]; templateExcludedAccountsCols?: string[];
      templateDeletedLeadsCols?: string[]; templateDeletedAccountsCols?: string[];
    } | null>();
  const raw = kind === "leads"
    ? [...(acc?.templateExcludedLeadsCols || []), ...(acc?.templateDeletedLeadsCols || [])]
    : [...(acc?.templateExcludedAccountsCols || []), ...(acc?.templateDeletedAccountsCols || [])];
  return new Set(raw.map((k) => String(k || "").trim()).filter(Boolean));
}

export function dropExcludedColumns<T extends { key: string; label?: string }>(cols: T[], excluded: Set<string>): T[] {
  if (excluded.size === 0) return cols;
  return cols.filter((c) => !excluded.has(c.key) && !excluded.has(slugKey(c.label || "")));
}

export async function requiredFormatLeadColumns(projectId: string, clientName: string): Promise<Col[]> {
  const [acc, leadCfg] = await Promise.all([
    AccountsSheet.findOne({ projectId }).select("templateExcludedLeadsCols templateDeletedLeadsCols")
      .lean<{ templateExcludedLeadsCols?: string[]; templateDeletedLeadsCols?: string[] } | null>(),
    LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols")
      .lean<{ templateCustomLeadsCols?: Array<{ key?: string; label?: string }> } | null>(),
  ]);

  const excluded = new Set([
    ...(acc?.templateExcludedLeadsCols || []),
    ...(acc?.templateDeletedLeadsCols || []),
  ].map(String));
  const out: Col[] = [];
  for (const p of presetColumns(clientName, "leads").columns) {
    if (excluded.has(p.key)) continue;
    out.push({ key: p.key, label: p.label, type: "text", needles: [normLabel(p.label)] });
  }
  for (const cc of leadCfg?.templateCustomLeadsCols || []) {
    if (!cc?.key || excluded.has(String(cc.key))) continue;
    if (out.some((c) => c.key === cc.key)) continue;
    out.push({ key: String(cc.key), label: String(cc.label || cc.key), type: "text", needles: [normLabel(String(cc.label || cc.key))] });
  }
  return out;
}

export function mergeFormatIntoColumns(stored: Col[], format: Col[]): Col[] {
  if (format.length === 0) return stored;

  const byKey = new Map<string, Col>();
  const byLabel = new Map<string, Col>();
  for (const c of stored) {
    byKey.set(c.key, c);
    const n = normLabel(c.label);
    if (n && !byLabel.has(n)) byLabel.set(n, c);
  }

  const merged: Col[] = [];
  const taken = new Set<string>();
  for (const f of format) {
    const hit = byKey.get(f.key) || byLabel.get(normLabel(f.label)) || byKey.get(slugKey(f.label));
    if (hit) { merged.push(hit); taken.add(hit.key); }
    else merged.push({ ...f, system: true });
  }
  for (const c of stored) if (!taken.has(c.key)) merged.push(c);
  return merged;
}

export async function requiredFormatColumns(projectId: string, clientName: string, kind: "leads" | "accounts"): Promise<Col[]> {
  const [acc, leadCfg] = await Promise.all([
    AccountsSheet.findOne({ projectId })
      .select("templateExcludedLeadsCols templateExcludedAccountsCols templateDeletedLeadsCols templateDeletedAccountsCols templateCustomAccountsCols")
      .lean<{
        templateExcludedLeadsCols?: string[]; templateExcludedAccountsCols?: string[];
        templateDeletedLeadsCols?: string[]; templateDeletedAccountsCols?: string[];
        templateCustomAccountsCols?: Array<{ key?: string; label?: string }>;
      } | null>(),
    kind === "leads"
      ? LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols")
          .lean<{ templateCustomLeadsCols?: Array<{ key?: string; label?: string }> } | null>()
      : Promise.resolve(null),
  ]);

  const excluded = new Set((kind === "leads"
    ? [...(acc?.templateExcludedLeadsCols || []), ...(acc?.templateDeletedLeadsCols || [])]
    : [...(acc?.templateExcludedAccountsCols || []), ...(acc?.templateDeletedAccountsCols || [])]
  ).map(String));
  const custom = (kind === "leads" ? leadCfg?.templateCustomLeadsCols : acc?.templateCustomAccountsCols) || [];

  const out: Col[] = [];
  for (const p of presetColumns(clientName, kind).columns) {
    if (excluded.has(p.key)) continue;
    out.push({ key: p.key, label: p.label, type: "text", needles: [normLabel(p.label)] });
  }
  for (const cc of custom) {
    if (!cc?.key || excluded.has(String(cc.key))) continue;
    if (out.some((c) => c.key === cc.key)) continue;
    out.push({ key: String(cc.key), label: String(cc.label || cc.key), type: "text", needles: [normLabel(String(cc.label || cc.key))] });
  }
  return out;
}

function aliases(label: string, key?: string): Set<string> {
  const out = new Set<string>();
  const add = (v: string) => { const k = slugKey(v); if (k && k !== "col") out.add(k); };
  if (key) out.add(key);
  const n = normLabel(label);
  if (!n) return out;
  add(n);
  for (const part of n.split(/\s+or\s+/)) add(part);
  add(n.replace(/\b(url|link|id|no|number)\b\s*$/, "").trim());
  add(n.replace(/\bsub\s+/g, "sub"));
  add(n.replace(/\bsub(?=[a-z])/g, "sub "));
  return out;
}

export function restrictToFormat<T extends { key: string; label?: string; system?: boolean }>(cols: T[], format: Col[]): T[] {
  if (format.length === 0) return cols;
  const allowed = new Set<string>();
  for (const f of format) for (const a of aliases(f.label, f.key)) allowed.add(a);
  return cols.filter((c) => {
    for (const a of aliases(c.label || "", c.key)) if (allowed.has(a)) return true;
    return false;
  });
}

export function columnsOutsideFormat<T extends { key: string; label?: string }>(cols: T[], format: Col[]): string[] {
  if (format.length === 0) return [];
  const kept = new Set(restrictToFormat(cols, format).map((c) => c.key));
  return cols.filter((c) => !kept.has(c.key)).map((c) => String(c.label || c.key));
}
