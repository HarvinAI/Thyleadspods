// Reads a People Harvest title file: CSV or tab-separated (as copied from a spreadsheet). The title comes from a
// column named search_title / title / job_title / designation; every other column is kept as metadata for that
// title (persona_family, collection_priority, seniority_band, …). Without a recognised header, every row's first
// column is a title.

export type TitleRow = { title: string; meta: Record<string, string> };

const TITLE_HEADERS = ["search_title", "title", "job_title", "titles", "job_titles", "designation", "designations"];
const headerKey = (h: string) => h.replace(/^﻿/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

function delimiterOf(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) || "";
  let tabs = 0, commas = 0, semis = 0, quoted = false;
  for (const ch of first) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted) { if (ch === "\t") tabs++; else if (ch === ",") commas++; else if (ch === ";") semis++; }
  }
  return tabs >= commas && tabs >= semis && tabs > 0 ? "\t" : semis > commas ? ";" : ",";
}

export function parseRows(text: string): string[][] {
  const d = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) quoted = true;
    else if (ch === d) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.replace(/^﻿/, "").trim())).filter((r) => r.some(Boolean));
}

export function parseTitleFile(text: string): TitleRow[] {
  const rows = parseRows(text);
  if (!rows.length) return [];
  const head = rows[0].map(headerKey);
  const col = TITLE_HEADERS.map((h) => head.indexOf(h)).find((i) => i >= 0) ?? -1;
  if (col < 0) return rows.map((r) => ({ title: r[0] || "", meta: {} })).filter((r) => r.title);
  return rows.slice(1).map((r) => {
    const meta: Record<string, string> = {};
    head.forEach((h, i) => { if (i !== col && h && r[i]) meta[h] = r[i]; });
    return { title: r[col] || "", meta };
  }).filter((r) => r.title);
}
