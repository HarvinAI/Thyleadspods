import type { Provider } from "@/lib/crm/types";
import { crmKeyReady } from "@/lib/crm/crypto";

const testUrl = (name: string) => (process.env.NODE_ENV === "production" ? "" : (process.env[name] || "").trim());

export const HUBSPOT_VERSION = "2026-09";
export const HUBSPOT_SCOPES = ["oauth", "crm.objects.companies.read", "crm.objects.companies.write", "crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.deals.read", "crm.schemas.companies.read", "crm.schemas.companies.write", "crm.schemas.contacts.read", "crm.schemas.contacts.write"];
export const SALESFORCE_SCOPES = ["api", "refresh_token"];
export const SALESFORCE_HOSTS = ["login.salesforce.com", "test.salesforce.com"];

export const hubspotApi = () => testUrl("CRM_TEST_HUBSPOT") || "https://api.hubapi.com";
export const hubspotApp = () => testUrl("CRM_TEST_HUBSPOT") || "https://app.hubspot.com";
export const salesforceLogin = (host: string) => testUrl("CRM_TEST_SALESFORCE") || `https://${SALESFORCE_HOSTS.includes(host) ? host : SALESFORCE_HOSTS[0]}`;

export function salesforceInstance(raw: string): string {
  const test = testUrl("CRM_TEST_SALESFORCE");
  if (test && raw === test) return raw;
  let u: URL;
  try { u = new URL(raw); } catch { return ""; }
  return u.protocol === "https:" && !u.port && /(^|\.)(salesforce\.com|force\.com|salesforce\.mil|cloudforce\.com|sfcrmproducts\.cn)$/.test(u.hostname) ? u.origin : "";
}

export function appCredentials(p: Provider): { id: string; secret: string } {
  const get = (k: string) => (process.env[k] || "").trim();
  return p === "hubspot"
    ? { id: get("HUBSPOT_CLIENT_ID"), secret: get("HUBSPOT_CLIENT_SECRET") }
    : { id: get("SALESFORCE_CLIENT_ID"), secret: get("SALESFORCE_CLIENT_SECRET") };
}

export const providerReady = (p: Provider) => { const c = appCredentials(p); return crmKeyReady() && !!c.id && !!c.secret; };
