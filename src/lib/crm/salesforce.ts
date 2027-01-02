import { call, pace, type Reply } from "@/lib/crm/http";
import { accessToken } from "@/lib/crm/tokens";
import { CrmError, type Connection, type CrmClient, type CrmField, type CrmObject, type CrmRow, type Page, type Patch, type WriteResult, type WriteRow } from "@/lib/crm/types";
import { siteOf } from "@/lib/crm/values";

const SOBJECT: Record<CrmObject, string> = { company: "Account", contact: "Contact", lead: "Lead", deal: "Opportunity" };
const ALWAYS: Record<CrmObject, string[]> = {
  company: ["Id", "Name", "Website", "Type", "SystemModstamp"],
  contact: ["Id", "AccountId", "FirstName", "LastName", "Email", "SystemModstamp"],
  lead: ["Id", "FirstName", "LastName", "Email", "Company", "Website", "IsConverted", "SystemModstamp"],
  deal: ["Id", "Name", "AccountId", "IsClosed", "IsWon", "SystemModstamp"],
};
const REQUIRED: Record<CrmObject, string[]> = { company: ["Name"], contact: ["LastName"], lead: ["LastName", "Company"], deal: [] };
const ID = /^[a-zA-Z0-9]{15,18}$/;

type Sf = Record<string, unknown> & { Id: string };
type Query = { records?: Sf[]; nextRecordsUrl?: string; done?: boolean };
type SaveResult = { id?: string; success?: boolean; errors?: Array<{ statusCode?: string; message?: string; fields?: string[] }> };

const chunk = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/[\r\n]/g, " ")}'`;
const like = (s: string) => quote(`%${s.replace(/[\\%_]/g, "")}%`);
const stamp = (s: string) => new Date(s).toISOString();

