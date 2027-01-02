import { CrmConnection, CrmLink, CrmRecord } from "@/lib/models/crm";
import { BuildAccount, BuildLead, BuildRun } from "@/lib/models/build-run";
import { Exclusion } from "@/lib/models/exclusion";
import { ensurePoolProject } from "@/lib/enterprise/enterprise";
import { entryKey } from "@/lib/enterprise/exclusions";
import { bumpResponses } from "@/lib/enterprise/db-response-cache";
import { leadKeyOf } from "@/lib/enterprise/build-import";
import { linkedinKey, nameKey } from "@/lib/enterprise/reveal-rules";
import { nameKey as companyKey } from "@/lib/enterprise/exclusions";
import { defaultAccountKeys } from "@/lib/enterprise/build-fields";
import { crmListId, note, syncedBy, where, type Job } from "@/lib/crm/context";
import { CrmError, PROVIDER_LABEL, type CrmObject, type CrmRow, type Values } from "@/lib/crm/types";
import { emailOf, fromCrm, hashOf, keysFor, mailSite, personName, siteOf } from "@/lib/crm/values";

type Ops = Parameters<typeof CrmRecord.bulkWrite>[0];
export type Mirror = { _id: unknown; object: CrmObject; crmId: string; parentIds: string[]; domain: string; domains: string[]; email: string; linkedin: string; nameKey: string; name: string; values: Values; customer: boolean; open: boolean; won: boolean; hash: string; applied: boolean; listKey: string };

const OVERLAP_MS = 5 * 60_000;
const READ_LABEL: Record<CrmObject, string> = { company: "companies", contact: "contacts", lead: "leads", deal: "deals" };
export const objectsOf = (j: Job): CrmObject[] => (j.conn.provider === "salesforce" ? ["company", "contact", "lead", "deal"] : ["company", "contact", "deal"]);

function recordOf(j: Job, object: CrmObject, row: CrmRow) {
  const map = j.maps[object] || {}, fields = j.fields[object] || {};
  const values: Values = {};
  for (const k of keysFor(object)) {
    const f = !k.outOnly && map[k.key];
    const v = f ? fromCrm(row.fields[f], fields[f]) : "";
    if (v) values[k.key] = v;
  }
  const raw = row.fields;
  if (object === "deal") return { name: String(raw.dealname || raw.Name || ""), domain: "", domains: [], email: "", linkedin: "", nameKey: "", values: {} };
  if (object === "company") {
    const domain = siteOf(values.domain) || siteOf(raw.website);
    const more = String(raw.hs_additional_domains || "").split(";").map(siteOf).filter(Boolean);
    if (domain) values.domain = domain; else delete values.domain;
    return { name: values.company_name || "", domain, domains: Array.from(new Set([domain, ...more].filter(Boolean))), email: "", linkedin: "", nameKey: companyKey(values.company_name || ""), values };
  }
  const email = emailOf(values.email);
  if (email) values.email = email; else delete values.email;
  const domain = siteOf(values.company_domain) || mailSite(email);
  return { name: personName(values), domain, domains: domain ? [domain] : [], email, linkedin: linkedinKey(values.linkedin_url), nameKey: nameKey(values.first_name, values.last_name), values };
}

async function forget(j: Job, object: CrmObject, id: string, mergedInto?: string) {
  const w = where(j);
  if (mergedInto) {
    await CrmLink.updateMany({ ...w, crmId: id }, { $set: { crmId: mergedInto, hashes: {} } });
  } else {
    await CrmLink.updateMany({ ...w, crmId: id, deletedAt: null }, { $set: { deletedAt: new Date(), hashes: {} } });
  }
  const gone = await CrmRecord.findOneAndDelete({ ...w, object, crmId: id }).lean<Mirror | null>();
  if (!gone) return;
  j.counts.deletedRead += 1;
  if (object === "company" || object === "deal") j.conn.statusDirty = true;
  if (gone.listKey && !(await CrmRecord.exists({ ...w, object: { $in: object === "company" ? ["company"] : ["contact", "lead"] }, listKey: gone.listKey }))) {
    const runId = crmListId(j.conn.companyId, j.conn.provider);
    if (object === "company") await BuildAccount.deleteOne({ runId, domain: gone.listKey });
    else await BuildLead.deleteOne({ runId, key: gone.listKey });
  }
}

