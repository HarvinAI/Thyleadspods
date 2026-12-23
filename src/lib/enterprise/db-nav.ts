import { Activity, Ban, Building2, Compass, FileUp, LayoutDashboard, ListChecks, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type DbSub = { key: string; label: string; icon: LucideIcon; href: string };
export type DbSection = { tab: string; label: string; icon: LucideIcon; sub: string; subs?: DbSub[]; navHidden?: boolean };

export const BUILD_SUBS: DbSub[] = [
  { key: "scratch", label: "Find companies", icon: Search, href: "/data-building/build" },
  { key: "upload", label: "Enrich a list", icon: FileUp, href: "/data-building/build?how=upload" },
];

export const subOf = (section: string, q: URLSearchParams | null) => (section === "overview" ? buildSubOf(q) : "");

export function buildSubOf(q: URLSearchParams | null): string {
  const how = q?.get("how") || "";
  return how === "upload" ? how : "scratch";
}

export const DB_SECTIONS: DbSection[] = [
  { tab: "overview", label: "Build", icon: LayoutDashboard, sub: "Search companies and people, or enrich a list you already have.", subs: BUILD_SUBS },
  { tab: "candidates", label: "Discover", icon: Compass, sub: "Browse every company in your database, scored against your Target Profiles.", navHidden: true },
  { tab: "builds", label: "Lists", icon: ListChecks, sub: "Your saved lists with their companies and people." },
  { tab: "exclusions", label: "Exclusions", icon: Ban, sub: "Control which companies are kept out of every list you build." },
  { tab: "activity", label: "Activity", icon: Activity, sub: "A complete audit trail of changes to your data and who made them." },
  { tab: "company", label: "Company Profile", icon: Building2, sub: "Define your business and buyers so every list targets your ideal customer." },
];

export const DB_SLUG: Record<string, string> = { overview: "build", candidates: "discover", builds: "lists", exclusions: "exclusions", activity: "activity", company: "company-profile" };

const SLUG_TAB: Record<string, string> = Object.fromEntries(Object.entries(DB_SLUG).map(([t, s]) => [s, t]));
SLUG_TAB.people = "builds";

export const dbPath = (tab: string) => `/data-building/${DB_SLUG[tab] || "build"}`;

export const dbHref = (tab: string, extra?: Record<string, string>) => {
  const q = new URLSearchParams(Object.entries(extra || {}).filter(([, v]) => v));
  return `${dbPath(tab)}${q.toString() ? `?${q}` : ""}`;
};

export function dbTabOfPath(pathname: string): string {
  const seg = pathname.replace(/^\/data-building\/?/, "").split("/")[0] || "";
  return SLUG_TAB[seg] || "";
}

export function legacyDbHref(q: URLSearchParams): string {
  const sp = new URLSearchParams(q);
  const tab = sp.get("tab") || "";
  sp.delete("tab");
  const mode = sp.get("mode") || "";
  if (tab === "people" && !mode) { sp.set("view", "people"); return dbHref("builds", Object.fromEntries(sp)); }
  if (mode === "company") { sp.delete("mode"); return dbHref("company", Object.fromEntries(sp)); }
  const target = mode ? "overview" : sp.get("build") || sp.get("edit") ? "builds" : DB_SLUG[tab] ? tab : "overview";
  return dbHref(target, Object.fromEntries(sp));
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function navOrigin(pathname: string, q: URLSearchParams | null): { path: string; q: URLSearchParams | null } {
  if (!(under(pathname, "/accounts") || under(pathname, "/leads"))) return { path: pathname, q };
  const from = q?.get("from") || "";
  if (!from.startsWith("/") || under(from.split("?")[0], "/accounts") || under(from.split("?")[0], "/leads")) return { path: pathname, q };
  const [path, query = ""] = from.split("?");
  return { path, q: new URLSearchParams(query) };
}

export function dbSectionOf(rawPath: string, rawQ: URLSearchParams | null): string {
  const { path: pathname, q } = navOrigin(rawPath, rawQ);
  if (under(pathname, "/accounts") || under(pathname, "/leads")) return "candidates";
  if (!under(pathname, "/data-building")) return "";
  const fromPath = dbTabOfPath(pathname);
  if (fromPath) return fromPath;
  const mode = q?.get("mode") || "";
  if (mode === "company") return "company";
  if (mode) return "overview";
  if (q?.get("build") || q?.get("edit")) return "builds";
  const tab = q?.get("tab") || "";
  return DB_SECTIONS.some((s) => s.tab === tab) ? tab : "overview";
}
