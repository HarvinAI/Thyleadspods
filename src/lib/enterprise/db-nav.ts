import { Activity, Ban, Building2, Compass, LayoutDashboard, ListChecks } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type DbSection = { tab: string; label: string; icon: LucideIcon; sub: string };

export const DB_SECTIONS: DbSection[] = [
  { tab: "overview", label: "Overview", icon: LayoutDashboard, sub: "Your companies, people and recommendations at a glance." },
  { tab: "candidates", label: "Discover", icon: Compass, sub: "Every company you can see, scored against your Target Profiles." },
  { tab: "builds", label: "Lists", icon: ListChecks, sub: "Upload accounts or leads, enrich them, or build a list from scratch." },
  { tab: "exclusions", label: "Exclusions", icon: Ban, sub: "Companies and rules that keep accounts out of your lists." },
  { tab: "activity", label: "Activity", icon: Activity, sub: "What changed in your data and who changed it." },
  { tab: "company", label: "Company Profile", icon: Building2, sub: "Your company, and every client company you build lists for." },
];

export const dbHref = (tab: string) => (tab === "overview" ? "/data-building" : `/data-building?tab=${tab}`);

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function dbSectionOf(pathname: string, q: URLSearchParams | null): string {
  if (under(pathname, "/accounts") || under(pathname, "/leads")) return "candidates";
  if (!under(pathname, "/data-building")) return "";
  const mode = q?.get("mode") || "";
  if (mode === "company") return "company";
  if (mode || q?.get("build") || q?.get("edit")) return "builds";
  const tab = q?.get("tab") || "";
  return DB_SECTIONS.some((s) => s.tab === tab) ? tab : "overview";
}
