import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Notification from "@/lib/models/notification";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { CompanyDialerNumber, CompanyDialerSeat } from "@/lib/models/company-dialer";
import { assignNumbers, createDialerUser, dialerConfigured, listNumbers, listRoles, listUsers, type DialerNumber, type DialerUser } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";

export const NUMBER_REQUEST_KIND = "dialer-number-request";
export const NUMBER_COUNTRIES = ["India", "United States", "United Kingdom", "Australia", "Canada", "Singapore", "United Arab Emirates", "Germany"];

type Fail = { ok: false; error: string; status: number };
type Ok<T> = { ok: true } & T;

export type CompanyMember = { email: string; name: string; role: "Head of Sales" | "SDR" | "AE" };
export type CompanySeatRow = CompanyMember & { seat: { userId: string; active: boolean; numberIds: string[]; createdHere: boolean } | null };
export type CompanyNumberRow = { numberId: string; number: string; name: string; outbound: string[]; inbound: string };
export type NumberRequestRow = { id: string; country: string; note: string; by: string; byName: string; at: string | null; pending: boolean };

const ROLE_LABEL: Record<string, CompanyMember["role"]> = { ent_admin: "Head of Sales", sdr: "SDR", ae: "AE" };

const lc = (v: unknown) => String(v ?? "").trim().toLowerCase();
const fmtNumber = (cc: string, n: string) => `+${String(cc || "").replace(/\D/g, "")} ${n}`.trim();

export async function companyMembers(companyId: string): Promise<CompanyMember[]> {
  await connectDB();
  const rows = await UserModel.find({ companyId, accountType: "enterprise", entRole: { $in: Object.keys(ROLE_LABEL) } })
    .select("email name entRole")
    .lean<Array<{ email: string; name?: string; entRole?: string }>>();
  return rows
    .map((r) => ({ email: lc(r.email), name: r.name || r.email, role: ROLE_LABEL[r.entRole || ""] || "SDR" }))
    .sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
}

export async function seatLimitOf(companyId: string): Promise<{ limit: number; used: number }> {
  await connectDB();
  const c = await EnterpriseCompany.findOne({ companyId }).select("dialerSeatLimit").lean<{ dialerSeatLimit?: number } | null>();
  const used = await CompanyDialerSeat.countDocuments({ companyId });
  return { limit: Math.max(0, Number(c?.dialerSeatLimit) || 0), used };
}

function numberIdsOf(u: DialerUser): string[] {
  return (u.virtual_numbers || []).map((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "")).filter(Boolean);
}

export async function companyDialerView(companyId: string): Promise<Ok<{
  configured: boolean; limit: number; used: number; team: CompanySeatRow[]; numbers: CompanyNumberRow[]; requests: NumberRequestRow[]; error?: string;
}>> {
  const [team, { limit, used }, owned, requests] = await Promise.all([
    companyMembers(companyId),
    seatLimitOf(companyId),
    CompanyDialerNumber.find({ companyId }).sort({ createdAt: 1 }).lean<Array<{ numberId: string; number?: string; countryCode?: string; name?: string }>>(),
    numberRequests(companyId),
  ]);
  const created = new Set((await CompanyDialerSeat.find({ companyId }).select("email").lean<Array<{ email: string }>>()).map((s) => lc(s.email)));
  if (!dialerConfigured()) {
    return { ok: true, configured: false, limit, used, requests, team: team.map((m) => ({ ...m, seat: null })), numbers: owned.map((n) => ({ numberId: n.numberId, number: fmtNumber(n.countryCode || "", n.number || ""), name: n.name || "", outbound: [], inbound: "" })) };
  }
  const [users, live] = await Promise.all([listUsers(), listNumbers()]);
  const mine = new Set(team.map((m) => m.email));
  const byEmail = new Map<string, DialerUser>();
  const emailById = new Map<string, string>();
  for (const u of users.ok ? users.data : []) {
    const e = lc(u.email);
    emailById.set(String(u.user_id || ""), e);
    if (mine.has(e)) byEmail.set(e, u);
  }
  const liveById = new Map<string, DialerNumber>((live.ok ? live.data : []).map((n) => [n.virtual_number_id, n]));
  const ownedIds = new Set(owned.map((n) => n.numberId));
  return {
    ok: true,
    configured: true,
    limit,
    used,
    requests,
    error: users.ok ? undefined : users.error,
    team: team.map((m) => {
      const u = byEmail.get(m.email);
      return { ...m, seat: u ? { userId: String(u.user_id || ""), active: !!u.is_active, numberIds: numberIdsOf(u).filter((id) => ownedIds.has(id)), createdHere: created.has(m.email) } : null };
    }),
    numbers: owned.map((n) => {
      const l = liveById.get(n.numberId);
      const onlyMine = (ids: unknown[]) => ids.map((id) => emailById.get(String(id)) || "").filter((e) => mine.has(e));
      return {
        numberId: n.numberId,
        number: l ? fmtNumber(l.country_code, l.number) : fmtNumber(n.countryCode || "", n.number || ""),
        name: l?.name || n.name || "",
        outbound: onlyMine(l?.outbound_user_ids || []),
        inbound: onlyMine(l?.inbound_user_id ? [l.inbound_user_id] : [])[0] || "",
      };
    }),
  };
}

