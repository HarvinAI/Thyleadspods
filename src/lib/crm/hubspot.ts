import { HUBSPOT_VERSION as V, hubspotApi } from "@/lib/crm/config";
import { call, pace, type Reply } from "@/lib/crm/http";
import { accessToken } from "@/lib/crm/tokens";
import { CrmError, type Connection, type CrmClient, type CrmField, type CrmObject, type CrmRow, type Page, type Patch, type WriteResult, type WriteRow } from "@/lib/crm/types";
import { siteOf } from "@/lib/crm/values";

type Rec = { id: string; properties?: Record<string, string | null>; archived?: boolean; updatedAt?: string; archivedAt?: string; objectWriteTraceId?: string };
type ErrorBody = { message?: string; category?: string; policyName?: string; errors?: Array<{ message?: string; context?: Record<string, string[]>; code?: string }>; results?: Rec[]; paging?: { next?: { after?: string } } };

const PATH: Record<CrmObject, string> = { company: "companies", contact: "contacts", lead: "contacts", deal: "deals" };
const MODIFIED: Record<CrmObject, string> = { company: "hs_lastmodifieddate", contact: "lastmodifieddate", lead: "lastmodifieddate", deal: "hs_lastmodifieddate" };
const ALWAYS: Record<CrmObject, string[]> = {
  company: ["name", "domain", "website", "lifecyclestage", "hs_additional_domains", "hs_merged_object_ids"],
  contact: ["firstname", "lastname", "email", "company", "associatedcompanyid", "hs_linkedin_url", "hs_merged_object_ids"],
  lead: [],
  deal: ["dealname", "hs_is_closed", "hs_is_closed_won", "hs_merged_object_ids"],
};
const CUSTOM: Record<string, { label: string; type: string; fieldType: string; description: string }> = {
  score: { label: "Harvin Fit Score", type: "number", fieldType: "number", description: "How well this company fits, from 0 to 100." },
  reason: { label: "Harvin Fit Reason", type: "string", fieldType: "textarea", description: "Why Harvin gave this fit score." },
  list: { label: "Harvin List", type: "string", fieldType: "text", description: "The latest Harvin list this record was sent from." },
  technologies: { label: "Harvin Technologies", type: "string", fieldType: "textarea", description: "Tools found on the company's website." },
  category: { label: "Harvin Category", type: "string", fieldType: "text", description: "Product category." },
  business_type: { label: "Harvin Business Model", type: "string", fieldType: "text", description: "B2B, B2C or both." },
  funding_stage: { label: "Harvin Funding Stage", type: "string", fieldType: "text", description: "Latest funding round." },
  mau: { label: "Harvin Website Traffic", type: "string", fieldType: "text", description: "Monthly website visits." },
  store_count: { label: "Harvin Store Count", type: "string", fieldType: "text", description: "Number of stores." },
  linkedin_url: { label: "Harvin LinkedIn URL", type: "string", fieldType: "text", description: "LinkedIn profile." },
};

const chunk = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const truthy = (v: unknown) => String(v ?? "").toLowerCase() === "true";

