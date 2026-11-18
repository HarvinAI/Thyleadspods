export type ModuleKey = "data_building" | "inbox" | "inbound" | "target_list" | "dialer";
export type TargetFeature = "command_center" | "team" | "meetings" | "campaigns" | "templates" | "mailboxes" | "leaderboard";

export type CompanyModules = Record<ModuleKey, boolean> & { target_features: Record<TargetFeature, boolean>; all_tabs: boolean };

const CORE_TABS = new Set(["database", "intelligence", "tal", "settings", "billing", "calendar"]);

export const DATA_BUILDING_ONLY = true;
const DATA_BUILDING_TABS = new Set(["database", "intelligence", "settings", "billing"]);
const MEMBER_TABS = new Set(["home", "database", "intelligence"]);

export const MODULES: Array<{ key: ModuleKey; number: number; label: string }> = [
  { key: "data_building", number: 1, label: "Data Building" },
  { key: "inbox", number: 2, label: "Inbox" },
  { key: "inbound", number: 3, label: "Inbound" },
  { key: "target_list", number: 4, label: "Target List" },
  { key: "dialer", number: 5, label: "Dialer" },
];

export const TARGET_FEATURES: Array<{ key: TargetFeature; label: string }> = [
  { key: "command_center", label: "Command Center" },
  { key: "team", label: "Team" },
  { key: "meetings", label: "Meetings" },
  { key: "campaigns", label: "Campaigns" },
  { key: "templates", label: "Templates" },
  { key: "mailboxes", label: "Mailboxes" },
  { key: "leaderboard", label: "Leaderboard" },
];

export function resolveModules(raw: unknown): CompanyModules {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const on = (v: unknown) => v !== false;
  const unlocked = (v: unknown) => v === true;
  const tf = r.target_features && typeof r.target_features === "object" ? (r.target_features as Record<string, unknown>) : {};
  return {
    data_building: on(r.data_building),
    inbox: unlocked(r.inbox),
    inbound: unlocked(r.inbound),
    target_list: on(r.target_list),
    dialer: unlocked(r.dialer),
    target_features: Object.fromEntries(TARGET_FEATURES.map((f) => [f.key, unlocked(tf[f.key])])) as Record<TargetFeature, boolean>,
    all_tabs: unlocked(r.all_tabs),
  };
}

export function cleanModules(raw: unknown): CompanyModules {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const tf = r.target_features && typeof r.target_features === "object" ? (r.target_features as Record<string, unknown>) : {};
  return {
    data_building: r.data_building === true,
    inbox: r.inbox === true,
    inbound: r.inbound === true,
    target_list: r.target_list === true,
    dialer: r.dialer === true,
    target_features: Object.fromEntries(TARGET_FEATURES.map((f) => [f.key, tf[f.key] === true])) as Record<TargetFeature, boolean>,
    all_tabs: r.all_tabs === true,
  };
}

const feature = (m: CompanyModules, f: TargetFeature) => m.target_list && m.target_features[f];

const NAV_RULES: Record<string, (m: CompanyModules) => boolean> = {
  command: (m) => feature(m, "command_center"),
  team: (m) => feature(m, "team"),
  meetings: (m) => feature(m, "meetings"),
  campaigns: (m) => feature(m, "campaigns"),
  templates: (m) => feature(m, "templates"),
  mailboxes: (m) => feature(m, "mailboxes"),
  leaderboard: (m) => feature(m, "leaderboard"),
  tal: (m) => m.target_list,
  inbox: (m) => m.inbox,
  inbound: (m) => m.inbound,
  database: (m) => m.data_building,
  intelligence: (m) => m.data_building,
  dialer: (m) => m.dialer,
  calling: (m) => m.dialer,
  home: (m) => m.target_list,
  tasks: (m) => m.target_list,
  performance: (m) => m.target_list,
  workspaces: (m) => m.target_list,
  calendar: (m) => feature(m, "meetings"),
  opportunities: (m) => feature(m, "meetings"),
  feedback: (m) => feature(m, "meetings"),
  aePerformance: (m) => feature(m, "meetings"),
};

export function navAllowed(m: CompanyModules | null | undefined, key: string, role = ""): boolean {
  if (!m) return true;
  if (DATA_BUILDING_ONLY && role === "sdr") return MEMBER_TABS.has(key);
  if (DATA_BUILDING_ONLY && !DATA_BUILDING_TABS.has(key)) return false;
  if (!m.all_tabs && !CORE_TABS.has(key)) return false;
  const rule = NAV_RULES[key];
  return rule ? rule(m) : true;
}

const PATH_RULES: Array<{ prefixes: string[]; key: string; exact?: boolean }> = [
  { prefixes: ["/ae/opportunities", "/ae/accounts", "/ae/signals"], key: "opportunities" },
  { prefixes: ["/ae/feedback"], key: "feedback" },
  { prefixes: ["/ae/performance"], key: "aePerformance" },
  { prefixes: ["/ae/workspaces"], key: "workspaces" },
  { prefixes: ["/ae/tasks", "/tasks"], key: "tasks" },
  { prefixes: ["/performance"], key: "performance" },
  { prefixes: ["/ae"], key: "calendar", exact: true },
  { prefixes: ["/command-center"], key: "command" },
  { prefixes: ["/team"], key: "team" },
  { prefixes: ["/meetings", "/ae/meetings"], key: "meetings" },
  { prefixes: ["/campaigns"], key: "campaigns" },
  { prefixes: ["/templates"], key: "templates" },
  { prefixes: ["/mailboxes"], key: "mailboxes" },
  { prefixes: ["/leaderboard"], key: "leaderboard" },
  { prefixes: ["/active-tal"], key: "tal" },
  { prefixes: ["/inbox", "/ae/inbox"], key: "inbox" },
  { prefixes: ["/inbound"], key: "inbound" },
  { prefixes: ["/signals"], key: "intelligence" },
  { prefixes: ["/data-building", "/accounts", "/leads", "/watchlists"], key: "database" },
  { prefixes: ["/dialer", "/ae/dialer"], key: "dialer" },
  { prefixes: ["/calling", "/ae/calling"], key: "calling" },
];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function campaignsAllowed(m: CompanyModules | null | undefined, role = ""): boolean {
  if (DATA_BUILDING_ONLY) return false;
  return navAllowed(m, "campaigns", role);
}

export function pathAllowed(m: CompanyModules | null | undefined, pathname: string, role = ""): boolean {
  if (!m) return true;
  const path = (pathname || "/").split("?")[0];
  if (DATA_BUILDING_ONLY && role === "sdr" && path.startsWith("/accounts/")) return true;
  for (const rule of PATH_RULES) {
    if (rule.prefixes.some((p) => (rule.exact ? path === p : under(path, p)))) return navAllowed(m, rule.key, role);
  }
  return true;
}
