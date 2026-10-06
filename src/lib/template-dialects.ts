const SENTINEL = String.fromCharCode(2);
const MADE = String.fromCharCode(3);

const INSTANTLY_DAY_OF_WEEK = "{% assign hv_dow = 'now' | date: '%A' %}{{ hv_dow }}";
const INSTANTLY_TIME_OF_DAY = "{% assign hv_tod = 'now' | date: '%H%M' | plus: 0 %}{% if hv_tod < 1200 %}morning{% elsif hv_tod < 1700 %}afternoon{% else %}evening{% endif %}";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TO_INSTANTLY_TAGS: Array<[RegExp, string]> = [
  [/\{\{\s*first[_ ]?name\s*\}\}/gi, "{{firstName}}"],
  [/\{\{\s*last[_ ]?name\s*\}\}/gi, "{{lastName}}"],
  [/\{\{\s*company[_ ]?name\s*\}\}/gi, "{{companyName}}"],
  [/\{\{\s*company\s*\}\}/gi, "{{companyName}}"],
  [/\{\{\s*job[_ ]?title\s*\}\}/gi, "{{title}}"],
  [/\{\{\s*phone[_ ]?number\s*\}\}/gi, "{{phone}}"],
  [/\{\{\s*website\s*\}\}/gi, "{{website}}"],
  [/\{\{\s*location\s*\}\}/gi, "{{location}}"],
  [/\{\{\s*sl_day_of_week\s*\}\}/gi, INSTANTLY_DAY_OF_WEEK],
  [/\{\{\s*sl_time_of_day\s*\}\}/gi, INSTANTLY_TIME_OF_DAY],
];

const FROM_INSTANTLY_TAGS: Array<[RegExp, string]> = [
  [new RegExp(escapeRe(INSTANTLY_DAY_OF_WEEK), "g"), "{{sl_day_of_week}}"],
  [new RegExp(escapeRe(INSTANTLY_TIME_OF_DAY), "g"), "{{sl_time_of_day}}"],
  [/\{\{\s*firstName\s*\}\}/g, "{{first_name}}"],
  [/\{\{\s*lastName\s*\}\}/g, "{{last_name}}"],
  [/\{\{\s*companyName\s*\}\}/g, "{{company_name}}"],
  [/\{\{\s*title\s*\}\}/g, "{{job_title}}"],
  [/\{\{\s*phone\s*\}\}/g, "{{phone_number}}"],
];

function protectTags(text: string, run: (masked: string) => string): string {
  const held: string[] = [];
  const masked = text.replace(/\{\{[^{}]*\}\}/g, (m) => {
    held.push(m);
    return SENTINEL + (held.length - 1) + SENTINEL;
  });
  const out = run(masked);
  return out.replace(new RegExp(SENTINEL + "(\\d+)" + SENTINEL, "g"), (_m, i: string) => held[Number(i)] ?? "");
}

export function spintaxToInstantly(text: string): string {
  if (!text) return text;
  return protectTags(text, (masked) => {
    const made: string[] = [];
    let out = masked;
    let prev = "";
    let guard = 0;
    while (prev !== out && guard < 50) {
      prev = out;
      out = out.replace(/\{([^{}]*\|[^{}]*)\}/g, (_full, inner: string) => {
        const opts = inner.split("|").map((o) => o.trim()).filter((o) => o !== "");
        if (!opts.length) return "";
        made.push(`{{RANDOM | ${opts.join(" | ")}}}`);
        return MADE + (made.length - 1) + MADE;
      });
      guard++;
    }
    return out.replace(new RegExp(MADE + "(\\d+)" + MADE, "g"), (_m, i: string) => made[Number(i)] ?? "");
  });
}

export function spintaxFromInstantly(text: string): string {
  if (!text) return text;
  return text.replace(/\{\{\s*RANDOM\s*\|([^{}]*)\}\}/gi, (_full, inner: string) => {
    const opts = inner.split("|").map((o) => o.trim()).filter((o) => o !== "");
    return opts.length ? `{${opts.join("|")}}` : "";
  });
}

export function toInstantlyTemplate(text: string): string {
  if (!text) return text || "";
  let out = spintaxToInstantly(text);
  for (const [re, to] of TO_INSTANTLY_TAGS) out = out.replace(re, to);
  return out;
}

export function fromInstantlyTemplate(text: string): string {
  if (!text) return text || "";
  let out = spintaxFromInstantly(text);
  for (const [re, to] of FROM_INSTANTLY_TAGS) out = out.replace(re, to);
  return out;
}

export function translateTemplateFor(provider: string, text: string): string {
  return provider === "instantly" ? toInstantlyTemplate(text) : text;
}
