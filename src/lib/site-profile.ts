import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { countryName } from "@/lib/enterprise/countries";
import { isLlmLive, llm } from "@/lib/onboarding/llm";
import { SITE_CATEGORIES } from "@/lib/site-categories";
import {
  APP_PRESENCE, BUSINESS_MODELS, appLinks, offlineStoresText, pageText, parseJson, pick, regionText,
  type HarvestFacts, type PageSignals, type SiteFacts,
} from "@/lib/site-profile-core";

const VERSION = 1;
const TTL_MS = 30 * 24 * 3600_000;

const SiteProfileSchema = new Schema({
  domain: { type: String, required: true, unique: true },
  version: { type: Number, default: VERSION },
  facts: { type: Schema.Types.Mixed, default: {} },
  harvest: { type: Schema.Types.Mixed, default: null },
  model: { type: String, default: "" },
}, { timestamps: true, collection: "site_profiles" });

type ProfileDoc = { domain: string; version: number; facts: SiteFacts; harvest: HarvestFacts | null; updatedAt: Date };

const SiteProfile = (mongoose.models.SiteProfile as mongoose.Model<ProfileDoc>) || mongoose.model<ProfileDoc>("SiteProfile", SiteProfileSchema);

export async function harvestFacts(domain: string): Promise<HarvestFacts | null> {
  if (!harvestDbConfigured() || !domain) return null;
  try {
    const MC = await masterCompanies();
    const rows = await MC.find({ domain }).select("name industry about specialties size employeesOnLinkedin hq.countryCode hq.city type")
      .sort({ employeesOnLinkedin: -1 }).limit(5).maxTimeMS(3000)
      .lean<Array<{ name?: string; industry?: string; about?: string; specialties?: string[]; size?: string; employeesOnLinkedin?: number | null; hq?: { countryCode?: string; city?: string }; type?: string }>>();
    const r = rows.find((x) => !/self-employed/i.test(x.type || "")) || rows[0];
    if (!r) return null;
    return {
      name: r.name || "", industry: r.industry || "", about: (r.about || "").slice(0, 900), specialties: (r.specialties || []).slice(0, 12),
      size: r.size || "", employees: typeof r.employeesOnLinkedin === "number" ? r.employeesOnLinkedin : null,
      country: r.hq?.countryCode ? countryName(r.hq.countryCode) : "", city: r.hq?.city || "",
    };
  } catch {
    return null;
  }
}

const SYSTEM = `You describe what a company is, for a sales team looking at its website. Be accurate: a wrong answer is worse than "Unknown".

Use, in order of trust: the company database record (real LinkedIn data), the page's own title, description and headings, the app-store links found on the page, then your own knowledge of the brand. Classify the company by what it does for its customers, never by its website technology. If the page is a login, captcha, cookie or error page, ignore its text and rely on the record and your knowledge.

Return ONLY minified JSON with these keys:
- "name": the company's proper name with correct casing (never the domain or a slogan).
- "knownFor": one plain sentence, at most 90 characters, saying what the company is known for (e.g. "Code hosting and collaboration platform for software developers").
- "category": exactly one value from the CATEGORY LIST.
- "subCategory": 2-4 specific words for its main product or service (e.g. "Code Hosting & Version Control", "Running Shoes", "Payment Gateway").
- "businessModel": exactly one of: ${BUSINESS_MODELS.join(" | ")}.
- "appPresence": exactly one of: ${APP_PRESENCE.join(" | ")}. Use the app-store links when present; otherwise your knowledge; "Unknown" if unsure.
- "sellsInPhysicalStores": "yes" if the company runs its own physical retail stores or outlets, "no" if it doesn't, "unknown" if unsure.
- "storeCount": rough number of its own physical stores (e.g. "100+", "21-50") only if you are confident, else "".
- "region": the main market it serves: one country name (e.g. "India", "United States") or "Global".`;

export async function classify(domain: string, sig: PageSignals, harvest: HarvestFacts | null): Promise<Record<string, unknown> | null> {
  if (!isLlmLive()) return null;
  const page = pageText(sig);
  const apps = appLinks(sig);
  const record = harvest
    ? [`name: ${harvest.name}`, harvest.industry && `LinkedIn industry: ${harvest.industry}`, harvest.country && `HQ: ${[harvest.city, harvest.country].filter(Boolean).join(", ")}`,
      harvest.employees !== null ? `employees on LinkedIn: ${harvest.employees}` : harvest.size && `size: ${harvest.size}`,
      harvest.specialties.length && `specialties: ${harvest.specialties.join(", ")}`, harvest.about && `about: ${harvest.about}`].filter(Boolean).join("\n")
    : "not in the database";
  const user = `DOMAIN: ${domain}

COMPANY DATABASE RECORD:
${record}

PAGE:
title: ${page.title || "(none)"}
description: ${page.description || "(none)"}
headings: ${page.headings.join(" | ") || "(none)"}
text: ${page.text || "(none)"}

APP-STORE LINKS ON THE PAGE: iOS ${apps.ios ? "yes" : "no"}, Android ${apps.android ? "yes" : "no"}

CATEGORY LIST: ${SITE_CATEGORIES.join(" | ")}`;
  const out = await llm({ system: SYSTEM, user, jsonOnly: true, maxTokens: 600, mockOutput: "{}", model: "haiku", timeoutMs: 25_000 });
  if (out.error || !out.isLive) return null;
  return parseJson(out.text);
}

export async function siteProfile(domain: string, sig: PageSignals, engine: { offlineStores?: string; region?: string }): Promise<{ facts: SiteFacts; harvest: HarvestFacts | null; cached: boolean; live: boolean }> {
  await connectDB();
  const hit = await SiteProfile.findOne({ domain }).lean<ProfileDoc | null>();
  if (hit && hit.version === VERSION && Date.now() - new Date(hit.updatedAt).getTime() < TTL_MS) {
    return { facts: hit.facts, harvest: hit.harvest, cached: true, live: true };
  }
  const harvest = await harvestFacts(domain);
  const j = await classify(domain, sig, harvest);
  const apps = appLinks(sig);
  const country = harvest?.country || "";
  if (!j) {
    return {
      facts: {
        name: harvest?.name || "", knownFor: "", category: harvest?.industry || "Unknown", subCategory: "Unknown", businessModel: "Unknown",
        appPresence: apps.ios && apps.android ? "iOS & Android" : apps.ios ? "iOS only" : apps.android ? "Android only" : "Unknown",
        offlineStores: offlineStoresText("unknown", "", engine.offlineStores || ""), region: regionText(engine.region || "", country),
      },
      harvest, cached: false, live: false,
    };
  }
  const appFromPage = apps.ios && apps.android ? "iOS & Android" : "";
  const facts: SiteFacts = {
    name: String(j.name || harvest?.name || "").slice(0, 80),
    knownFor: String(j.knownFor || "").slice(0, 140),
    category: pick(j.category, SITE_CATEGORIES, "Unknown"),
    subCategory: String(j.subCategory || "Unknown").slice(0, 60),
    businessModel: pick(j.businessModel, BUSINESS_MODELS, "Unknown"),
    appPresence: appFromPage || pick(j.appPresence, APP_PRESENCE, "Unknown"),
    offlineStores: offlineStoresText(String(j.sellsInPhysicalStores || "unknown").toLowerCase(), String(j.storeCount || ""), engine.offlineStores || ""),
    region: regionText(String(j.region || ""), country),
  };
  await SiteProfile.updateOne({ domain }, { $set: { version: VERSION, facts, harvest, model: "haiku" } }, { upsert: true }).catch(() => undefined);
  return { facts, harvest, cached: false, live: true };
}
