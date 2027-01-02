import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { CrmConnection, CrmLink, CrmRecord, CrmSyncRun } from "@/lib/models/crm";
import { canUse } from "@/lib/enterprise/free-plan";
import { taskNote } from "@/lib/enterprise/task-note";
import { clientFor } from "@/lib/crm/client";
import { noCounts, note, type Job } from "@/lib/crm/context";
import { bringIn, readChanges, readDeletions, updateExclusions } from "@/lib/crm/pull";
import { sendOut } from "@/lib/crm/push";
import { CrmError, PROVIDER_LABEL, settingsOf, type Connection, type CrmClient } from "@/lib/crm/types";
import { crmKeyReady } from "@/lib/crm/crypto";
import { mapObjects, mappingFor, NEW_FIELD, type FieldMap } from "@/lib/crm/values";

const EVERY_MS = 10 * 60_000;
const LEASE_MS = 5 * 60_000;
const DAY = 86_400_000;
const AT_ONCE = 3;

class Stopped extends Error {}

async function prepareFields(j: Job) {
  for (const o of mapObjects(j.conn.provider)) {
    const fields: FieldMap = Object.fromEntries((await j.client.describe(o)).map((f) => [f.name, f]));
    const map = mappingFor(j.conn.provider, j.conn.mapping, o);
    for (const [key, target] of Object.entries(map)) {
      if (target !== NEW_FIELD) continue;
      let name = "";
      if (j.client.ensureField) {
        try { name = await j.client.ensureField(o, key); } catch (e) {
          if (!(e instanceof CrmError) || e.kind !== "request") throw e;
          note(j, "Field", key, e.message);
        }
      }
      map[key] = name;
      if (name && !fields[name]) fields[name] = { name, label: name, type: key === "score" ? "number" : "text", writable: true };
      await CrmConnection.updateOne({ _id: j.conn._id }, { $set: { [`mapping.${o}.${key}`]: name } });
    }
    j.fields[o] = fields;
    j.maps[o] = map;
  }
}

