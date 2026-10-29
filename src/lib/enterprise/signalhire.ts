const URL_SEARCH = "https://www.signalhire.com/api/v1/candidate/search";

type Contact = { type?: string; value?: string; rating?: number | string; subType?: string };
type Row = { status?: string; item?: string; candidate?: { contacts?: Contact[] } | null };

const key = () => (process.env.SIGNALHIRE_API_KEY || "").trim();
export const signalhireReady = () => !!key();

const profileUrl = (u: string) => {
  const s = String(u || "").trim();
  if (!/linkedin\.com\/in\//i.test(s)) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, "")}`;
};

export async function signalhireFind(kind: "email" | "phone", linkedin: string): Promise<{ value: string; error: string }> {
  const url = profileUrl(linkedin);
  if (!signalhireReady() || !url) return { value: "", error: "skip" };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const r = await fetch(URL_SEARCH, {
      method: "POST",
      headers: { apikey: key(), "Content-Type": "application/json" },
      body: JSON.stringify({ items: [url], withoutWaterfall: true }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!r.ok) return { value: "", error: `signalhire ${r.status}` };
    const rows = (await r.json().catch(() => [])) as Row[];
    const row = Array.isArray(rows) ? rows.find((x) => x?.status === "success") : null;
    const contacts = (row?.candidate?.contacts || []).filter((c) => c.type === kind && String(c.value || "").trim());
    if (!contacts.length) return { value: "", error: "" };
    const rank = (c: Contact) => {
      const sub = String(c.subType || "").toLowerCase();
      const pref = kind === "email" ? (/work/.test(sub) ? 2 : /personal/.test(sub) ? 0 : 1) : (/mobile/.test(sub) ? 2 : /work/.test(sub) ? 1 : 0);
      return pref * 1000 + (Number(c.rating) || 0);
    };
    const best = contacts.sort((a, b) => rank(b) - rank(a))[0];
    const value = String(best.value || "").trim();
    if (kind === "email" && !/@/.test(value)) return { value: "", error: "" };
    if (kind === "phone" && !/\d{6,}/.test(value.replace(/\D/g, ""))) return { value: "", error: "" };
    return { value, error: "" };
  } catch {
    return { value: "", error: "signalhire unreachable" };
  } finally {
    clearTimeout(t);
  }
}
