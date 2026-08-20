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
    .select("templateExcludedLeadsCols templateExcludedAccountsCols")
    .lean<{ templateExcludedLeadsCols?: string[]; templateExcludedAccountsCols?: string[] } | null>();
  const raw = (kind === "leads" ? acc?.templateExcludedLeadsCols : acc?.templateExcludedAccountsCols) || [];
  return new Set(raw.map((k) => String(k || "").trim()).filter(Boolean));
}

/**
 * Drop the columns the user explicitly unticked in "Required Format".
 *
 * mergeFormatIntoColumns deliberately keeps anything the format does not mention, so
 * extra headers in someone's file are never thrown away. An unticked column looks
 * identical from there — absent from the format — so it survived in the stored snapshot
 * and rendered as a permanently "unmapped" column the user had already said they did not
 * want (Thyleads II: Contact LinkedIn, Company LinkedIn). Unticking is a decision, not
 * an omission, so it is applied here against the keys and the labels they slug to.
 */
export function dropExcludedColumns<T extends { key: string; label?: string }>(cols: T[], excluded: Set<string>): T[] {
  if (excluded.size === 0) return cols;
  return cols.filter((c) => !excluded.has(c.key) && !excluded.has(slugKey(c.label || "")));
}

/**
 * The columns the user chose in the "Required Format" modal: the client's preset minus
 * anything they unticked, plus any custom columns they added.
 *
 * That selection previously only drove the downloadable template, so a column the user
 * kept (Akamai: City / State / Country) never appeared in the Leads tab unless the
 * uploaded file happened to carry that exact header. Selecting a column is a statement
 * about the shape of the data, so it has to define the table too.
 */
export async function requiredFormatLeadColumns(projectId: string, clientName: string): Promise<Col[]> {
  const [acc, leadCfg] = await Promise.all([
    AccountsSheet.findOne({ projectId }).select("templateExcludedLeadsCols")
      .lean<{ templateExcludedLeadsCols?: string[] } | null>(),
    LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols")
      .lean<{ templateCustomLeadsCols?: Array<{ key?: string; label?: string }> } | null>(),
  ]);

  const excluded = new Set((acc?.templateExcludedLeadsCols || []).map(String));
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

/**
 * Union the stored columns with the chosen format, preserving the format's order and
 * keeping every stored mapping (sourceHeader) intact. A chosen column the file never
 * supplied renders as an empty column rather than vanishing — which is the honest
 * representation: the user asked for it, the data just hasn't arrived yet.
 */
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
    // Match on key first, then on label — an older upload may have slugged the same
    // column to a different key.
    const hit = byKey.get(f.key) || byLabel.get(normLabel(f.label)) || byKey.get(slugKey(f.label));
    if (hit) { merged.push(hit); taken.add(hit.key); }
    else merged.push({ ...f, system: true });
  }
  // Anything already in the sheet that the format does not mention (extra file headers,
  // legacy columns) stays — removing data a client already has would be worse.
  for (const c of stored) if (!taken.has(c.key)) merged.push(c);
  return merged;
}
