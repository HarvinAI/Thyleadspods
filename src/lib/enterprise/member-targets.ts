import { connectDB } from "@/lib/mongodb";
import MemberTarget from "@/lib/models/member-target";
import UserModel from "@/lib/models/user";
import { ensureSdrProject } from "@/lib/enterprise/enterprise";
import { getWeeklyTargetFromMonthly } from "@/lib/week-range";

export type MonthTarget = { meetings: number; revenue: number };

export function monthKeyOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function isMonthKey(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  return monthKeyOf(new Date(y, m - 1 + n, 1));
}

export function monthStart(key: string): Date {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1);
}

export async function loadCompanyTargets(companyId: string, months?: string[]): Promise<Map<string, Map<string, MonthTarget>>> {
  await connectDB();
  const q: Record<string, unknown> = { companyId };
  if (months?.length) q.month = { $in: months };
  const rows = await MemberTarget.find(q).select("email month meetings revenue")
    .lean<Array<{ email: string; month: string; meetings?: number; revenue?: number }>>();
  const out = new Map<string, Map<string, MonthTarget>>();
  for (const r of rows) {
    const e = String(r.email || "").toLowerCase();
    if (!out.has(e)) out.set(e, new Map());
    out.get(e)!.set(r.month, { meetings: Number(r.meetings) || 0, revenue: Number(r.revenue) || 0 });
  }
  return out;
}

export function meetingsLookup(targets: Map<string, Map<string, MonthTarget>>, email: string, fallback: number): (month: string) => number {
  const mine = targets.get(String(email || "").toLowerCase());
  return (month: string) => {
    const t = mine?.get(month);
    return t ? t.meetings : fallback;
  };
}

export async function syncCurrentMonth(companyId: string, email: string, meetings: number): Promise<void> {
  await connectDB();
  const e = email.toLowerCase();
  const weekly = getWeeklyTargetFromMonthly(meetings);
  await UserModel.updateOne({ email: e, companyId }, { $set: { monthlyTarget: meetings, weeklyTarget: weekly } });
  const u = await UserModel.findOne({ email: e, companyId }).select("name region entRole")
    .lean<{ name?: string; region?: string; entRole?: string } | null>();
  if (u && u.entRole === "sdr") {
    await ensureSdrProject({ companyId, email: e, name: u.name || e.split("@")[0], region: u.region, monthlyTarget: meetings, weeklyTarget: weekly }).catch(() => undefined);
  }
}

export async function setMonthTarget(input: { companyId: string; email: string; month: string; role: string; meetings: number; revenue: number; by: string }): Promise<void> {
  await connectDB();
  await MemberTarget.updateOne(
    { companyId: input.companyId, email: input.email.toLowerCase(), month: input.month },
    { $set: { role: input.role, meetings: input.meetings, revenue: input.revenue, updatedBy: input.by } },
    { upsert: true },
  );
  if (input.month === monthKeyOf()) await syncCurrentMonth(input.companyId, input.email, input.meetings);
}
