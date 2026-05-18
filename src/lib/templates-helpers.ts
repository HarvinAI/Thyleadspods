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
