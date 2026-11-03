import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { seal, open } from "@/lib/mail-relay/secrets";
import { TelephonyAccount, TelephonyAgent, TelephonyCall, type AccountDoc, type AgentDoc, type CallDoc } from "@/lib/models/telephony";
import * as exo from "@/lib/telephony/exotel";
import { countryOf, toE164 } from "@/lib/telephony/countries";
import type { TelephonyActor } from "@/lib/telephony/tenant";

export const FINAL_STATUSES = new Set(["completed", "failed", "busy", "no-answer", "canceled"]);
export const OUTCOMES = ["Connected", "Interested", "Not interested", "Call back later", "Meeting booked", "Voicemail", "Wrong number", "Do not call"];

type Fail = { ok: false; status: number; error: string };
type Ok<T> = { ok: true } & T;

export function credsOf(a: Pick<AccountDoc, "sid" | "apiKeySealed" | "apiTokenSealed" | "region">): exo.ExotelCreds {
  return { sid: a.sid, apiKey: open(a.apiKeySealed), apiToken: open(a.apiTokenSealed), region: a.region };
}

export async function accountOf(tenant: string): Promise<AccountDoc | null> {
  await connectDB();
  return TelephonyAccount.findOne({ tenant }).lean<AccountDoc | null>();
}

export function publicAccount(a: AccountDoc | null) {
  if (!a || a.status === "disconnected" || !a.sid) return null;
  let keyTail = "";
  try { keyTail = open(a.apiKeySealed).slice(-4); } catch { keyTail = ""; }
  return {
    sid: a.sid, region: a.region, status: a.status, lastError: a.lastError, keyTail,
    balance: a.balance, balanceAt: a.balanceAt, numbers: a.numbers || [], numbersAt: a.numbersAt,
    defaultCallerId: a.defaultCallerId, allowedCountries: a.allowedCountries || [], record: a.record !== false,
    maxMinutes: a.maxMinutes || 60, lowBalanceAt: a.lowBalanceAt ?? 100, connectedBy: a.connectedBy, connectedAt: a.connectedAt,
    lowBalance: a.balance !== null && a.balance !== undefined && a.balance < (a.lowBalanceAt ?? 100),
  };
}

export async function connectAccount(actor: TelephonyActor, input: { sid?: string; apiKey?: string; apiToken?: string }): Promise<Ok<{ account: ReturnType<typeof publicAccount> }> | Fail> {
  const sid = String(input.sid || "").trim();
  const apiKey = String(input.apiKey || "").trim();
  const apiToken = String(input.apiToken || "").trim();
  if (!sid || !apiKey || !apiToken) return { ok: false, status: 400, error: "Enter the account SID, API key and API token." };
  const probe = await exo.detectRegion(sid, apiKey, apiToken);
  if (!probe.ok) return { ok: false, status: probe.status === 401 ? 400 : probe.status, error: probe.error };
  const creds: exo.ExotelCreds = { sid, apiKey, apiToken, region: probe.data.region };
  const nums = await exo.listNumbers(creds);
  await connectDB();
  const prev = await TelephonyAccount.findOne({ tenant: actor.tenant }).select("webhookToken defaultCallerId sid").lean<{ webhookToken?: string; defaultCallerId?: string; sid?: string } | null>();
  const numbers = nums.ok ? nums.data : [];
  const keepDefault = prev?.sid === sid && numbers.some((n) => n.phoneNumber === prev?.defaultCallerId) ? prev!.defaultCallerId : numbers[0]?.phoneNumber || "";
  await TelephonyAccount.updateOne({ tenant: actor.tenant }, {
    $set: {
      provider: "exotel", sid, apiKeySealed: seal(apiKey), apiTokenSealed: seal(apiToken), region: probe.data.region,
      status: "connected", lastError: "", balance: probe.data.amount, balanceAt: new Date(),
      numbers, numbersAt: new Date(), defaultCallerId: keepDefault,
      webhookToken: prev?.webhookToken || crypto.randomBytes(24).toString("base64url"),
      connectedBy: actor.email, connectedAt: new Date(),
    },
    $setOnInsert: { tenant: actor.tenant },
  }, { upsert: true });
  return { ok: true, account: publicAccount(await accountOf(actor.tenant)) };
}

