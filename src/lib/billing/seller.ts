export type Seller = { name: string; brand: string; lines: string[]; email: string; website: string; taxId: string; taxLabel: string };

export function sellerFor(): Seller {
  const env = (k: string, d: string) => (process.env[k] || "").trim() || d;
  return {
    name: env("BILLING_SELLER_NAME", "Thyleads Private Limited"),
    brand: "Harvin",
    lines: env("BILLING_SELLER_ADDRESS", "2nd Floor, #164 1st Cross, 1st Main, AECS Layout|Sanjayrnagar, ISRO Anthariksha Bhavan, Bangalore North|Bangalore|Karnataka|India").split("|").map((x) => x.trim()).filter(Boolean),
    email: env("BILLING_SELLER_EMAIL", "admin@harvin.ai"),
    website: "harvin.ai",
    taxId: env("BILLING_SELLER_GSTIN", ""),
    taxLabel: "GSTIN",
  };
}
