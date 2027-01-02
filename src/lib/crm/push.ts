import { CrmConnection, CrmLink, CrmRecord } from "@/lib/models/crm";
import { BuildAccount, BuildLead, BuildRun } from "@/lib/models/build-run";
import { RevealRecord } from "@/lib/models/reveal-credits";
import { fillRevealed } from "@/lib/enterprise/revealed-fill";
import { contactKeyOf, linkedinKey, nameKey } from "@/lib/enterprise/reveal-rules";
import { nameKey as companyKey } from "@/lib/enterprise/exclusions";
import { crmListId, isCrmList, note, where, type Job } from "@/lib/crm/context";
import type { Mirror } from "@/lib/crm/pull";
import type { CrmObject, ListSync, Patch, Values, WriteResult, WriteRow } from "@/lib/crm/types";
import { blank, emailOf, hashOf, keysFor, LOCKED, sameValue, siteOf, toCrm } from "@/lib/crm/values";

type Account = { _id: unknown; domain: string; name: string; input?: Values; enriched?: Values; estimated?: Values; score?: number | null; reason?: string };
type Lead = { _id: unknown; key: string; accountDomain: string; input?: Values; enriched?: Values };
type Link = { key: string; object: CrmObject; crmId: string; hashes?: Record<string, string>; deletedAt?: Date | null };
type Item = { key: string; name: string; object: CrmObject; crmId: string; values: Values; patch: Patch; hash: string; parentId: string; link?: Link };

const PAGE = 200;
const DAY = 86_400_000;
const parentField = (j: Job, o: CrmObject) => (o !== "contact" ? "" : j.conn.provider === "salesforce" ? "AccountId" : "associatedcompanyid");

function patchOf(j: Job, object: CrmObject, values: Values): Patch {
  const map = j.maps[object] || {}, fields = j.fields[object] || {};
  const out: Patch = {};
  for (const k of keysFor(object)) {
    const f = map[k.key] ? fields[map[k.key]] : undefined;
    if (!f?.writable || !values[k.key]) continue;
    const v = toCrm(values[k.key], f);
    if (v !== null) out[f.name] = v;
  }
  return out;
}

function changesFor(j: Job, object: CrmObject, want: Patch, now: Record<string, unknown>): Patch {
  const map = j.maps[object] || {};
  const managed = new Set(keysFor(object).filter((k) => k.managed).map((k) => map[k.key]).filter(Boolean));
  const fixed = new Set(Object.values((LOCKED[j.conn.provider] as Record<string, Values | undefined>)[object] || {}));
  return Object.fromEntries(Object.entries(want).filter(([f, v]) => (blank(now[f]) ? true : sameValue(now[f], v) ? false : managed.has(f) || (j.settings.overwrite && !fixed.has(f)))));
}

async function linksFor(j: Job, kind: "company" | "person", keys: string[]) {
  return new Map((await CrmLink.find({ ...where(j), kind, key: { $in: keys } }).lean<Link[]>()).map((l) => [l.key, l]));
}

async function saveResults(j: Job, listId: string, kind: "company" | "person", items: Item[], results: WriteResult[], created: boolean) {
  const byRef = new Map(items.map((x, i) => [String(i), x]));
  const links: unknown[] = [], mirrors: unknown[] = [], people: Array<{ personId: string; companyId: string }> = [];
  for (const r of results) {
    const x = byRef.get(r.ref);
    if (!x) continue;
    const filter = { ...where(j), kind, key: x.key };
    if (!r.id) {
      j.counts.failed += 1;
      note(j, kind === "company" ? "Company" : "Person", x.name, r.error || "The CRM refused this record.");
      links.push({ updateOne: { filter, update: { $set: { object: x.object, error: r.error || "", ...(r.gone ? { deletedAt: new Date() } : {}) } }, upsert: true } });
      continue;
    }
    const exists = r.error === "exists";
    if (created && !exists) j.counts.created += 1; else if (!exists) j.counts.updated += 1;
    links.push({ updateOne: { filter, update: { $set: { object: x.object, crmId: r.id, error: "", deletedAt: null, pushedAt: new Date(), ...(exists ? {} : { [`hashes.${listId}`]: x.hash }) } }, upsert: true } });
    if (created && !exists) {
      const domain = kind === "company" ? siteOf(x.values.domain) : siteOf(x.values.company_domain);
      mirrors.push({ updateOne: { filter: { ...where(j), object: x.object, crmId: r.id }, upsert: true, update: { $setOnInsert: {
        name: x.name, domain, domains: domain ? [domain] : [], email: kind === "person" ? emailOf(x.values.email) : "", linkedin: kind === "person" ? linkedinKey(x.values.linkedin_url) : "",
        nameKey: kind === "person" ? nameKey(x.values.first_name, x.values.last_name) : companyKey(x.name), parentIds: x.parentId ? [x.parentId] : [], values: {}, hash: "", applied: true,
      } } } });
    }
    if (x.parentId && x.object === "contact" && j.conn.provider === "hubspot") people.push({ personId: r.id, companyId: x.parentId });
  }
  if (links.length) await CrmLink.bulkWrite(links as Parameters<typeof CrmLink.bulkWrite>[0], { ordered: false });
  if (mirrors.length) await CrmRecord.bulkWrite(mirrors as Parameters<typeof CrmRecord.bulkWrite>[0], { ordered: false });
  if (people.length) await j.client.linkPeople(people);
}

