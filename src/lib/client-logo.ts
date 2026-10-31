import { withBase } from "@/lib/base-path";
import type { ClientProject } from "./data-types";

export const clientLogos: Record<string, string> = {
  thyleads: withBase("/clients/thyleads.png"),
  clevertapin: withBase("/clients/clevertap.png"),
  bluedove: withBase("/clients/bluedove.png"),
  evality: withBase("/clients/evality.png"),
  onecap: withBase("/clients/onecap.png"),
  mynd: withBase("/clients/mynd.png"),
  actyv: withBase("/clients/actyv.png"),
  zigtal: withBase("/clients/zigtal.png"),
  vwo: withBase("/clients/vwo.png"),
  pazo: withBase("/clients/pazo.png"),
  venwiz: withBase("/clients/venwiz.png"),
  infeedo: withBase("/clients/infeedo.png"),
};

export function extractDomain(input: string): string {
  if (!input) return "";
  const cleaned = input.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const slashIdx = cleaned.indexOf("/");
  return (slashIdx > 0 ? cleaned.slice(0, slashIdx) : cleaned).toLowerCase();
}

export function logoFromWebsite(websiteUrl: string): string {
  const domain = extractDomain(websiteUrl);
  return domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64` : "";
}

export function staticLogoForName(clientName: string): string | null {
  const key = (clientName || "").toLowerCase().replace(/[^a-z]/g, "");
  return clientLogos[key] || null;
}

export function resolveProjectLogo(project: Pick<ClientProject, "clientName" | "websiteUrl" | "logoUrl">): string {
  if (project.logoUrl) return project.logoUrl;
  if (project.websiteUrl) return logoFromWebsite(project.websiteUrl);
  const staticHit = staticLogoForName(project.clientName);
  if (staticHit) return staticHit;
  return "";
}
