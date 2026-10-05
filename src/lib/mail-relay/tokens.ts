import { PROVIDERS, type MailProvider } from "./providers";
import { seal, open } from "./secrets";


export type TokenGrant = {
  refreshToken: string;
  accessToken: string;
  expiresInSec: number;
  scope: string;
  accountEmail: string;
};

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
}

export function redirectUri(p: MailProvider): string {
  return `${appUrl()}${PROVIDERS[p].callbackPath}`;
}

export function consentUrl(p: MailProvider, state: string, loginHint?: string, tenant?: string): string {
  const spec = PROVIDERS[p];
  const q = new URLSearchParams({
    client_id: (process.env[spec.clientIdEnv] || "").trim(),
    response_type: "code",
    redirect_uri: redirectUri(p),
    response_mode: "query",
    scope: spec.scopes.join(" "),
    state,
  });
  if (loginHint) q.set("login_hint", loginHint);
  if (tenant) q.set("prompt", "select_account");
  if (p === "google") {
    q.set("access_type", "offline");
    q.set("prompt", "consent");
  }
  const base = tenant
    ? spec.authorizeUrl.replace("/common/", `/${encodeURIComponent(tenant)}/`)
    : spec.authorizeUrl;
  return `${base}?${q.toString()}`;
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

function emailFromIdToken(idToken: string): string {
  try {
    const body = idToken.split(".")[1];
    if (!body) return "";
    const json = JSON.parse(Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return String(json.email || json.preferred_username || json.upn || "").toLowerCase().trim();
  } catch {
    return "";
  }
}

async function post(p: MailProvider, params: Record<string, string>): Promise<TokenResponse> {
  const spec = PROVIDERS[p];
  const res = await fetch(spec.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: (process.env[spec.clientIdEnv] || "").trim(),
      client_secret: (process.env[spec.clientSecretEnv] || "").trim(),
      ...params,
    }).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || json.error) {
    throw new Error(json.error_description || json.error || `Token request failed (HTTP ${res.status})`);
  }
  return json;
}

export async function exchangeCode(p: MailProvider, code: string): Promise<TokenGrant> {
  const spec = PROVIDERS[p];
  const json = await post(p, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(p),
    scope: spec.scopes.join(" "),
  });
  if (!json.refresh_token) {
    throw new Error("The provider did not return a long-lived grant (no refresh token). Check that offline_access is granted and the app is a confidential client.");
  }
  return {
    refreshToken: json.refresh_token,
    accessToken: json.access_token || "",
    expiresInSec: Number(json.expires_in) || 3600,
    scope: json.scope || spec.scopes.join(" "),
    accountEmail: emailFromIdToken(json.id_token || ""),
  };
}

type CacheEntry = { token: string; goodUntilMs: number };
const cache = new Map<string, CacheEntry>();

export async function accessTokenFor(args: {
  cacheKey: string;
  provider: MailProvider;
  sealedRefreshToken: string;
}): Promise<string> {
  const hit = cache.get(args.cacheKey);
  if (hit && hit.goodUntilMs > Date.now()) return hit.token;

  const refresh = open(args.sealedRefreshToken);
  if (!refresh) throw new Error("This mailbox has no stored grant");

  const json = await post(args.provider, {
    grant_type: "refresh_token",
    refresh_token: refresh,
    scope: PROVIDERS[args.provider].scopes.join(" "),
  });
  const token = json.access_token || "";
  if (!token) throw new Error("The provider returned no access token");

  const ttl = (Number(json.expires_in) || 3600) * 1000;
  cache.set(args.cacheKey, { token, goodUntilMs: Date.now() + Math.max(ttl - 60_000, 30_000) });

  return token;
}

export function forgetCachedToken(cacheKey: string): void {
  cache.delete(cacheKey);
}

export { seal as sealToken, open as openToken };
