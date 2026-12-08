import { normalizeComposedBodyHtml } from "@/lib/sanitize-email-html";
import { spintaxFromInstantly } from "@/lib/template-dialects";

export type Temperature = "hot" | "mild" | "cold" | "unknown";

const HOT_THRESHOLD = 5;
const MILD_THRESHOLD = 2;

export function classifyTemperature(sent: number, positive: number): Temperature {
  if (!sent || sent < 1) return "unknown";
  const rate = (positive / sent) * 100;
  if (rate >= HOT_THRESHOLD) return "hot";
  if (rate >= MILD_THRESHOLD) return "mild";
  return "cold";
}

export function parseEmailFile(content: string, ext: string): { subject: string; body: string } {
  if (ext === "eml") {
    const headerEnd = content.search(/\r?\n\r?\n/);
    if (headerEnd > 0) {
      const headers = content.slice(0, headerEnd);
      const body = content.slice(headerEnd).trim();
      const m = headers.match(/^\s*Subject:\s*(.+)$/im);
      const subject = m ? m[1].trim() : "";
      return { subject, body };
    }
    return { subject: "", body: content.trim() };
  }
  if (ext === "html" || ext === "htm") {
    const titleMatch = content.match(/<title[^>]*>([^<]*)<\/title>/i);
    const subject = titleMatch ? titleMatch[1].trim() : "";
    return { subject, body: content };
  }
  if (ext === "txt") {
    const lines = content.split(/\r?\n/);
    if (lines[0] && /^Subject:/i.test(lines[0])) {
      const subject = lines[0].replace(/^Subject:\s*/i, "").trim();
      const body = lines.slice(1).join("\n").trim();
      return { subject, body };
    }
    return { subject: "", body: content.trim() };
  }
  return { subject: "", body: content };
}

const SENT = String.fromCharCode(1);
const RESTORE_RE = new RegExp(SENT + "(\\d+)" + SENT, "g");

function resolveSpintaxWith(text: string, pick: (opts: string[]) => string): string {
  if (!text) return text;
  const vars: string[] = [];
  let s = spintaxFromInstantly(text)
    .replace(/\{\{[^{}]*\}\}/g, (m) => { vars.push(m); return SENT + (vars.length - 1) + SENT; });
  let prev = "";
  let guard = 0;
  while (prev !== s && guard < 100) {
    prev = s;
    s = s.replace(/\{([^{}]*)\}/g, (_full, inner: string) => (inner.includes("|") ? (pick(inner.split("|").map((o) => o.trim())) || "") : inner.trim()));
    guard++;
  }
  s = s.replace(/[{}]/g, "");
  s = s.replace(RESTORE_RE, (_, i: string) => vars[Number(i)] || "");
  return s;
}

export function expandSpintax(text: string): string {
  return resolveSpintaxWith(text, (opts) => opts[0] || "");
}

export function expandSpintaxVariants(text: string, max = 6): string[] {
  if (!text) return [""];
  if (!/\{[^{}]*\|[^{}]*\}/.test(text)) return [expandSpintax(text)];
  const set = new Set<string>();
  set.add(resolveSpintaxWith(text, (opts) => opts[0] || ""));
  let tries = 0;
  while (set.size < max && tries < max * 10) {
    tries++;
    set.add(resolveSpintaxWith(text, (opts) => opts[Math.floor(Math.random() * opts.length)] || ""));
  }
  return Array.from(set);
}

export function resolveTimeTokens(text: string, when: Date): string {
  if (!text) return text;
  const h = when.getHours();
  const tod = h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
  const dow = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][when.getDay()];
  return text
    .replace(/\{\{\s*sl_time_of_day\s*\}\}/gi, tod)
    .replace(/\{\{\s*sl_day_of_week\s*\}\}/gi, dow);
}

const SAMPLE_VALUES: Record<string, string> = {
  first_name: "Alex", last_name: "Morgan", name: "Alex Morgan",
  company_name: "Acme Corp", company: "Acme Corp", organization: "Acme Corp",
  email_address: "alex@acme.com", email: "alex@acme.com",
  title: "Head of Growth", job_title: "Head of Growth",
  product_name: "your product", recent_topic: "your recent launch",
  sl_time_of_day: "morning", sl_day_of_week: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date().getDay()], sender_name: "the team", website: "acme.com", location: "New York",
};

export function fillSampleVariables(text: string, overrides: Record<string, string> = {}): string {
  return expandSpintax(text).replace(/\{\{\s*([^{}|]+?)\s*\}\}/g, (full, raw: string) => {
    const key = raw.trim().toLowerCase().replace(/\s+/g, "_");
    return overrides[key] ?? SAMPLE_VALUES[key] ?? raw.trim().replace(/_/g, " ");
  });
}

