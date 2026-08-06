// Per-client expected column presets for the import format (Data Building AND the
// Verified Database). Each client's accounts + leads sheets have a fixed, ordered
// set of columns; the import modal shows these as a table and the download template
// mirrors them exactly. Order is significant and must be preserved.

export type PresetColumn = { key: string; label: string; optional: boolean };

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
const c = (label: string, optional = false): PresetColumn => ({ key: slug(label), label, optional });

// ── Accounts presets ──────────────────────────────────────────────────────────
const ACC_DEFAULT: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"),
];

// Thyleads (the 11-column funding/India-HQ set).
const ACC_THYLEADS: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Company LinkedIn"), c("Location or Geography"), c("India Headquarters"), c("Funding (in millions)"),
  c("Funding Status"), c("Priority"),
];

const ACC_CLEVERTAP: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("App Presence"), c("Employee Count"), c("MAU (Monthly Active Users)"),
];

const ACC_VWO: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"), c("MAU (Monthly Active Users)"),
];

const ACC_CLEVERTAP_C4S: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"), c("App Presence"), c("Cart Presence"), c("MAU (Monthly Active Users)"),
];

const ACC_AKAMAI: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("Employee Count"), c("Twitter URL"), c("Annual Revenue"),
];

const ACC_XFLOW: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"), c("Criteria"),
];

const ACC_CREATIUM: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"),
];

const ACC_NOVA: PresetColumn[] = [
  c("Company Name"), c("Website"), c("Domain"), c("Category or Segment"), c("Subcategory or Sub-segment"),
  c("Country"), c("State"), c("Employee Count"), c("Annual Revenue"),
];

// ── Lead presets ──────────────────────────────────────────────────────────────
const LEAD_DEFAULT: PresetColumn[] = [
  c("Full Name"), c("First Name"), c("Last Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), c("Website"), c("Company LinkedIn", true), c("Domain"),
];

const LEAD_CLEVERTAP_C4S: PresetColumn[] = [
  ...LEAD_DEFAULT.map((x) => ({ ...x })), c("Employees"),
];

const LEAD_XFLOW: PresetColumn[] = [
  c("Full Name"), c("Last Name"), c("First Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), c("Website"), c("Company LinkedIn", true), c("Domain"),
];

const LEAD_AKAMAI: PresetColumn[] = [
  c("Full Name"), c("First Name"), c("Last Name"), c("Email"), c("Job Title"), c("Contact LinkedIn"),
  c("Company Name"), c("Website"), c("Company LinkedIn", true), c("Domain"),
  c("Phone Number"), c("Secondary Phone Number"), c("Seniority"), c("Department"), c("Sub-department"),
  c("Employee Count"), c("Twitter URL"), c("City"), c("State"), c("Country"),
  c("Company Address"), c("Company City"), c("Company Country"), c("Company Phone Number"),
  c("Annual Revenue"), c("Total Funding"), c("Latest Funding"), c("Subsidiary Of"), c("Subsidiary Of Organization"),
  c("SIC Code"), c("NAICS Code"), c("Secondary Email"),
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
  return DEFAULT_PRESET;
}

export function presetColumns(clientName: string, kind: "accounts" | "leads"): { columns: PresetColumn[]; presetKey: string; presetLabel: string } {
  const p = resolvePreset(clientName);
  return { columns: kind === "accounts" ? p.accounts : p.leads, presetKey: p.key, presetLabel: p.label };
}