export async function disconnectAccount(tenant: string): Promise<void> {
  await connectDB();
  await TelephonyAccount.updateOne({ tenant }, { $set: { status: "disconnected", apiKeySealed: "", apiTokenSealed: "", lastError: "" } });
}

export async function refreshAccount(tenant: string): Promise<AccountDoc | null> {
  const a = await accountOf(tenant);
  if (!a || a.status === "disconnected" || !a.sid) return a;
  let creds: exo.ExotelCreds;
  try { creds = credsOf(a); } catch { return a; }
  const [bal, nums] = await Promise.all([exo.balance(creds), exo.listNumbers(creds)]);
  const set: Record<string, unknown> = {};
  if (bal.ok) { set.balance = bal.data.amount; set.balanceAt = new Date(); set.status = "connected"; set.lastError = ""; }
  else if (bal.status === 401 || bal.status === 403) { set.status = "error"; set.lastError = bal.error; }
  if (nums.ok) {
    set.numbers = nums.data; set.numbersAt = new Date();
    if (!nums.data.some((n) => n.phoneNumber === a.defaultCallerId)) set.defaultCallerId = nums.data[0]?.phoneNumber || "";
  }
  if (Object.keys(set).length) await TelephonyAccount.updateOne({ tenant }, { $set: set });
  return accountOf(tenant);
}

export async function saveSettings(tenant: string, input: { defaultCallerId?: string; allowedCountries?: string[]; record?: boolean; maxMinutes?: number; lowBalanceAt?: number }): Promise<Ok<object> | Fail> {
  const a = await accountOf(tenant);
  if (!a || a.status === "disconnected") return { ok: false, status: 400, error: "Connect your calling account first." };
  const set: Record<string, unknown> = {};
  if (input.defaultCallerId !== undefined) {
    if (input.defaultCallerId && !a.numbers.some((n) => n.phoneNumber === input.defaultCallerId)) return { ok: false, status: 400, error: "Pick one of your account's numbers." };
    set.defaultCallerId = input.defaultCallerId;
  }
  if (Array.isArray(input.allowedCountries)) set.allowedCountries = Array.from(new Set(input.allowedCountries.map((c) => String(c).toUpperCase().trim()).filter((c) => /^[A-Z]{2}$/.test(c))));
  if (typeof input.record === "boolean") set.record = input.record;
  if (input.maxMinutes !== undefined) {
    const m = Math.floor(Number(input.maxMinutes));
    if (!Number.isFinite(m) || m < 1 || m > 240) return { ok: false, status: 400, error: "Max call length must be between 1 and 240 minutes." };
    set.maxMinutes = m;
  }
  if (input.lowBalanceAt !== undefined) {
    const n = Number(input.lowBalanceAt);
    if (!Number.isFinite(n) || n < 0) return { ok: false, status: 400, error: "Low balance alert must be zero or more." };
    set.lowBalanceAt = n;
  }
  await TelephonyAccount.updateOne({ tenant }, { $set: set });
  return { ok: true };
}

export async function saveAgent(actor: TelephonyActor, members: Set<string>, input: { email?: string; phone?: string; callerId?: string; enabled?: boolean }): Promise<Ok<{ agent: AgentDoc }> | Fail> {
  const email = String(input.email || actor.email).toLowerCase().trim();
  if (email !== actor.email && !actor.admin) return { ok: false, status: 403, error: "Only an admin can change someone else's calling setup." };
  if (!members.has(email)) return { ok: false, status: 400, error: "That person isn't on this team." };
  const set: Record<string, unknown> = { setBy: actor.email };
  if (input.phone !== undefined) {
    const phone = input.phone ? toE164(input.phone) : "";
    if (input.phone && !phone) return { ok: false, status: 400, error: "Enter the phone number with its country code, e.g. +91 98XXXXXXXX." };
    set.phone = phone;
  }
  if (input.callerId !== undefined) {
    const a = await accountOf(actor.tenant);
    if (input.callerId && !a?.numbers.some((n) => n.phoneNumber === input.callerId)) return { ok: false, status: 400, error: "Pick one of your account's numbers." };
    set.callerId = input.callerId;
  }
  if (typeof input.enabled === "boolean") {
    if (!actor.admin) return { ok: false, status: 403, error: "Only an admin can turn calling on or off for someone." };
    set.enabled = input.enabled;
  }
  await connectDB();
  await TelephonyAgent.updateOne({ tenant: actor.tenant, email }, { $set: set, $setOnInsert: { tenant: actor.tenant, email } }, { upsert: true });
  const agent = await TelephonyAgent.findOne({ tenant: actor.tenant, email }).lean<AgentDoc>();
  return { ok: true, agent: agent! };
}

