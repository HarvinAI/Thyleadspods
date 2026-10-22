import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ProjectAccount from "@/lib/models/project-account";
import { InboundEnquiry, InboundRule, InboundSettings } from "@/lib/models/inbound";
import { sdrProjectId } from "@/lib/enterprise/enterprise";
import { normalizeDomain } from "@/lib/accounts-domain";
import { describe, evalCondition, validateGroup, type Condition, type Lead } from "@/lib/enterprise/inbound/fields";

export type Sdr = { email: string; name: string; region: string; paused: boolean };

export type SettingsDto = { fallback: "manager_queue" | "sdr"; fallbackSdr: string; ownerFirst: boolean; pausedSdrs: string[]; slaMinutes: number; customers: string[]; dnc: string[] };

export type RuleLike = { id: string; name: string; order: number; status: string; conditions: Condition[]; sdrs: string[]; distribution: "round_robin" | "queue"; unavailable: "fallback" | "next_rule"; rrCounter?: number };

export type TraceStep = { label: string; detail: string; ok: boolean };

export type RouteResult = {
  assignedTo: string;
  assignedName: string;
  method: "owner" | "rule" | "fallback_sdr" | "queue";
  ruleId: string;
  ruleName: string;
  reason: string;
  queue: boolean;
  trace: TraceStep[];
};

export const DEFAULT_SETTINGS: SettingsDto = { fallback: "manager_queue", fallbackSdr: "", ownerFirst: true, pausedSdrs: [], slaMinutes: 30, customers: [], dnc: [] };

export async function loadSettings(companyId: string): Promise<SettingsDto> {
  await connectDB();
  const s = await InboundSettings.findOne({ companyId }).lean<Partial<SettingsDto> | null>();
  return { ...DEFAULT_SETTINGS, ...(s || {}), pausedSdrs: s?.pausedSdrs || [], customers: s?.customers || [], dnc: s?.dnc || [] };
}

