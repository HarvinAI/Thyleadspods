export function normalizeInboxHtml(html: string | null | undefined): string {
  const base = sanitizeEmailHtml(html);
  if (!base) return "";
  return base
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\sstyle\s*=\s*"[^"]*"/gi, "")
    .replace(/\sstyle\s*=\s*'[^']*'/gi, "")
    .replace(/\s(?:width|height|align|valign|bgcolor|background|color|face|size|border|cellpadding|cellspacing|hspace|vspace)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/<\/?(?:font|center|o:p)\b[^>]*>/gi, "")
    .trim();
}

export function collapseBlankLines(html: string | null | undefined): string {
  if (!html) return "";
  let s = String(html);
  let prev = "";
  let guard = 0;
  while (prev !== s && guard < 20) {
    prev = s;
    s = s
      .replace(/<br\s*\/?>\s*(?=<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>)/gi, "")
      .replace(/(<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\2>)\s*<br\s*\/?>\s*(?=<)/gi, "$1")
      .replace(/(?:<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>\s*){2,}/gi, "<div><br></div>")
      .replace(/(?:<br\s*\/?>\s*){3,}/gi, "<br><br>")
      .replace(/<\/(div|p)>\s*(?:<br\s*\/?>\s*){2,}(?=<(div|p)\b)/gi, "</$1><br>");
    guard++;
  }
  return s;
}

export function normalizeComposedBodyHtml(html: string | null | undefined): string {
  if (!html) return "";
  const asDivs = String(html)
    .replace(/<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, "<div><br></div>")
    .replace(/<p\b[^>]*>/gi, "<div>")
    .replace(/<\/p\s*>/gi, "</div>");
  return collapseBlankLines(asDivs);
}

export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return "";
  return collapseBlankLines(
    html
      .replace(/<img\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
      .replace(/<v:imagedata\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
      .replace(/\b(src|background|href)\s*=\s*["']\s*cid:[^"']*["']/gi, '$1=""')
      .replace(/url\(\s*["']?\s*cid:[^)]*\)/gi, "none"),
  );
}