export function callView(c: CallDoc, names: Map<string, string>) {
  return {
    id: String(c._id), callSid: c.callSid, direction: c.direction, actorEmail: c.actorEmail, actorName: names.get(c.actorEmail) || c.actorEmail || "",
    to: c.to, toCountry: c.toCountry, callerId: c.callerId, contactName: c.contactName, company: c.company, leadRef: c.leadRef,
    status: c.status, agentLeg: c.agentLeg, customerLeg: c.customerLeg, final: c.final,
    startedAt: c.startedAt, answeredAt: c.answeredAt, endedAt: c.endedAt, duration: c.duration, talkSeconds: c.talkSeconds,
    price: c.price, hasRecording: !!c.recordingUrl, error: c.error, notes: c.notes, outcome: c.outcome, createdAt: c.createdAt,
  };
}

export function statusCallbackUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/dashboard/api/telephony/exotel/status?t=${encodeURIComponent(token)}`;
}

export async function placeCall(actor: TelephonyActor, base: string, input: { to?: string; contactName?: string; company?: string; leadRef?: string; callerId?: string }): Promise<Ok<{ call: CallDoc }> | Fail> {
  const a = await accountOf(actor.tenant);
  if (!a || a.status === "disconnected" || !a.sid) return { ok: false, status: 400, error: "Calling isn't set up yet. An admin needs to connect the calling account." };
  if (a.status === "error") return { ok: false, status: 400, error: `The calling account needs attention: ${a.lastError || "credentials stopped working"}.` };
  await connectDB();
  const agent = await TelephonyAgent.findOne({ tenant: actor.tenant, email: actor.email }).lean<AgentDoc | null>();
  if (agent && agent.enabled === false) return { ok: false, status: 403, error: "Calling is turned off for you. Ask your admin." };
  if (!agent?.phone) return { ok: false, status: 400, error: "Add your own phone number first. We ring you, then connect the other person." };
  const to = toE164(String(input.to || ""));
  if (!to) return { ok: false, status: 400, error: "Enter the number with its country code, e.g. +1 415 555 0100." };
  if (to === agent.phone) return { ok: false, status: 400, error: "That's your own number." };
  const country = countryOf(to);
  const allowed = a.allowedCountries || [];
  if (allowed.length && (!country || !allowed.includes(country.iso))) {
    return { ok: false, status: 403, error: `Calls to ${country?.name || "that country"} aren't allowed. An admin can allow it under Settings.` };
  }
  const wanted = String(input.callerId || "").trim();
  const callerId = [wanted, agent.callerId, a.defaultCallerId, a.numbers[0]?.phoneNumber].find((n) => n && a.numbers.some((x) => x.phoneNumber === n)) || "";
  if (!callerId) return { ok: false, status: 400, error: "Your calling account has no number yet. Numbers are available once KYC is approved." };
  const busy = await TelephonyCall.exists({ tenant: actor.tenant, actorEmail: actor.email, final: false, createdAt: { $gte: new Date(Date.now() - 3 * 60_000) } });
  if (busy) return { ok: false, status: 409, error: "You already have a call in progress. Finish it first." };

  const doc = await TelephonyCall.create({
    tenant: actor.tenant, direction: "outbound", actorEmail: actor.email, agentPhone: agent.phone, to, toCountry: country?.iso || "",
    callerId, contactName: String(input.contactName || "").slice(0, 120), company: String(input.company || "").slice(0, 120),
    leadRef: String(input.leadRef || "").slice(0, 200), status: "queued", startedAt: new Date(),
  });
  const r = await exo.connectCall(credsOf(a), {
    from: agent.phone, to, callerId, record: a.record !== false, timeLimit: (a.maxMinutes || 60) * 60, timeOut: 30,
    statusCallback: statusCallbackUrl(base, a.webhookToken), customField: String(doc._id),
  });
  if (!r.ok) {
    await TelephonyCall.updateOne({ _id: doc._id }, { $set: { status: "failed", error: r.error, final: true, priced: true, endedAt: new Date() } });
    if (r.status === 401) await TelephonyAccount.updateOne({ tenant: actor.tenant }, { $set: { status: "error", lastError: r.error } });
    return { ok: false, status: r.status >= 500 ? 502 : 400, error: r.error };
  }
  await TelephonyCall.updateOne({ _id: doc._id }, { $set: { callSid: r.data.sid, status: r.data.status || "queued" } });
  return { ok: true, call: (await TelephonyCall.findById(doc._id).lean<CallDoc>())! };
}

