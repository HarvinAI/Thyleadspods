export type Country = { iso: string; name: string; code: string };

export const COUNTRIES: Country[] = [
  { iso: "IN", name: "India", code: "91" },
  { iso: "US", name: "United States / Canada", code: "1" },
  { iso: "GB", name: "United Kingdom", code: "44" },
  { iso: "AE", name: "United Arab Emirates", code: "971" },
  { iso: "SA", name: "Saudi Arabia", code: "966" },
  { iso: "QA", name: "Qatar", code: "974" },
  { iso: "KW", name: "Kuwait", code: "965" },
  { iso: "OM", name: "Oman", code: "968" },
  { iso: "BH", name: "Bahrain", code: "973" },
  { iso: "SG", name: "Singapore", code: "65" },
  { iso: "MY", name: "Malaysia", code: "60" },
  { iso: "ID", name: "Indonesia", code: "62" },
  { iso: "TH", name: "Thailand", code: "66" },
  { iso: "VN", name: "Vietnam", code: "84" },
  { iso: "PH", name: "Philippines", code: "63" },
  { iso: "HK", name: "Hong Kong", code: "852" },
  { iso: "JP", name: "Japan", code: "81" },
  { iso: "KR", name: "South Korea", code: "82" },
  { iso: "CN", name: "China", code: "86" },
  { iso: "TW", name: "Taiwan", code: "886" },
  { iso: "AU", name: "Australia", code: "61" },
  { iso: "NZ", name: "New Zealand", code: "64" },
  { iso: "DE", name: "Germany", code: "49" },
  { iso: "FR", name: "France", code: "33" },
  { iso: "NL", name: "Netherlands", code: "31" },
  { iso: "BE", name: "Belgium", code: "32" },
  { iso: "IE", name: "Ireland", code: "353" },
  { iso: "ES", name: "Spain", code: "34" },
  { iso: "IT", name: "Italy", code: "39" },
  { iso: "PT", name: "Portugal", code: "351" },
  { iso: "CH", name: "Switzerland", code: "41" },
  { iso: "AT", name: "Austria", code: "43" },
  { iso: "SE", name: "Sweden", code: "46" },
  { iso: "NO", name: "Norway", code: "47" },
  { iso: "DK", name: "Denmark", code: "45" },
  { iso: "FI", name: "Finland", code: "358" },
  { iso: "PL", name: "Poland", code: "48" },
  { iso: "IL", name: "Israel", code: "972" },
  { iso: "TR", name: "Turkey", code: "90" },
  { iso: "EG", name: "Egypt", code: "20" },
  { iso: "ZA", name: "South Africa", code: "27" },
  { iso: "NG", name: "Nigeria", code: "234" },
  { iso: "KE", name: "Kenya", code: "254" },
  { iso: "BR", name: "Brazil", code: "55" },
  { iso: "MX", name: "Mexico", code: "52" },
  { iso: "AR", name: "Argentina", code: "54" },
  { iso: "CL", name: "Chile", code: "56" },
  { iso: "CO", name: "Colombia", code: "57" },
  { iso: "BD", name: "Bangladesh", code: "880" },
  { iso: "LK", name: "Sri Lanka", code: "94" },
  { iso: "NP", name: "Nepal", code: "977" },
  { iso: "PK", name: "Pakistan", code: "92" },
];

const BY_CODE = [...COUNTRIES].sort((a, b) => b.code.length - a.code.length);

export function toE164(raw: string, defaultCode = "91"): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const plus = s.startsWith("+") || s.startsWith("00");
  let digits = s.replace(/\D/g, "");
  if (s.startsWith("00")) digits = digits.slice(2);
  if (!plus) {
    if (digits.length === 11 && digits.startsWith("0")) digits = defaultCode + digits.slice(1);
    else if (digits.length === 10) digits = defaultCode + digits;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : "";
}

export function countryOf(e164: string): Country | null {
  const d = String(e164 || "").replace(/^\+/, "");
  return BY_CODE.find((c) => d.startsWith(c.code)) || null;
}
