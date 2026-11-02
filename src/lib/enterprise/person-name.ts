export function nameParts(full: string, first = "", last = ""): { full: string; first: string; last: string } {
  const f = String(first || "").trim();
  const l = String(last || "").trim();
  const whole = String(full || "").trim().replace(/\s+/g, " ") || `${f} ${l}`.trim();
  if (f || l) return { full: whole, first: f, last: l };
  const words = whole.split(" ").filter(Boolean);
  return { full: whole, first: words[0] || "", last: words.slice(1).join(" ") };
}
