import { metaCol, subscriptionsCol } from "@/lib/subtrack/db";
import { daysUntil, formatDate, nextRenewal, ymd } from "@/lib/subtrack/dates";

const webhook = () => (process.env.SUBTRACK_SLACK_WEBHOOK_URL || "").trim();
const windowDays = () => Number(process.env.SUBTRACK_REMINDER_DAYS_BEFORE) || 2;
const money = (a: number, c: string) => (a ? `${c === "INR" ? "₹" : "$"}${a.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—");

export const remindersConfigured = () => !!webhook();

type Renewal = { name: string; account: string | null; amount: number; currency: string; renewalDate: string; daysUntil: number };

async function postSlack(renewals: Renewal[]): Promise<boolean> {
  if (!webhook() || renewals.length === 0) return false;
  const lines = renewals.sort((a, b) => a.daysUntil - b.daysUntil).map((r) => {
    const when = r.daysUntil === 0 ? "*today*" : r.daysUntil === 1 ? "*tomorrow*" : `in *${r.daysUntil} days*`;
    return `• *${r.name}*${r.account ? ` · ${r.account}` : ""} — ${money(r.amount, r.currency)} renews ${when} (${r.renewalDate})`;
  }).join("\n");
  const mentions = (process.env.SUBTRACK_SLACK_MENTION_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => `<@${x}>`).join(" ");
  const text = `${mentions ? `${mentions}\n` : ""}:bell: *Subscription renewals coming up*\n${lines}\n\n_Mark them as paid in the Subscription Dashboard once handled — you'll be reminded again next cycle._`;
  const res = await fetch(webhook(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
  if (!res?.ok) { console.error("[subtrack] Slack post failed", res?.status); return false; }
  return true;
}

export async function runReminders(test: boolean) {
  const now = new Date();
  const col = await subscriptionsCol();
  const due = [];
  for (const sub of await col.find({}).toArray()) {
    const renewal = nextRenewal(sub.billingDay, now);
    const days = daysUntil(renewal, now);
    const key = ymd(renewal);
    const paid = !!sub.paidUntil && sub.paidUntil >= key;
    if (days >= 0 && days <= windowDays() && !paid && (test || sub.lastNotified !== key)) due.push({ sub, renewal, key, days });
  }
  if (!due.length) return { notified: 0, posted: false, message: `Nothing unpaid renews in the next ${windowDays()} days.` };
  if (!webhook()) return { notified: 0, posted: false, message: "Slack reminders aren't set up on this server yet." };
  const posted = await postSlack(due.map((d) => ({ name: d.sub.name, account: d.sub.account, amount: d.sub.amount, currency: d.sub.currency, renewalDate: formatDate(d.renewal), daysUntil: d.days })));
  if (posted && !test) await Promise.all(due.map((d) => col.updateOne({ _id: d.sub._id }, { $set: { lastNotified: d.key } })));
  return { notified: posted ? due.length : 0, posted, message: posted ? `Sent ${due.length} renewal${due.length === 1 ? "" : "s"} to Slack.` : "Slack didn't accept the message." };
}

let started = false;
export function startSubtrackReminders() {
  if (started || !webhook()) return;
  started = true;
  const tick = async () => {
    try {
      const now = new Date();
      if (now.getUTCHours() < 4) return;
      const day = ymd(now);
      const meta = await metaCol();
      const claim = await meta.findOneAndUpdate(
        { _id: "reminders", day: { $ne: day }, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
        { $set: { leaseUntil: new Date(now.getTime() + 10 * 60_000) } },
        { upsert: true, returnDocument: "after" },
      ).catch(() => null);
      if (!claim) return;
      await runReminders(false);
      await meta.updateOne({ _id: "reminders" }, { $set: { day, leaseUntil: null } });
    } catch (e) {
      console.error("[subtrack] reminders", e instanceof Error ? e.message : e);
    }
  };
  setTimeout(() => { void tick(); }, 30_000).unref?.();
  setInterval(() => { void tick(); }, 15 * 60_000).unref?.();
}