export async function companySdrs(companyId: string, paused: string[] = []): Promise<Sdr[]> {
  await connectDB();
  const users = await UserModel.find({ companyId, entRole: "sdr", status: { $ne: "rejected" } }).select("email name region")
    .lean<Array<{ email: string; name?: string; region?: string }>>();
  const p = new Set(paused.map((e) => e.toLowerCase()));
  return users.map((u) => ({ email: u.email.toLowerCase(), name: u.name || u.email, region: u.region || "", paused: p.has(u.email.toLowerCase()) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function validateRule(r: Partial<RuleLike>, sdrs: Sdr[]): string[] {
  const errs: string[] = [];
  if (!String(r.name || "").trim()) errs.push("Give the rule a name.");
  const conds = r.conditions || [];
  if (!conds.length) errs.push("Add at least one condition, for example Region equals North India.");
  else errs.push(...validateGroup({ id: "r", logic: "AND", items: conds }, "Conditions"));
  const known = new Set(sdrs.map((s) => s.email));
  const picked = (r.sdrs || []).filter((e) => known.has(e.toLowerCase()));
  if (!picked.length) errs.push("Pick at least one eligible SDR.");
  if ((r.sdrs || []).length !== picked.length) errs.push("Some selected SDRs are no longer on the team. Remove them and save again.");
  return Array.from(new Set(errs));
}

export async function domainOwner(companyId: string, domain: string): Promise<string> {
  const d = normalizeDomain(domain || "");
  if (!d || !d.includes(".")) return "";
  await connectDB();
  const hit = await ProjectAccount.findOne({ projectId: { $regex: `^${companyId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}__` }, $or: [{ acctKey: d }, { domain: d }], leadDerived: { $ne: true } })
    .sort({ updatedAt: -1 }).select("projectId").lean<{ projectId: string } | null>();
  return hit?.projectId || "";
}

export async function isDnc(companyId: string, lead: Lead, settings: SettingsDto): Promise<boolean> {
  const d = normalizeDomain(lead.domain || "");
  const email = String(lead.email || "").toLowerCase();
  const list = settings.dnc.map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.some((x) => x === email || (d && normalizeDomain(x) === d))) return true;
  if (!d || !d.includes(".")) return false;
  await connectDB();
  const hit = await ProjectAccount.exists({ projectId: { $regex: `^${companyId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}__` }, $and: [{ $or: [{ acctKey: d }, { domain: d }] }, { $or: [{ dnc: true }, { junk: true }] }] });
  return !!hit;
}

export function isCustomer(lead: Lead, settings: SettingsDto): boolean {
  const d = normalizeDomain(lead.domain || "");
  if (!d) return false;
  return settings.customers.some((x) => normalizeDomain(x) === d);
}

async function lastAssigned(companyId: string, emails: string[]): Promise<Map<string, number>> {
  const rows = await InboundEnquiry.aggregate<{ _id: string; at: Date }>([
    { $match: { companyId, test: false, assignedTo: { $in: emails } } },
    { $group: { _id: "$assignedTo", at: { $max: "$assignedAt" } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.at ? new Date(r.at).getTime() : 0]));
}

export async function routeLead(companyId: string, lead: Lead, opts: { live: boolean; include?: RuleLike | null }): Promise<RouteResult> {
  await connectDB();
  const settings = await loadSettings(companyId);
  const team = await companySdrs(companyId, settings.pausedSdrs);
  const byEmail = new Map(team.map((s) => [s.email, s]));
  const eligible = (e: string) => { const s = byEmail.get(e.toLowerCase()); return !!s && !s.paused; };
  const trace: TraceStep[] = [];
  const done = (r: Omit<RouteResult, "trace" | "assignedName">): RouteResult => ({ ...r, assignedName: r.assignedTo ? byEmail.get(r.assignedTo)?.name || r.assignedTo : "", trace });

  if (settings.ownerFirst && lead.domain) {
    const pid = await domainOwner(companyId, lead.domain);
    const owner = pid ? team.find((s) => sdrProjectId(companyId, s.email) === pid) : undefined;
    if (owner && eligible(owner.email)) {
      trace.push({ label: "Existing account owner", detail: `${lead.domain} is already worked by ${owner.name}`, ok: true });
      return done({ assignedTo: owner.email, method: "owner", ruleId: "", ruleName: "Existing account owner", reason: `${lead.domain} already belongs to ${owner.name}'s workspace`, queue: false });
    }
    trace.push({ label: "Existing account owner", detail: owner ? `${owner.name} owns ${lead.domain} but is unavailable` : `No SDR owns ${lead.domain} yet`, ok: false });
  }

  let rules = await InboundRule.find({ companyId, status: "enabled" }).sort({ order: 1, createdAt: 1 }).lean<RuleLike[]>();
  const inc = !opts.live && opts.include ? opts.include : null;
  if (inc) {
    const saved = inc.id ? await InboundRule.findOne({ companyId, id: inc.id }).select("order rrCounter").lean<{ order: number; rrCounter?: number } | null>() : null;
    const draft: RuleLike = { ...inc, id: inc.id || "draft", order: saved?.order ?? (rules.reduce((m, r) => Math.max(m, r.order), 0) + 1), rrCounter: saved?.rrCounter || 0, status: "enabled" };
    rules = [...rules.filter((r) => r.id !== draft.id), draft].sort((a, b) => a.order - b.order);
  }
  if (!rules.length) trace.push({ label: "Routing rules", detail: "No rules are enabled", ok: false });
  for (const rule of rules) {
    const results = (rule.conditions || []).map((c) => evalCondition(c, lead));
    const matched = results.length > 0 && results.every((r) => r.passed);
    if (!matched) {
      const why = results.find((r) => !r.passed);
      trace.push({ label: `Rule ${rule.order}: ${rule.name}${inc && rule.id === (inc.id || "draft") ? " (being tested)" : ""}`, detail: why ? `Not matched: ${why.label} (${why.detail})` : "Has no conditions", ok: false });
      continue;
    }
    const pool = (rule.sdrs || []).map((e) => e.toLowerCase()).filter(eligible);
    if (!pool.length) {
      trace.push({ label: `Rule ${rule.order}: ${rule.name}`, detail: `Matched ${(rule.conditions || []).map(describe).join(" and ")}, but none of its SDRs are available`, ok: false });
      if (rule.unavailable === "next_rule") continue;
      break;
    }
    let pick = "";
    if (rule.distribution === "queue") {
      const last = await lastAssigned(companyId, pool);
      pick = [...pool].sort((a, b) => (last.get(a) || 0) - (last.get(b) || 0) || a.localeCompare(b))[0];
      trace.push({ label: `Rule ${rule.order}: ${rule.name}`, detail: `Matched. Queue: ${byEmail.get(pick)?.name} waited longest since their last lead`, ok: true });
    } else {
      let n = Number(rule.rrCounter) || 0;
      if (opts.live) {
        const before = await InboundRule.findOneAndUpdate({ id: rule.id }, { $inc: { rrCounter: 1 } }, { new: false }).select("rrCounter").lean<{ rrCounter?: number } | null>();
        n = Number(before?.rrCounter) || 0;
      }
      pick = pool[n % pool.length];
      trace.push({ label: `Rule ${rule.order}: ${rule.name}`, detail: `Matched. Round robin turn ${(n % pool.length) + 1} of ${pool.length}: ${byEmail.get(pick)?.name}${opts.live ? "" : " (simulated, the counter was not moved)"}`, ok: true });
    }
    return done({ assignedTo: pick, method: "rule", ruleId: rule.id, ruleName: rule.name, reason: `Matched "${rule.name}" (${rule.distribution === "queue" ? "queue" : "round robin"})`, queue: false });
  }

  if (settings.fallback === "sdr" && settings.fallbackSdr && eligible(settings.fallbackSdr)) {
    const s = byEmail.get(settings.fallbackSdr.toLowerCase())!;
    trace.push({ label: "Fallback", detail: `No rule assigned the lead, so it goes to ${s.name}`, ok: true });
    return done({ assignedTo: s.email, method: "fallback_sdr", ruleId: "", ruleName: "Fallback SDR", reason: `No rule matched; fallback SDR ${s.name}`, queue: false });
  }
  trace.push({ label: "Fallback", detail: settings.fallback === "sdr" ? "The fallback SDR is unavailable, so the lead waits in the manager queue" : "No rule assigned the lead, so it waits in the manager queue", ok: true });
  return done({ assignedTo: "", method: "queue", ruleId: "", ruleName: "Manager queue", reason: "No rule matched; waiting in the manager queue", queue: true });
}
