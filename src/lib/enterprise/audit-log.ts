import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DataBuildingActivity from "@/lib/models/data-building-activity";

const NAMES = new Map<string, string>();

async function nameOf(email: string): Promise<string> {
  const e = email.trim().toLowerCase();
  if (NAMES.has(e)) return NAMES.get(e)!;
  const u = await UserModel.findOne({ email: e }).select("name").lean<{ name?: string } | null>().catch(() => null);
  const n = u?.name || e.split("@")[0];
  NAMES.set(e, n);
  return n;
}

export async function logAudit(a: { companyId: string; actor: string; kind: "export" | "reveal"; title: string; detail?: string; count?: number; credits?: number; projectIds?: string[] }): Promise<void> {
  if (!a.companyId || !a.actor) return;
  try {
    await connectDB();
    await DataBuildingActivity.create({
      companyId: a.companyId, projectIds: a.projectIds || [], kind: a.kind, title: a.title, detail: a.detail || "",
      count: a.count || 0, credits: a.credits || 0, actor: a.actor.toLowerCase(), actorName: await nameOf(a.actor),
    });
  } catch {}
}