function sampleFor(rawKey: string): string {
  const key = rawKey.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return SAMPLE_VALUES[key] ?? rawKey.trim().replace(/[_-]/g, " ");
}

const VAR_CHIP = (label: string) =>
  `<span style="display:inline-block;padding:0 6px;border-radius:5px;background:#FAEFF1;color:#8B2E3A;font-size:0.82em;font-weight:600;line-height:1.7;white-space:nowrap">${label}</span>`;

export function templateBodyToHtml(body: string, mode: "chips" | "sample" = "chips"): string {
  if (!body) return "";
  let html = expandSpintax(body);
  html = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "");
  const replace = (key: string) => (mode === "sample" ? sampleFor(key) : VAR_CHIP(key.trim()));
  html = html.replace(/\{\{\s*([^{}|]+?)\s*\}\}/g, (_, k: string) => replace(k));
  html = html.replace(/%([a-zA-Z][a-zA-Z0-9_-]*)%/g, (_, k: string) => replace(k));
  return normalizeComposedBodyHtml(html);
}

export function htmlToReadableText(html: string): string {
  if (!html) return "";
  if (!/<[a-z][\s\S]*>/i.test(html)) return html.trim();

  const cleaned = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "");

  const BLOCK = /^(?:div|p|h[1-6]|tr|li|ul|ol|table|tbody|thead|blockquote|section|article|header|footer|pre|hr)$/;
  const decode = (t: string) => t
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

  let out = "";
  let lineHasContent = false;
  let awaitingBulletText = false;
  const endLine = () => { out += "\n"; lineHasContent = false; };

  const token = /<\/?([a-z][a-z0-9]*)\b[^>]*>|<!--[\s\S]*?-->|[^<]+/gi;
  let m: RegExpExecArray | null;
  while ((m = token.exec(cleaned)) !== null) {
    const raw = m[0];
    if (raw.startsWith("<!--")) continue;
    if (raw[0] !== "<") {
      let text = decode(raw).replace(/\s+/g, " ");
      if (!lineHasContent) text = text.replace(/^ /, "");
      if (!text) continue;
      if (text === " ") { if (lineHasContent) out += " "; continue; }
      out += text;
      lineHasContent = true;
      awaitingBulletText = false;
      continue;
    }
    const tag = (m[1] || "").toLowerCase();
    const closing = raw.startsWith("</");
    if (tag === "br") { endLine(); awaitingBulletText = false; continue; }
    if (tag === "li" && !closing) {
      if (lineHasContent) endLine();
      out += "• ";
      lineHasContent = true;
      awaitingBulletText = true;
      continue;
    }
    if (BLOCK.test(tag)) {
      if (lineHasContent && !awaitingBulletText) endLine();
      awaitingBulletText = false;
    }
  }

  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function readableTextToHtml(text: string): string {
  if (!text) return "";
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((ln) => {
      const t = ln.replace(/\s+$/, "");
      if (t.trim() === "") return "<div><br></div>";
      const esc = t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<div>${esc}</div>`;
    })
    .join("");
}

export function normalizeForSending(raw: string, opts: { senderName?: string; asHtml?: boolean } = {}): string {
  if (!raw) return "";
  let s = htmlToReadableText(raw);
  s = expandSpintax(s);
  s = resolveTimeTokens(s, new Date());
  s = s.replace(/%sender[-_ ]?name%/gi, (opts.senderName || "").trim());
  s = s.replace(/%[a-zA-Z][a-zA-Z0-9_-]*%/g, "");
  if (opts.asHtml) return readableTextToHtml(s);
  return s.replace(/\s*\n\s*/g, " ").trim();
}

export function buildSendVariants(subject: string, body: string, opts: { senderName?: string } = {}, max = 6): Array<{ subject: string; body: string }> {
  void opts;
  const when = new Date();
  const finalize = (raw: string, asHtml: boolean): string => {
    const t = resolveTimeTokens(raw, when);
    return asHtml ? readableTextToHtml(t) : t.replace(/\s*\n\s*/g, " ").trim();
  };
  const subjVars = expandSpintaxVariants(htmlToReadableText(subject || ""), max);
  const bodyVars = expandSpintaxVariants(htmlToReadableText(body || ""), max);
  const n = Math.max(subjVars.length, bodyVars.length, 1);
  const out: Array<{ subject: string; body: string }> = [];
  for (let i = 0; i < n; i++) {
    out.push({ subject: finalize(subjVars[i % subjVars.length] || "", false), body: finalize(bodyVars[i % bodyVars.length] || "", true) });
  }
  return out;
}

export function htmlToPlainPreview(html: string, maxChars = 180): string {
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?[a-z][\s\S]*?>/gi, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  if (stripped.length <= maxChars) return stripped;
  return `${stripped.slice(0, maxChars)}…`;
}
