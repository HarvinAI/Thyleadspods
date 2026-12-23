import Notification from "@/lib/models/notification";
import { RevealRecord } from "@/lib/models/reveal-credits";

export const TASK_DONE = "task-done";
export const TASK_WAITING = "task-waiting";

export async function taskNote(n: { email?: string; title: string; detail?: string; url?: string; label?: string; problem?: boolean }): Promise<void> {
  const email = String(n.email || "").trim().toLowerCase();
  if (!email) return;
  await Notification.create({
    forRole: "pod", forUserEmail: email, kind: TASK_DONE, message: n.title, actionUrl: n.url || "", actionLabel: n.url ? n.label || "Open" : "",
    meta: { detail: n.detail || "", problem: !!n.problem },
  }).catch(() => null);
}

type ListRun = {
  id: string; name: string; actor: string; journey: string; leadMode?: string; status: string; message?: string; stoppedByUser?: boolean; leadRetries?: number; leadRetryAt?: Date | null;
  counts: Record<string, number | undefined>; stages: Array<{ key: string }>;
};

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function listNote(run: ListRun): { title: string; detail: string; problem: boolean } | null {
  if (run.leadRetryAt && (run.leadRetries || 0) > 0) return null;
  const companies = run.counts.resultAccounts || 0;
  const name = run.name || "Untitled list";
  if (run.status === "draft" || run.status === "error") {
    if (run.stoppedByUser) return null;
    return { title: `${name} stopped before it finished`, detail: "Everything found so far is saved. Open the list to resume it.", problem: true };
  }
  const problem = run.status === "partial" || !!run.leadRetryAt || !!(run.counts.creditsShort || run.counts.premiumShort || run.counts.leadsShort);
  const detail = run.message || "";
  const people = run.counts.leadsFound || 0;
  if (/^People at /.test(name)) {
    return { title: people ? `Found ${count(people, "person", "people")} at ${count(companies, "company", "companies")}` : `No people found at ${count(companies, "company", "companies")}`, detail: detail || name.replace(/^People at /, ""), problem };
  }
  if (/^Enrich /.test(name) && run.leadMode === "none") {
    const what = name.replace(/^Enrich /, "");
    return { title: `Finished adding ${what}`, detail: detail || `${count(run.counts.researched || 0, "value", "values")} found for ${count(companies, "company", "companies")}`, problem };
  }
  const total = run.counts.resultLeads || 0;
  return { title: `${name} is ready`, detail: detail || [count(companies, "company", "companies"), total ? count(total, "person", "people") : ""].filter(Boolean).join(" and "), problem };
}

export type LateReveal = { actor: string; companyId: string; kind: "email" | "phone"; name: string; found: boolean };

export async function lateRevealNotes(list: LateReveal[]): Promise<void> {
  const by = new Map<string, LateReveal[]>();
  for (const r of list) if (r.actor) by.set(`${r.companyId}|${r.actor}`, [...(by.get(`${r.companyId}|${r.actor}`) || []), r]);
  for (const rows of by.values()) {
    const { actor, companyId } = rows[0];
    const key = { kind: TASK_WAITING, forUserEmail: actor, "meta.companyId": companyId };
    const got = (k: "email" | "phone") => rows.filter((r) => r.kind === k && r.found).length;
    await Notification.updateOne(key, {
      $inc: { "meta.total": rows.length, "meta.emails": got("email"), "meta.phones": got("phone") },
      $set: { "meta.lastName": rows[0].name, "meta.lastKind": rows[0].kind },
      $setOnInsert: { forRole: "pod", message: "Finding contact details" },
    }, { upsert: true });
    if (await RevealRecord.countDocuments({ companyId, actor, status: "pending" })) continue;
    const done = await Notification.findOneAndDelete(key).lean<{ meta?: { total?: number; emails?: number; phones?: number; lastName?: string; lastKind?: string } } | null>();
    if (!done?.meta?.total) continue;
    const { total, emails = 0, phones = 0, lastName = "", lastKind = "email" } = done.meta;
    const what = lastKind === "phone" ? "phone number" : "email";
    const found = [emails ? count(emails, "email", "emails") : "", phones ? count(phones, "phone number", "phone numbers") : ""].filter(Boolean).join(" and ");
    await taskNote({
      email: actor,
      title: total === 1 && lastName ? `${emails + phones ? "Found the" : "Couldn't find an"} ${emails + phones ? what : lastKind === "phone" ? "available phone number" : what} for ${lastName}` : found ? `Found ${found}` : "Finished searching for contact details",
      detail: total === 1 ? "" : `${(total - emails - phones).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} weren't available. You're only charged for what was found.`,
      url: "/data-building/lists?view=people", label: "View people",
    });
  }
}