async function store(j: Job, object: CrmObject, rows: CrmRow[]) {
  const w = where(j);
  for (const r of rows.filter((x) => x.deleted)) await forget(j, object, r.id, r.mergedInto);
  const live = rows.filter((x) => !x.deleted);
  for (const r of live) for (const old of r.mergedFrom || []) if (old !== r.id && (await CrmRecord.exists({ ...w, object, crmId: old }))) await forget(j, object, old, r.id);
  if (!live.length) return;
  const had = new Map((await CrmRecord.find({ ...w, object, crmId: { $in: live.map((r) => r.id) } }).select("crmId hash domain customer open won parentIds").lean<Mirror[]>()).map((m) => [m.crmId, m]));
  const ops: unknown[] = [];
  const moved: string[] = [];
  for (const r of live) {
    const rec = recordOf(j, object, r);
    const flags = { customer: !!r.customer, open: !!r.open, won: !!r.won, parentIds: r.parentIds };
    const hash = hashOf([rec, flags]);
    const before = had.get(r.id);
    if (before?.hash === hash) continue;
    if (object === "company" || object === "deal") j.conn.statusDirty = true;
    if (object === "company" && before && before.domain !== rec.domain) moved.push(r.id);
    ops.push({ updateOne: { filter: { ...w, object, crmId: r.id }, update: { $set: { ...rec, ...flags, hash, applied: false } }, upsert: true } });
  }
  if (ops.length) await CrmRecord.bulkWrite(ops as Ops, { ordered: false });
  if (moved.length) await CrmRecord.updateMany({ ...w, object: "contact", parentIds: { $in: moved } }, { $set: { applied: false } });
  if (live.length) await CrmLink.updateMany({ ...w, crmId: { $in: live.map((r) => r.id) }, deletedAt: { $ne: null } }, { $set: { deletedAt: null } });
}

async function readObject(j: Job, object: CrmObject) {
  const saved = j.conn.cursors?.[object];
  const resuming = !!saved?.until && !!saved.page;
  let since = saved?.since || "";
  const until = resuming ? saved!.until! : new Date(Date.now() - 30_000).toISOString();
  let page = resuming ? saved!.page! : null;
  const fields = keysFor(object).filter((k) => !k.outOnly).map((k) => j.maps[object]?.[k.key] || "").filter((f) => f && j.fields[object]?.[f]);
  const keep = async (c: { since?: string; until?: string; page?: string }) => {
    j.conn.cursors = { ...j.conn.cursors, [object]: c };
    await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { [`cursors.${object}`]: c, statusDirty: j.conn.statusDirty } });
  };
  let read = 0, restarts = 0;
  for (;;) {
    await j.tick(`Reading ${READ_LABEL[object]}${read ? ` (${read.toLocaleString("en-US")} so far)` : ""}`);
    let got;
    try {
      got = await j.client.pull(object, object === "deal" ? [] : fields, { since, until }, page);
    } catch (e) {
      if (e instanceof CrmError && (e.body as { restart?: boolean } | null)?.restart && restarts++ < 3) { page = null; since = j.conn.cursors?.[object]?.since || since; continue; }
      throw e;
    }
    await store(j, object, got.rows);
    read += got.rows.length;
    if (object === "company") j.counts.companiesRead += got.rows.length;
    else if (object === "deal") j.counts.dealsRead += got.rows.length;
    else j.counts.peopleRead += got.rows.length;
    if (!got.next) break;
    page = got.next;
    if (j.conn.provider === "hubspot") await keep({ since, until, page });
    else {
      const last = got.rows[got.rows.length - 1]?.modifiedAt;
      if (last) await keep({ since: new Date(last).toISOString() });
    }
  }
  await keep({ since: new Date(new Date(until).getTime() - OVERLAP_MS).toISOString() });
}

