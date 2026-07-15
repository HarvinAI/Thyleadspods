export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<img\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/<v:imagedata\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/\b(src|background|href)\s*=\s*["']\s*cid:[^"']*["']/gi, '$1=""')
    .replace(/url\(\s*["']?\s*cid:[^)]*\)/gi, "none")
    // Collapse the blank-line separators mail clients insert between paragraphs
    // (Gmail/Outlook use <div><br></div> / <p><br></p> / <p>&nbsp;</p>) so a single
    // paragraph break renders as single spacing instead of a full empty line.
    .replace(/<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>/gi, "")
    // Collapse runs of consecutive line breaks down to a single break.
    .replace(/(?:<br\s*\/?>\s*){2,}/gi, "<br>");
}