async function send(j: Job, listId: string, kind: "company" | "person", items: Item[]) {
  for (const object of Array.from(new Set(items.map((x) => x.object)))) {
    const mine = items.filter((x) => x.object === object);
    const known = mine.filter((x) => x.crmId), fresh = mine.filter((x) => !x.crmId);
    if (known.length) {
      const pf = parentField(j, object);
      const now = await j.client.read(object, known.map((x) => x.crmId), Array.from(new Set([...known.flatMap((x) => Object.keys(x.patch)), ...(pf ? [pf] : [])])));
      const change: Item[] = [], same: Item[] = [], gone: Item[] = [];
      for (const x of known) {
        const cur = now.get(x.crmId);
        if (!cur) { gone.push(x); continue; }
        const hasParent = !pf || !blank(cur[pf]);
        if (hasParent) x.parentId = "";
        const patch = changesFor(j, object, x.patch, cur);
        if (x.parentId && pf === "AccountId") patch.AccountId = x.parentId;
        x.patch = patch;
        (Object.keys(patch).length ? change : same).push(x);
      }
      j.counts.unchanged += same.length;
      if (same.length) await CrmLink.bulkWrite(same.map((x) => ({ updateOne: { filter: { ...where(j), kind, key: x.key }, update: { $set: { object, crmId: x.crmId, error: "", deletedAt: null, [`hashes.${listId}`]: x.hash } }, upsert: true } })) as Parameters<typeof CrmLink.bulkWrite>[0], { ordered: false });
      const attach = same.filter((x) => x.parentId && pf === "associatedcompanyid").map((x) => ({ personId: x.crmId, companyId: x.parentId }));
      if (attach.length) await j.client.linkPeople(attach);
      if (gone.length) await CrmLink.bulkWrite(gone.map((x) => ({ updateOne: { filter: { ...where(j), kind, key: x.key }, update: { $set: { object, crmId: x.crmId, deletedAt: new Date(), hashes: {} } }, upsert: true } })) as Parameters<typeof CrmLink.bulkWrite>[0], { ordered: false });
      j.counts.skipped += gone.length;
      if (change.length) await saveResults(j, listId, kind, change, await j.client.update(object, change.map((x, i): WriteRow => ({ ref: String(i), id: x.crmId, patch: x.patch }))), false);
    }
    for (let i = 0; i < fresh.length; i += 100) {
      await j.tick();
      const part = fresh.slice(i, i + 100);
      await saveResults(j, listId, kind, part, await j.client.create(object, part.map((x, n): WriteRow => ({ ref: String(n), patch: { ...x.patch, ...(x.parentId && parentField(j, object) === "AccountId" ? { AccountId: x.parentId } : {}) } }))), true);
    }
  }
}

