const CHANNEL = () => (process.env.SLACK_SIGNUP_CHANNEL || "harvin-sales-lead-generation").replace(/^#/, "");

export const slackConfigured = () => !!(process.env.SLACK_SIGNUP_WEBHOOK_URL || process.env.SLACK_BOT_TOKEN);

type Block = Record<string, unknown>;

async function send(fallback: string, blocks: Block[]): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const hook = (process.env.SLACK_SIGNUP_WEBHOOK_URL || "").trim();
    if (hook) {
      const r = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: fallback, blocks }), signal: ctl.signal });
      if (!r.ok) console.error("[slack] webhook post failed:", r.status, await r.text().catch(() => ""));
      return r.ok;
    }
    const token = (process.env.SLACK_BOT_TOKEN || "").trim();
    if (!token) return false;
    const r = await fetch("https://slack.com/api/chat.postMessage", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${token}` }, body: JSON.stringify({ channel: CHANNEL(), text: fallback, blocks, unfurl_links: false }), signal: ctl.signal });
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

export async function postToSlack(text: string, fields: Array<[string, string]>): Promise<boolean> {
  const rows = fields.filter(([, v]) => String(v || "").trim());
  const blocks: Block[] = [
    { type: "section", text: { type: "mrkdwn", text } },
    ...(rows.length ? [{ type: "section", fields: rows.slice(0, 10).map(([k, v]) => ({ type: "mrkdwn", text: `*${k}*\n${v}` })) }] : []),
  ];
  const fallback = `${text}\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await send(fallback, blocks)) return true;
  }
  return false;
}

const esc = (v: string) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").trim();

export type SignupAlert = { name: string; email: string; companyName: string; website: string; market: string; country: string; gstin: string; role: string; joinedExisting: boolean; workspace: string };

export function signupBlocks(s: SignupAlert, now = new Date()): { fallback: string; blocks: Block[] } {
  const company = esc(s.companyName || s.workspace);
  const domain = esc(s.website);
  const market = s.market === "international" ? `International · billed in USD${s.country ? ` · ${esc(s.country)}` : ""}` : "India · billed in INR";
  const when = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";
  const raw = (v: string) => String(v || "").trim();
  const title = s.joinedExisting ? `New teammate joined ${raw(s.workspace || s.companyName)}` : `New signup: ${raw(s.companyName || s.workspace)}`;
  const fields = [
    ["Name", esc(s.name)],
    ["Work email", `<mailto:${esc(s.email)}|${esc(s.email)}>`],
    ["Company", company],
    ["Website", domain ? `<https://${domain}|${domain}>` : ""],
    ["Role", esc(s.role)],
    ["Market", market],
    ...(s.gstin ? [["GSTIN", esc(s.gstin)]] : []),
  ].filter(([, v]) => v) as Array<[string, string]>;
  const blocks: Block[] = [
    { type: "header", text: { type: "plain_text", text: title.slice(0, 150), emoji: false } },
    { type: "section", fields: fields.slice(0, 10).map(([k, v]) => ({ type: "mrkdwn", text: `*${k}*\n${v}` })) },
    { type: "context", elements: [{ type: "mrkdwn", text: `${s.joinedExisting ? "Joined an existing workspace" : "New workspace · Free plan"} · Email verification pending · ${when}` }] },
    { type: "divider" },
  ];
  const fallback = `${title} — ${s.name} <${s.email}>${domain ? ` · ${domain}` : ""}`;
  return { fallback, blocks };
}

export async function notifySignup(s: SignupAlert): Promise<boolean> {
  if (!slackConfigured()) {
    console.warn("[slack] signup alert skipped: SLACK_SIGNUP_WEBHOOK_URL / SLACK_BOT_TOKEN not set");
    return false;
  }
  const { fallback, blocks } = signupBlocks(s);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await send(fallback, blocks)) return true;
  }
  return false;
}
