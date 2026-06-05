export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<img\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/<v:imagedata\b[^>]*\bsrc\s*=\s*["']?\s*cid:[^>]*>/gi, "")
    .replace(/\b(src|background|href)\s*=\s*["']\s*cid:[^"']*["']/gi, '$1=""')
    .replace(/url\(\s*["']?\s*cid:[^)]*\)/gi, "none");
}