async function companyBatch(j: Job, list: ListSync, listName: string, rows: Account[]) {
  const own = isCrmList(list.id);
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const a of rows) {
    const domain = siteOf(a.domain);
    if (!domain || seen.has(domain)) { j.counts.skipped += 1; continue; }
    seen.add(domain);
    const v = (k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();
    const location = v("location");
    const values: Values = Object.fromEntries(keysFor("company").map((k) => [k.key, v(k.key)]));
    Object.assign(values, {
      company_name: a.name || v("company_name") || domain, domain, city: v("city") || (location.includes(",") ? location.split(",")[0].trim() : ""),
      score: typeof a.score === "number" ? String(Math.round(a.score)) : "", reason: String(a.reason || ""), list: own ? "" : listName,
    });
    const patch = patchOf(j, "company", values);
    items.push({ key: domain, name: values.company_name, object: "company", crmId: "", values, patch, hash: hashOf([patch, j.settings.overwrite]), parentId: "" });
  }
  if (!items.length) return;
  const w = where(j);
  const links = await linksFor(j, "company", items.map((x) => x.key));
  const mirror = new Map<string, string>();
  for (const m of await CrmRecord.find({ ...w, object: "company", domains: { $in: items.map((x) => x.key) } }).select("crmId domains").sort({ _id: 1 }).lean<Mirror[]>()) for (const d of m.domains) if (!mirror.has(d)) mirror.set(d, m.crmId);
  const names = new Map<string, string[]>();
  for (const m of await CrmRecord.find({ ...w, object: "company", domain: "", nameKey: { $in: items.map((x) => companyKey(x.name)).filter(Boolean) } }).select("crmId nameKey").lean<Mirror[]>()) names.set(m.nameKey, [...(names.get(m.nameKey) || []), m.crmId]);
  const todo: Item[] = [];
  for (const x of items) {
    const link = links.get(x.key);
    if (link?.deletedAt && !list.once && !mirror.has(x.key)) { j.counts.skipped += 1; continue; }
    if (link?.crmId && !link.deletedAt && link.hashes?.[list.id] === x.hash) { j.counts.unchanged += 1; continue; }
    const byName = names.get(companyKey(x.name)) || [];
    x.crmId = (link && !link.deletedAt && link.crmId) || mirror.get(x.key) || (byName.length === 1 ? byName[0] : "");
    todo.push(x);
  }
  const unknown = todo.filter((x) => !x.crmId);
  if (unknown.length && !own) {
    const live = await j.client.findByDomain(unknown.map((x) => x.key));
    for (const x of unknown) x.crmId = live.get(x.key) || "";
  }
  const ready = todo.filter((x) => x.crmId || (j.settings.createNew && !own));
  j.counts.skipped += todo.length - ready.length;
  await send(j, list.id, "company", ready);
}

