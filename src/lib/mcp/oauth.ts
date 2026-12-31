import crypto from "crypto";
import type { NextRequest } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ApiKey from "@/lib/models/api-key";
import { OAuthClient, OAuthCode, OAuthRequest } from "@/lib/models/oauth";
import { BASE_PATH } from "@/lib/base-path";
import { keyOwner, KEY_PREFIX } from "@/lib/mcp/keys";

export const SCOPE = "harvin";
const ACCESS_MS = 7 * 86_400_000;
const REFRESH_MS = 180 * 86_400_000;
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const rand = (n: number) => crypto.randomBytes(n).toString("base64url");

export function originOf(req: NextRequest): string {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host).split(",")[0].trim();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() || (local ? "http" : "https");
  return `${local ? proto : "https"}://${host}`;
}

export const mcpUrl = (origin: string) => `${origin}${BASE_PATH}/api/mcp`;
export const resourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource${BASE_PATH}/api/mcp`;

export function authServerMetadata(origin: string) {
  const api = `${origin}${BASE_PATH}/api/oauth`;
  return {
    issuer: origin,
    authorization_endpoint: `${api}/authorize`,
    token_endpoint: `${api}/token`,
    registration_endpoint: `${api}/register`,
    revocation_endpoint: `${api}/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic", "private_key_jwt"],
    token_endpoint_auth_signing_alg_values_supported: ["RS256", "ES256"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}${BASE_PATH}/api-access`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpUrl(origin),
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Harvin",
    resource_documentation: `${origin}${BASE_PATH}/api-access`,
  };
}

export class OAuthError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

function redirectOk(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

export function redirectMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  if (!redirectOk(requested)) return false;
  const want = new URL(requested);
  if (want.protocol !== "http:" || want.username || want.password) return false;
  return registered.some((r) => {
    if (!redirectOk(r)) return false;
    const have = new URL(r);
    return have.protocol === "http:" && have.hostname === want.hostname && have.pathname === want.pathname && have.search === want.search;
  });
}

const privateHost = (h: string) => /^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(h);

type ClientDoc = { clientId: string; secretHash: string; name: string; redirectUris: string[]; metadataDocument?: boolean; jwksUri?: string; authMethod?: string; refreshedAt?: Date };

async function fromMetadataDocument(clientId: string): Promise<ClientDoc> {
  const url = new URL(clientId);
  if (url.protocol !== "https:" || privateHost(url.hostname) || url.pathname === "/") throw new OAuthError("invalid_client", "Client ID must be an https URL to a client metadata document.");
  const res = await fetch(url, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!res?.ok) throw new OAuthError("invalid_client", "Couldn't read the client metadata document.");
  const text = (await res.text()).slice(0, 20_000);
  let doc: Record<string, unknown> = {};
  try { doc = JSON.parse(text) as Record<string, unknown>; } catch { throw new OAuthError("invalid_client", "The client metadata document isn't JSON."); }
  if (doc.client_id !== clientId) throw new OAuthError("invalid_client", "The client metadata document has a different client_id.");
  const redirectUris = (Array.isArray(doc.redirect_uris) ? doc.redirect_uris : []).map(String).filter(redirectOk).slice(0, 10);
  if (!redirectUris.length) throw new OAuthError("invalid_client", "The client metadata document lists no valid redirect_uris.");
  const jwksUri = typeof doc.jwks_uri === "string" && /^https:\/\//.test(doc.jwks_uri) ? doc.jwks_uri : "";
  const row: ClientDoc = { clientId, secretHash: "", name: String(doc.client_name || url.hostname).slice(0, 80), redirectUris, metadataDocument: true, jwksUri, authMethod: String(doc.token_endpoint_auth_method || "none"), refreshedAt: new Date() };
  await OAuthClient.updateOne({ clientId }, { $set: row, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  return row;
}

export async function clientById(clientId: string): Promise<ClientDoc> {
  await connectDB();
  if (!clientId) throw new OAuthError("invalid_client", "client_id is missing.");
  const row = await OAuthClient.findOne({ clientId }).lean<ClientDoc | null>();
  const isUrl = /^https:\/\//.test(clientId);
  if (isUrl && (!row || Date.now() - new Date(row.refreshedAt || 0).getTime() > 3_600_000)) return fromMetadataDocument(clientId);
  if (!row) throw new OAuthError("invalid_client", "Unknown client. Register it first.");
  return row;
}

export async function registerClient(body: Record<string, unknown>) {
  await connectDB();
  const redirectUris = (Array.isArray(body.redirect_uris) ? body.redirect_uris : []).map(String);
  if (!redirectUris.length || redirectUris.length > 10 || !redirectUris.every(redirectOk)) throw new OAuthError("invalid_redirect_uri", "Give 1–10 redirect_uris using https (or http on localhost).");
  const method = String(body.token_endpoint_auth_method || "none");
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) throw new OAuthError("invalid_client_metadata", "Unsupported token_endpoint_auth_method.");
  const clientId = `hvc_${rand(18)}`;
  const secret = method === "none" ? "" : `hvs_${rand(30)}`;
  const name = String(body.client_name || "AI assistant").slice(0, 80);
  await OAuthClient.create({ clientId, secretHash: secret ? hash(secret) : "", name, redirectUris });
  const now = Math.floor(Date.now() / 1000);
  return {
    client_id: clientId, ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}), client_id_issued_at: now,
    client_name: name, redirect_uris: redirectUris, token_endpoint_auth_method: method,
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: SCOPE,
  };
}

export async function startAuthorization(sp: URLSearchParams, origin: string): Promise<{ redirect: string }> {
  const client = await clientById(sp.get("client_id") || "");
  const redirectUri = sp.get("redirect_uri") || (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) throw new OAuthError("invalid_request", "redirect_uri doesn't match the registered client.");
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error); u.searchParams.set("error_description", description);
    if (sp.get("state")) u.searchParams.set("state", sp.get("state") || "");
    u.searchParams.set("iss", origin);
    return { redirect: u.toString() };
  };
  if (sp.get("response_type") !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = sp.get("code_challenge") || "";
  if (!challenge || (sp.get("code_challenge_method") || "plain") !== "S256") return back("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  const resource = sp.get("resource") || "";
  if (resource && resource.replace(/\/+$/, "") !== mcpUrl(origin)) return back("invalid_target", "Unknown resource.");
  const id = `oar_${rand(18)}`;
  await OAuthRequest.create({ id, clientId: client.clientId, clientName: client.name, redirectUri, state: sp.get("state") || "", codeChallenge: challenge, scope: SCOPE, resource, issuer: origin, expiresAt: new Date(Date.now() + 30 * 60_000) });
  return { redirect: `${origin}${BASE_PATH}/oauth/connect?req=${id}` };
}

export async function requestInfo(id: string) {
  await connectDB();
  const r = await OAuthRequest.findOne({ id, expiresAt: { $gt: new Date() } }).lean<{ clientName: string; redirectUri: string } | null>();
  return r ? { client: r.clientName || "An AI assistant", returnsTo: new URL(r.redirectUri).host } : null;
}

export async function denyRequest(id: string): Promise<string> {
  await connectDB();
  const r = await OAuthRequest.findOneAndDelete({ id }).lean<{ redirectUri: string; state: string; issuer: string } | null>();
  if (!r) return "";
  const u = new URL(r.redirectUri);
  u.searchParams.set("error", "access_denied"); u.searchParams.set("error_description", "The user cancelled.");
  if (r.state) u.searchParams.set("state", r.state);
  u.searchParams.set("iss", r.issuer);
  return u.toString();
}

export async function approveRequest(id: string, email: string): Promise<{ oauthRedirect?: string; oauthError?: string }> {
  await connectDB();
  const r = await OAuthRequest.findOne({ id, expiresAt: { $gt: new Date() } }).lean<{ clientId: string; clientName: string; redirectUri: string; state: string; codeChallenge: string; scope: string; issuer: string } | null>();
  if (!r) return { oauthError: "This connection request expired. Start again from your AI assistant." };
  const me = await keyOwner(email);
  if (!me) return { oauthError: "Only Harvin workspace users can connect an AI assistant. Sign in with your Harvin account." };
  const code = rand(32);
  await OAuthCode.create({ codeHash: hash(code), clientId: r.clientId, clientName: r.clientName, redirectUri: r.redirectUri, codeChallenge: r.codeChallenge, scope: r.scope, email: me.email, companyId: me.companyId, expiresAt: new Date(Date.now() + 5 * 60_000) });
  await OAuthRequest.deleteOne({ id });
  const u = new URL(r.redirectUri);
  u.searchParams.set("code", code);
  if (r.state) u.searchParams.set("state", r.state);
  u.searchParams.set("iss", r.issuer);
  return { oauthRedirect: u.toString() };
}

const ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const jwksCache = new Map<string, { at: number; keys: Array<Record<string, unknown>> }>();

async function jwksOf(uri: string, fresh = false): Promise<Array<Record<string, unknown>>> {
  const hit = jwksCache.get(uri);
  if (hit && !fresh && Date.now() - hit.at < 3_600_000) return hit.keys;
  const url = new URL(uri);
  if (url.protocol !== "https:" || privateHost(url.hostname)) return [];
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) }).catch(() => null);
  const j = res?.ok ? ((await res.json().catch(() => ({}))) as { keys?: Array<Record<string, unknown>> }) : {};
  const keys = Array.isArray(j.keys) ? j.keys.slice(0, 20) : [];
  jwksCache.set(uri, { at: Date.now(), keys });
  return keys;
}

const b64json = (part: string) => { try { return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>; } catch { return null; } };

async function verifyAssertion(jwt: string, client: ClientDoc, origin: string): Promise<boolean> {
  const [h, p, sig] = jwt.split(".");
  const header = b64json(h || ""), payload = b64json(p || "");
  if (!header || !payload || !sig || !client.jwksUri) return false;
  const alg = String(header.alg || "");
  if (alg !== "RS256" && alg !== "ES256") return false;
  if (payload.iss !== client.clientId || payload.sub !== client.clientId) return false;
  const aud = Array.isArray(payload.aud) ? payload.aud.map(String) : [String(payload.aud || "")];
  if (!aud.some((a) => a === origin || a === `${origin}${BASE_PATH}/api/oauth/token`)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < now - 30 || payload.exp > now + 3600) return false;
  const check = (keys: Array<Record<string, unknown>>) => keys.filter((k) => !header.kid || k.kid === header.kid).some((k) => {
    try {
      const key = crypto.createPublicKey({ key: k as crypto.JsonWebKey, format: "jwk" });
      return crypto.verify(alg === "RS256" ? "sha256" : "sha256", Buffer.from(`${h}.${p}`), alg === "ES256" ? { key, dsaEncoding: "ieee-p1363" } : key, Buffer.from(sig, "base64url"));
    } catch { return false; }
  });
  if (check(await jwksOf(client.jwksUri))) return true;
  return check(await jwksOf(client.jwksUri, true));
}

function clientCredentials(req: NextRequest, form: URLSearchParams): { id: string; secret: string } {
  const basic = (req.headers.get("authorization") || "").match(/^Basic\s+(.+)$/i);
  if (basic) {
    const [id, secret] = Buffer.from(basic[1], "base64").toString("utf8").split(":");
    return { id: decodeURIComponent(id || ""), secret: decodeURIComponent(secret || "") };
  }
  return { id: form.get("client_id") || "", secret: form.get("client_secret") || "" };
}

async function authClient(req: NextRequest, form: URLSearchParams): Promise<ClientDoc> {
  const assertion = form.get("client_assertion_type") === ASSERTION_TYPE ? form.get("client_assertion") || "" : "";
  if (assertion) {
    const claimed = String(b64json(assertion.split(".")[1] || "")?.sub || "");
    const client = await clientById(form.get("client_id") || claimed);
    if (claimed !== client.clientId || !(await verifyAssertion(assertion, client, originOf(req)))) throw new OAuthError("invalid_client", "Client assertion could not be verified.", 401);
    return client;
  }
  const cred = clientCredentials(req, form);
  const client = await clientById(cred.id);
  if (client.authMethod === "private_key_jwt" && !client.metadataDocument) throw new OAuthError("invalid_client", "This client must authenticate with a signed client assertion.", 401);
  if (client.secretHash && hash(cred.secret) !== client.secretHash) throw new OAuthError("invalid_client", "Client authentication failed.", 401);
  return client;
}

async function issue(row: { email: string; companyId: string; clientId: string; clientName: string; scope: string }, existingId?: string) {
  const access = `${KEY_PREFIX}${rand(32)}`;
  const refresh = `hvr_${rand(32)}`;
  const set = { tokenHash: hash(access), refreshHash: hash(refresh), expiresAt: new Date(Date.now() + ACCESS_MS), refreshExpiresAt: new Date(Date.now() + REFRESH_MS), prefix: `${access.slice(0, 10)}…${access.slice(-4)}` };
  if (existingId) await ApiKey.updateOne({ id: existingId }, { $set: set });
  else await ApiKey.create({ ...set, id: `key_${crypto.randomBytes(8).toString("hex")}`, kind: "oauth", clientId: row.clientId, name: row.clientName || "AI assistant", email: row.email, companyId: row.companyId, createdAt: new Date() });
  return { access_token: access, token_type: "Bearer", expires_in: Math.floor(ACCESS_MS / 1000), refresh_token: refresh, scope: row.scope || SCOPE };
}

export async function exchangeToken(req: NextRequest, form: URLSearchParams) {
  await connectDB();
  const grant = form.get("grant_type");
  const client = await authClient(req, form);
  if (grant === "authorization_code") {
    const code = await OAuthCode.findOneAndDelete({ codeHash: hash(form.get("code") || ""), expiresAt: { $gt: new Date() } })
      .lean<{ clientId: string; clientName: string; redirectUri: string; codeChallenge: string; scope: string; email: string; companyId: string } | null>();
    if (!code || code.clientId !== client.clientId) throw new OAuthError("invalid_grant", "The authorization code is invalid or expired.");
    if ((form.get("redirect_uri") || code.redirectUri) !== code.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri doesn't match.");
    const verifier = form.get("code_verifier") || "";
    if (crypto.createHash("sha256").update(verifier).digest("base64url") !== code.codeChallenge) throw new OAuthError("invalid_grant", "PKCE verification failed.");
    if (!(await keyOwner(code.email))) throw new OAuthError("invalid_grant", "This Harvin user can no longer connect.");
    return issue(code);
  }
  if (grant === "refresh_token") {
    const row = await ApiKey.findOne({ refreshHash: hash(form.get("refresh_token") || ""), revokedAt: null, kind: "oauth", refreshExpiresAt: { $gt: new Date() } })
      .lean<{ id: string; email: string; companyId: string; clientId: string; name: string } | null>();
    if (!row || row.clientId !== client.clientId) throw new OAuthError("invalid_grant", "The refresh token is invalid or expired.");
    if (!(await keyOwner(row.email))) throw new OAuthError("invalid_grant", "This Harvin user can no longer connect.");
    return issue({ email: row.email, companyId: row.companyId, clientId: row.clientId, clientName: row.name, scope: SCOPE }, row.id);
  }
  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

export async function revokeToken(req: NextRequest, form: URLSearchParams) {
  await connectDB();
  const client = await authClient(req, form);
  const t = hash(form.get("token") || "");
  await ApiKey.updateOne({ kind: "oauth", clientId: client.clientId, revokedAt: null, $or: [{ tokenHash: t }, { refreshHash: t }] }, { $set: { revokedAt: new Date() } });
}
