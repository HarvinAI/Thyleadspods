import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { BuildRun } from "@/lib/models/build-run";
import { CrmConnection, CrmRecord, CrmSyncRun } from "@/lib/models/crm";
import { checkCrmCode, crmActor, isUnlocked, sendCrmCode, unlock } from "@/lib/crm/access";
import { clientFor } from "@/lib/crm/client";
import { providerReady } from "@/lib/crm/config";
import { disconnect, startConnect } from "@/lib/crm/connect";
import { isCrmList } from "@/lib/crm/context";
import { CrmError, isProvider, PROVIDERS, PROVIDER_LABEL, settingsOf, type Connection, type ListSync, type SyncSettings } from "@/lib/crm/types";
import { keysFor, LOCKED, mapObjects, mappingFor, NEW_FIELD } from "@/lib/crm/values";
import { canUse, requireFeature } from "@/lib/enterprise/free-plan";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { originOf } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await crmActor(sp.get("actor") || "");
  if (!me) return bad("Sign in to your own Harvin account to manage CRM connections.", 403);
  await connectDB();
  const admin = me.entRole === "ent_admin", unlocked = isUnlocked(req, me);
  const conns = await CrmConnection.find({ companyId: me.companyId }).select("-accessToken -refreshToken").lean<Connection[]>();
  const view = sp.get("view") || "status";

  if (view === "fields") {
    if (!admin) return bad("Only an admin can change field mapping.", 403);
    if (!unlocked) return bad("Confirm it's you first.", 401, { locked: true });
    const c = conns.find((x) => x.provider === sp.get("provider"));
    if (!c || c.status === "reconnect") return bad("Connect this CRM first.", 404);
    try {
      const client = clientFor(c);
      const objects = await Promise.all(mapObjects(c.provider).map(async (o) => ({
        object: o, map: mappingFor(c.provider, c.mapping, o), locked: Object.keys((LOCKED[c.provider] as Record<string, Record<string, string> | undefined>)[o] || {}),
        keys: keysFor(o).map((k) => ({ key: k.key, label: k.label, oneWay: !!k.outOnly })),
        fields: (await client.describe(o)).filter((f) => f.writable && f.type !== "reference" && f.type !== "date").map((f) => ({ name: f.name, label: f.label, type: f.type })).sort((a, b) => a.label.localeCompare(b.label)),
      })));
      return NextResponse.json({ objects, canCreate: c.provider === "hubspot" });
    } catch (e) {
      return bad(e instanceof CrmError ? e.message : "Couldn't read the CRM's fields. Try again.", 502);
    }
  }

  const connections = await Promise.all(conns.map(async (c) => {
    const base = { provider: c.provider, label: PROVIDER_LABEL[c.provider], status: c.status, accountName: c.accountName, syncing: !!c.leaseUntil && new Date(c.leaseUntil) > new Date(), lists: (c.lists || []).map((l) => ({ id: l.id, companies: l.companies, people: l.people, once: !!l.once })) };
    if (!unlocked) return base;
    const [runs, withoutWebsite, names] = await Promise.all([
      CrmSyncRun.find({ companyId: me.companyId, provider: c.provider }).sort({ startedAt: -1 }).limit(20).lean<Array<{ _id: unknown; status: string; startedAt: Date; endedAt?: Date | null; counts?: Record<string, number>; errors?: unknown[]; message?: string }>>(),
      CrmRecord.countDocuments({ companyId: me.companyId, provider: c.provider, object: "company", domain: "", hash: { $ne: "" } }),
      BuildRun.find({ id: { $in: (c.lists || []).map((l) => l.id) }, companyId: me.companyId }).select("id name").lean<Array<{ id: string; name: string }>>(),
    ]);
    const nameOf = new Map(names.map((n) => [n.id, n.name]));
    return {
      ...base, lists: base.lists.map((l) => ({ ...l, name: nameOf.get(l.id) || "Deleted list" })), accountUrl: c.accountUrl, connectedBy: c.connectedBy, connectedAt: iso(c.connectedAt), settings: settingsOf(c), progress: c.progress, lastSyncAt: iso(c.lastSyncAt), nextSyncAt: iso(c.nextSyncAt),
      lastError: c.lastError, totals: c.totals || {}, withoutWebsite, listId: c.listRemoved ? "" : c.listId,
      runs: runs.map((r) => ({ id: String(r._id), status: r.status, startedAt: iso(r.startedAt), endedAt: iso(r.endedAt), counts: r.counts || {}, errors: (r.errors || []).slice(0, 50), errorCount: (r.errors || []).length, message: r.message || "" })),
    };
  }));
  return NextResponse.json({
    admin, unlocked, email: me.email, included: await canUse(me.companyId, "crmSync"),
    available: PROVIDERS.map((p) => ({ provider: p, label: PROVIDER_LABEL[p], ready: providerReady(p) })), connections,
  });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await crmActor(str(body.actor, 200));
  if (!me) return bad("Sign in to your own Harvin account to manage CRM connections.", 403);
  const action = str(body.action, 40);

  const gate = await requireFeature(me.companyId, "crmSync");
  if (gate && action !== "disconnect" && action !== "sendCode" && action !== "verify") return gate;

  if (action === "sendCode") {
    const s = await sendCrmCode(me);
    return s.ok ? NextResponse.json({ ok: true, to: me.email }) : bad(s.error, s.status);
  }
  if (action === "verify") {
    const s = await checkCrmCode(me, body.code);
    return s.ok ? unlock(NextResponse.json({ ok: true }), me) : bad(s.error, s.status);
  }
  if (!isUnlocked(req, me)) return bad("Confirm it's you with the code we email you.", 401, { locked: true });

  const provider = body.provider;
  if (!isProvider(provider)) return bad("Choose HubSpot or Salesforce.");
  const label = PROVIDER_LABEL[provider], key = { companyId: me.companyId, provider };
  await connectDB();

  if (action === "sendList" || action === "stopList") {
    const listId = str(body.listId, 80);
    const conn = await CrmConnection.findOne(key).select("status lists").lean<Pick<Connection, "status" | "lists"> | null>();
    if (!conn) return bad(`${label} isn't connected yet. An admin can connect it in Integrations.`, 404);
    const who = await sdrIdentity(me.email, { allowHead: true });
    const run = await BuildRun.findOne({ id: listId, companyId: me.companyId }).select("id name projectId").lean<{ id: string; name: string; projectId: string } | null>();
    if (!run || !who || who.companyId !== me.companyId || !who.projectIds.includes(run.projectId)) return bad("That list no longer exists.", 404);
    if (isCrmList(run.id)) return bad("This list already stays in sync with your CRM.");
    if (action === "stopList") {
      await CrmConnection.updateOne(key, { $pull: { lists: { id: run.id } } });
      return NextResponse.json({ ok: true, message: `“${run.name}” no longer syncs to ${label}. Records already sent stay there.` });
    }
    if (conn.status !== "active") return bad(conn.status === "paused" ? `${label} sync is paused. An admin can turn it back on in Integrations.` : `${label} needs to be connected again. An admin can do that in Integrations.`, 409);
    const companies = body.companies !== false, people = body.people !== false, once = body.keep !== true;
    if (!companies && !people) return bad("Choose companies, people or both.");
    const entry: ListSync = { id: run.id, companies, people, by: me.email, at: new Date().toISOString(), since: null, once };
    const replaced = await CrmConnection.updateOne({ ...key, "lists.id": run.id }, { $set: { "lists.$": entry, nextSyncAt: new Date() } });
    if (!replaced.matchedCount) await CrmConnection.updateOne({ ...key, "lists.id": { $ne: run.id } }, { $push: { lists: entry }, $set: { nextSyncAt: new Date() } });
    return NextResponse.json({ ok: true, message: once ? `Sending “${run.name}” to ${label}. We'll notify you when it's done.` : `“${run.name}” now stays in sync with ${label}.` });
  }

  if (me.entRole !== "ent_admin") return bad("Only a workspace admin can manage CRM connections.", 403);

  if (action === "connect") {
    if (!providerReady(provider)) return bad(`${label} isn't available yet.`, 503);
    return NextResponse.json({ url: await startConnect({ provider, companyId: me.companyId, email: me.email, origin: originOf(req), sandbox: body.sandbox === true }) });
  }
  const conn = await CrmConnection.findOne(key).select("status settings mapping leaseUntil").lean<Connection | null>();
  if (!conn) return bad(`${label} isn't connected.`, 404);

  if (action === "disconnect") {
    await disconnect(key, { deleteImported: body.deleteImported === true });
    return NextResponse.json({ ok: true, message: `${label} is disconnected.` });
  }
  if (action === "syncNow") {
    if (conn.status !== "active") return bad(conn.status === "paused" ? "Turn the sync back on first." : `Connect ${label} again first.`, 409);
    await CrmConnection.updateOne(key, { $set: { nextSyncAt: new Date() } });
    return NextResponse.json({ ok: true, message: "Sync started." });
  }
  if (action === "pause" || action === "resume") {
    if (conn.status === "reconnect") return bad(`Connect ${label} again first.`, 409);
    await CrmConnection.updateOne(key, { $set: { status: action === "pause" ? "paused" : "active", ...(action === "resume" ? { nextSyncAt: new Date() } : {}) } });
    return NextResponse.json({ ok: true, message: action === "pause" ? "Sync paused." : "Sync is back on." });
  }
  if (action === "settings") {
    const raw = (body.settings || {}) as Record<string, unknown>, now = settingsOf(conn);
    const next: SyncSettings = { ...now };
    for (const k of ["pull", "push", "createNew", "overwrite", "peopleNeedEmail", "excludeCustomers", "excludeExisting", "allLists"] as const) if (typeof raw[k] === "boolean") next[k] = raw[k] as boolean;
    if (raw.peopleAs === "contact" || raw.peopleAs === "lead") next.peopleAs = raw.peopleAs;
    const back = next.pull && !now.pull;
    await CrmConnection.updateOne(key, { $set: { settings: next, resetLists: true, nextSyncAt: new Date(), ...(back ? { listRemoved: false, listId: "" } : {}) } });
    if (back) await CrmRecord.updateMany(key, { $set: { applied: false } });
    return NextResponse.json({ ok: true, settings: next, message: "Settings saved." });
  }
  if (action === "mapping") {
    const o = mapObjects(provider).find((x) => x === body.object);
    if (!o) return bad("Choose what to map.");
    const client = clientFor((await CrmConnection.findOne(key).lean<Connection>())!);
    let fields: Set<string>;
    try { fields = new Set((await client.describe(o)).filter((f) => f.writable).map((f) => f.name)); } catch (e) { return bad(e instanceof CrmError ? e.message : "Couldn't read the CRM's fields. Try again.", 502); }
    const raw = (body.map || {}) as Record<string, unknown>, next: Record<string, string> = {}, used = new Map<string, string>();
    const locked = (LOCKED[provider] as Record<string, Record<string, string> | undefined>)[o] || {};
    for (const k of keysFor(o)) {
      const v = locked[k.key] || str(raw[k.key], 120);
      if (v && v !== NEW_FIELD && !fields.has(v)) return bad(`“${k.label}” is mapped to a field that doesn't exist in ${label}.`);
      if (v === NEW_FIELD && provider !== "hubspot") return bad("Pick an existing Salesforce field.");
      if (v && v !== NEW_FIELD) {
        if (used.has(v)) return bad(`“${k.label}” and “${used.get(v)}” can't use the same ${label} field.`);
        used.set(v, k.label);
      }
      next[k.key] = v;
    }
    await CrmConnection.updateOne(key, { $set: { [`mapping.${o}`]: next, resetAll: true, nextSyncAt: new Date() } });
    return NextResponse.json({ ok: true, message: "Field mapping saved. The next sync re-reads your records with it." });
  }
  return bad("Unknown action.");
}