export async function readChanges(j: Job) {
  for (const object of objectsOf(j)) {
    try { await readObject(j, object); } catch (e) {
      if (e instanceof CrmError && e.kind === "request" && (object === "deal" || object === "lead")) { note(j, object, "", e.message); continue; }
      throw e;
    }
  }
}

export async function readDeletions(j: Job) {
  const since = new Date(new Date(j.conn.fullCheckAt || j.conn.connectedAt || Date.now()).getTime() - 2 * 3_600_000).toISOString();
  for (const object of objectsOf(j)) {
    let page: string | null = null;
    try {
      do {
        await j.tick("Checking for deleted records");
        const got = await j.client.deletedSince(object, since, page);
        const ids = got.rows.map((r) => r.id);
        const known = new Set([
          ...(await CrmRecord.distinct("crmId", { ...where(j), object, crmId: { $in: ids } })),
          ...(await CrmLink.distinct("crmId", { ...where(j), crmId: { $in: ids }, deletedAt: null })),
        ].map(String));
        for (const r of got.rows) if (known.has(r.id)) await forget(j, object, r.id, r.mergedInto);
        page = got.next;
      } while (page);
    } catch (e) {
      if (e instanceof CrmError && e.kind === "request") { note(j, object, "", e.message); continue; }
      throw e;
    }
  }
}

async function ensureList(j: Job): Promise<string> {
  const id = crmListId(j.conn.companyId, j.conn.provider);
  if (j.conn.listRemoved) return "";
  if (await BuildRun.exists({ id })) return id;
  if (j.conn.listId) {
    j.conn.listRemoved = true;
    await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { listRemoved: true } });
    return "";
  }
  const label = PROVIDER_LABEL[j.conn.provider], now = new Date();
  await BuildRun.updateOne({ id }, { $setOnInsert: {
    id, companyId: j.conn.companyId, projectId: await ensurePoolProject(j.conn.companyId), actor: j.conn.connectedBy, actorName: label, journey: "enrich", name: `${label} companies and people`, saved: true,
    icp: { name: label, titles: [] }, context: {}, scoring: false, leadMode: "none", fields: { accounts: defaultAccountKeys({ revenuePaid: false }), leads: [] }, profileFields: { leads: [], accounts: [] },
    counts: {}, status: "done", startedAt: now, finishedAt: now, discoverExhausted: true,
  } }, { upsert: true });
  j.conn.listId = id;
  await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { listId: id } });
  return id;
}

const accountInput = (v: Values, name: string): Values => {
  const { city, ...rest } = v;
  const location = [city, v.country].filter(Boolean).join(", ");
  return { ...rest, company_name: name, ...(location ? { location } : {}) };
};

async function dropOld(j: Job, runId: string, rows: Array<{ rec: Mirror; key: string }>, kind: "company" | "person") {
  for (const { rec, key } of rows) {
    if (!rec.listKey || rec.listKey === key) continue;
    const shared = await CrmRecord.exists({ ...where(j), object: kind === "company" ? "company" : { $in: ["contact", "lead"] }, listKey: rec.listKey, _id: { $ne: rec._id } });
    if (shared) continue;
    if (kind === "company") await BuildAccount.deleteOne({ runId, domain: rec.listKey });
    else await BuildLead.deleteOne({ runId, key: rec.listKey });
  }
}

const markApplied = (rows: Array<{ rec: Mirror; key: string }>) => CrmRecord.bulkWrite(rows.map(({ rec, key }) => ({ updateOne: { filter: { _id: rec._id, hash: rec.hash }, update: { $set: { applied: true, listKey: key } } } })) as Ops, { ordered: false });

