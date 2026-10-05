import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import Pod from "@/lib/models/pod";
import ClientDetail from "@/lib/models/client-detail";
import MasterMeeting from "@/lib/models/master-meeting";
import UserModel from "@/lib/models/user";
import Template from "@/lib/models/template";
import TemplateFolder from "@/lib/models/template-folder";
import Watchlist from "@/lib/models/watchlist";
import ClientCampaign from "@/lib/models/client-campaign";
import ScheduledSend from "@/lib/models/scheduled-send";
import Signature from "@/lib/models/signature";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import DialerCallOwner from "@/lib/models/dialer-call-owner";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import DialerViewGrant from "@/lib/models/dialer-view-grant";

export type Person = { email: string; name: string };

export type Footprint = {
  projects: number;
  pods: number;
  meetings: number;
  masterMeetings: number;
  reports: number;
  templates: number;
  watchlists: number;
  campaigns: number;
  scheduledSends: number;
  signatures: number;
  mailboxes: number;
  dialerCalls: number;
  dialerGrants: number;
  total: number;
};

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function nameRx(name: string): RegExp | null {
  const n = String(name || "").trim();
  return n ? new RegExp(`^\\s*${esc(n)}\\s*$`, "i") : null;
}

function same(a: string, b: string): boolean {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function norm(p: Person): Person {
  return { email: String(p.email || "").trim().toLowerCase(), name: String(p.name || "").trim() };
}

export async function memberFootprint(input: Person): Promise<Footprint> {
  const p = norm(input);
  await connectDB();
  const rx = nameRx(p.name);
  const nameOr = (field: string) => (rx ? [{ [field]: rx }] : []);
  const emailOr = (field: string) => (p.email ? [{ [field]: p.email }] : []);
  const count = async (model: { countDocuments: (q: Record<string, unknown>) => Promise<number> }, or: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
    or.length ? model.countDocuments({ $or: or, ...extra }).catch(() => 0) : 0;

  const [projects, pods, meetings, masterMeetings, reports, templates, folders, watchlists, campaigns, scheduledSends, signatures, mailboxes, dialerCalls, seatGrants, viewGrants] = await Promise.all([
    count(Project, [...nameOr("assignedMembers"), ...emailOr("sdrEmail")]),
    count(Pod, nameOr("members")),
    count(ClientDetail, [...nameOr("salesRep"), ...nameOr("accountManager"), ...emailOr("assignedAe")]),
    count(MasterMeeting, nameOr("salesRep")),
    count(UserModel, emailOr("reportsTo")),
    count(Template, emailOr("createdBy")),
    count(TemplateFolder, emailOr("createdBy")),
    count(Watchlist, emailOr("createdBy")),
    count(ClientCampaign, [...emailOr("owner"), ...emailOr("createdBy")]),
    count(ScheduledSend, emailOr("createdBy"), { status: "pending" }),
    count(Signature, emailOr("createdBy")),
    count(EnterpriseMailbox, emailOr("ownerEmail")),
    count(DialerCallOwner, emailOr("memberEmail")),
    count(DialerSeatGrant, [...emailOr("memberEmail"), ...emailOr("seatEmail")]),
    count(DialerViewGrant, emailOr("viewerEmail")),
  ]);
  const f = {
    projects, pods, meetings, masterMeetings, reports,
    templates: templates + folders, watchlists, campaigns, scheduledSends, signatures, mailboxes,
    dialerCalls, dialerGrants: seatGrants + viewGrants,
  };
  return { ...f, total: Object.values(f).reduce((a, b) => a + b, 0) };
}

async function rewriteNameArray(
  model: { find: (q: Record<string, unknown>) => { select: (s: string) => { lean: <T>() => Promise<T> } }; bulkWrite: (ops: unknown[]) => Promise<unknown> },
  field: string,
  from: string,
  to: string | null,
): Promise<number> {
  const rx = nameRx(from);
  if (!rx) return 0;
  const docs = await model.find({ [field]: rx }).select(`_id ${field}`).lean<Array<Record<string, unknown>>>();
  const ops = docs.map((d) => {
    const list = Array.isArray(d[field]) ? (d[field] as unknown[]).map((v) => String(v || "")) : [];
    const next: string[] = [];
    for (const v of list) {
      const value = same(v, from) ? to : v;
      if (value && !next.some((x) => same(x, value))) next.push(value);
    }
    return { updateOne: { filter: { _id: d._id }, update: { $set: { [field]: next } } } };
  });
  if (ops.length) await model.bulkWrite(ops);
  return ops.length;
}

export async function handOverMember(fromInput: Person, toInput: Person | null, opts: { reassignMeetings: boolean }): Promise<Record<string, number>> {
  const from = norm(fromInput);
  const to = toInput ? norm(toInput) : null;
  await connectDB();
  const out: Record<string, number> = {};
  const rx = nameRx(from.name);

  out.projects = await rewriteNameArray(Project as never, "assignedMembers", from.name, to?.name || null);
  out.pods = await rewriteNameArray(Pod as never, "members", from.name, to?.name || null);

  if (to && from.email) {
    out.sdrProjects = (await Project.updateMany({ sdrEmail: from.email }, { $set: { sdrEmail: to.email } })).modifiedCount;
    out.reports = (await UserModel.updateMany({ reportsTo: from.email }, { $set: { reportsTo: to.email } })).modifiedCount;
    out.assignedAe = (await ClientDetail.updateMany({ assignedAe: from.email }, { $set: { assignedAe: to.email } })).modifiedCount;
    out.templates = (await Template.updateMany({ createdBy: from.email }, { $set: { createdBy: to.email } })).modifiedCount
      + (await TemplateFolder.updateMany({ createdBy: from.email }, { $set: { createdBy: to.email } })).modifiedCount;
    out.watchlists = (await Watchlist.updateMany({ createdBy: from.email }, { $set: { createdBy: to.email } })).modifiedCount;
    out.campaigns = (await ClientCampaign.updateMany({ owner: from.email }, { $set: { owner: to.email } })).modifiedCount
      + (await ClientCampaign.updateMany({ createdBy: from.email }, { $set: { createdBy: to.email } })).modifiedCount;
    out.scheduledSends = (await ScheduledSend.updateMany({ createdBy: from.email, status: "pending" }, { $set: { createdBy: to.email } })).modifiedCount;
    out.signatures = (await Signature.updateMany({ createdBy: from.email }, { $set: { createdBy: to.email } })).modifiedCount;
    out.mailboxes = (await EnterpriseMailbox.updateMany({ ownerEmail: from.email }, { $set: { ownerEmail: to.email } })).modifiedCount;
    out.dialerCalls = (await DialerCallOwner.updateMany({ memberEmail: from.email }, { $set: { memberEmail: to.email } })).modifiedCount;
  }

  if (from.email) {
    out.dialerGrants = (await DialerSeatGrant.deleteMany({ $or: [{ memberEmail: from.email }, { seatEmail: from.email }] })).deletedCount
      + (await DialerViewGrant.deleteMany({ viewerEmail: from.email })).deletedCount;
  }

  if (to && rx && opts.reassignMeetings) {
    out.meetings = (await ClientDetail.updateMany({ salesRep: rx }, { $set: { salesRep: to.name } })).modifiedCount
      + (await ClientDetail.updateMany({ accountManager: rx }, { $set: { accountManager: to.name } })).modifiedCount;
    out.masterMeetings = (await MasterMeeting.updateMany({ salesRep: rx }, { $set: { salesRep: to.name } })).modifiedCount;
  }
  return out;
}
