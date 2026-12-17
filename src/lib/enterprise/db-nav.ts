import { Activity, Ban, Building2, Compass, LayoutDashboard, ListChecks } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type DbSection = { tab: string; label: string; icon: LucideIcon; sub: string };

export const DB_SECTIONS: DbSection[] = [
  { tab: "overview", label: "Build", icon: LayoutDashboard, sub: "Track pipeline health, review new matches and pick up where your team left off." },
  { tab: "candidates", label: "Discover", icon: Compass, sub: "Browse every company in your database, scored against your Target Profiles." },
  { tab: "builds", label: "Lists", icon: ListChecks, sub: "Build new lists from your Target Profile or enrich the data you already have." },
  { tab: "exclusions", label: "Exclusions", icon: Ban, sub: "Control which companies are kept out of every list you build." },
  { tab: "activity", label: "Activity", icon: Activity, sub: "A complete audit trail of changes to your data and who made them." },
  { tab: "company", label: "Company Profile", icon: Building2, sub: "Define your business and buyers so every list targets your ideal customer." },
];

export const dbHref = (tab: string) => (tab === "overview" ? "/data-building" : `/data-building?tab=${tab}`);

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
  const mode = q?.get("mode") || "";
  if (mode === "company") return "company";
  if (mode || q?.get("build") || q?.get("edit")) return "builds";
  const tab = q?.get("tab") || "";
  return DB_SECTIONS.some((s) => s.tab === tab) ? tab : "overview";
}