export function salesforceClient(conn: Pick<Connection, "companyId" | "provider" | "accountId" | "apiVersion">): CrmClient {
  const fieldNames = new Map<CrmObject, Set<string>>();
  const root = `/services/data/${conn.apiVersion}`;

  async function send(path: string, json?: unknown, opts: { method?: string; creates?: boolean } = {}): Promise<Reply> {
    let rejected = "";
    for (let i = 0; i < 2; i++) {
      const { token, apiBase } = await accessToken(conn, rejected);
      await pace(`sf:${conn.accountId}`, 60);
      const r = await call({ url: `${apiBase}${path}`, json, method: opts.method, creates: opts.creates, timeoutMs: 110_000, headers: { authorization: `Bearer ${token}`, "sforce-duplicate-rule-header": "allowSave=false" } });
      const text = r.status >= 400 ? JSON.stringify(r.body) : "";
      if (r.status === 401) { rejected = token; continue; }
      if (/REQUEST_LIMIT_EXCEEDED/.test(text)) throw new CrmError("limit", "Salesforce's daily API limit has been reached.", r.status, r.body, new Date(Date.now() + 60 * 60_000));
      return r;
    }
    throw new CrmError("auth", "Salesforce refused Harvin's access. Connect it again.", 401);
  }
  const need = <T,>(r: Reply, what: string): T => {
    if (r.status < 400) return r.body as T;
    const e = (Array.isArray(r.body) ? r.body[0] : r.body) as { message?: string; errorCode?: string } | null;
    if (e?.errorCode === "API_DISABLED_FOR_ORG" || e?.errorCode === "API_CURRENTLY_DISABLED") throw new CrmError("request", "API access isn't included in this Salesforce edition. It needs Enterprise, Unlimited, Performance or Developer edition, or the API add-on.", r.status, r.body);
    throw new CrmError("request", `Salesforce couldn't ${what}: ${e?.message || `error ${r.status}`}`, r.status, r.body);
  };

  async function describe(object: CrmObject): Promise<CrmField[]> {
    const b = need<{ fields?: Array<{ name: string; label: string; type: string; createable: boolean; updateable: boolean; length?: number; picklistValues?: Array<{ label: string; value: string; active: boolean }> }> }>(await send(`${root}/sobjects/${SOBJECT[object]}/describe`), `read the ${SOBJECT[object]} fields`);
    fieldNames.set(object, new Set((b.fields || []).map((f) => f.name)));
    const TYPES: Record<string, CrmField["type"]> = { int: "number", double: "number", currency: "number", percent: "number", long: "number", boolean: "boolean", date: "date", datetime: "date", picklist: "enum", multipicklist: "enum", combobox: "text", reference: "reference", id: "reference", address: "reference", location: "reference", base64: "reference" };
    return (b.fields || []).map((f) => ({
      name: f.name, label: f.label, type: TYPES[f.type] || "text", writable: f.createable && f.updateable, maxLength: f.length || undefined,
      ...(TYPES[f.type] === "enum" ? { options: (f.picklistValues || []).filter((p) => p.active).map((p) => ({ label: p.label || p.value, value: p.value })) } : {}),
    }));
  }
  async function visible(object: CrmObject, fields: string[]) {
    if (!fieldNames.has(object)) await describe(object);
    const have = fieldNames.get(object)!;
    return Array.from(new Set(fields)).filter((f) => have.has(f));
  }

  const rowOf = (object: CrmObject, r: Sf): CrmRow => ({
    id: r.Id, fields: r, modifiedAt: String(r.SystemModstamp || ""),
    parentIds: r.AccountId ? [String(r.AccountId)] : [],
    deleted: r.IsDeleted === true || (object === "lead" && r.IsConverted === true),
    mergedInto: r.MasterRecordId ? String(r.MasterRecordId) : undefined,
    customer: object === "company" && /^customer/i.test(String(r.Type || "")),
    ...(object === "deal" ? { won: r.IsWon === true, open: r.IsClosed === false } : {}),
  });
  async function query(soql: string, what: string, all = false): Promise<Query> {
    return need<Query>(await send(`${root}/${all ? "queryAll" : "query"}?q=${encodeURIComponent(soql)}`), what);
  }

  async function write(object: CrmObject, rows: WriteRow[], kind: "create" | "update", retry = true): Promise<WriteResult[]> {
    const out: WriteResult[] = [];
    for (const c of chunk(rows, 200)) {
      const r = await send(`${root}/composite/sobjects`, { allOrNone: false, records: c.map((x) => ({ attributes: { type: SOBJECT[object] }, ...(x.id ? { id: x.id } : {}), ...x.patch })) }, { method: kind === "create" ? "POST" : "PATCH", creates: kind === "create" });
      const saved = need<SaveResult[]>(r, `${kind} ${SOBJECT[object]} records`);
      const again: WriteRow[] = [];
      c.forEach((row, i) => {
        const s = saved[i];
        if (s?.success) { out.push({ ref: row.ref, id: s.id || row.id }); return; }
        const errors = s?.errors || [];
        const codes = errors.map((e) => e.statusCode || "");
        const drop = new Set(errors.flatMap((e) => e.fields || []));
        const required = REQUIRED[object];
        const message = errors.map((e) => e.message).filter(Boolean).join(" ") || "Salesforce refused this record.";
        const gone = codes.some((x) => x === "ENTITY_IS_DELETED" || (x === "INVALID_CROSS_REFERENCE_KEY" && kind === "update" && !drop.size));
        const patch: Patch = Object.fromEntries(Object.entries(row.patch).filter(([k]) => !drop.has(k)));
        const fixable = drop.size > 0 && !codes.includes("REQUIRED_FIELD_MISSING") && !codes.includes("DUPLICATES_DETECTED") && Object.keys(patch).length < Object.keys(row.patch).length && Object.keys(patch).length > 0 && !required.some((k) => drop.has(k));
        if (retry && !gone && fixable) { again.push({ ...row, patch }); return; }
        if (retry && codes.includes("UNABLE_TO_LOCK_ROW")) { again.push(row); return; }
        out.push({ ref: row.ref, error: codes.includes("DUPLICATES_DETECTED") ? `Salesforce's duplicate rule blocked this record. ${message}` : message, gone: gone && kind === "update" });
      });
      if (again.length) out.push(...await write(object, again, kind, false));
    }
    return out;
  }

  return {
    provider: "salesforce",
    describe,
    async pull(object, fields, window, page): Promise<Page> {
      let b: Query;
      if (page) {
        const r = await send(page);
        if (r.status >= 400 && /INVALID_QUERY_LOCATOR/.test(JSON.stringify(r.body))) throw new CrmError("temporary", "Salesforce closed the page Harvin was reading.", r.status, { restart: true });
        b = need<Query>(r, `read ${SOBJECT[object]} records`);
      } else {
        const cols = await visible(object, [...ALWAYS[object], ...fields]);
        const where = [`SystemModstamp <= ${stamp(window.until)}`, ...(window.since ? [`SystemModstamp >= ${stamp(window.since)}`] : []), ...(object === "lead" && !window.since ? ["IsConverted = false"] : [])];
        b = await query(`SELECT ${cols.join(", ")} FROM ${SOBJECT[object]} WHERE ${where.join(" AND ")} ORDER BY SystemModstamp, Id`, `read ${SOBJECT[object]} records`);
      }
      return { rows: (b.records || []).map((r) => rowOf(object, r)), next: b.nextRecordsUrl || null };
    },
    async deletedSince(object, since, page) {
      const b = page ? need<Query>(await send(page), "read deleted records")
        : await query(`SELECT ${(await visible(object, ["Id", "IsDeleted", "MasterRecordId"])).join(", ")} FROM ${SOBJECT[object]} WHERE IsDeleted = true AND SystemModstamp >= ${stamp(since)}`, "read deleted records", true);
      return { rows: (b.records || []).map((r) => ({ ...rowOf(object, r), deleted: true })), next: b.nextRecordsUrl || null };
    },
    async read(object, ids, fields) {
      const cols = await visible(object, ["Id", ...fields]);
      const out = new Map<string, Record<string, unknown>>();
      for (const c of chunk(Array.from(new Set(ids)).filter((x) => ID.test(x)), 200)) {
        const b = await query(`SELECT ${cols.join(", ")} FROM ${SOBJECT[object]} WHERE Id IN (${c.map(quote).join(",")})`, `read ${SOBJECT[object]} records`);
        for (const r of b.records || []) out.set(r.Id, r);
      }
      return out;
    },
    async findByDomain(domains) {
      const out = new Map<string, string>();
      for (const c of chunk(domains, 40)) {
        const asked = new Set(c);
        let b = await query(`SELECT Id, Website FROM Account WHERE CreatedDate >= ${stamp(new Date(Date.now() - 86_400_000).toISOString())} AND (${c.map((d) => `Website LIKE ${like(d)}`).join(" OR ")}) ORDER BY CreatedDate`, "look up accounts");
        for (;;) {
          for (const r of b.records || []) { const d = siteOf(String(r.Website || "")); if (asked.has(d) && !out.has(d)) out.set(d, r.Id); }
          if (!b.nextRecordsUrl) break;
          b = need<Query>(await send(b.nextRecordsUrl), "look up accounts");
        }
      }
      return out;
    },
    async findByEmail(object, emails) {
      const out = new Map<string, string>();
      for (const c of chunk(emails, 100)) {
        const b = await query(`SELECT Id, Email FROM ${SOBJECT[object]} WHERE Email IN (${c.map(quote).join(",")})${object === "lead" ? " AND IsConverted = false" : ""} ORDER BY CreatedDate`, "look up people");
        for (const r of b.records || []) { const e = String(r.Email || "").toLowerCase(); if (e && !out.has(e)) out.set(e, r.Id); }
      }
      return out;
    },
    create: (object, rows) => write(object, rows, "create"),
    update: (object, rows) => write(object, rows, "update"),
    async linkPeople() {},
  };
}