function patchFrom(c: exo.ExotelCall, region: exo.ExotelRegion): Record<string, unknown> {
  const set: Record<string, unknown> = { status: c.status || "queued", checkedAt: new Date() };
  if (FINAL_STATUSES.has(c.status)) set.final = true;
  const st = exo.exotelTime(c.startTime, region); if (st) set.startedAt = st;
  const en = exo.exotelTime(c.endTime, region); if (en) set.endedAt = en;
  if (c.duration) set.duration = c.duration;
  if (c.conversationDuration) set.talkSeconds = c.conversationDuration;
  if (c.price !== null) { set.price = c.price; set.priced = true; }
  if (c.recordingUrl) set.recordingUrl = c.recordingUrl;
  if (c.leg1Status) set.agentLeg = c.leg1Status;
  if (c.leg2Status) set.customerLeg = c.leg2Status;
  return set;
}

export async function refreshCall(tenant: string, callSid: string): Promise<void> {
  const a = await accountOf(tenant);
  if (!a || a.status === "disconnected" || !callSid) return;
  let creds: exo.ExotelCreds;
  try { creds = credsOf(a); } catch { return; }
  const r = await exo.callDetails(creds, callSid);
  const now = new Date();
  if (!r.ok) { await TelephonyCall.updateOne({ tenant, callSid }, { $set: { checkedAt: now } }); return; }
  const set = patchFrom(r.data, a.region);
  const existing = await TelephonyCall.findOne({ tenant, callSid }).select("createdAt endedAt").lean<{ createdAt: Date; endedAt?: Date | null } | null>();
  if (set.final && !set.priced && existing && Date.now() - new Date(existing.createdAt).getTime() > 2 * 3600_000) set.priced = true;
  await TelephonyCall.updateOne({ tenant, callSid }, { $set: set });
}

type Webhook = Record<string, unknown> & { CallSid?: string; Status?: string; EventType?: string; CustomField?: string; Legs?: Array<{ OnCallDuration?: number; Status?: string }> };

export async function applyWebhook(token: string, payload: Webhook): Promise<boolean> {
  if (!token) return false;
  await connectDB();
  const a = await TelephonyAccount.findOne({ webhookToken: token, status: { $ne: "disconnected" } }).lean<AccountDoc | null>();
  if (!a) return false;
  const callSid = String(payload.CallSid || "").trim();
  if (!callSid) return true;
  const event = String(payload.EventType || "terminal").toLowerCase();
  const status = String(payload.Status || "").toLowerCase();
  const set: Record<string, unknown> = { checkedAt: new Date() };
  if (event === "answered") {
    set.status = "in-progress";
    set.answeredAt = exo.exotelTime(String(payload.DateUpdated || ""), a.region) || new Date();
  } else {
    if (status) set.status = status;
    if (FINAL_STATUSES.has(status)) set.final = true;
    const en = exo.exotelTime(String(payload.EndTime || payload.DateUpdated || ""), a.region); if (en) set.endedAt = en;
    const st = exo.exotelTime(String(payload.StartTime || ""), a.region); if (st) set.startedAt = st;
    const talk = Number(payload.ConversationDuration); if (Number.isFinite(talk) && talk > 0) set.talkSeconds = talk;
    if (payload.RecordingUrl) set.recordingUrl = String(payload.RecordingUrl);
    const legs = Array.isArray(payload.Legs) ? payload.Legs : [];
    if (legs[0]?.Status) set.agentLeg = String(legs[0].Status);
    if (legs[1]?.Status) set.customerLeg = String(legs[1].Status);
    const total = legs.reduce((n, l) => Math.max(n, Number(l.OnCallDuration) || 0), 0); if (total) set.duration = total;
  }
  const byId = /^[a-f0-9]{24}$/.test(String(payload.CustomField || "")) ? String(payload.CustomField) : "";
  const hit = await TelephonyCall.updateOne({ tenant: a.tenant, callSid }, { $set: set });
  if (!hit.matchedCount && byId) await TelephonyCall.updateOne({ _id: byId, tenant: a.tenant }, { $set: { ...set, callSid } });
  return true;
}

