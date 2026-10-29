import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { countryName } from "@/lib/enterprise/countries";
import { isLlmLive, llm } from "@/lib/onboarding/llm";

const IN_STATES: Record<string, string> = {
  AN: "Andaman and Nicobar Islands", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CH: "Chandigarh", CT: "Chhattisgarh", CG: "Chhattisgarh",
  DN: "Dadra and Nagar Haveli and Daman and Diu", DD: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi", GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh",
  JK: "Jammu and Kashmir", JH: "Jharkhand", KA: "Karnataka", KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep", MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur",
  ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland", OR: "Odisha", OD: "Odisha", PY: "Puducherry", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu",
  TG: "Telangana", TS: "Telangana", TR: "Tripura", UP: "Uttar Pradesh", UT: "Uttarakhand", UK: "Uttarakhand", WB: "West Bengal",
};

const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida",
  GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const STATE_NAMES: Record<string, Record<string, string>> = { IN: IN_STATES, US: US_STATES };

const CITY_EN: Record<string, string> = {
  "बेंगालुरू": "Bengaluru", "बेंगलुरु": "Bengaluru", "बेंगलूरु": "Bengaluru", "बंगलौर": "Bengaluru", "बैंगलोर": "Bengaluru", "ಬೆಂಗಳೂರು": "Bengaluru", "بنگلور": "Bengaluru", "بنگلورو": "Bengaluru",
  "मुंबई": "Mumbai", "मुम्बई": "Mumbai", "ممبئی": "Mumbai", "मुंबई उपनगर": "Mumbai",
  "नई दिल्ली": "New Delhi", "नयी दिल्ली": "New Delhi", "दिल्ली": "Delhi", "نئی دہلی": "New Delhi", "دہلی": "Delhi",
  "हैदराबाद": "Hyderabad", "حیدرآباد": "Hyderabad", "హైదరాబాద్": "Hyderabad",
  "चेन्नई": "Chennai", "சென்னை": "Chennai", "چنئی": "Chennai",
  "कोलकाता": "Kolkata", "কলকাতা": "Kolkata", "کولکاتا": "Kolkata",
  "पुणे": "Pune", "پونے": "Pune", "अहमदाबाद": "Ahmedabad", "અમદાવાદ": "Ahmedabad", "احمد آباد": "Ahmedabad",
  "गुरुग्राम": "Gurugram", "गुड़गांव": "Gurugram", "गुडगाँव": "Gurugram", "گڑگاؤں": "Gurugram", "नोएडा": "Noida", "نوئیڈا": "Noida",
  "जयपुर": "Jaipur", "लखनऊ": "Lucknow", "لکھنؤ": "Lucknow", "कोच्चि": "Kochi", "കൊച്ചി": "Kochi", "इंदौर": "Indore", "चंडीगढ़": "Chandigarh", "सूरत": "Surat",
  "भोपाल": "Bhopal", "नागपुर": "Nagpur", "वडोदरा": "Vadodara", "कोयंबटूर": "Coimbatore", "கோயம்புத்தூர்": "Coimbatore", "विशाखापत्तनम": "Visakhapatnam", "पटना": "Patna",
  "मैसूर": "Mysuru", "ಮೈಸೂರು": "Mysuru", "मंगलौर": "Mangaluru", "ठाणे": "Thane", "नवी मुंबई": "Navi Mumbai", "गाज़ियाबाद": "Ghaziabad", "फरीदाबाद": "Faridabad",
  "کراچی": "Karachi", "لاہور": "Lahore", "اسلام آباد": "Islamabad", "دبئی": "Dubai", "دبي": "Dubai", "अबू धाबी": "Abu Dhabi", "ڈھاکہ": "Dhaka", "ঢাকা": "Dhaka",
};

