export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<img\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/<v:imagedata\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/\b(src|background|href)\s*=\s*["']\s*cid:[^"']*["']/gi, '$1=""')
    .replace(/url\(\s*["']?\s*cid:[^)]*\)/gi, "none")
    // Collapse RUNS of blank-line separators (Gmail/Outlook stack <div><br></div> /
    // <p><br></p> / <p>&nbsp;</p>) into a single paragraph gap — so paragraphs keep one
    // gap between them instead of piling up 2-3 empty lines.
    .replace(/(?:<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>\s*){2,}/gi, "<div><br></div>")
    // Collapse long runs of <br> down to a single blank line.
    .replace(/(?:<br\s*\/?>\s*){3,}/gi, "<br><br>");
}
