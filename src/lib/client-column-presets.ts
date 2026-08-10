// Per-client expected column presets for the import format (Data Building AND the
// Verified Database). Each client's accounts + leads sheets have a fixed, ordered
// set of columns; the import modal shows these as a table and the download template
// mirrors them exactly. Order is significant and must be preserved.
//
// `c(label)` = MANDATORY column (cannot be unselected; rows missing it are rejected
// on import). `o(label)` = optional (user may include/exclude; never blocks import).

export type PresetColumn = { key: string; label: string; optional: boolean };

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
const c = (label: string, optional = false): PresetColumn => ({ key: slug(label), label, optional });
const o = (label: string): PresetColumn => c(label, true);

// ── Accounts presets ──────────────────────────────────────────────────────────
// Standard/unknown clients: Company Name, Domain, Category are the required core.
const ACC_DEFAULT: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  o("Country"), o("State"), o("Employee Count"),
];

// Thyleads mandatory: Company Name, Domain, Category, Company LinkedIn, Location, Funding.
const ACC_THYLEADS: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Company LinkedIn"), c("Location or Geography"), o("India Headquarters"), c("Funding (in millions)"),
  o("Funding Status"), o("Priority"),
];

// CleverTap mandatory: Company Name, Domain, Category, App Presence, MAU.
const ACC_CLEVERTAP: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  o("Country"), o("State"), c("App Presence"), o("Employee Count"), c("MAU (Monthly Active Users)"),
];

// VWO mandatory: Company Name, Domain, Category, Country, MAU.
const ACC_VWO: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Country"), o("State"), o("Employee Count"), c("MAU (Monthly Active Users)"),
];

// CleverTap C4S mandatory: Company Name, Domain, Category, Country, MAU.
const ACC_CLEVERTAP_C4S: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Country"), o("State"), o("Employee Count"), o("App Presence"), o("Cart Presence"), c("MAU (Monthly Active Users)"),
];

// Akamai mandatory: Company Name, Domain, Category, Country, Annual Revenue.
const ACC_AKAMAI: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Country"), o("Employee Count"), o("Twitter URL"), c("Annual Revenue"),
];

// Xflow ITES mandatory: Company Name, Domain, Category.
const ACC_XFLOW: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  o("Country"), o("State"), o("Employee Count"), o("Criteria"),
];

// Creatium mandatory: Company Name, Domain, Category, Country, Employee Count.
const ACC_CREATIUM: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Country"), o("State"), c("Employee Count"),
];

// Nova mandatory: Company Name, Domain, Category, Country, Annual Revenue.
const ACC_NOVA: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
  c("Country"), o("State"), o("Employee Count"), c("Annual Revenue"),
];

// Onecap mandatory: Company Name, Domain, Category.
const ACC_ONECAP: PresetColumn[] = [
  c("Company Name"), o("Website"), c("Domain"), c("Category or Segment"), o("Subcategory or Sub-segment"),
];

// ── Lead presets ──────────────────────────────────────────────────────────────
// Every client's leads share the same mandatory core: Full Name, First/Last Name,
// Email, Job Title, Contact LinkedIn, Company Name, Domain. Website and Company
// LinkedIn are optional (Company LinkedIn can be mapped from the account).
const LEAD_DEFAULT: PresetColumn[] = [
  c("Full Name"), c("First Name"), c("Last Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), o("Website"), o("Company LinkedIn"), c("Domain"),
];

const LEAD_CLEVERTAP_C4S: PresetColumn[] = [
  ...LEAD_DEFAULT.map((x) => ({ ...x })), o("Employees"),
];

const LEAD_XFLOW: PresetColumn[] = [
  c("Full Name"), c("Last Name"), c("First Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), o("Website"), o("Company LinkedIn"), c("Domain"),
];

const LEAD_AKAMAI: PresetColumn[] = [
  c("Full Name"), c("First Name"), c("Last Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), o("Website"), o("Company LinkedIn"), c("Domain"),
  o("Phone Number"), o("Secondary Phone Number"), o("Seniority"), o("Department"), o("Sub-department"),
  o("Employee Count"), o("Twitter URL"), o("City"), o("State"), o("Country"),
  o("Company Address"), o("Company City"), o("Company Country"), o("Company Phone Number"),
  o("Annual Revenue"), o("Total Funding"), o("Latest Funding"), o("Subsidiary Of Organization"),
  o("SIC Code"), o("NAICS Code"), o("Secondary Email"),
];

type Preset = { key: string; label: string; accounts: PresetColumn[]; leads: PresetColumn[] };

// Named presets. The catch-all default is the "Normal Clients" / Standard set.
const PRESETS: Preset[] = [
  { key: "clevertap_c4s", label: "CleverTap C4S", accounts: ACC_CLEVERTAP_C4S, leads: LEAD_CLEVERTAP_C4S },
  { key: "clevertap", label: "CleverTap", accounts: ACC_CLEVERTAP, leads: LEAD_DEFAULT },
  { key: "vwo", label: "VWO", accounts: ACC_VWO, leads: LEAD_DEFAULT },
  { key: "akamai", label: "Akamai", accounts: ACC_AKAMAI, leads: LEAD_AKAMAI },
  { key: "xflow", label: "Xflow ITES", accounts: ACC_XFLOW, leads: LEAD_XFLOW },
  { key: "creatium", label: "Creatium", accounts: ACC_CREATIUM, leads: LEAD_DEFAULT },
  { key: "nova", label: "Nova", accounts: ACC_NOVA, leads: LEAD_DEFAULT },
  { key: "onecap", label: "Onecap", accounts: ACC_ONECAP, leads: LEAD_DEFAULT },
  { key: "thyleads", label: "Thyleads", accounts: ACC_THYLEADS, leads: LEAD_DEFAULT },
];

const DEFAULT_PRESET: Preset = { key: "default", label: "Standard", accounts: ACC_DEFAULT, leads: LEAD_DEFAULT };

function normalize(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function resolvePreset(clientName: string): Preset {
  const n = normalize(clientName);
  if (!n) return DEFAULT_PRESET;
  if (n.includes("thyleads")) return PRESETS.find((p) => p.key === "thyleads")!;
  // C4S must be checked before the plain CleverTap match.
  if (n.includes("c4s")) return PRESETS.find((p) => p.key === "clevertap_c4s")!;
  if (n.includes("clevertap") || n.includes("clevatap")) return PRESETS.find((p) => p.key === "clevertap")!;
  if (n.includes("vwo")) return PRESETS.find((p) => p.key === "vwo")!;
  if (n.includes("akamai")) return PRESETS.find((p) => p.key === "akamai")!;
  if (n.includes("xflow")) return PRESETS.find((p) => p.key === "xflow")!;
  if (n.includes("creatium")) return PRESETS.find((p) => p.key === "creatium")!;
  if (n.includes("nova")) return PRESETS.find((p) => p.key === "nova")!;
  if (n.includes("onecap")) return PRESETS.find((p) => p.key === "onecap")!;
  return DEFAULT_PRESET;
}

export function presetColumns(clientName: string, kind: "accounts" | "leads"): { columns: PresetColumn[]; presetKey: string; presetLabel: string } {
  const p = resolvePreset(clientName);
  return { columns: kind === "accounts" ? p.accounts : p.leads, presetKey: p.key, presetLabel: p.label };
}