async function fillSyncedLists(j: Job, people: Array<{ rec: Mirror; domain: string }>) {
  const runIds = (j.conn.lists || []).map((l) => l.id);
  const useful = people.filter((p) => p.domain && (p.rec.values.email || p.rec.values.phone));
  if (!runIds.length || !useful.length) return;
  const leads = await BuildLead.find({ runId: { $in: runIds }, companyId: j.conn.companyId, accountDomain: { $in: Array.from(new Set(useful.map((p) => p.domain))) } })
    .select("accountDomain input enriched").lean<Array<{ _id: unknown; accountDomain: string; input?: Values; enriched?: Values }>>();
  for (const l of leads) {
    const v = (k: string) => String(l.input?.[k] || l.enriched?.[k] || "");
    if (v("email") && v("phone")) continue;
    const li = linkedinKey(v("linkedin_url")), nk = nameKey(v("first_name"), v("last_name"), v("full_name"));
    const hit = useful.find((p) => p.domain === l.accountDomain && ((li && p.rec.linkedin === li) || (v("email") && p.rec.email === v("email").toLowerCase()) || (!!nk && p.rec.nameKey === nk && (!p.rec.linkedin || !li))));
    if (!hit) continue;
    const set = Object.fromEntries((["email", "phone"] as const).filter((k) => !v(k) && hit.rec.values[k]).map((k) => [`enriched.${k}`, hit.rec.values[k]]));
    if (Object.keys(set).length) await BuildLead.updateOne({ _id: l._id }, { $set: set });
  }
}

export async function bringIn(j: Job) {
  if (!j.settings.pull) return;
  const w = where(j);
  const waiting = await CrmRecord.exists({ ...w, object: { $ne: "deal" }, applied: false });
  if (!waiting) return;
  const runId = await ensureList(j);
  if (!runId) return;
  const run = await BuildRun.findOne({ id: runId }).select("projectId").lean<{ projectId: string } | null>();
  if (!run) return;
  const base = { companyId: j.conn.companyId, projectId: run.projectId };
  for (const kind of ["company", "person"] as const) {
    let after: unknown = null;
    for (;;) {
      await j.tick(`Adding ${kind === "company" ? "companies" : "people"} to Harvin`);
      const recs = await CrmRecord.find({ ...w, object: kind === "company" ? "company" : { $in: ["contact", "lead"] }, applied: false, ...(after ? { _id: { $gt: after } } : {}) }).sort({ _id: 1 }).limit(500).lean<Mirror[]>();
      if (!recs.length) break;
      after = recs[recs.length - 1]._id;
      if (kind === "company") {
        const rows = recs.map((rec) => ({ rec, key: rec.domain }));
        await dropOld(j, runId, rows, kind);
        const keep = rows.filter((r) => r.key);
        if (keep.length) await BuildAccount.bulkWrite(keep.map(({ rec, key }) => ({ updateOne: {
          filter: { runId, domain: key }, upsert: true,
          update: { $set: { name: rec.name || key, input: accountInput(rec.values, rec.name || key), excluded: "" }, $setOnInsert: { ...base, source: "uploaded", enriched: {}, estimated: {} } },
        } })) as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
        await markApplied(rows);
        j.counts.companiesIn += keep.length;
        continue;
      }
      const parents = new Map((await CrmRecord.find({ ...w, object: "company", crmId: { $in: recs.flatMap((r) => r.parentIds.slice(0, 1)) } }).select("crmId domain name").lean<Mirror[]>()).map((p) => [p.crmId, p]));
      const rows = recs.map((rec) => {
        const parent = parents.get(rec.parentIds[0] || "");
        const domain = parent?.domain || rec.domain;
        const input: Values = { ...rec.values, full_name: rec.name, company_domain: domain, company_name: parent?.name || rec.values.company_name || "" };
        return { rec, domain, input, key: rec.name || rec.email ? leadKeyOf(input) : "" };
      });
      await dropOld(j, runId, rows, kind);
      const keep = rows.filter((r) => r.key);
      if (keep.length) await BuildLead.bulkWrite(keep.map((r) => ({ updateOne: {
        filter: { runId, key: r.key }, upsert: true,
        update: { $set: { accountDomain: r.domain, input: r.input }, $setOnInsert: { ...base, source: "uploaded", enriched: {} } },
      } })) as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });
      await fillSyncedLists(j, keep);
      await markApplied(rows);
      j.counts.peopleIn += keep.length;
    }
  }
  const [accounts, leads] = await Promise.all([BuildAccount.countDocuments({ runId, excluded: "" }), BuildLead.countDocuments({ runId })]);
  await BuildRun.updateOne({ id: runId }, { $set: { companiesAt: new Date(), "counts.accounts": accounts, "counts.resultAccounts": accounts, "counts.leads": leads, "counts.resultLeads": leads } });
  await bumpResponses(j.conn.companyId).catch(() => undefined);
}