export function hubspotClient(conn: Pick<Connection, "companyId" | "provider" | "accountId">): CrmClient {
  async function send(path: string, json?: unknown, opts: { search?: boolean; creates?: boolean; method?: string } = {}): Promise<Reply> {
    let rejected = "";
    for (let i = 0; i < 2; i++) {
      const { token } = await accessToken(conn, rejected);
      await pace(`hs:${conn.accountId}`, 110);
      if (opts.search) await pace(`hs-search:${conn.accountId}`, 260);
      const r = await call({ url: `${hubspotApi()}${path}`, json, method: opts.method, creates: opts.creates, headers: { authorization: `Bearer ${token}` } });
      if (r.status !== 401) return r;
      rejected = token;
    }
    throw new CrmError("auth", "HubSpot refused Harvin's access. Connect it again.", 401);
  }
  const need = (r: Reply, what: string): ErrorBody => {
    const b = (r.body || {}) as ErrorBody;
    if (r.status < 400) return b;
    if (r.status === 403) throw new CrmError("request", `HubSpot doesn't let Harvin ${what}. Check the permissions of the person who connected it.`, 403, b);
    throw new CrmError("request", `HubSpot couldn't ${what}: ${b.message || `error ${r.status}`}`, r.status, b);
  };

  const rowOf = (object: CrmObject, r: Rec): CrmRow => {
    const p = r.properties || {};
    return {
      id: r.id, fields: p, modifiedAt: r.updatedAt,
      parentIds: object === "contact" && p.associatedcompanyid ? [String(p.associatedcompanyid)] : [],
      mergedFrom: String(p.hs_merged_object_ids || "").split(";").map((s) => s.trim()).filter(Boolean),
      customer: object === "company" && ["customer", "evangelist"].includes(String(p.lifecyclestage || "").toLowerCase()),
      ...(object === "deal" ? { won: truthy(p.hs_is_closed_won), open: !truthy(p.hs_is_closed) } : {}),
    };
  };

  async function withCompanies(rows: CrmRow[]) {
    if (!rows.length) return rows;
    const b = need(await send(`/crm/associations/${V}/deals/companies/batch/read`, { inputs: rows.map((r) => ({ id: r.id })) }), "read which companies deals belong to") as { results?: Array<{ from?: { id?: string }; to?: Array<{ toObjectId?: string | number }> }> };
    const by = new Map((b.results || []).map((x) => [String(x.from?.id || ""), (x.to || []).map((t) => String(t.toObjectId || "")).filter(Boolean)]));
    return rows.map((r) => ({ ...r, parentIds: by.get(r.id) || [] }));
  }

  async function write(object: CrmObject, rows: WriteRow[], kind: "create" | "update"): Promise<WriteResult[]> {
    if (!rows.length) return [];
    const r = await send(`/crm/objects/${V}/${PATH[object]}/batch/${kind}`, { inputs: rows.map((x) => ({ ...(x.id ? { id: x.id } : {}), properties: Object.fromEntries(Object.entries(x.patch).map(([k, v]) => [k, String(v)])), objectWriteTraceId: x.ref })) }, { creates: kind === "create" });
    const b = (r.body || {}) as ErrorBody;
    if (r.status < 300) {
      const byRef = new Map((b.results || []).filter((x) => x.objectWriteTraceId).map((x) => [x.objectWriteTraceId!, x]));
      const key = (p: Record<string, unknown>) => String(p.email || p.domain || `${p.firstname || ""} ${p.lastname || ""} ${p.name || ""}`).toLowerCase().trim();
      const byKey = new Map((b.results || []).map((x) => [key(x.properties || {}), x]));
      const byId = new Map((b.results || []).map((x) => [x.id, x]));
      const failed = new Map((b.errors || []).flatMap((e) => (e.context?.objectWriteTraceId || []).map((ref) => [ref, e.message || "HubSpot refused this record."] as const)));
      const out: WriteResult[] = [];
      for (const row of rows) {
        const hit = byRef.get(row.ref) || (row.id ? byId.get(row.id) : byKey.get(key(row.patch)));
        out.push(hit ? { ref: row.ref, id: hit.id } : { ref: row.ref, error: failed.get(row.ref) || "HubSpot didn't confirm this record." });
      }
      return out;
    }
    if (r.status === 403 || r.status === 423) need(r, `${kind} ${PATH[object]}`);
    if (rows.length > 1) {
      const half = Math.ceil(rows.length / 2);
      return [...await write(object, rows.slice(0, half), kind), ...await write(object, rows.slice(half), kind)];
    }
    const row = rows[0];
    const text = JSON.stringify(b);
    const existing = r.status === 409 ? text.match(/Existing ID:\s*(\d+)/i)?.[1] : undefined;
    if (existing) return [{ ref: row.ref, id: existing, error: "exists" }];
    if (r.status === 404 || /OBJECT_NOT_FOUND/.test(text)) return [{ ref: row.ref, error: "This record no longer exists in HubSpot.", gone: kind === "update" }];
    const bad = Object.keys(row.patch).filter((k) => new RegExp(`[\\\\"'\\s]${k}[\\\\"'\\s]`).test(text));
    const rest: Patch = Object.fromEntries(Object.entries(row.patch).filter(([k]) => !bad.includes(k)));
    if (bad.length && Object.keys(rest).some((k) => ["name", "domain", "email", "firstname", "lastname"].includes(k) || kind === "update")) return write(object, [{ ...row, patch: rest }], kind);
    return [{ ref: row.ref, error: b.message || `HubSpot refused this record (${r.status}).` }];
  }

  const batched = async (object: CrmObject, rows: WriteRow[], kind: "create" | "update") => {
    const out: WriteResult[] = [];
    for (const c of chunk(rows, 100)) out.push(...await write(object, c, kind));
    return out;
  };

  return {
    provider: "hubspot",
    async describe(object) {
      const b = need(await send(`/crm/properties/${V}/${PATH[object]}`), "read its fields") as { results?: Array<{ name: string; label: string; type: string; hidden?: boolean; calculated?: boolean; archived?: boolean; options?: Array<{ label: string; value: string; hidden?: boolean }>; modificationMetadata?: { readOnlyValue?: boolean } }> };
      return (b.results || []).filter((p) => !p.archived && (!p.hidden || ALWAYS[object].includes(p.name))).map((p): CrmField => ({
        name: p.name, label: p.label || p.name, type: p.type === "enumeration" ? "enum" : p.type === "number" ? "number" : p.type === "bool" ? "boolean" : p.type === "date" || p.type === "datetime" ? "date" : "text",
        writable: !p.calculated && !p.modificationMetadata?.readOnlyValue, ...(p.type === "enumeration" ? { options: (p.options || []).map((o) => ({ label: o.label, value: o.value })) } : {}),
      }));
    },
    async pull(object, fields, window, page): Promise<Page> {
      const properties = Array.from(new Set([...ALWAYS[object], ...fields]));
      if (!window.since) {
        const q = new URLSearchParams({ limit: "100", properties: properties.join(","), ...(page ? { after: page } : {}) });
        const b = need(await send(`/crm/objects/${V}/${PATH[object]}?${q}`), `read ${PATH[object]}`);
        const rows = (b.results || []).map((r) => rowOf(object, r));
        return { rows: object === "deal" ? await withCompanies(rows) : rows, next: b.paging?.next?.after || null };
      }
      const b = need(await send(`/crm/objects/${V}/${PATH[object]}/search`, {
        filterGroups: [{ filters: [
          { propertyName: MODIFIED[object], operator: "GTE", value: String(new Date(window.since).getTime()) },
          { propertyName: MODIFIED[object], operator: "LTE", value: String(new Date(window.until).getTime()) },
          ...(page ? [{ propertyName: "hs_object_id", operator: "GT", value: page }] : []),
        ] }],
        sorts: [{ propertyName: "hs_object_id", direction: "ASCENDING" }], properties, limit: 200,
      }, { search: true }), `read changed ${PATH[object]}`);
      const rows = (b.results || []).map((r) => rowOf(object, r));
      return { rows: object === "deal" ? await withCompanies(rows) : rows, next: rows.length === 200 ? rows[rows.length - 1].id : null };
    },
    async deletedSince(object, _since, page) {
      const q = new URLSearchParams({ limit: "100", archived: "true", properties: "hs_object_id", ...(page ? { after: page } : {}) });
      const b = need(await send(`/crm/objects/${V}/${PATH[object]}?${q}`), `read deleted ${PATH[object]}`);
      return { rows: (b.results || []).map((r) => ({ id: r.id, fields: {}, parentIds: [], deleted: true })), next: b.paging?.next?.after || null };
    },
    async read(object, ids, fields) {
      const out = new Map<string, Record<string, unknown>>();
      for (const c of chunk(Array.from(new Set(ids)), 100)) {
        const b = need(await send(`/crm/objects/${V}/${PATH[object]}/batch/read`, { properties: fields, inputs: c.map((id) => ({ id })) }), `read ${PATH[object]}`);
        for (const r of b.results || []) out.set(r.id, r.properties || {});
      }
      return out;
    },
    async findByDomain(domains) {
      const out = new Map<string, string>();
      const groups: string[][] = [];
      let cur: string[] = [], size = 0;
      for (const d of domains.map((x) => x.toLowerCase())) {
        if (cur.length >= 100 || size + d.length + 3 > 2300) { groups.push(cur); cur = []; size = 0; }
        cur.push(d); size += d.length + 3;
      }
      if (cur.length) groups.push(cur);
      for (const g of groups) {
        let after = "";
        do {
          const b = need(await send(`/crm/objects/${V}/companies/search`, { filterGroups: [{ filters: [{ propertyName: "domain", operator: "IN", values: g }] }], sorts: [{ propertyName: "hs_object_id", direction: "ASCENDING" }], properties: ["domain"], limit: 200, ...(after ? { after } : {}) }, { search: true }), "look up companies");
          for (const r of b.results || []) { const d = siteOf(r.properties?.domain || ""); if (d && !out.has(d)) out.set(d, r.id); }
          after = b.paging?.next?.after || "";
        } while (after);
      }
      return out;
    },
    async findByEmail(_object, emails) {
      const out = new Map<string, string>();
      for (const c of chunk(emails, 100)) {
        const b = need(await send(`/crm/objects/${V}/contacts/batch/read`, { idProperty: "email", properties: ["email", "hs_additional_emails"], inputs: c.map((id) => ({ id })) }), "look up contacts");
        const asked = new Set(c);
        for (const r of b.results || []) {
          for (const e of [r.properties?.email, ...String(r.properties?.hs_additional_emails || "").split(";")]) { const k = String(e || "").trim().toLowerCase(); if (asked.has(k)) out.set(k, r.id); }
        }
      }
      return out;
    },
    create: (object, rows) => batched(object, rows, "create"),
    update: (object, rows) => batched(object, rows, "update"),
    async linkPeople(pairs) {
      for (const c of chunk(pairs, 1000)) need(await send(`/crm/associations/${V}/contacts/companies/batch/associate/default`, { inputs: c.map((p) => ({ from: { id: p.personId }, to: { id: p.companyId } })) }), "link people to companies");
    },
    async ensureField(object, key) {
      const spec = CUSTOM[key];
      if (!spec) return "";
      const name = `harvin_${{ score: "fit_score", reason: "fit_reason", list: "list" }[key] || key}`;
      const groupName = object === "company" ? "companyinformation" : "contactinformation";
      const r = await send(`/crm/properties/${V}/${PATH[object]}`, { name, groupName, ...spec });
      if (r.status >= 400 && r.status !== 409) need(r, `add the field “${spec.label}”`);
      return name;
    },
  };
}
