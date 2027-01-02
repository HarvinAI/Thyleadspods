import { connectDB } from "@/lib/mongodb";
import { CrmConnection } from "@/lib/models/crm";
import { appCredentials, hubspotApi, HUBSPOT_VERSION, salesforceInstance, salesforceLogin } from "@/lib/crm/config";
import { seal, tokenContext, unseal } from "@/lib/crm/crypto";
import { call } from "@/lib/crm/http";
import { CrmError, PROVIDER_LABEL, type Connection, type Provider } from "@/lib/crm/types";

export type TokenReply = { access_token?: string; refresh_token?: string; expires_in?: number; instance_url?: string; id?: string; hub_id?: number; scope?: string; scopes?: string[]; error?: string; error_description?: string; message?: string };

export const tokenUrl = (provider: Provider, loginHost: string) => (provider === "hubspot" ? `${hubspotApi()}/oauth/${HUBSPOT_VERSION}/token` : `${salesforceLogin(loginHost)}/services/oauth2/token`);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Stored = Pick<Connection, "accessToken" | "refreshToken" | "tokenExpiresAt" | "status" | "apiBase" | "loginHost">;
const FIELDS = "accessToken refreshToken tokenExpiresAt status apiBase loginHost";

export async function accessToken(c: Pick<Connection, "companyId" | "provider">, rejected = ""): Promise<{ token: string; apiBase: string }> {
  await connectDB();
  const where = { companyId: c.companyId, provider: c.provider };
  const ctx = tokenContext(c);
  const expired = () => new CrmError("auth", `Harvin no longer has access to ${PROVIDER_LABEL[c.provider]}. Connect it again.`);
  for (let i = 0; i < 40; i++) {
    const doc = await CrmConnection.findOne(where).select(FIELDS).lean<Stored | null>();
    if (!doc || !doc.refreshToken || doc.status === "reconnect") throw expired();
    const token = unseal(doc.accessToken, ctx);
    const fresh = !doc.tokenExpiresAt || new Date(doc.tokenExpiresAt).getTime() > Date.now() + 120_000;
    if (token && fresh && token !== rejected) return { token, apiBase: doc.apiBase };
    const now = new Date();
    const lock = await CrmConnection.updateOne({ ...where, refreshToken: doc.refreshToken, $or: [{ refreshLockUntil: null }, { refreshLockUntil: { $lt: now } }] }, { $set: { refreshLockUntil: new Date(now.getTime() + 90_000) } });
    if (!lock.modifiedCount) { await wait(500); continue; }
    try {
      const app = appCredentials(c.provider);
      const r = await call({ url: tokenUrl(c.provider, doc.loginHost), form: { grant_type: "refresh_token", refresh_token: unseal(doc.refreshToken, ctx), client_id: app.id, client_secret: app.secret }, timeoutMs: 15_000 });
      const t = (r.body || {}) as TokenReply;
      if (r.status >= 400 || !t.access_token) {
        if (r.status === 400 || r.status === 401) {
          if (/invalid_client/i.test(t.error || "")) throw new CrmError("temporary", "The CRM didn't accept Harvin's app credentials.");
          throw expired();
        }
        throw new CrmError("temporary", "The CRM didn't renew access. Harvin will try again.");
      }
      const apiBase = c.provider === "salesforce" ? salesforceInstance(t.instance_url || doc.apiBase) || doc.apiBase : hubspotApi();
      await CrmConnection.updateOne({ ...where, refreshToken: doc.refreshToken }, { $set: {
        accessToken: seal(t.access_token, ctx), ...(t.refresh_token ? { refreshToken: seal(t.refresh_token, ctx) } : {}),
        tokenExpiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null, apiBase, refreshLockUntil: null,
      } });
      return { token: t.access_token, apiBase };
    } catch (e) {
      await CrmConnection.updateOne(where, { $set: { refreshLockUntil: null } });
      throw e;
    }
  }
  throw new CrmError("temporary", "Couldn't renew access to the CRM. Harvin will try again.");
}
