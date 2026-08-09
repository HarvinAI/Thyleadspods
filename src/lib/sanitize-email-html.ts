// Display-only normalization for the inbox: on top of sanitizeEmailHtml, strip the
// presentational cruft (inline styles, <style> blocks, <font>, width/height/bgcolor/
// color attrs) that makes a rich marketing/auto-reply email render totally unlike a
// plain-text reply. Structure (p/div/br/lists/links/images/headings) is kept, so every
// reply inherits the card's own typography and looks consistent. NEVER use this on the
// send path — only for rendering received messages.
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