export async function updateExclusions(j: Job) {
  const w = where(j), by = syncedBy(PROVIDER_LABEL[j.conn.provider]);
  const won = new Set<string>(), open = new Set<string>();
  if (j.settings.pull && j.settings.excludeCustomers) {
    for await (const d of CrmRecord.find({ ...w, object: "deal", $or: [{ won: true }, { open: true }] }).select("parentIds won open").lean<Mirror[]>().cursor()) for (const p of d.parentIds) (d.won ? won : open).add(p);
  }
  const want = new Map<string, { kind: "customer" | "opportunity" | "existing"; domain: string; name: string }>();
  const rank = { existing: 0, opportunity: 1, customer: 2 };
  if (j.settings.pull && (j.settings.excludeCustomers || j.settings.excludeExisting)) {
    for await (const c of CrmRecord.find({ ...w, object: "company" }).select("crmId domain name customer").lean<Mirror[]>().cursor()) {
      const kind = j.settings.excludeCustomers && (c.customer || won.has(c.crmId)) ? "customer" as const : open.has(c.crmId) ? "opportunity" as const : j.settings.excludeExisting ? "existing" as const : null;
      if (!kind || (kind === "existing" && !c.domain)) continue;
      const k = entryKey(c.domain || c.name);
      if (!k || (want.has(k.key) && rank[want.get(k.key)!.kind] >= rank[kind])) continue;
      want.set(k.key, { kind, domain: k.domain, name: c.name || c.domain });
    }
  }
  const have = await Exclusion.find({ companyId: j.conn.companyId, addedBy: by }).select("kind key").lean<Array<{ _id: unknown; kind: string; key: string }>>();
  const drop = have.filter((h) => want.get(h.key)?.kind !== h.kind).map((h) => h._id);
  for (let i = 0; i < drop.length; i += 1000) await Exclusion.deleteMany({ _id: { $in: drop.slice(i, i + 1000) } });
  const kept = new Set(have.filter((h) => want.get(h.key)?.kind === h.kind).map((h) => h.key));
  const add = Array.from(want.entries()).filter(([k]) => !kept.has(k));
  for (let i = 0; i < add.length; i += 1000) {
    await Exclusion.bulkWrite(add.slice(i, i + 1000).map(([key, x]) => ({ updateOne: { filter: { companyId: j.conn.companyId, kind: x.kind, key }, update: { $setOnInsert: { domain: x.domain, name: x.name, note: `Synced from ${PROVIDER_LABEL[j.conn.provider]}`, addedBy: by } }, upsert: true } })) as Parameters<typeof Exclusion.bulkWrite>[0], { ordered: false });
  }
  if (drop.length || add.length) await bumpResponses(j.conn.companyId).catch(() => undefined);
  j.conn.statusDirty = false;
  await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { statusDirty: false } });
}
