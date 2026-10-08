import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { accessTokenFor, forgetCachedToken } from "@/lib/mail-relay/tokens";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export type AeMailbox = { id: string; email: string; name: string; provider: "google" | "microsoft"; sealed: string };

export type MailListItem = {
  id: string; threadId: string; fromName: string; fromEmail: string; subject: string; snippet: string;
  at: number; unread: boolean; count: number; hasAttachment: boolean;
};

export type MailMessage = {
  id: string; fromName: string; fromEmail: string; to: string; cc: string; subject: string; at: number;
  html: string; text: string; messageId: string; references: string;
};

export async function aeMailbox(companyId: string, ownerEmail: string): Promise<AeMailbox | null> {
  await connectDB();
  const m = await EnterpriseMailbox.findOne({
    companyId, ownerEmail: ownerEmail.toLowerCase(), authType: { $in: ["google", "microsoft"] }, oauthRefreshToken: { $ne: "" },
  }).sort({ oauthConnectedAt: -1 }).lean<{ _id: unknown; fromEmail?: string; fromName?: string; authType?: string; oauthRefreshToken?: string } | null>();
  if (!m || !m.oauthRefreshToken) return null;
  return { id: String(m._id), email: m.fromEmail || "", name: m.fromName || "", provider: m.authType === "microsoft" ? "microsoft" : "google", sealed: m.oauthRefreshToken };
}

async function token(m: AeMailbox): Promise<string> {
  return accessTokenFor({ cacheKey: `${m.provider}:${m.id}`, provider: m.provider, sealedRefreshToken: m.sealed });
}

async function gmail<T>(m: AeMailbox, path: string, init: RequestInit = {}): Promise<T> {
  const t = await token(m);
  const res = await fetch(`${GMAIL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json", ...(init.headers || {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) forgetCachedToken(`${m.provider}:${m.id}`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (j as { error?: { message?: string } }).error?.message || `Gmail returned ${res.status}`;
    throw new Error(msg);
  }
  return j as T;
}

type Header = { name: string; value: string };
type Part = { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string }; parts?: Part[]; headers?: Header[] };
type GMsg = { id: string; threadId: string; snippet?: string; labelIds?: string[]; internalDate?: string; payload?: Part };

function header(p: Part | undefined, name: string): string {
  return (p?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
}

function parseFrom(v: string): { name: string; email: string } {
  const m = v.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim() || m[2], email: m[2].trim().toLowerCase() };
  return { name: v.trim(), email: v.trim().toLowerCase() };
}

function b64(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function walk(p: Part | undefined, out: { html: string; text: string; attach: boolean }) {
  if (!p) return;
  if (p.filename && p.body?.attachmentId) out.attach = true;
  if (p.mimeType === "text/html" && p.body?.data && !out.html) out.html = b64(p.body.data);
  else if (p.mimeType === "text/plain" && p.body?.data && !out.text) out.text = b64(p.body.data);
  for (const c of p.parts || []) walk(c, out);
}

export async function listInbox(m: AeMailbox, opts: { q?: string; folder?: string; pageToken?: string }): Promise<{ items: MailListItem[]; nextPageToken: string }> {
  const label = opts.folder === "sent" ? "SENT" : opts.folder === "starred" ? "STARRED" : "INBOX";
  const q = new URLSearchParams({ maxResults: "25", labelIds: label });
  if (opts.q) q.set("q", opts.q);
  if (opts.pageToken) q.set("pageToken", opts.pageToken);
  const list = await gmail<{ threads?: Array<{ id: string }>; nextPageToken?: string }>(m, `/threads?${q}`);
  const threads = await Promise.all((list.threads || []).map((t) =>
    gmail<{ id: string; messages?: GMsg[] }>(m, `/threads/${t.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
  const items: MailListItem[] = [];
  for (const t of threads) {
    if (!t?.messages?.length) continue;
    const last = t.messages[t.messages.length - 1];
    const first = t.messages[0];
    const inbound = [...t.messages].reverse().find((x) => !(x.labelIds || []).includes("SENT")) || last;
    const from = parseFrom(header(label === "SENT" ? last.payload : inbound.payload, label === "SENT" ? "To" : "From") || header(inbound.payload, "From"));
    items.push({
      id: t.id, threadId: t.id, fromName: from.name, fromEmail: from.email,
      subject: header(first.payload, "Subject") || "(no subject)", snippet: last.snippet || "",
      at: Number(last.internalDate) || 0, unread: t.messages.some((x) => (x.labelIds || []).includes("UNREAD")),
      count: t.messages.length, hasAttachment: false,
    });
  }
  return { items, nextPageToken: list.nextPageToken || "" };
}

export async function readThread(m: AeMailbox, id: string): Promise<{ subject: string; messages: MailMessage[] }> {
  const t = await gmail<{ messages?: GMsg[] }>(m, `/threads/${encodeURIComponent(id)}?format=full`);
  const messages = (t.messages || []).map((x) => {
    const out = { html: "", text: "", attach: false };
    walk(x.payload, out);
    const from = parseFrom(header(x.payload, "From"));
    return {
      id: x.id, fromName: from.name, fromEmail: from.email, to: header(x.payload, "To"), cc: header(x.payload, "Cc"),
      subject: header(x.payload, "Subject"), at: Number(x.internalDate) || 0, html: out.html, text: out.text || x.snippet || "",
      messageId: header(x.payload, "Message-ID") || header(x.payload, "Message-Id"), references: header(x.payload, "References"),
    };
  });
  if ((t.messages || []).some((x) => (x.labelIds || []).includes("UNREAD"))) {
    await gmail(m, `/threads/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["UNREAD"] }) }).catch(() => undefined);
  }
  return { subject: messages[0]?.subject || "(no subject)", messages };
}

function encodeHeader(v: string): string {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

export async function sendMail(m: AeMailbox, input: { to: string; cc?: string; subject: string; html: string; threadId?: string; inReplyTo?: string; references?: string }): Promise<{ id: string; threadId: string }> {
  const lines = [
    `From: ${m.name ? `${encodeHeader(m.name)} <${m.email}>` : m.email}`,
    `To: ${input.to}`,
    ...(input.cc ? [`Cc: ${input.cc}`] : []),
    `Subject: ${encodeHeader(input.subject)}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${input.inReplyTo}`, `References: ${[input.references, input.inReplyTo].filter(Boolean).join(" ")}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(input.html, "utf8").toString("base64"),
  ];
  const raw = Buffer.from(lines.join("\r\n"), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return gmail<{ id: string; threadId: string }>(m, "/messages/send", { method: "POST", body: JSON.stringify({ raw, ...(input.threadId ? { threadId: input.threadId } : {}) }) });
}

export async function trashThread(m: AeMailbox, id: string): Promise<void> {
  await gmail(m, `/threads/${encodeURIComponent(id)}/trash`, { method: "POST" });
}

export async function archiveThread(m: AeMailbox, id: string): Promise<void> {
  await gmail(m, `/threads/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["INBOX"] }) });
}
