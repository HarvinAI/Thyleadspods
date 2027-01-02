import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { CrmConnection, CrmOAuthState, CrmSyncRun } from "@/lib/models/crm";
import { BuildAccount, BuildLead, BuildRun } from "@/lib/models/build-run";
import { Exclusion } from "@/lib/models/exclusion";
import { bumpResponses } from "@/lib/enterprise/db-response-cache";
import { BASE_PATH } from "@/lib/base-path";
import { appCredentials, hubspotApi, hubspotApp, HUBSPOT_SCOPES, HUBSPOT_VERSION, SALESFORCE_HOSTS, SALESFORCE_SCOPES, salesforceInstance, salesforceLogin } from "@/lib/crm/config";
import { digest, seal, tokenContext, unseal } from "@/lib/crm/crypto";
import { call } from "@/lib/crm/http";
import { wipeMirror } from "@/lib/crm/sync";
import { crmListId, syncedBy } from "@/lib/crm/context";
import { tokenUrl, type TokenReply } from "@/lib/crm/tokens";
import { DEFAULT_SETTINGS, PROVIDER_LABEL, type Connection, type Provider } from "@/lib/crm/types";

export const redirectUriFor = (origin: string, p: Provider) => `${origin}${BASE_PATH}/api/crm/callback/${p}`;

export async function startConnect(o: { provider: Provider; companyId: string; email: string; origin: string; sandbox: boolean }): Promise<string> {
  await connectDB();
  const state = crypto.randomBytes(32).toString("base64url"), verifier = crypto.randomBytes(48).toString("base64url");
  const redirectUri = redirectUriFor(o.origin, o.provider), loginHost = o.provider === "salesforce" ? SALESFORCE_HOSTS[o.sandbox ? 1 : 0] : "";
  await CrmOAuthState.create({ stateHash: digest(state), companyId: o.companyId, email: o.email.toLowerCase(), provider: o.provider, verifier, redirectUri, loginHost, expiresAt: new Date(Date.now() + 10 * 60_000) });
  const app = appCredentials(o.provider);
  if (o.provider === "hubspot") return `${hubspotApp()}/oauth/authorize?${new URLSearchParams({ client_id: app.id, redirect_uri: redirectUri, scope: HUBSPOT_SCOPES.join(" "), state })}`;
  return `${salesforceLogin(loginHost)}/services/oauth2/authorize?${new URLSearchParams({
    response_type: "code", client_id: app.id, redirect_uri: redirectUri, scope: SALESFORCE_SCOPES.join(" "), state, prompt: "login consent",
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`;
}

type Finish = { ok: true } | { ok: false; error: string };
type Account = { id: string; name: string; url: string; apiBase: string; apiVersion: string; scopes: string[] };

async function hubspotAccount(t: TokenReply): Promise<Account | string> {
  const r = await call({ url: `${hubspotApi()}/account-info/${HUBSPOT_VERSION}/details`, headers: { authorization: `Bearer ${t.access_token}` } });
  const b = (r.body || {}) as { portalId?: number; uiDomain?: string };
  const id = String(t.hub_id || b.portalId || "");
  if (!id) return "HubSpot didn't say which account was connected. Try again.";
  const ui = /^app[a-z0-9-]*\.hubspot\.com$/.test(b.uiDomain || "") ? b.uiDomain : "app.hubspot.com";
  return { id, name: `HubSpot account ${id}`, url: `https://${ui}/contacts/${id}`, apiBase: hubspotApi(), apiVersion: HUBSPOT_VERSION, scopes: t.scopes || [] };
}

