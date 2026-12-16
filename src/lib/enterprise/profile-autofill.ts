import { buildFingerprint, type Fingerprint } from "@/lib/search/lookalike-fingerprint";
import { gemini, geminiReady } from "@/lib/enterprise/gemini";
import { parseJson } from "@/lib/site-profile-core";
import { sellsToOf } from "@/lib/enterprise/data-building-rules";

export type ProfileAutofill = { overview: string; products: string; sellsTo: string; source: string };

const SYSTEM = `You decide what kind of companies a business sells to, from a short description of that business.
Answer with the business models of its CUSTOMERS, not of the business itself:
- "B2B": its customers are companies that sell to other businesses (SaaS, B2B services, manufacturers selling to firms).
- "B2C": its customers are companies that sell to consumers (consumer apps, D2C brands, retailers, consumer fintech).
- "B2B2C": its customers reach consumers through business partners (marketplaces, embedded finance, platforms).
Pick every one that clearly applies. If its customers are individual consumers rather than companies, return an empty list.
Return ONLY JSON: {"customers":["B2B"|"B2C"|"B2B2C", ...]}`;

const joinList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function productsOf(fp: Fingerprint): string {
  const sells = fp.offerings.slice(0, 6);
  const buyers = fp.buyers.slice(0, 4);
  if (!sells.length && !buyers.length) return "";
  const first = sells.length ? `${sells[0].charAt(0).toUpperCase()}${sells[0].slice(1)}` : "";
  const what = sells.length ? joinList([first, ...sells.slice(1)]) : "";
  if (!buyers.length) return `${what}.`;
  return what ? `${what}, for ${joinList(buyers)}.` : `Sells to ${joinList(buyers)}.`;
}

async function customerModels(fp: Fingerprint): Promise<string> {
  if (!geminiReady()) return "";
  const user = [
    `Company: ${fp.name} (${fp.domain})`,
    fp.whatItDoes && `What it does: ${fp.whatItDoes}`,
    fp.offerings.length && `Offerings: ${fp.offerings.join(", ")}`,
    fp.buyers.length && `Sells to: ${fp.buyers.join(", ")}`,
    fp.buyerType !== "Unknown" && `Its own model: ${fp.buyerType}`,
  ].filter(Boolean).join("\n");
  const r = await gemini({ system: SYSTEM, user, json: true, search: false, maxTokens: 200, model: "gemini-3.5-flash-lite", timeoutMs: 20_000 }).catch(() => null);
  const j = r?.text ? parseJson(r.text) : null;
  return sellsToOf(Array.isArray(j?.customers) ? (j!.customers as unknown[]).map(String).join(",") : "");
}

export async function autofillProfile(domain: string): Promise<ProfileAutofill | null> {
  const fp = await buildFingerprint(domain).catch(() => null);
  if (!fp || (!fp.whatItDoes && !fp.offerings.length)) return null;
  return {
    overview: fp.whatItDoes.trim(),
    products: productsOf(fp),
    sellsTo: await customerModels(fp),
    source: fp.source === "website" ? "website" : "database",
  };
}
