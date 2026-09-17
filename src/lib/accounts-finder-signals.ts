/**
 * The signal taxonomy, transcribed from the crawler.
 *
 * Two disjoint families of evidence, and they are never mixed (the crawler's scoring doc
 * is emphatic about this): S* answers "is this a consumer company", C* answers "would this
 * company want what our client sells". A meditation app scores low on the first and high
 * on the second, which is exactly right and is a distinction commerce signals alone cannot
 * make.
 *
 * Negative weights are negative here, as they are in the source: B2B-only positioning
 * subtracts from a D2C score rather than vetoing it.
 *
 * Generated from taxonomy/*.yaml — regenerate rather than hand-edit.
 */
export type TaxonomySignal = {
  id: string;
  family: string;
  canonical: string;
  polarity: string;
  strength: string;
  weight: number;
  group: string;
  terms: string[];
};

export const SIGNALS: TaxonomySignal[] = [
  { id: "S04:marketplace_business_model", family: "S04", canonical: "marketplace_business_model", polarity: "supporting", strength: "weak", weight: 6.0, group: "marketplace", terms: ["marketplace platform", "multi-brand marketplace", "third-party sellers", "multiple brands and sellers", "sell on our marketplace", "become a seller"] },
  { id: "S04:retailer_business_model", family: "S04", canonical: "retailer_business_model", polarity: "supporting", strength: "weak", weight: 6.0, group: "retailer", terms: ["authorized retailer", "official retailer", "multi-brand retailer", "we stock multiple brands", "curated multi-brand store"] },
  { id: "C01:mobile_app_presence", family: "C01", canonical: "mobile_app_presence", polarity: "positive", strength: "strong", weight: 15.0, group: "clevertap_mobile", terms: ["mobile app", "download the app", "download our app", "app store", "google play", "in-app"] },
  { id: "C02:repeat_purchase_behavior", family: "C02", canonical: "repeat_purchase_behavior", polarity: "positive", strength: "medium", weight: 10.0, group: "clevertap_retention", terms: ["customer retention", "repeat purchase", "repeat orders", "win-back", "win back", "reactivation", "re-engagement", "post-purchase", "cross-sell", "upsell"] },
  { id: "C03:subscription_replenishment_model", family: "C03", canonical: "subscription_replenishment_model", polarity: "positive", strength: "medium", weight: 10.0, group: "clevertap_subscription", terms: ["replenishment", "subscribe and save", "recurring delivery"] },
  { id: "C04:loyalty_rewards_program", family: "C04", canonical: "loyalty_rewards_program", polarity: "positive", strength: "medium", weight: 10.0, group: "clevertap_loyalty", terms: ["customer loyalty", "loyalty program", "rewards", "membership"] },
  { id: "C05:personalization_recommendations", family: "C05", canonical: "personalization_recommendations", polarity: "positive", strength: "medium", weight: 8.0, group: "clevertap_personalization", terms: ["personalization", "personalised", "personalized", "recommendations"] },
  { id: "C06:audience_segmentation", family: "C06", canonical: "audience_segmentation", polarity: "positive", strength: "medium", weight: 8.0, group: "clevertap_segmentation", terms: ["segmentation", "audience segments", "behavioral targeting"] },
  { id: "C07:crm_lifecycle_marketing", family: "C07", canonical: "crm_lifecycle_marketing", polarity: "positive", strength: "medium", weight: 8.0, group: "clevertap_crm", terms: ["customer engagement", "customer journey", "lifecycle marketing", "crm", "marketing automation", "customer analytics", "customer insights", "customer experience"] },
  { id: "C08:push_notifications", family: "C08", canonical: "push_notifications", polarity: "positive", strength: "medium", weight: 10.0, group: "clevertap_push", terms: ["push notifications", "mobile push", "web push"] },
  { id: "C09:email_marketing", family: "C09", canonical: "email_marketing", polarity: "positive", strength: "weak", weight: 5.0, group: "clevertap_email", terms: ["email marketing"] },
  { id: "C10:sms_whatsapp_rcs_messaging", family: "C10", canonical: "sms_whatsapp_rcs_messaging", polarity: "positive", strength: "weak", weight: 5.0, group: "clevertap_messaging", terms: ["sms", "whatsapp", "rcs", "in-app messaging"] },
  { id: "C11:abandoned_cart_recovery", family: "C11", canonical: "abandoned_cart_recovery", polarity: "positive", strength: "medium", weight: 5.0, group: "clevertap_cart_recovery", terms: ["abandoned cart", "cart recovery", "browse abandonment"] },
  { id: "C12:omnichannel_customer_journeys", family: "C12", canonical: "omnichannel_customer_journeys", polarity: "positive", strength: "weak", weight: 4.0, group: "clevertap_omnichannel", terms: ["omnichannel", "omni-channel", "online and offline"] },
  { id: "C13:customer_accounts", family: "C13", canonical: "customer_accounts", polarity: "positive", strength: "weak", weight: 4.0, group: "clevertap_accounts", terms: ["customer account", "personal account", "my account"] },
  { id: "C14:behavioral_analytics", family: "C14", canonical: "behavioral_analytics", polarity: "positive", strength: "weak", weight: 4.0, group: "clevertap_analytics", terms: ["customer analytics", "behavioral targeting", "customer insights"] },
  { id: "S04:beauty_personal_care", family: "S04", canonical: "beauty_personal_care", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["skincare", "haircare", "makeup", "cosmetics", "grooming", "fragrance", "bath and body", "oral care", "feminine care", "men's personal care"] },
  { id: "S04:fashion_apparel", family: "S04", canonical: "fashion_apparel", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["menswear", "womenswear", "kidswear", "ethnic wear", "western wear", "streetwear", "activewear", "sportswear", "loungewear", "sleepwear", "innerwear", "lingerie", "swimwear"] },
  { id: "S04:footwear", family: "S04", canonical: "footwear", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["sneakers", "running shoes", "sports shoes", "formal shoes", "casual shoes", "sandals", "slippers", "boots", "heels", "flats", "juttis", "mojaris"] },
  { id: "S04:jewelry_accessories", family: "S04", canonical: "jewelry_accessories", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["fine jewelry", "fashion jewelry", "gold jewelry", "silver jewelry", "diamond jewelry", "lab-grown diamond", "necklaces", "earrings", "rings", "bracelets", "watches", "handbags", "wallets", "belts", "sunglasses", "eyewear"] },
  { id: "S04:food_beverage", family: "S04", canonical: "food_beverage", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["snacks", "coffee", "tea", "chocolates", "confectionery", "bakery", "packaged foods", "specialty foods", "healthy foods", "ready-to-eat", "meal kits", "spices", "condiments", "beverages"] },
  { id: "S04:health_wellness", family: "S04", canonical: "health_wellness", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["nutrition", "supplements", "vitamins", "minerals", "protein", "sports nutrition", "probiotics", "wellness", "functional foods", "functional beverages", "fitness", "yoga", "recovery"] },
  { id: "S04:home_living", family: "S04", canonical: "home_living", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["furniture", "home decor", "lighting", "rugs", "furnishings", "bedding", "mattresses", "sleep", "kitchen", "dining", "cookware", "household cleaning", "home fragrance"] },
  { id: "S04:baby_kids", family: "S04", canonical: "baby_kids", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["baby care", "diapers", "wipes", "baby food", "feeding", "strollers", "car seats", "kids clothing", "toys", "games", "educational toys", "books"] },
  { id: "S04:pet_care", family: "S04", canonical: "pet_care", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["pet food", "pet treats", "pet supplements", "pet grooming", "pet toys", "pet beds", "collars", "leashes", "litter", "aquarium products"] },
  { id: "S04:consumer_electronics", family: "S04", canonical: "consumer_electronics", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["phone accessories", "chargers", "power banks", "headphones", "earbuds", "speakers", "wearables", "smart home", "gaming", "cameras", "monitors", "peripherals"] },
  { id: "S04:automotive_consumer_products", family: "S04", canonical: "automotive_consumer_products", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["car accessories", "car care", "detailing", "car fragrance", "dash cams", "phone mounts", "bike accessories", "motorcycle accessories", "riding gear"] },
  { id: "S04:travel_lifestyle", family: "S04", canonical: "travel_lifestyle", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["luggage", "suitcases", "backpacks", "travel accessories", "camping", "hiking", "outdoor gear", "adventure gear"] },
  { id: "S04:luxury_premium", family: "S04", canonical: "luxury_premium", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["luxury fashion", "premium beauty", "fine jewelry", "premium fragrance", "collectibles", "artisanal products", "bespoke products"] },
  { id: "S04:sustainable_eco", family: "S04", canonical: "sustainable_eco", polarity: "supporting", strength: "weak", weight: 2.0, group: "consumer_category", terms: ["sustainable", "eco-friendly", "zero waste", "plastic-free", "reusable", "refillable", "organic", "natural", "vegan", "cruelty-free", "biodegradable", "compostable", "upcycled"] },
  { id: "S04:subscription_consumer_brand", family: "S04", canonical: "subscription_consumer_brand", polarity: "supporting", strength: "medium", weight: 5.0, group: "consumer_category", terms: ["subscription box", "recurring delivery", "subscribe and save", "replenishment", "monthly delivery", "recurring order", "auto-renew", "pause subscription", "skip shipment"] },
  { id: "S04:digital_consumer_service", family: "S04", canonical: "digital_consumer_service", polarity: "supporting", strength: "weak", weight: 3.0, group: "consumer_category", terms: ["consumer app", "fitness app", "meditation app", "education app", "language learning", "streaming", "gaming", "travel app", "ticketing", "food delivery", "consumer marketplace", "creator platform"] },
  { id: "S02:direct_consumer_relationship", family: "S02", canonical: "direct_consumer_relationship", polarity: "positive", strength: "strong", weight: 14.0, group: "consumer_relationship", terms: ["consumer pricing", "consumer checkout", "individual customer", "home delivery", "consumer shipping", "retail purchase", "personal account", "customer account", "reorder", "repeat order", "subscription", "membership", "loyalty", "rewards", "product recommendations", "personalization"] },
  { id: "S09:omnichannel_presence", family: "S09", canonical: "omnichannel_presence", polarity: "supporting", strength: "medium", weight: 8.0, group: "omnichannel", terms: ["omnichannel", "omni-channel", "online and offline", "online + offline", "physical stores", "retail stores", "flagship store", "experience center", "experience centre", "store locator", "offline presence", "retail presence", "shop-in-shop", "quick commerce", "quick-commerce", "modern trade", "general trade"] },
  { id: "S01:explicit_d2c_terminology", family: "S01", canonical: "explicit_d2c_terminology", polarity: "positive", strength: "strong", weight: 15.0, group: "d2c_terminology", terms: ["d2c", "dtc", "d2c brand", "dtc brand", "d2c company", "dtc company", "d2c business", "dtc business", "direct-to-consumer", "direct to consumer", "direct-to-customer", "direct to customer"] },
  { id: "S01:digital_native_terminology", family: "S01", canonical: "digital_native_terminology", polarity: "positive", strength: "medium", weight: 10.0, group: "d2c_terminology", terms: ["digitally native", "digital native", "digitally-native brand", "digital-first", "digital first", "online-first", "online first", "internet-first", "internet-first brand", "internet native", "internet-native", "digital consumer brand", "digital commerce brand"] },
  { id: "S01:consumer_brand_language", family: "S01", canonical: "consumer_brand_language", polarity: "positive", strength: "weak", weight: 5.0, group: "consumer_brand_language", terms: ["consumer brand", "consumer-first brand", "consumer-centric brand", "consumer-focused brand", "new-age consumer brand", "new age consumer brand", "modern consumer brand", "emerging consumer brand", "homegrown brand", "home-grown brand", "challenger brand", "insurgent brand", "independent brand", "indie brand", "premium consumer brand"] },
  { id: "S03:transactional_checkout_flow", family: "S03", canonical: "transactional_checkout_flow", polarity: "positive", strength: "very_strong", weight: 18.0, group: "ecommerce_transaction", terms: ["add to cart", "add to bag", "buy now", "checkout", "proceed to checkout", "place order", "complete order", "payment", "pay now", "delivery address", "shipping address", "quantity", "variant", "in stock", "out of stock", "sold out"] },
  { id: "S03:online_store_presence", family: "S03", canonical: "online_store_presence", polarity: "positive", strength: "strong", weight: 6.0, group: "ecommerce_transaction", terms: ["shop", "store", "online store", "online shop", "ecommerce", "e-commerce", "e commerce", "product catalog", "collections", "wishlist", "shipping", "delivery", "returns", "refund", "exchange", "cash on delivery", "cod", "free shipping", "order tracking", "track order", "gift card", "promo code", "coupon", "discount code"] },
  { id: "S03:generic_ecommerce_wording", family: "S03", canonical: "generic_ecommerce_wording", polarity: "supporting", strength: "weak", weight: 2.0, group: "ecommerce_transaction", terms: ["online shopping", "digital storefront", "shopping experience", "commerce", "retail", "consumer shopping"] },
  { id: "S11:b2b_only_positioning", family: "S11", canonical: "b2b_only_positioning", polarity: "negative", strength: "very_strong", weight: -20.0, group: "negative_b2b", terms: ["b2b only", "business-to-business", "enterprise only", "wholesale only", "industrial supplier", "industrial equipment", "industrial machinery", "oem supplier", "component supplier", "institutional sales", "procurement", "tender", "bulk procurement", "commercial equipment", "corporate procurement", "distribution network"] },
  { id: "S11:wholesale_or_distributor_positioning", family: "S11", canonical: "wholesale_or_distributor_positioning", polarity: "negative", strength: "medium", weight: -10.0, group: "negative_b2b", terms: ["wholesale", "wholesaler", "dealer", "reseller", "distributor", "manufacturer", "factory", "industrial", "commercial", "bulk order", "bulk purchase", "corporate sales", "trade sales", "institutional", "channel partner", "authorized dealer"] },
  { id: "S08:ecommerce_platform_technology", family: "S08", canonical: "ecommerce_platform_technology", polarity: "supporting", strength: "medium", weight: 5.0, group: "technology_stack", terms: ["shopify", "woocommerce", "magento", "adobe commerce", "bigcommerce", "wix stores", "squarespace commerce", "salesforce commerce cloud", "prestashop", "opencart"] },
  { id: "S08:payment_gateway_technology", family: "S08", canonical: "payment_gateway_technology", polarity: "supporting", strength: "medium", weight: 5.0, group: "technology_stack", terms: ["razorpay", "cashfree", "stripe", "payu", "ccavenue", "billdesk", "adyen", "braintree", "checkout.com", "worldpay"] },
  { id: "S08:engagement_crm_technology", family: "S08", canonical: "engagement_crm_technology", polarity: "supporting", strength: "medium", weight: 6.0, group: "technology_stack", terms: ["clevertap", "braze", "moengage", "webengage", "klaviyo", "iterable", "customer.io", "hubspot", "mailchimp", "omnisend", "salesforce marketing cloud"] },
  { id: "S08:loyalty_technology", family: "S08", canonical: "loyalty_technology", polarity: "supporting", strength: "medium", weight: 5.0, group: "technology_stack", terms: ["loyaltylion", "yotpo loyalty", "smile.io", "growave", "rivo", "antavo"] },
  { id: "S08:reviews_technology", family: "S08", canonical: "reviews_technology", polarity: "supporting", strength: "weak", weight: 4.0, group: "technology_stack", terms: ["yotpo", "judge.me", "loox", "reviews.io", "bazaarvoice", "trustpilot"] },
  { id: "S08:personalization_search_technology", family: "S08", canonical: "personalization_search_technology", polarity: "supporting", strength: "medium", weight: 5.0, group: "technology_stack", terms: ["nosto", "dynamic yield", "algolia", "bloomreach", "vwo", "optimizely"] },
  { id: "S08:subscription_technology", family: "S08", canonical: "subscription_technology", polarity: "supporting", strength: "medium", weight: 5.0, group: "technology_stack", terms: ["recharge", "appstle", "skio", "bold subscriptions"] },
];

/** docs/scoring.md §8 — the label shown as confidence. */
export const SCORE_BANDS: Array<{ min: number; max: number; label: string }> = [
  { min: 90, max: 100, label: "Extremely High" },
  { min: 75, max: 89, label: "Very High" },
  { min: 60, max: 74, label: "High" },
  { min: 40, max: 59, label: "Medium" },
  { min: 20, max: 39, label: "Low" },
  { min: 0, max: 19, label: "Very Low" },
];

/** Correlated evidence in one group: the Nth by weight counts at 1/(1 + decay*(N-1)). */
export const INDEPENDENCE_DECAY = 1.0;

/**
 * A wall of weak signals must not manufacture a high score: 75+ needs at least one strong
 * signal AND two independent groups, or it is capped just below.
 */
export const EVIDENCE_FLOOR = { minBandScore: 75, requiresStrength: ["strong", "very_strong"], minIndependentGroups: 2 };
