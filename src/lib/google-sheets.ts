import { sheets as sheetsApi, type sheets_v4 } from "@googleapis/sheets";
import { JWT } from "google-auth-library";

export type SheetTab = { title: string; sheetId: number; rowCount: number; columnCount: number };

export function parseSpreadsheetId(input: string): string {
  const trimmed = (input || "").trim();
  if (!trimmed) return "";
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return "";
}

export function parseGidFromUrl(input: string): number | null {
  const m = (input || "").match(/[#?&]gid=(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function apiKey(): string {
  return process.env.GOOGLE_API_KEY || process.env.GOOGLE_SHEETS_API_KEY || "";
}

let lastParseError = "";

function serviceAccountJson(): { client_email: string; private_key: string } | null {
  lastParseError = "";
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_KEY || "";
  if (!raw) {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "";
    const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "";
    if (email && key) {
      return { client_email: email, private_key: key.replace(/\\n/g, "\n") };
    }
    return null;
  }
  const candidates: string[] = [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) candidates.push(trimmed);
  if (/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    try { candidates.push(Buffer.from(trimmed, "base64").toString("utf8")); } catch {}
  }
  if (!candidates.includes(trimmed)) candidates.push(trimmed);
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (!parsed.client_email || !parsed.private_key) {
        lastParseError = "Parsed JSON is missing client_email or private_key";
        continue;
      }
      return { client_email: parsed.client_email, private_key: String(parsed.private_key).replace(/\\n/g, "\n") };
    } catch (e) {
      lastParseError = e instanceof Error ? e.message : "JSON parse failed";
    }
  }
  return null;
}

export function lastServiceAccountParseError(): string {
  return lastParseError;
}

export function serviceAccountEnvPresent(): boolean {
  return !!(process.env.GOOGLE_SERVICE_ACCOUNT_JSON
    || process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    || (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY));
}

let cachedSheetsClient: sheets_v4.Sheets | null = null;

function sheetsClient(): sheets_v4.Sheets | null {
  if (cachedSheetsClient) return cachedSheetsClient;
  const sa = serviceAccountJson();
  if (!sa) return null;
  const auth = new JWT({
    email: sa.client_email,
    key: sa.private_key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  cachedSheetsClient = sheetsApi({ version: "v4", auth });
  return cachedSheetsClient;
}

export function serviceAccountEmail(): string {
  const sa = serviceAccountJson();
  return sa?.client_email || "";
}

export function isServiceAccountConfigured(): boolean {
  return !!serviceAccountJson();
}

export function isApiKeyConfigured(): boolean {
  return !!apiKey() || isServiceAccountConfigured();
}

export async function listTabs(spreadsheetId: string): Promise<SheetTab[]> {
  const client = sheetsClient();
  if (client) {
    try {
      const res = await client.spreadsheets.get({
        spreadsheetId,
        fields: "sheets.properties",
      });
      return (res.data.sheets || [])
        .map((s) => ({
          title: s.properties?.title || "",
          sheetId: s.properties?.sheetId ?? 0,
          rowCount: s.properties?.gridProperties?.rowCount ?? 0,
          columnCount: s.properties?.gridProperties?.columnCount ?? 0,
        }))
        .filter((t) => t.title);
    } catch (e) {
      throw new Error(toErr(e));
    }
  }
  const key = apiKey();
  if (!key) throw new Error("No Google Sheets credentials configured");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?key=${encodeURIComponent(key)}&fields=sheets.properties`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Sheets metadata failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { sheets?: Array<{ properties?: { title?: string; sheetId?: number; gridProperties?: { rowCount?: number; columnCount?: number } } }> };
  return (json.sheets || []).map((s) => ({
    title: s.properties?.title || "",
    sheetId: s.properties?.sheetId ?? 0,
    rowCount: s.properties?.gridProperties?.rowCount ?? 0,
    columnCount: s.properties?.gridProperties?.columnCount ?? 0,
  })).filter((t) => t.title);
}

function valuesToRows(headers: string[], values: unknown[][]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < values.length; i++) {
    const r = (values[i] || []) as unknown[];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c] || `col${c + 1}`;
      obj[key] = r[c] ?? "";
    }
    rows.push(obj);
  }
  return rows;
}

export async function fetchTabRows(spreadsheetId: string, tabTitle: string): Promise<Record<string, unknown>[]> {
  const client = sheetsClient();
  if (client) {
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: tabTitle,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "FORMATTED_STRING",
      });
      const values = (res.data.values || []) as unknown[][];
      if (values.length === 0) return [];
      const headers = (values[0] as unknown[]).map((h) => String(h ?? "").trim());
      return valuesToRows(headers, values);
    } catch (e) {
      throw new Error(toErr(e));
    }
  }
  const key = apiKey();
  if (!key) throw new Error("No Google Sheets credentials configured");
  const range = encodeURIComponent(tabTitle);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?key=${encodeURIComponent(key)}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Sheets values failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { values?: unknown[][] };
  const values = json.values || [];
  if (values.length === 0) return [];
  const headers = (values[0] as unknown[]).map((h) => String(h ?? "").trim());
  return valuesToRows(headers, values);
}

export async function fetchTabHeaders(spreadsheetId: string, tabTitle: string): Promise<string[]> {
  const client = sheetsClient();
  if (client) {
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `${tabTitle}!1:1`,
        valueRenderOption: "UNFORMATTED_VALUE",
      });
      const values = (res.data.values || []) as unknown[][];
      if (values.length === 0) return [];
      return (values[0] as unknown[]).map((h) => String(h ?? "").trim());
    } catch (e) {
      throw new Error(toErr(e));
    }
  }
  const key = apiKey();
  if (!key) throw new Error("No Google Sheets credentials configured");
  const range = encodeURIComponent(`${tabTitle}!1:1`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?key=${encodeURIComponent(key)}&valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Sheets headers fetch failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { values?: unknown[][] };
  const values = json.values || [];
  if (values.length === 0) return [];
  return (values[0] as unknown[]).map((h) => String(h ?? "").trim());
}

function toErr(e: unknown): string {
  if (typeof e === "object" && e && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return "Google Sheets request failed";
}
