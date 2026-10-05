type Marks = { b: boolean; i: boolean; u: boolean; href: string };
type Token = { t: "text"; html: string } | { t: "br" } | { t: "block" };

const BLOCK = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "SECTION", "ARTICLE", "HEADER", "FOOTER", "TABLE", "TR", "UL", "OL", "LI", "PRE", "HR"]);
const SKIP = new Set(["STYLE", "SCRIPT", "META", "LINK", "TITLE", "HEAD", "XML", "O:P"]);

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

function weightIsBold(w: string): boolean | null {
  const v = w.trim().toLowerCase();
  if (!v) return null;
  if (v === "bold" || v === "bolder") return true;
  if (v === "normal" || v === "lighter") return false;
  const n = Number(v);
  return Number.isFinite(n) ? n >= 600 : null;
}

function marksFor(el: HTMLElement, parent: Marks): Marks {
  const m = { ...parent };
  const tag = el.tagName;
  if (tag === "B" || tag === "STRONG") m.b = true;
  if (tag === "I" || tag === "EM") m.i = true;
  if (tag === "U") m.u = true;
  if (tag === "A") {
    const href = el.getAttribute("href") || "";
    if (/^(https?:|mailto:|tel:)/i.test(href.trim())) m.href = href.trim();
  }
  const style = el.style;
  if (style) {
    const bold = weightIsBold(style.fontWeight || "");
    if (bold !== null) m.b = bold;
    if (style.fontStyle === "italic") m.i = true;
    if (style.fontStyle === "normal") m.i = false;
    if (/underline/.test(style.textDecoration || style.textDecorationLine || "")) m.u = true;
  }
  return m;
}

function wrap(text: string, m: Marks): string {
  let h = escapeHtml(text);
  if (m.u) h = `<u>${h}</u>`;
  if (m.i) h = `<i>${h}</i>`;
  if (m.b) h = `<b>${h}</b>`;
  if (m.href) h = `<a href="${escapeAttr(m.href)}">${h}</a>`;
  return h;
}

function walk(node: Node, marks: Marks, out: Token[]): void {
  if (node.nodeType === 3) {
    const raw = node.textContent || "";
    if (!raw) return;
    if (!raw.replace(/[\s ]/g, "") && /[\n\r]/.test(raw)) return;
    const text = raw.replace(/[ \t\r\n]+/g, " ");
    out.push({ t: "text", html: wrap(text, marks) });
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (SKIP.has(tag)) return;
  if (tag === "BR") { out.push({ t: "br" }); return; }
  if (tag === "IMG") return;
  const next = marksFor(el, marks);
  const isBlock = BLOCK.has(tag);
  if (isBlock) out.push({ t: "block" });
  if (tag === "LI") {
    const parent = el.parentElement;
    const ordered = parent?.tagName === "OL";
    const index = ordered ? Array.from(parent!.children).indexOf(el) + 1 : 0;
    out.push({ t: "text", html: ordered ? `${index}. ` : "• " });
  }
  for (const c of Array.from(el.childNodes)) walk(c, next, out);
  if (isBlock) out.push({ t: "block" });
}

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/&nbsp;| /g, " ").replace(/&[a-z]+;/g, "x").trim();
}

function paragraphsFromTokens(tokens: Token[]): string[] {
  const paras: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    while (cur.length && cur[0] === "<br>") cur.shift();
    while (cur.length && cur[cur.length - 1] === "<br>") cur.pop();
    const html = cur.join("").replace(/^\s+|\s+$/g, "");
    if (plainText(html)) paras.push(html);
    cur = [];
  };
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.t === "block") { flush(); continue; }
    if (tk.t === "br") {
      if (tokens[i + 1]?.t === "br") {
        flush();
        while (tokens[i + 1]?.t === "br") i++;
        continue;
      }
      cur.push("<br>");
      continue;
    }
    cur.push(tk.html);
  }
  flush();
  return paras;
}

const NONE: Marks = { b: false, i: false, u: false, href: "" };

export function paragraphsFromHtml(html: string): string[] {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const tokens: Token[] = [];
  walk(doc.body, NONE, tokens);
  return paragraphsFromTokens(tokens);
}

type Line = { html: string; empty: boolean; joinedByBreak: boolean };

function linesFromTokens(tokens: Token[]): Line[] {
  const lines: Line[] = [];
  let cur: string[] = [];
  let breakBefore = false;
  let started = false;
  const end = (viaBreak: boolean, force: boolean) => {
    const html = cur.join("").replace(/^\s+|\s+$/g, "");
    if (cur.length || force) {
      lines.push({ html, empty: !plainText(html), joinedByBreak: breakBefore });
    }
    cur = [];
    breakBefore = viaBreak;
  };
  for (const tk of tokens) {
    if (tk.t === "block") { if (cur.length) end(false, false); else breakBefore = false; continue; }
    if (tk.t === "br") { end(true, started); continue; }
    cur.push(tk.html);
    started = true;
  }
  if (cur.length) end(false, false);
  return lines;
}

export function paragraphsFromPaste(html: string): string[] {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const tokens: Token[] = [];
  walk(doc.body, NONE, tokens);
  const lines = linesFromTokens(tokens);
  while (lines.length && lines[0].empty) lines.shift();
  while (lines.length && lines[lines.length - 1].empty) lines.pop();
  const hasBlankLines = lines.some((l) => l.empty);
  const paras: string[] = [];
  let cur: string[] = [];
  const flush = () => { if (cur.length) paras.push(cur.join("<br>")); cur = []; };
  for (const l of lines) {
    if (l.empty) { flush(); continue; }
    if (!hasBlankLines && !l.joinedByBreak) flush();
    cur.push(l.html);
  }
  flush();
  return paras;
}

export function paragraphsFromText(text: string): string[] {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.split("\n").map((l) => escapeHtml(l.replace(/[ \t]+$/g, ""))).join("<br>").replace(/^(<br>)+|(<br>)+$/g, ""))
    .filter((p) => plainText(p));
}

export function editorHtml(paragraphs: string[]): string {
  return paragraphs.map((p) => `<div>${p}</div>`).join("");
}

export function emailHtml(paragraphs: string[]): string {
  return paragraphs.map((p) => `<div>${p}</div>`).join("<div><br></div>");
}
