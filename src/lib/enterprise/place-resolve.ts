import data from "@/lib/enterprise/place-resolve-data.json";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";

type City = { cc: string; state: string; name: string; spellings: string[]; n: number };
export type Place = { cc: string; label: string; cities: string[] };

const norm = (s: string) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const CITIES: City[] = (data.cities as Array<[string, string, string, string[], number]>).map(([cc, state, name, spellings, n]) => ({ cc, state, name, spellings, n }));

const ALIAS: Record<string, string> = {
  bangalore: "bengaluru", gurgaon: "gurugram", bombay: "mumbai", madras: "chennai", calcutta: "kolkata", mysore: "mysuru", mangalore: "mangaluru",
  trivandrum: "thiruvananthapuram", baroda: "vadodara", poona: "pune", cochin: "kochi", pondicherry: "puducherry", belgaum: "belagavi", hubli: "hubballi",
  allahabad: "prayagraj", benares: "varanasi", nyc: "new york", "new york city": "new york", sf: "san francisco", saigon: "ho chi minh city",
  orissa: "odisha", "nct of delhi": "delhi",
};

const GROUPS: Record<string, { cc: string; label: string; cities: string[] }> = {
  "delhi ncr": { cc: "IN", label: "Delhi NCR, India", cities: ["delhi", "new delhi", "gurugram", "noida", "greater noida", "ghaziabad", "faridabad"] },
  ncr: { cc: "IN", label: "Delhi NCR, India", cities: ["delhi", "new delhi", "gurugram", "noida", "greater noida", "ghaziabad", "faridabad"] },
  "bay area": { cc: "US", label: "San Francisco Bay Area, United States", cities: ["san francisco", "san jose", "oakland", "palo alto", "mountain view", "sunnyvale", "santa clara", "menlo park", "redwood city", "san mateo", "fremont", "berkeley", "cupertino", "south san francisco"] },
  "san francisco bay area": { cc: "US", label: "San Francisco Bay Area, United States", cities: ["san francisco", "san jose", "oakland", "palo alto", "mountain view", "sunnyvale", "santa clara", "menlo park", "redwood city", "san mateo", "fremont", "berkeley", "cupertino", "south san francisco"] },
};

let index: { city: Map<string, City[]>; state: Map<string, City[]> } | null = null;
function idx() {
  if (index) return index;
  const city = new Map<string, City[]>(), state = new Map<string, City[]>();
  const add = (m: Map<string, City[]>, k: string, c: City) => { if (!k) return; const l = m.get(k) || []; if (!l.includes(c)) l.push(c); m.set(k, l); };
  for (const c of CITIES) {
    add(city, norm(c.name), c);
    for (const s of c.spellings) add(city, norm(s), c);
    add(state, norm(c.state), c);
  }
  index = { city, state };
  return index;
}

const countryLabel = (cc: string) => COUNTRIES.find((c) => c.code === cc)?.name || cc;
const key = (s: string) => { const k = norm(s); return ALIAS[k] || k; };

export function resolvePlace(text: string): Place | null {
  const parts = String(text || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const last = parts.length > 1 ? countryCode(parts[parts.length - 1]) : "";
  const head = parts.slice(0, last ? -1 : undefined);
  if (head.length === 0) return null;
  const first = key(head[0]);
  const stateHint = head.length > 1 ? key(head[1]) : "";
  const group = GROUPS[first];
  if (group && (!last || last === group.cc)) {
    const set = new Set<string>();
    for (const g of group.cities) for (const c of idx().city.get(g) || []) if (c.cc === group.cc) c.spellings.forEach((s) => set.add(s));
    return set.size ? { cc: group.cc, label: group.label, cities: Array.from(set) } : null;
  }
  const cities = (idx().city.get(first) || []).filter((c) => (!last || c.cc === last) && (!stateHint || key(c.state) === stateHint));
  const stateSize = (idx().state.get(first) || []).filter((c) => !last || c.cc === last).reduce((n, c) => n + c.n, 0);
  const citySize = cities.reduce((n, c) => n + c.n, 0);
  if (cities.length && !(head.length === 1 && stateSize > citySize * 2)) {
    const best = cities.slice().sort((a, b) => b.n - a.n)[0];
    const same = cities.filter((c) => c.cc === best.cc);
    return { cc: best.cc, label: [best.name, best.state, countryLabel(best.cc)].filter(Boolean).join(", "), cities: Array.from(new Set(same.flatMap((c) => c.spellings))) };
  }
  const inState = (idx().state.get(first) || []).filter((c) => !last || c.cc === last);
  if (inState.length) {
    const byCc = new Map<string, number>();
    for (const c of inState) byCc.set(c.cc, (byCc.get(c.cc) || 0) + c.n);
    const cc = Array.from(byCc.entries()).sort((a, b) => b[1] - a[1])[0][0];
    const list = inState.filter((c) => c.cc === cc);
    return { cc, label: `${list[0].state}, ${countryLabel(cc)}`, cities: Array.from(new Set(list.flatMap((c) => c.spellings))) };
  }
  return null;
}

export function cityMatches(places: Place[], cc: string, city: string): boolean {
  const k = norm(city);
  return places.some((p) => p.cc === cc && p.cities.some((s) => norm(s) === k));
}
