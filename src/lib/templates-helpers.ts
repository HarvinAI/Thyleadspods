import { normalizeComposedBodyHtml } from "@/lib/sanitize-email-html";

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

// Smartlead bodies embed "spintax": { option A | option B | option C }. Shown raw
// it's unreadable, so we collapse each block to its first option. Double-brace
// {{variables}} are protected first so they're never mistaken for spintax, using a
// control-char sentinel so real digits in the surrounding text are never touched.
const SENT = String.fromCharCode(1);
const RESTORE_RE = new RegExp(SENT + "(\\d+)" + SENT, "g");

// Collapse spintax with a caller-supplied option picker. A group with "|" is
// resolved via pick(); a group WITHOUT a pipe (a stray/mismatched wrapper the
// user pasted) just has its braces dropped so no literal { } ever reaches the
// inbox. {{double-brace}} merge tags are protected first.
function resolveSpintaxWith(text: string, pick: (opts: string[]) => string): string {
  if (!text) return text;
  const vars: string[] = [];
  let s = text.replace(/\{\{[^{}]*\}\}/g, (m) => { vars.push(m); return SENT + (vars.length - 1) + SENT; });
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

// Expand spintax into up to `max` DISTINCT variations so the sending platform can
// rotate them across recipients — {Regards|Best|Warm Regards} yields a different
// sign-off per lead instead of everyone getting the first option.
export function expandSpintaxVariants(text: string, max = 6): string[] {
  if (!text) return [""];
  if (!/\{[^{}]*\|[^{}]*\}/.test(text)) return [expandSpintax(text)];
  const set = new Set<string>();
  set.add(resolveSpintaxWith(text, (opts) => opts[0] || ""));   // first — deterministic
  let tries = 0;
  while (set.size < max && tries < max * 10) {
    tries++;
    set.add(resolveSpintaxWith(text, (opts) => opts[Math.floor(Math.random() * opts.length)] || ""));
  }
  return Array.from(set);
}

// Smartlead-style time tokens {{sl_time_of_day}} / {{sl_day_of_week}} — resolve
// them to real values so they never arrive literally in the inbox.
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
  sl_time_of_day: "morning", sender_name: "the team", website: "acme.com", location: "New York",
};

// Replace {{variables}} with realistic sample values for a "preview" rendering.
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
  `<span style="display:inline-block;padding:0 6px;border-radius:5px;background:#f0e6ff;color:#6800ff;font-size:0.82em;font-weight:600;line-height:1.7;white-space:nowrap">${label}</span>`;

// Turn a raw template body (HTML + spintax + {{vars}}/%vars%) into safe, READABLE
// HTML. mode "chips" shows variables as pills; mode "sample" fills example values.
// The body's own HTML (<div>, <br>, <b>…) is preserved so it renders as an email,
// not as visible angle-bracket markup. Script/style/event handlers are stripped.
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
  // Render with the same spacing the editor shows and the send path produces.
  return normalizeComposedBodyHtml(html);
}

// HTML body (Smartlead's <div>…</div><br> format) -> plain, readable text with
// real line breaks. Variables ({{x}}, %x%) and spintax ({a|b}) are kept verbatim
// so the user edits normal text and we can round-trip it back to HTML on save.
/**
 * HTML -> the readable text the editor and the send path both work in.
 *
 * Line breaks follow the rule a browser actually applies, because anything less exact
 * shows up as mangled copy in someone's inbox:
 *
 *   a <br> ALWAYS ends the current line
 *   a block boundary ends the line only if that line has content
 *
 * Written as a scan rather than a stack of regexes because those two rules cannot be
 * expressed independently — every regex that got a case right broke another. Reading only
 * CLOSING tags is what joined "Regards" to the name under it: contentEditable writes a
 * bare text node followed by a <div> when someone types a line before ever pressing Enter,
 * so the break lived on the OPENING tag, which was stripped with nothing in its place.
 */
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
  // A bullet has been written but its text has not arrived yet. Without this, markup like
  // <li><div>text</div></li> breaks the line between the bullet and the words it belongs
  // to, leaving "•" stranded on a line of its own.
  let awaitingBulletText = false;
  const endLine = () => { out += "\n"; lineHasContent = false; };

  const token = /<\/?([a-z][a-z0-9]*)\b[^>]*>|<!--[\s\S]*?-->|[^<]+/gi;
  let m: RegExpExecArray | null;
  while ((m = token.exec(cleaned)) !== null) {
    const raw = m[0];
    if (raw.startsWith("<!--")) continue;
    if (raw[0] !== "<") {
      // Whitespace in HTML text collapses to a single space, and a run of it at the start
      // of a line is source indentation rather than content — otherwise pretty-printed
      // markup arrives with the newlines between its tags baked into the copy.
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
    // Everything else is inline and contributes no break.
  }

  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Plain readable text -> Smartlead's <div>-wrapped HTML. Each line becomes a
// <div>; blank lines become <div><br></div>. Variables/spintax pass through.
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

// Normalize a subject/body before pushing to the sending platform. The platform
// only fills standard {{merge_tags}} — it does NOT resolve spintax {a|b|c}, the
// {{sl_time_of_day}} token, or %sender-name%, so those would otherwise arrive
// literally in the recipient's inbox. Here we: collapse spintax to one clean
// option, replace {{sl_time_of_day}} + %sender-name% with real values, strip any
// other %tokens%, and keep {{first_name}} etc. for the platform to personalize.
export function normalizeForSending(raw: string, opts: { senderName?: string; asHtml?: boolean } = {}): string {
  if (!raw) return "";
  let s = htmlToReadableText(raw);            // flatten HTML so token processing is reliable
  s = expandSpintax(s);                       // { a | b | c } -> "a" (robust, no literal braces)
  s = resolveTimeTokens(s, new Date());       // {{sl_time_of_day}} / {{sl_day_of_week}}
  s = s.replace(/%sender[-_ ]?name%/gi, (opts.senderName || "").trim());
  s = s.replace(/%[a-zA-Z][a-zA-Z0-9_-]*%/g, "");
  if (opts.asHtml) return readableTextToHtml(s);
  return s.replace(/\s*\n\s*/g, " ").trim();
}

// Build up to `max` send-ready {subject, body(HTML)} variants: each is a distinct
// spintax resolution with time tokens resolved and line breaks as HTML. The sending
// platform rotates these variants across leads, so spintax like {Regards|Best|Warm
// Regards} actually varies from email to email.
// `%sender-name%` is PRESERVED verbatim (not baked into a hard-coded name) so the
// sending platform's template stays an exact two-way mirror of our editor. The platform
// resolves the sender variable at send time. Only our in-app preview substitutes a real
// name for display; what we push keeps the token.
export function buildSendVariants(subject: string, body: string, opts: { senderName?: string } = {}, max = 6): Array<{ subject: string; body: string }> {
  void opts;
  const when = new Date();
  const finalize = (raw: string, asHtml: boolean): string => {
    // Resolve time tokens only. We do NOT strip %…% tokens — that ate real percentages
    // in the copy (e.g. "26%, while … 10%"). %sender-name% is preserved verbatim
    // (two-way sync); no other %token% exists to strip.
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
