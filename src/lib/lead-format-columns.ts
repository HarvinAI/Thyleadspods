import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import { presetColumns } from "@/lib/client-column-presets";

type Col = { key: string; label: string; type?: string; custom?: boolean; system?: boolean; sourceHeader?: string; needles?: string[] };

const slugKey = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
const normLabel = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\boptional\b/g, "").trim();

/**
 * The columns the user chose in the "Required Format" modal: the client's preset minus
 * anything they unticked, plus any custom columns they added.
 *
 * That selection previously only drove the downloadable template, so a column the user
 * kept (Akamai: City / State / Country) never appeared in the Leads tab unless the
 * uploaded file happened to carry that exact header. Selecting a column is a statement
 * about the shape of the data, so it has to define the table too.
 */
/**
 * Every key the Required Format says is not part of this client's table.
 *
 * There are two ways to say it and both mean the same thing here. Unticking a column
 * leaves it in the format as unwanted (`templateExcluded*Cols`); deleting one removes it
 * from the format altogether (`templateDeleted*Cols`). Only the first was ever consulted,
 * so a DELETED column was regenerated from the client preset on every read and arrived at
 * the table with nothing mapped to it — Akamai deleted eighteen and saw all eighteen come
 * back, each labelled "unmapped", asking to be fixed by renaming a sheet header for a
 * column they had thrown away.
 */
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

export async function requiredFormatLeadColumns(projectId: string, clientName: string): Promise<Col[]> {
  const [acc, leadCfg] = await Promise.all([
    AccountsSheet.findOne({ projectId }).select("templateExcludedLeadsCols templateDeletedLeadsCols")
      .lean<{ templateExcludedLeadsCols?: string[]; templateDeletedLeadsCols?: string[] } | null>(),
    LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols")
      .lean<{ templateCustomLeadsCols?: Array<{ key?: string; label?: string }> } | null>(),
  ]);

  // Unticked and deleted both mean "not part of this table" — see excludedFormatKeys.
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


/**
 * The columns the Required Format allows, for either table.
 *
 * The generalised form of requiredFormatLeadColumns — accounts needed the same answer and
 * had nowhere to get it, which is how a client with four chosen columns ended up showing
 * eleven.
 */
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

  // Unticked and deleted both mean "not part of this table" — see excludedFormatKeys.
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

/**
 * Keep only what the Required Format asks for.
 *
 * This reverses a deliberate earlier choice. Columns the format did not mention used to be
 * kept, on the reasoning that throwing away data a client had already uploaded would be
 * worse than showing an extra column. In practice it meant the format described the
 * template and nothing else: OneCap chose four columns and its Accounts tab served eleven,
 * the other seven being whatever headers happened to be in the file.
 *
 * The format is the contract now. A header outside it is not imported and is reported back
 * as not being part of the required format, so the person uploading finds out at the point
 * they can still fix it.
 *
 * Nothing is deleted — the underlying rows keep every field they arrived with, so widening
 * the format later brings the data straight back.
 */
/**
 * The names a column might reasonably go by.
 *
 * Files rarely use the format's exact wording. A format asking for "Category or Segment"
 * meets a sheet headed "Category"; "Company Linkedin Url" meets "Company LinkedIn";
 * "Subcategory or Sub-segment" meets "Sub-Category". Matched literally, all three are
 * thrown away as foreign — which is how a client with a seven-column format ended up
 * showing one.
 *
 * So each side is reduced to the names it could plausibly be called, and a match on any
 * one of them counts. Genuinely foreign headers — "Sub-Industry", "__EMPTY" — still share
 * nothing with anything and are still dropped.
 */
function aliases(label: string, key?: string): Set<string> {
  const out = new Set<string>();
  const add = (v: string) => { const k = slugKey(v); if (k && k !== "col") out.add(k); };
  if (key) out.add(key);
  const n = normLabel(label);
  if (!n) return out;
  add(n);
  // "Category or Segment" is one column that answers to either word.
  for (const part of n.split(/\s+or\s+/)) add(part);
  // A trailing url / link / id is decoration, not identity.
  add(n.replace(/\b(url|link|id|no|number)\b\s*$/, "").trim());
  // "subcategory" and "sub category" are the same word to everyone but a string compare.
  add(n.replace(/\bsub\s+/g, "sub"));
  add(n.replace(/\bsub(?=[a-z])/g, "sub "));
  return out;
}

export function restrictToFormat<T extends { key: string; label?: string; system?: boolean }>(cols: T[], format: Col[]): T[] {
  // No format configured is not the same as a format of nothing: a client who has never
  // opened the modal should keep seeing their data.
  if (format.length === 0) return cols;
  const allowed = new Set<string>();
  for (const f of format) for (const a of aliases(f.label, f.key)) allowed.add(a);
  return cols.filter((c) => {
    for (const a of aliases(c.label || "", c.key)) if (allowed.has(a)) return true;
    return false;
  });
}

/** The headers that were left out, for telling somebody why their column is missing. */
export function columnsOutsideFormat<T extends { key: string; label?: string }>(cols: T[], format: Col[]): string[] {
  if (format.length === 0) return [];
  const kept = new Set(restrictToFormat(cols, format).map((c) => c.key));
  return cols.filter((c) => !kept.has(c.key)).map((c) => String(c.label || c.key));
}