export async function reconcileCalls(limit = 40): Promise<number> {
  await connectDB();
  const now = Date.now();
  const due = await TelephonyCall.find({
    callSid: { $gt: "" },
    $or: [
      { final: false, createdAt: { $lte: new Date(now - 60_000), $gte: new Date(now - 24 * 3600_000) }, $and: [{ $or: [{ checkedAt: null }, { checkedAt: { $lte: new Date(now - 60_000) } }] }] },
      { final: true, priced: false, createdAt: { $gte: new Date(now - 48 * 3600_000) }, $and: [{ $or: [{ checkedAt: null }, { checkedAt: { $lte: new Date(now - 150_000) } }] }] },
    ],
  }).sort({ createdAt: 1 }).limit(limit).select("tenant callSid").lean<Array<{ tenant: string; callSid: string }>>();
  for (const c of due) await refreshCall(c.tenant, c.callSid).catch(() => undefined);
  const stale = await TelephonyCall.updateMany({ final: false, createdAt: { $lt: new Date(now - 24 * 3600_000) } }, { $set: { final: true, priced: true } });
  return due.length + stale.modifiedCount;
}

export async function syncHistory(tenant: string): Promise<number> {
  const a = await accountOf(tenant);
  if (!a || a.status !== "connected") return 0;
  let creds: exo.ExotelCreds;
  try { creds = credsOf(a); } catch { return 0; }
  const until = new Date();
  const since = a.historySyncedTo ? new Date(new Date(a.historySyncedTo).getTime() - 10 * 60_000) : new Date(until.getTime() - 7 * 24 * 3600_000);
  const agents = await TelephonyAgent.find({ tenant }).select("email phone").lean<Array<{ email: string; phone: string }>>();
  const byPhone = new Map(agents.filter((g) => g.phone).map((g) => [g.phone.replace(/\D/g, "").slice(-10), g.email]));
  const key = (p: string) => String(p || "").replace(/\D/g, "").slice(-10);
  let after = "";
  let added = 0;
  for (let page = 0; page < 20; page++) {
    const r = await exo.listCalls(creds, since, until, after || undefined);
    if (!r.ok) return added;
    for (const c of r.data.calls) {
      if (!c.sid) continue;
      const inbound = c.direction === "inbound";
      const customer = toE164(inbound ? c.from : c.to) || (inbound ? c.from : c.to);
      const agentNum = inbound ? "" : toE164(c.from) || c.from;
      const res = await TelephonyCall.updateOne({ tenant, callSid: c.sid }, {
        $setOnInsert: {
          tenant, callSid: c.sid, provider: "exotel", direction: inbound ? "inbound" : "outbound",
          actorEmail: inbound ? "" : byPhone.get(key(c.from)) || "", agentPhone: agentNum,
          to: customer, toCountry: countryOf(customer)?.iso || "", callerId: c.callerId,
        },
        $set: patchFrom(c, a.region),
      }, { upsert: true });
      if (res.upsertedCount) added++;
    }
    if (!r.data.next) break;
    after = r.data.next;
  }
  await TelephonyAccount.updateOne({ tenant }, { $set: { historySyncedTo: until } });
  return added;
}

let started = false;
export function startTelephonyWorker(): void {
  if (started) return;
  started = true;
  let busy = false;
  let tick = 0;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await reconcileCalls();
      if (tick % 10 === 0) {
        const tenants = await TelephonyAccount.find({ status: "connected" }).select("tenant").lean<Array<{ tenant: string }>>();
        for (const t of tenants) {
          await refreshAccount(t.tenant).catch(() => undefined);
          await syncHistory(t.tenant).catch(() => undefined);
        }
      }
      tick++;
    } catch {
    } finally {
      busy = false;
    }
  }, 60_000);
}