const LATIN = /^[\p{Script=Latin}\p{N}\s.,'’()&/-]*$/u;
export const isLatin = (s: string) => LATIN.test(String(s || ""));

const PlaceNameSchema = new Schema({ native: { type: String, required: true, unique: true }, english: { type: String, default: "" } }, { timestamps: true });
const PlaceName = (mongoose.models.PlaceName as mongoose.Model<mongoose.InferSchemaType<typeof PlaceNameSchema>>) || mongoose.model("PlaceName", PlaceNameSchema);
const memo = new Map<string, string>();

export function stateName(code: string, country: string) {
  const c = String(code || "").trim();
  if (!c) return "";
  return STATE_NAMES[String(country || "").toUpperCase()]?.[c.toUpperCase()] || c;
}

export async function englishPlaces(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const todo: string[] = [];
  for (const raw of names) {
    const n = String(raw || "").trim();
    if (!n || out.has(n)) continue;
    if (isLatin(n)) { out.set(n, n); continue; }
    const hit = CITY_EN[n] || memo.get(n);
    if (hit) { out.set(n, hit); continue; }
    todo.push(n);
  }
  if (!todo.length) return out;
  const cached = await connectDB().then(() => PlaceName.find({ native: { $in: todo } }).lean<Array<{ native: string; english: string }>>()).catch(() => []);
  for (const c of cached) if (c.english) { out.set(c.native, c.english); memo.set(c.native, c.english); }
  const left = todo.filter((n) => !out.has(n));
  if (left.length && isLlmLive()) {
    const r = await llm({
      model: "haiku", maxTokens: 800, jsonOnly: true, mockOutput: "{}",
      system: "You convert place names written in non-Latin scripts to their standard English names (e.g. बेंगालुरू -> Bengaluru, ممبئی -> Mumbai). Return only JSON.",
      user: `Return {"<original>": "<English name>"} for each:\n${left.map((n) => `- ${n}`).join("\n")}`,
    });
    if (!r.error) {
      try {
        const j = JSON.parse(r.text.slice(r.text.indexOf("{"), r.text.lastIndexOf("}") + 1)) as Record<string, unknown>;
        for (const n of left) {
          const en = String(j[n] || "").trim();
          if (en && isLatin(en)) {
            out.set(n, en);
            memo.set(n, en);
            await PlaceName.updateOne({ native: n }, { $set: { english: en } }, { upsert: true }).catch(() => undefined);
          }
        }
      } catch {}
    }
  }
  return out;
}

export type PlaceParts = { city: string; state: string; country: string };

export async function placeParts(loc: { city?: string | null; state_code?: string | null; state?: string | null; country_code?: string | null } | null | undefined): Promise<PlaceParts> {
  const cc = String(loc?.country_code || "").toUpperCase();
  const rawCity = String(loc?.city || "").trim();
  const en = rawCity ? (await englishPlaces([rawCity])).get(rawCity) || "" : "";
  const rawState = String(loc?.state || "").trim();
  const state = rawState && isLatin(rawState) ? rawState : stateName(String(loc?.state_code || ""), cc);
  return { city: en, state, country: cc ? countryName(cc) : "" };
}

export const joinPlace = (p: PlaceParts) => [p.city, p.state, p.country].filter(Boolean).join(", ");

export async function fixLocationText(text: string): Promise<{ location: string; parts: PlaceParts } | null> {
  const bits = String(text || "").split(",").map((b) => b.trim()).filter(Boolean);
  if (!bits.length) return null;
  const city = bits[0];
  const country = bits.length >= 2 ? bits[bits.length - 1] : "";
  const stateRaw = bits.length >= 3 ? bits.slice(1, -1).join(", ") : "";
  const map = await englishPlaces([city, stateRaw, country]);
  const cc = country.toLowerCase() === "india" ? "IN" : /united states|usa/i.test(country) ? "US" : "";
  const state = /^[A-Z]{2}$/.test(stateRaw) ? stateName(stateRaw, cc) : map.get(stateRaw) || "";
  const parts = { city: map.get(city) || "", state: isLatin(state) ? state : "", country: map.get(country) || "" };
  return { location: joinPlace(parts), parts };
}
