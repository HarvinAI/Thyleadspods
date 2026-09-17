/**
 * The consumer-category taxonomy (family S04), transcribed from the crawler.
 *
 * The crawler resolves a typed category against this list rather than against a category
 * list written in code, and the finder now does the same — so both agree that "skincare",
 * "cosmetics" and "Beauty & Personal Care" are one thing, and a search built from any of
 * them is the same search.
 *
 * That resolution is the whole value here. A client's segments arrive as whatever their
 * sheet happened to call them, and asking a search engine for "top Beauty & Personal Care
 * brands" returns worse results than asking for skincare brands, because nobody writes
 * articles using a taxonomy label.
 *
 * Transcribed from taxonomy/consumer_category_signals.yaml — regenerate rather than
 * hand-edit.
 */
export type ConsumerCategory = { key: string; label: string; terms: string[] };

export const CONSUMER_CATEGORIES: ConsumerCategory[] = [
  { key: "beauty_personal_care", label: "beauty personal care", terms: ["skincare", "haircare", "makeup", "cosmetics", "grooming", "fragrance", "bath and body", "oral care", "feminine care", "men's personal care"] },
  { key: "fashion_apparel", label: "fashion apparel", terms: ["menswear", "womenswear", "kidswear", "ethnic wear", "western wear", "streetwear", "activewear", "sportswear", "loungewear", "sleepwear", "innerwear", "lingerie", "swimwear"] },
  { key: "footwear", label: "footwear", terms: ["sneakers", "running shoes", "sports shoes", "formal shoes", "casual shoes", "sandals", "slippers", "boots", "heels", "flats", "juttis", "mojaris"] },
  { key: "jewelry_accessories", label: "jewelry accessories", terms: ["fine jewelry", "fashion jewelry", "gold jewelry", "silver jewelry", "diamond jewelry", "lab-grown diamond", "necklaces", "earrings", "rings", "bracelets", "watches", "handbags", "wallets", "belts", "sunglasses", "eyewear"] },
  { key: "food_beverage", label: "food beverage", terms: ["snacks", "coffee", "tea", "chocolates", "confectionery", "bakery", "packaged foods", "specialty foods", "healthy foods", "ready-to-eat", "meal kits", "spices", "condiments", "beverages"] },
  { key: "health_wellness", label: "health wellness", terms: ["nutrition", "supplements", "vitamins", "minerals", "protein", "sports nutrition", "probiotics", "wellness", "functional foods", "functional beverages", "fitness", "yoga", "recovery"] },
  { key: "home_living", label: "home living", terms: ["furniture", "home decor", "lighting", "rugs", "furnishings", "bedding", "mattresses", "sleep", "kitchen", "dining", "cookware", "household cleaning", "home fragrance"] },
  { key: "baby_kids", label: "baby kids", terms: ["baby care", "diapers", "wipes", "baby food", "feeding", "strollers", "car seats", "kids clothing", "toys", "games", "educational toys", "books"] },
  { key: "pet_care", label: "pet care", terms: ["pet food", "pet treats", "pet supplements", "pet grooming", "pet toys", "pet beds", "collars", "leashes", "litter", "aquarium products"] },
  { key: "consumer_electronics", label: "consumer electronics", terms: ["phone accessories", "chargers", "power banks", "headphones", "earbuds", "speakers", "wearables", "smart home", "gaming", "cameras", "monitors", "peripherals"] },
  { key: "automotive_consumer_products", label: "automotive consumer products", terms: ["car accessories", "car care", "detailing", "car fragrance", "dash cams", "phone mounts", "bike accessories", "motorcycle accessories", "riding gear"] },
  { key: "travel_lifestyle", label: "travel lifestyle", terms: ["luggage", "suitcases", "backpacks", "travel accessories", "camping", "hiking", "outdoor gear", "adventure gear"] },
  { key: "luxury_premium", label: "luxury premium", terms: ["luxury fashion", "premium beauty", "fine jewelry", "premium fragrance", "collectibles", "artisanal products", "bespoke products"] },
  { key: "sustainable_eco", label: "sustainable eco", terms: ["sustainable", "eco-friendly", "zero waste", "plastic-free", "reusable", "refillable", "organic", "natural", "vegan", "cruelty-free", "biodegradable", "compostable", "upcycled"] },
  { key: "subscription_consumer_brand", label: "subscription consumer brand", terms: ["subscription box", "recurring delivery", "subscribe and save", "replenishment", "monthly delivery", "recurring order", "auto-renew", "pause subscription", "skip shipment"] },
  { key: "digital_consumer_service", label: "digital consumer service", terms: ["consumer app", "fitness app", "meditation app", "education app", "language learning", "streaming", "gaming", "travel app", "ticketing", "food delivery", "consumer marketplace", "creator platform"] },
];

const norm = (text: string): string =>
  text.toLowerCase().replace(/&/g, " ").split(/\s+/).filter((w) => w && w !== "and").join(" ");

/**
 * Resolve whatever a client calls a segment to a taxonomy category.
 *
 * Matches the canonical name or any of its terms, and also accepts a term appearing inside
 * a longer segment string — client sheets say "Beauty & Personal Care (D2C)" far more often
 * than they say "beauty_personal_care".
 */
export function resolveCategory(segment: string): ConsumerCategory | null {
  const s = norm(segment);
  if (!s) return null;
  for (const c of CONSUMER_CATEGORIES) {
    const label = norm(c.label);
    if (label === s || norm(c.key) === s) return c;
    // A label is two words joined by the taxonomy ("fashion apparel", "food beverage") and
    // a client writes one of them. Anchored at the start so "care" does not match
    // "beauty personal care".
    if (s.length >= 4 && (label.startsWith(`${s} `) || label.endsWith(` ${s}`))) return c;
    for (const t of c.terms) {
      const nt = norm(t);
      if (nt === s) return c;
      // Whole-word containment, so "skincare" matches "premium skincare brands" but
      // "tea" does not match "steam cleaners".
      if (nt.length >= 4 && new RegExp(`(^|\\s)${nt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(s)) return c;
    }
  }
  return null;
}