async function agentRoleId(): Promise<number | null> {
  const r = await listRoles();
  if (!r.ok) return null;
  const title = (x: unknown) => lc((x as { title?: string; name?: string }).title || (x as { name?: string }).name);
  const agent = r.data.find((x) => title(x) === "agent");
  return agent ? Number(agent.id) || null : null;
}

async function creatorEmail(users: DialerUser[]): Promise<string> {
  const fixed = lc(process.env.DIALER_CREATOR);
  if (fixed) return fixed;
  const owner = users.find((u) => u.is_active && (u.roles || []).some((r) => lc(typeof r === "string" ? r : (r as { title?: string; name?: string }).title || (r as { name?: string }).name) === "owner"));
  return lc(owner?.email);
}

export async function createCompanySeat(input: {
  companyId: string; actor: string; email: string; phone: string; firstName: string; lastName?: string; browserCalling: boolean;
}): Promise<Ok<{ userId: string }> | Fail> {
  if (!dialerConfigured()) return { ok: false, error: "The dialer is not connected yet.", status: 503 };
  const email = lc(input.email);
  const phone = toE164(input.phone);
  const firstName = String(input.firstName || "").trim().slice(0, 60);
  if (!email) return { ok: false, error: "Pick a teammate.", status: 400 };
  if (phone.replace(/\D/g, "").length < 10) return { ok: false, error: "Enter the teammate's own mobile number, with country code.", status: 400 };
  if (!firstName) return { ok: false, error: "Enter a first name.", status: 400 };
  const team = await companyMembers(input.companyId);
  if (!team.some((m) => m.email === email)) return { ok: false, error: "That person is not on your team.", status: 403 };

  const users = await listUsers();
  if (!users.ok) return { ok: false, error: users.error, status: users.status };
  if (users.data.some((u) => lc(u.email) === email)) return { ok: false, error: "This person already has a calling seat.", status: 409 };
  const [roleId, creator] = await Promise.all([agentRoleId(), creatorEmail(users.data)]);
  if (!roleId || !creator) return { ok: false, error: "Calling seats can't be created right now. The Harvin team has been told.", status: 502 };

  await connectDB();
  const reserved = await EnterpriseCompany.updateOne(
    { companyId: input.companyId, $expr: { $lt: [{ $ifNull: ["$dialerSeatsUsed", 0] }, { $ifNull: ["$dialerSeatLimit", 0] }] } },
    { $inc: { dialerSeatsUsed: 1 } },
  );
  if (reserved.modifiedCount === 0) {
    const { limit } = await seatLimitOf(input.companyId);
    return { ok: false, error: limit > 0 ? `Your plan includes ${limit} calling seat${limit === 1 ? "" : "s"} and all are in use. Ask Harvin to add more.` : "Calling seats aren't enabled for your company yet. Ask Harvin to turn them on.", status: 402 };
  }
  const release = () => EnterpriseCompany.updateOne({ companyId: input.companyId }, { $inc: { dialerSeatsUsed: -1 } }).catch(() => undefined);

  const made = await createDialerUser({
    creator, email, roles: [roleId], license: "Plan", number: phone, firstName,
    lastName: String(input.lastName || "").trim().slice(0, 60) || undefined,
    addons: input.browserCalling ? ["BROWSER CALLING"] : [],
  });
  if (!made.ok) { await release(); return { ok: false, error: made.error, status: made.status }; }
  const created = await CompanyDialerSeat.updateOne(
    { email },
    { $setOnInsert: { email, companyId: input.companyId, userId: String(made.data.user_id || ""), phone, browserCalling: input.browserCalling, createdBy: lc(input.actor) } },
    { upsert: true },
  );
  if (!created.upsertedCount) await release();
  return { ok: true, userId: String(made.data.user_id || "") };
}

