const IST_MS = 330 * 60_000;
const TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  txt: "text/plain; charset=utf-8", csv: "text/plain; charset=utf-8",
};

export const isMonth = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
export const monthOf = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 7);

export function viewType(filename: string, contentType: string): string | null {
  const byName = TYPES[(filename.split(".").pop() || "").toLowerCase()];
  if (byName) return byName;
  const plain = contentType.split(";")[0].trim().toLowerCase();
  return Object.values(TYPES).find((t) => t.split(";")[0] === plain) || null;
}