async function salesforceAccount(t: TokenReply): Promise<Account | string> {
  const base = salesforceInstance(t.instance_url || "");
  const id = String(t.id || "").match(/\/id\/([a-zA-Z0-9]{15,18})\//)?.[1] || "";
  if (!base || !id) return "Salesforce didn't say which org was connected. Try again.";
  const headers = { authorization: `Bearer ${t.access_token}` };
  const v = await call({ url: `${base}/services/data`, headers });
  const versions = Array.isArray(v.body) ? (v.body as Array<{ version?: string }>).map((x) => Number(x.version)).filter(Boolean) : [];
  if (!versions.length) return "Salesforce didn't allow API access. The edition must include the API, and your user needs the “API Enabled” permission.";
  const apiVersion = `v${Math.max(...versions).toFixed(1)}`;
  const org = await call({ url: `${base}/services/data/${apiVersion}/query?q=${encodeURIComponent("SELECT Name, IsSandbox FROM Organization LIMIT 1")}`, headers });
  if (org.status >= 400 && /API_DISABLED_FOR_ORG|API_CURRENTLY_DISABLED/.test(JSON.stringify(org.body))) return "API access isn't included in this Salesforce edition. It needs Enterprise, Unlimited, Performance or Developer edition, or the API add-on.";
  const row = (org.body as { records?: Array<{ Name?: string; IsSandbox?: boolean }> } | null)?.records?.[0];
  return { id, name: row?.Name ? `${row.Name}${row.IsSandbox ? " (sandbox)" : ""}` : `Salesforce org ${id}`, url: base, apiBase: base, apiVersion, scopes: String(t.scope || "").split(" ").filter(Boolean) };
}

export async function finishConnect(o: { provider: Provider; state: string; code: string; who: { email: string; companyId: string } | null }): Promise<Finish> {
  await connectDB();
  const label = PROVIDER_LABEL[o.provider];
  const s = o.state ? await CrmOAuthState.findOneAndDelete({ stateHash: digest(o.state), provider: o.provider, expiresAt: { $gt: new Date() } }).lean<{ companyId: string; email: string; verifier: string; redirectUri: string; loginHost: string } | null>() : null;
  if (!s) return { ok: false, error: "This sign-in took too long or was already used. Start again." };
  if (!o.who || o.who.email !== s.email || o.who.companyId !== s.companyId) return { ok: false, error: "This sign-in was started by someone else or in another browser. Start again here." };
  const app = appCredentials(o.provider);
  const r = await call({ url: tokenUrl(o.provider, s.loginHost), creates: true, form: { grant_type: "authorization_code", code: o.code, redirect_uri: s.redirectUri, client_id: app.id, client_secret: app.secret, ...(o.provider === "salesforce" ? { code_verifier: s.verifier } : {}) } });
  const t = (r.body || {}) as TokenReply;
  if (r.status >= 400 || !t.access_token || !t.refresh_token) return { ok: false, error: t.access_token ? `${label} didn't give lasting access. Check that the app allows refresh tokens.` : `${label} didn't accept the sign-in. Try again.` };
  const acct = o.provider === "hubspot" ? await hubspotAccount(t) : await salesforceAccount(t);
  if (typeof acct === "string") return { ok: false, error: acct };

  const key = { companyId: s.companyId, provider: o.provider }, ctx = tokenContext(key);
  const before = await CrmConnection.findOne(key).select("accountId listId").lean<Pick<Connection, "accountId" | "listId"> | null>();
  const moved = !!before?.accountId && before.accountId !== acct.id;
  if (moved) await disconnect(key, { deleteImported: true });
  const now = new Date();
  await CrmConnection.updateOne(key, {
    $set: {
      status: "active", accountId: acct.id, accountName: acct.name, accountUrl: acct.url, apiBase: acct.apiBase, apiVersion: acct.apiVersion, loginHost: s.loginHost, scopes: acct.scopes,
      accessToken: seal(t.access_token, ctx), refreshToken: seal(t.refresh_token, ctx), tokenExpiresAt: t.expires_in ? new Date(now.getTime() + t.expires_in * 1000) : null, refreshLockUntil: null,
      connectedBy: s.email, connectedAt: now, lastError: "", failures: 0, nextSyncAt: now,
    },
    $setOnInsert: { ...key, settings: DEFAULT_SETTINGS, mapping: {}, lists: [], cursors: {} },
  }, { upsert: true });
  return { ok: true };
}

export async function disconnect(key: { companyId: string; provider: Provider }, opts: { deleteImported: boolean }): Promise<void> {
  await connectDB();
  const c = await CrmConnection.findOneAndDelete(key).lean<Connection | null>();
  if (c?.refreshToken) {
    try {
      const token = unseal(c.refreshToken, tokenContext(key)), app = appCredentials(key.provider);
      if (key.provider === "hubspot") await call({ url: `${hubspotApi()}/oauth/${HUBSPOT_VERSION}/token/revoke`, form: { token, token_type_hint: "refresh_token", client_id: app.id, client_secret: app.secret }, timeoutMs: 10_000, creates: true });
      else await call({ url: `${salesforceLogin(c.loginHost)}/services/oauth2/revoke`, form: { token }, timeoutMs: 10_000, creates: true });
    } catch (e) {
      console.error("[crm disconnect]", key.provider, e instanceof Error ? e.message : e);
    }
  }
  if (c?.leaseUntil && new Date(c.leaseUntil) > new Date()) await new Promise((r) => setTimeout(r, 4000));
  await wipeMirror(key.companyId, key.provider);
  await Exclusion.deleteMany({ companyId: key.companyId, addedBy: syncedBy(PROVIDER_LABEL[key.provider]) });
  await CrmSyncRun.deleteMany(key);
  if (opts.deleteImported) {
    const runId = crmListId(key.companyId, key.provider);
    await Promise.all([BuildAccount.deleteMany({ runId }), BuildLead.deleteMany({ runId })]);
    await BuildRun.deleteOne({ id: runId });
  }
  await bumpResponses(key.companyId).catch(() => undefined);
}

export async function removeCompanyCrm(companyId: string): Promise<void> {
  for (const provider of ["hubspot", "salesforce"] as const) await disconnect({ companyId, provider }, { deleteImported: true });
}