export async function assignCompanyNumber(input: {
  companyId: string; numberId: string; email: string; direction: "outbound" | "inbound"; operation: "add" | "remove";
}): Promise<Ok<object> | Fail> {
  if (!dialerConfigured()) return { ok: false, error: "The dialer is not connected yet.", status: 503 };
  await connectDB();
  const owned = await CompanyDialerNumber.findOne({ numberId: input.numberId, companyId: input.companyId }).select("numberId").lean();
  if (!owned) return { ok: false, error: "That number doesn't belong to your company.", status: 403 };
  const email = lc(input.email);
  const team = await companyMembers(input.companyId);
  if (!team.some((m) => m.email === email)) return { ok: false, error: "That person is not on your team.", status: 403 };
  const users = await listUsers();
  if (!users.ok) return { ok: false, error: users.error, status: users.status };
  const u = users.data.find((x) => lc(x.email) === email);
  if (!u?.user_id) return { ok: false, error: "Give this person a calling seat first.", status: 409 };
  const ids = [input.numberId];
  const r = await assignNumbers({
    userId: String(u.user_id),
    operation: input.operation,
    ...(input.direction === "inbound" ? { inbound: ids } : { outbound: ids }),
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, status: r.status };
}

type NotificationRow = { _id: unknown; createdAt?: Date; resolvedBy?: string[]; meta?: { country?: string; note?: string; aeEmail?: string; aeName?: string; byEmail?: string; byName?: string; companyId?: string } };

function toRequestRow(r: NotificationRow): NumberRequestRow {
  return {
    id: String(r._id),
    country: r.meta?.country || "",
    note: r.meta?.note || "",
    by: r.meta?.byEmail || r.meta?.aeEmail || "",
    byName: r.meta?.byName || r.meta?.aeName || "",
    at: r.createdAt ? new Date(r.createdAt).toISOString() : null,
    pending: !(r.resolvedBy || []).length,
  };
}

export async function numberRequests(companyId: string, limit = 20): Promise<NumberRequestRow[]> {
  await connectDB();
  const rows = await Notification.find({ kind: NUMBER_REQUEST_KIND, "meta.companyId": companyId })
    .sort({ createdAt: -1 }).limit(limit).lean<NotificationRow[]>();
  return rows.map(toRequestRow);
}

export async function requestNumber(input: {
  companyId: string; companyName: string; email: string; name: string; country: string; note: string;
}): Promise<Ok<{ request: NumberRequestRow; already: boolean }> | Fail> {
  const country = String(input.country || "").trim().slice(0, 60);
  const note = String(input.note || "").trim().slice(0, 500);
  if (!country) return { ok: false, error: "Pick the country the number should be in", status: 400 };
  await connectDB();
  const open = await Notification.findOne({ kind: NUMBER_REQUEST_KIND, "meta.companyId": input.companyId, "meta.byEmail": input.email, resolvedBy: { $size: 0 } })
    .sort({ createdAt: -1 }).lean<NotificationRow | null>();
  if (open) return { ok: true, request: toRequestRow(open), already: true };
  const doc = await Notification.create({
    forRole: "superadmin",
    message: `${input.name} (${input.email}) at ${input.companyName || "an enterprise company"} asked for a ${country} calling number${note ? `: ${note}` : ""}`,
    important: true,
    kind: NUMBER_REQUEST_KIND,
    actionLabel: "Open Companies",
    actionUrl: `/companies?company=${encodeURIComponent(input.companyId)}`,
    meta: { companyId: input.companyId, byEmail: input.email, byName: input.name, aeEmail: input.email, aeName: input.name, country, note },
    createdAt: new Date(),
  });
  return { ok: true, request: toRequestRow(doc.toObject() as NotificationRow), already: false };
}

export async function adminDialerView(companyId: string): Promise<Ok<{
  configured: boolean; limit: number; used: number; numbers: Array<{ numberId: string; number: string; name: string; companyId: string; holders: string[] }>; requests: NumberRequestRow[]; error?: string;
}>> {
  await connectDB();
  const [{ limit, used }, allocated, requests] = await Promise.all([
    seatLimitOf(companyId),
    CompanyDialerNumber.find({}).select("numberId companyId number countryCode name").lean<Array<{ numberId: string; companyId: string; number?: string; countryCode?: string; name?: string }>>(),
    numberRequests(companyId),
  ]);
  const companyOf = new Map(allocated.map((a) => [a.numberId, a.companyId]));
  if (!dialerConfigured()) {
    return { ok: true, configured: false, limit, used, requests, numbers: allocated.filter((a) => a.companyId === companyId).map((a) => ({ numberId: a.numberId, number: fmtNumber(a.countryCode || "", a.number || ""), name: a.name || "", companyId, holders: [] })) };
  }
  const [live, users] = await Promise.all([listNumbers(), listUsers()]);
  const emailById = new Map((users.ok ? users.data : []).map((u) => [String(u.user_id || ""), lc(u.email)]));
  return {
    ok: true,
    configured: true,
    limit,
    used,
    requests,
    error: live.ok ? undefined : live.error,
    numbers: (live.ok ? live.data : []).map((n) => ({
      numberId: n.virtual_number_id,
      number: fmtNumber(n.country_code, n.number),
      name: n.name || "",
      companyId: companyOf.get(n.virtual_number_id) || "",
      holders: Array.from(new Set([n.inbound_user_id, ...(n.outbound_user_ids || [])].map((id) => emailById.get(String(id || "")) || "").filter(Boolean))),
    })),
  };
}

export async function setSeatLimit(companyId: string, limit: number): Promise<Ok<{ limit: number }> | Fail> {
  const value = Math.max(0, Math.min(500, Math.floor(Number(limit) || 0)));
  await connectDB();
  const used = await CompanyDialerSeat.countDocuments({ companyId });
  const r = await EnterpriseCompany.updateOne({ companyId }, { $set: { dialerSeatLimit: value, dialerSeatsUsed: used } });
  if (r.matchedCount === 0) return { ok: false, error: "Company not found", status: 404 };
  return { ok: true, limit: value };
}

export async function allocateNumber(input: { numberId: string; companyId: string; actor: string }): Promise<Ok<{ removedFrom: number }> | Fail> {
  await connectDB();
  const numberId = String(input.numberId || "").trim();
  if (!numberId) return { ok: false, error: "Pick a number", status: 400 };
  const prev = await CompanyDialerNumber.findOne({ numberId }).lean<{ companyId: string } | null>();
  let removedFrom = 0;
  if (prev && prev.companyId !== input.companyId && dialerConfigured()) {
    const [live, users, members] = await Promise.all([listNumbers(), listUsers(), companyMembers(prev.companyId)]);
    if (!live.ok || !users.ok) return { ok: false, error: (!live.ok ? live.error : !users.ok ? users.error : "") || "Could not reach the dialer", status: 502 };
    const theirs = new Set(members.map((m) => m.email));
    const n = live.data.find((x) => x.virtual_number_id === numberId);
    const holders = users.data.filter((u) => theirs.has(lc(u.email)) && n && (String(n.inbound_user_id || "") === String(u.user_id) || (n.outbound_user_ids || []).map(String).includes(String(u.user_id))));
    for (const u of holders) {
      const inbound = String(n?.inbound_user_id || "") === String(u.user_id);
      const r = await assignNumbers({ userId: String(u.user_id), operation: "remove", outbound: [numberId], ...(inbound ? { inbound: [numberId] } : {}) });
      if (!r.ok) return { ok: false, error: `Couldn't take the number back from ${u.email}: ${r.error}`, status: r.status };
      removedFrom++;
    }
  }
  if (!input.companyId) {
    await CompanyDialerNumber.deleteOne({ numberId });
    return { ok: true, removedFrom };
  }
  const live = dialerConfigured() ? await listNumbers() : null;
  const n = live?.ok ? live.data.find((x) => x.virtual_number_id === numberId) : undefined;
  if (live?.ok && !n) return { ok: false, error: "That number isn't on the calling account.", status: 404 };
  await CompanyDialerNumber.updateOne(
    { numberId },
    { $set: { companyId: input.companyId, number: n?.number || "", countryCode: n?.country_code || "", name: n?.name || "", allocatedBy: lc(input.actor) } },
    { upsert: true },
  );
  return { ok: true, removedFrom };
}

export async function resolveNumberRequest(id: string, actor: string, companyId: string): Promise<Ok<object> | Fail> {
  await connectDB();
  const r = await Notification.updateOne({ _id: id, kind: NUMBER_REQUEST_KIND, "meta.companyId": companyId }, { $addToSet: { resolvedBy: lc(actor) } }).catch(() => null);
  if (!r?.matchedCount) return { ok: false, error: "Request not found", status: 404 };
  return { ok: true };
}