export async function syncOnce(id: unknown, client?: CrmClient): Promise<"done" | "partial" | "error" | "busy" | "stopped"> {
  await connectDB();
  const leaseToken = crypto.randomUUID(), now = new Date();
  let conn = await CrmConnection.findOneAndUpdate(
    { _id: id, status: "active", $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
    { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS), leaseToken, progress: "Starting", nextSyncAt: new Date(now.getTime() + EVERY_MS) } }, { returnDocument: "after" },
  ).lean<Connection | null>();
  if (!conn) return "busy";
  const held = { _id: id, leaseToken };
  if (conn.resetLists || conn.resetAll) {
    const all = !!conn.resetAll;
    const cleared = await CrmConnection.findOneAndUpdate({ ...held, resetAll: all }, [{ $set: {
      resetLists: false, resetAll: false, statusDirty: true,
      cursors: all ? { $literal: {} } : { $arrayToObject: { $filter: { input: { $objectToArray: { $ifNull: ["$cursors", {}] } }, as: "c", cond: { $ne: [{ $substrCP: ["$$c.k", 0, 5] }, "list:"] } } } },
      lists: { $map: { input: { $ifNull: ["$lists", []] }, as: "l", in: { $mergeObjects: ["$$l", { since: null }] } } },
    } }], { returnDocument: "after", updatePipeline: true }).lean<Connection | null>();
    if (!cleared) { await CrmConnection.updateOne(held, { $set: { leaseUntil: null, leaseToken: "", nextSyncAt: new Date() } }); return "busy"; }
    conn = cleared;
  }
  const label = PROVIDER_LABEL[conn.provider];
  const again = async (set: Record<string, unknown>) => { await CrmConnection.updateOne(held, { $set: { leaseUntil: null, leaseToken: "", progress: "", ...set } }); };

  if (!(await canUse(conn.companyId, "crmSync"))) {
    await again({ lastError: "CRM sync is included from the Growth plan. Upgrade to start syncing again.", nextSyncAt: new Date(Date.now() + 6 * 3_600_000) });
    return "stopped";
  }
  const run = await CrmSyncRun.create({ companyId: conn.companyId, provider: conn.provider, status: "running", startedAt: now });
  await CrmSyncRun.updateMany({ companyId: conn.companyId, provider: conn.provider, status: "running", _id: { $ne: run._id } }, { $set: { status: "error", endedAt: now, message: "The sync was interrupted and picked up again." } });
  let beat = 0;
  const j: Job = {
    conn, client: client || clientFor(conn), settings: settingsOf(conn), fields: {}, maps: {}, counts: noCounts(), errors: [],
    async tick(progress) {
      if (!progress && Date.now() - beat < 20_000) return;
      beat = Date.now();
      const r = await CrmConnection.updateOne({ ...held, status: "active" }, { $set: { leaseUntil: new Date(Date.now() + LEASE_MS), ...(progress ? { progress } : {}) } });
      if (!r.matchedCount) throw new Stopped();
    },
  };
  const pulse = setInterval(() => { void CrmConnection.updateOne(held, { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } }).catch(() => undefined); }, 60_000);
  const close = (status: string, message = "") => CrmSyncRun.updateOne({ _id: run._id }, { $set: { status, endedAt: new Date(), counts: j.counts, errors: j.errors, message } });
  try {
    await prepareFields(j);
    await readChanges(j);
    const daily = !conn.fullCheckAt || Date.now() - new Date(conn.fullCheckAt).getTime() > DAY;
    if (daily) await readDeletions(j);
    await bringIn(j);
    if (daily || j.conn.statusDirty) await updateExclusions(j);
    const sent = await sendOut(j);
    const [companies, people, deals] = await Promise.all([["company"], ["contact", "lead"], ["deal"]].map((o) => CrmRecord.countDocuments({ companyId: conn.companyId, provider: conn.provider, object: { $in: o } })));
    const status = j.errors.length ? "partial" : "done";
    await close(status);
    await again({ lastSyncAt: new Date(), lastError: "", failures: 0, totals: { companies, people, deals }, ...(daily ? { fullCheckAt: now } : {}) });
    for (const s of sent) {
      const c = j.counts;
      await taskNote({ email: s.by, title: `“${s.name}” was sent to ${label}`, detail: `${c.created.toLocaleString("en-US")} added, ${c.updated.toLocaleString("en-US")} updated${c.failed ? `, ${c.failed.toLocaleString("en-US")} couldn't be sent` : ""}`, url: "/integrations", label: "View sync", problem: c.failed > 0 });
    }
    return status;
  } catch (e) {
    if (e instanceof Stopped) { await close("error", "Stopped."); return "stopped"; }
    const known = e instanceof CrmError ? e : null;
    if (!known) console.error("[crm sync]", conn.provider, e instanceof Error ? e.message : e);
    const message = known?.message || "Something went wrong during the sync. Harvin will try again.";
    await close("error", message);
    const failures = (conn.failures || 0) + 1;
    if (known?.kind === "auth") {
      await again({ status: "reconnect", lastError: message, failures });
      await taskNote({ email: conn.connectedBy, title: `Connect ${label} again`, detail: message, url: "/integrations", label: "Connect", problem: true });
    } else {
      const wait = known?.kind === "unknown_result" ? 2 * 60_000 : Math.min(6 * 3_600_000, 5 * 60_000 * 2 ** Math.min(failures - 1, 7));
      await again({ lastError: message, failures, nextSyncAt: known?.retryAt || new Date(Date.now() + wait) });
    }
    return "error";
  } finally {
    clearInterval(pulse);
  }
}

export async function wipeMirror(companyId: string, provider: string) {
  await Promise.all([CrmRecord.deleteMany({ companyId, provider }), CrmLink.deleteMany({ companyId, provider })]);
}

async function sweepOrphans() {
  const live = new Set((await CrmConnection.find({}).select("companyId provider").lean<Array<{ companyId: string; provider: string }>>()).map((c) => `${c.companyId}|${c.provider}`));
  for (const model of [CrmRecord, CrmLink]) {
    const groups = await model.aggregate<{ _id: { c: string; p: string } }>([{ $group: { _id: { c: "$companyId", p: "$provider" } } }]);
    for (const g of groups) if (!live.has(`${g._id.c}|${g._id.p}`) && !(await CrmConnection.exists({ companyId: g._id.c, provider: g._id.p }))) await model.deleteMany({ companyId: g._id.c, provider: g._id.p });
  }
}

let started = false;
export function startCrmSync() {
  if (started || !crmKeyReady()) return;
  started = true;
  const active = new Set<string>();
  const tick = async () => {
    if (active.size >= AT_ONCE) return;
    await connectDB();
    const now = new Date();
    const due = await CrmConnection.find({ status: "active", nextSyncAt: { $lte: now }, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] }).sort({ nextSyncAt: 1 }).limit(AT_ONCE).select("_id").lean<Array<{ _id: unknown }>>();
    for (const d of due) {
      const id = String(d._id);
      if (active.has(id) || active.size >= AT_ONCE) continue;
      active.add(id);
      void syncOnce(d._id).catch((e) => console.error("[crm sync]", e instanceof Error ? e.message : e)).finally(() => active.delete(id));
    }
  };
  setInterval(() => { void tick().catch(() => undefined); }, 10_000);
  setTimeout(() => { void sweepOrphans().catch(() => undefined); }, 5 * 60_000);
  setInterval(() => { void sweepOrphans().catch(() => undefined); }, DAY);
}
