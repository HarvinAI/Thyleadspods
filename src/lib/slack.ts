const CHANNEL = () => (process.env.SLACK_SIGNUP_CHANNEL || "harvin-sales-lead-generation").replace(/^#/, "");

export const slackConfigured = () => !!(process.env.SLACK_SIGNUP_WEBHOOK_URL || process.env.SLACK_BOT_TOKEN);

export async function postToSlack(text: string, fields: Array<[string, string]>): Promise<boolean> {
  const rows = fields.filter(([, v]) => String(v || "").trim());
  const blocks = [
    { type: "section", text: { type: "mrkdwn", text } },
    ...(rows.length ? [{ type: "section", fields: rows.slice(0, 10).map(([k, v]) => ({ type: "mrkdwn", text: `*${k}*\n${v}` })) }] : []),
    ...(rows.length > 10 ? [{ type: "section", fields: rows.slice(10, 20).map(([k, v]) => ({ type: "mrkdwn", text: `*${k}*\n${v}` })) }] : []),
  ];
  const fallback = `${text}\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const hook = (process.env.SLACK_SIGNUP_WEBHOOK_URL || "").trim();
    if (hook) {
      const r = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: fallback, blocks }), signal: ctl.signal });
      return r.ok;
    }
    const token = (process.env.SLACK_BOT_TOKEN || "").trim();
    if (!token) return false;
    const r = await fetch("https://slack.com/api/chat.postMessage", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${token}` }, body: JSON.stringify({ channel: CHANNEL(), text: fallback, blocks }), signal: ctl.signal });
    const j = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
    if (!j.ok) console.error("[slack] post failed:", j.error || r.status);
    return !!j.ok;
  } catch (e) {
    console.error("[slack] post failed:", e instanceof Error ? e.message : e);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function notifySignup(s: { name: string; email: string; companyName: string; website: string; market: string; country: string; gstin: string; role: string; joinedExisting: boolean; workspace: string }) {
  if (!slackConfigured()) return;
  const head = s.joinedExisting
    ? `:busts_in_silhouette: *${s.name}* signed up to join *${s.workspace || s.companyName}* on Harvin`
    : `:tada: *New Harvin signup:* ${s.name} from *${s.companyName}*`;
  void postToSlack(head, [
    ["Name", s.name],
    ["Work email", s.email],
    ["Company", s.companyName],
    ["Website", s.website ? `<https://${s.website}|${s.website}>` : ""],
    ["Market", s.market === "international" ? "International" : "India"],
    ["Country", s.country],
    ["GST number", s.gstin],
    ["Role", s.role],
    ["Signed up", new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST"],
  ]);
}