async function peopleBatch(j: Job, list: ListSync, listName: string, rows: Lead[]) {
  const own = isCrmList(list.id), w = where(j);
  const target: CrmObject = j.conn.provider === "salesforce" && j.settings.peopleAs === "lead" ? "lead" : "contact";
  const filled = await fillRevealed(j.conn.companyId, rows);
  const domains = Array.from(new Set(filled.map((l) => siteOf(l.accountDomain)).filter(Boolean)));
  const accounts = new Map((await BuildAccount.find({ runId: list.id, domain: { $in: domains } }).select("domain name input enriched estimated").lean<Account[]>()).map((a) => [a.domain, a]));
  const seen = new Set<string>(), emails = new Set<string>();
  const items: Item[] = [];
  for (const l of filled) {
    const v = (k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
    const acct = accounts.get(l.accountDomain);
    const av = (k: string) => String(acct?.input?.[k] || acct?.enriched?.[k] || acct?.estimated?.[k] || "").trim();
    const full = v("full_name"), parts = full.split(/\s+/);
    const values: Values = Object.fromEntries(keysFor("lead").map((k) => [k.key, v(k.key)]));
    const domain = siteOf(l.accountDomain);
    Object.assign(values, {
      first_name: v("first_name") || (parts.length > 1 ? parts.slice(0, -1).join(" ") : ""), last_name: v("last_name") || parts[parts.length - 1] || "", email: emailOf(v("email")), phone: v("phone") || v("mobile_phone"),
      company_name: v("company_name") || acct?.name || domain, company_domain: domain, industry: av("industry"), employee_count: av("employee_count"), list: own ? "" : listName,
    });
    const key = contactKeyOf({ name: full || `${values.first_name} ${values.last_name}`, linkedin: values.linkedin_url, domain }) || (values.email ? `em:${values.email}` : "");
    if (!key || !values.last_name || seen.has(key) || (values.email && emails.has(values.email))) { j.counts.skipped += 1; continue; }
    seen.add(key);
    if (values.email) emails.add(values.email);
    items.push({ key, name: `${values.first_name} ${values.last_name}`.trim(), object: target, crmId: "", values, patch: {}, hash: "", parentId: "" });
  }
  if (!items.length) return;
  const parents = new Map<string, string>();
  for (const m of await CrmRecord.find({ ...w, object: "company", domains: { $in: domains } }).select("crmId domains").sort({ _id: 1 }).lean<Mirror[]>()) for (const d of m.domains) if (!parents.has(d)) parents.set(d, m.crmId);
  for (const l of (await linksFor(j, "company", domains)).values()) if (l.crmId && !l.deletedAt) parents.set(l.key, l.crmId);

  const links = await linksFor(j, "person", items.map((x) => x.key));
  const wanted = items.map((x) => ({ x, li: linkedinKey(x.values.linkedin_url), nk: nameKey(x.values.first_name, x.values.last_name) }));
  const people = await CrmRecord.find({ ...w, object: { $in: ["contact", "lead"] }, $or: [
    { email: { $in: wanted.map((p) => p.x.values.email).filter(Boolean) } }, { linkedin: { $in: wanted.map((p) => p.li).filter(Boolean) } }, { nameKey: { $in: wanted.map((p) => p.nk).filter(Boolean) } },
  ] }).select("object crmId email linkedin nameKey parentIds domain").sort({ object: 1, _id: 1 }).lean<Mirror[]>();
  const index = (pick: (m: Mirror) => string) => { const out = new Map<string, Mirror[]>(); for (const m of people) { const k = pick(m); if (k) out.set(k, [...(out.get(k) || []), m]); } return out; };
  const byEmail = index((m) => m.email), byLinkedin = index((m) => m.linkedin), byName = index((m) => m.nameKey);
  const todo: Item[] = [];
  for (const { x, li, nk } of wanted) {
    x.parentId = parents.get(x.values.company_domain) || "";
    const link = links.get(x.key);
    const hit = (x.values.email ? byEmail.get(x.values.email)?.[0] : undefined) || (li ? byLinkedin.get(li)?.[0] : undefined)
      || (nk ? byName.get(nk)?.find((m) => (!m.email || !x.values.email) && (!m.linkedin || !li) && ((!!x.parentId && m.parentIds.includes(x.parentId)) || (!!m.domain && m.domain === x.values.company_domain))) : undefined);
    if (link?.deletedAt && !list.once && !hit) { j.counts.skipped += 1; continue; }
    if (link?.crmId && !link.deletedAt) { x.crmId = link.crmId; x.object = link.object || x.object; }
    else if (hit) { x.crmId = hit.crmId; x.object = hit.object; }
    x.patch = patchOf(j, x.object, x.values);
    x.hash = hashOf([x.patch, x.parentId, j.settings.overwrite]);
    if (link?.crmId && !link.deletedAt && link.hashes?.[list.id] === x.hash) { j.counts.unchanged += 1; continue; }
    if (!x.crmId && j.settings.peopleNeedEmail && !x.values.email) { j.counts.skipped += 1; continue; }
    todo.push(x);
  }
  const look = todo.filter((x) => !x.crmId && x.values.email);
  if (look.length && !own) {
    for (const object of j.conn.provider === "salesforce" ? (["contact", "lead"] as const) : (["contact"] as const)) {
      const left = look.filter((x) => !x.crmId);
      if (!left.length) break;
      const live = await j.client.findByEmail(object, left.map((x) => x.values.email));
      for (const x of left) {
        const id = live.get(x.values.email);
        if (id) { x.crmId = id; x.object = object; x.patch = patchOf(j, object, x.values); x.hash = hashOf([x.patch, x.parentId, j.settings.overwrite]); }
      }
    }
  }
  const taken = new Set<string>();
  const ready = todo.filter((x) => { if (!x.crmId) return j.settings.createNew && !own; if (taken.has(x.crmId)) return false; taken.add(x.crmId); return true; });
  j.counts.skipped += todo.length - ready.length;
  await send(j, list.id, "person", ready);
}

async function sendList(j: Job, list: ListSync, listName: string) {
  const startedAt = new Date();
  const full = list.once || !list.since || !list.full || Date.now() - new Date(list.full).getTime() > DAY;
  const since = full ? null : new Date(list.since!);
  const own = isCrmList(list.id);
  const ownRevealed = own ? (await RevealRecord.distinct("domain", { companyId: j.conn.companyId, status: "revealed" })).map(String).filter(Boolean) : [];
  const revealed = since && list.people ? (await RevealRecord.distinct("domain", { companyId: j.conn.companyId, status: "revealed", updatedAt: { $gte: since } })).map(String).filter(Boolean) : [];
  for (const kind of ["company", "person"] as const) {
    if (kind === "company" ? !list.companies : !list.people) continue;
    let after: unknown = null, done = 0;
    for (;;) {
      await j.tick(`Sending ${kind === "company" ? "companies" : "people"} from “${listName}”${done ? ` (${done.toLocaleString("en-US")} checked)` : ""}`);
      const q: Record<string, unknown> = { runId: list.id, companyId: j.conn.companyId, ...(after ? { _id: { $gt: after } } : {}), ...(since ? (kind === "person" && revealed.length ? { $and: [{ $or: [{ updatedAt: { $gte: since } }, { accountDomain: { $in: revealed } }] }] } : { updatedAt: { $gte: since } }) : {}) };
      if (own) q.$or = [{ enriched: { $nin: [{}, null] } }, ...(kind === "person" && ownRevealed.length ? [{ accountDomain: { $in: ownRevealed } }] : []), ...(kind === "company" ? [{ estimated: { $nin: [{}, null] } }, { score: { $ne: null } }] : [])];
      const rows = kind === "company"
        ? await BuildAccount.find({ ...q, excluded: "" }).sort({ _id: 1 }).limit(PAGE).lean<Account[]>()
        : await BuildLead.find(q).sort({ _id: 1 }).limit(PAGE).lean<Lead[]>();
      if (!rows.length) break;
      after = rows[rows.length - 1]._id;
      done += rows.length;
      if (kind === "company") await companyBatch(j, list, listName, rows as Account[]);
      else {
        const dropped = new Set((await BuildAccount.find({ runId: list.id, domain: { $in: (rows as Lead[]).map((l) => l.accountDomain) }, excluded: { $ne: "" } }).select("domain").lean<Account[]>()).map((a) => a.domain));
        await peopleBatch(j, list, listName, (rows as Lead[]).filter((l) => !dropped.has(l.accountDomain)));
      }
    }
  }
  return { since: new Date(startedAt.getTime() - 60_000).toISOString(), ...(full ? { full: startedAt.toISOString() } : {}) };
}

export type SentList = { id: string; name: string; by: string };

export async function sendOut(j: Job): Promise<SentList[]> {
  const sent: SentList[] = [];
  const ownId = crmListId(j.conn.companyId, j.conn.provider);
  const lists: ListSync[] = (j.conn.lists || []).filter((l) => l.once || j.settings.push);
  if (j.settings.push) {
    const auto = (id: string): ListSync => ({ id, companies: true, people: true, by: "", at: "", since: j.conn.cursors?.[`list:${id}`]?.since || null, full: j.conn.cursors?.[`list:${id}`]?.until });
    if (j.conn.listId && !j.conn.listRemoved) lists.push(auto(ownId));
    if (j.settings.allLists) {
      const have = new Set(lists.map((l) => l.id));
      for (const r of await BuildRun.find({ companyId: j.conn.companyId, saved: { $ne: false }, status: { $in: ["done", "partial"] } }).select("id").lean<Array<{ id: string }>>()) if (!have.has(r.id) && !isCrmList(r.id)) lists.push(auto(r.id));
    }
  }
  for (const list of lists) {
    const run = await BuildRun.findOne({ id: list.id, companyId: j.conn.companyId }).select("name status").lean<{ name: string; status: string } | null>();
    const mine = (j.conn.lists || []).some((l) => l.id === list.id);
    if (!run) { if (mine) await CrmConnection.updateOne({ _id: j.conn._id }, { $pull: { lists: { id: list.id } } }); continue; }
    if (run.status === "queued" || run.status === "running") continue;
    const at = await sendList(j, list, run.name || "Harvin list");
    if (!mine) await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { [`cursors.list:${list.id}`]: { since: at.since, until: at.full || list.full } } });
    else if (list.once) {
      await CrmConnection.updateOne({ _id: j.conn._id }, { $pull: { lists: { id: list.id, at: list.at } } });
      sent.push({ id: list.id, name: run.name, by: list.by });
    } else await CrmConnection.updateOne({ _id: j.conn._id, lists: { $elemMatch: { id: list.id, at: list.at } } }, { $set: Object.fromEntries(Object.entries(at).map(([k, v]) => [`lists.$.${k}`, v])) });
  }
  return sent;
}
