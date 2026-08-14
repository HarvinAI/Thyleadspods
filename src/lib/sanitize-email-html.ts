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

// Collapse every way an email body can stack MORE THAN ONE blank line between two
// paragraphs down to exactly one. Verified in Chrome against the real line-box rules:
// a <br> always ends the current line, a block boundary only ends a line that has
// content — so an empty block (<div><br></div>) and a stray <br> between blocks are
// each worth one blank line, and any two of them in a row read as double spacing.
// A single blank line is never removed, and tight lines are never pushed apart.
export function collapseBlankLines(html: string | null | undefined): string {
  if (!html) return "";
  let s = String(html);
  let prev = "";
  let guard = 0;
  while (prev !== s && guard < 20) {
    prev = s;
    s = s
      // stray <br> immediately before an empty block (or after one) — the empty block
      // already supplies the blank line, so the <br> would add a second one.
      .replace(/<br\s*\/?>\s*(?=<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>)/gi, "")
      .replace(/(<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\2>)\s*<br\s*\/?>\s*(?=<)/gi, "$1")
      // runs of empty blocks (Gmail/Outlook stack <div><br></div> / <p>&nbsp;</p>)
      .replace(/(?:<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>\s*){2,}/gi, "<div><br></div>")
      // long runs of <br> — two <br> is already one blank line
      .replace(/(?:<br\s*\/?>\s*){3,}/gi, "<br><br>")
      // <br><br> sitting BETWEEN two blocks: the block boundary breaks the line, so the
      // pair would render as two blank lines.
      .replace(/<\/(div|p)>\s*(?:<br\s*\/?>\s*){2,}(?=<(div|p)\b)/gi, "</$1><br>");
    guard++;
  }
  return s;
}

// Canonicalize a body WE compose (template / sequence) to the <div> dialect the send
// path already produces. Pasted markup arrives as <p>, which has NO margin in the
// editor (Tailwind's preflight zeroes it) but DOES have one in the preview
// ([&_p]:my-2) and in every real email client — so a body typed with tight lines was
// previewed and delivered with a gap after every paragraph. As <div>s it renders the
// same everywhere. Never use this on RECEIVED mail (the inbox), where <p> spacing is
// the sender's own formatting.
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
