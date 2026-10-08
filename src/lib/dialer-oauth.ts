import { connectDB } from "@/lib/mongodb";
import DialerIdentity from "@/lib/models/dialer-identity";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import { listUsers } from "@/lib/dialer";

const AUTH_BASE = "https://product.frejun.com/oauth/authorize/";
const API = "https://api.frejun.com/api/v2";
const TIMEOUT_MS = 15_000;
const REFRESH_MARGIN_MS = 5 * 60_000;

export function publicOrigin(req: { headers: Headers; nextUrl: URL }): string {
  const configured = (process.env.DIALER_PUBLIC_URL || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : req.nextUrl.origin;
}

export function oauthConfigured(): boolean {
  return !!(process.env.DIALER_OAUTH_CLIENT_ID || "").trim() && !!(process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
}

function appAuth(): string {
  const id = (process.env.DIALER_OAUTH_CLIENT_ID || "").trim();
  const secret = (process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
  return `Bearer ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const p = new URLSearchParams({
    client_id: (process.env.DIALER_OAUTH_CLIENT_ID || "").trim(),
    redirect_uri: redirectUri,
    state,
  });
  return `${AUTH_BASE}?${p}`;
}

type TokenResponse = {
  success?: boolean; message?: string;
  access_token?: string; refresh_token?: string; expires_in?: number;
  access?: string; refresh?: string;
  token_type?: string; org_identifier?: string;
};

function normalized(t: TokenResponse | null): TokenResponse | null {
  if (!t) return null;
  return { ...t, access_token: t.access_token || t.access || "", refresh_token: t.refresh_token || t.refresh || "" };
}

async function tokenCall(path: string, body: Record<string, unknown>): Promise<TokenResponse | null> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { Authorization: appAuth(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const j = (await res.json().catch(() => null)) as TokenResponse | null;
    if (!res.ok) return { message: j?.message || `HTTP ${res.status}` } as TokenResponse;
    return normalized(j);
  } catch { return null; }
}

export async function exchangeCode(code: string, email: string, linkedBy: string): Promise<{ ok: boolean; error?: string }> {
  if (!oauthConfigured()) return { ok: false, error: "Browser calling is not configured." };
  const t = await tokenCall("/oauth/token/", { code });
  if (!t?.access_token) {
    return { ok: false, error: t?.message || "The calling platform rejected the authorisation." };
  }
  await connectDB();
  await DialerIdentity.updateOne(
    { email: email.toLowerCase() },
    {
      $set: {
        email: email.toLowerCase(),
        linkedBy: linkedBy.toLowerCase(),
        accessToken: t.access_token,
        refreshToken: t.refresh_token || "",
        expiresAt: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000),
        orgIdentifier: t.org_identifier || "",
        lastRefreshedAt: new Date(),
        lastError: "",
      },
    },
    { upsert: true },
  );
  return { ok: true };
}

export async function accessTokenFor(email: string): Promise<{ token: string; email: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const e = email.toLowerCase().trim();
  const row = await DialerIdentity.findOne({ email: e })
    .lean<{ email: string; accessToken?: string; refreshToken?: string; expiresAt?: Date } | null>();
  if (!row?.accessToken) return null;

  const stale = !row.expiresAt || new Date(row.expiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS;
  if (!stale) return { token: row.accessToken, email: row.email };

  if (!row.refreshToken) {
    await DialerIdentity.updateOne({ email: e }, { $set: { lastError: "Authorisation expired — reconnect calling." } });
    return null;
  }
  const now = new Date();
  const claimed = await DialerIdentity.findOneAndUpdate(
    { email: e, refreshToken: row.refreshToken, $or: [{ refreshLockUntil: null }, { refreshLockUntil: { $lt: now } }] },
    { $set: { refreshLockUntil: new Date(now.getTime() + 20_000) } },
  ).lean();
  if (!claimed) {
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const fresh = await DialerIdentity.findOne({ email: e })
        .lean<{ email: string; accessToken?: string; expiresAt?: Date; refreshLockUntil?: Date | null } | null>();
      if (fresh?.accessToken && fresh.expiresAt && new Date(fresh.expiresAt).getTime() - Date.now() > REFRESH_MARGIN_MS) {
        return { token: fresh.accessToken, email: fresh.email };
      }
      if (!fresh?.refreshLockUntil || new Date(fresh.refreshLockUntil).getTime() < Date.now()) break;
    }
    return null;
  }
  const t = await tokenCall("/oauth/token/refresh/", { refresh: row.refreshToken });
  if (!t?.access_token) {
    const why = t?.message ? ` (${String(t.message).slice(0, 160)})` : "";
    await DialerIdentity.updateOne({ email: e }, { $set: { lastError: `Could not refresh — reconnect calling.${why}`, refreshLockUntil: null } });
    return null;
  }
  await DialerIdentity.updateOne({ email: e }, {
    $set: {
      accessToken: t.access_token,
      refreshToken: t.refresh_token || row.refreshToken,
      expiresAt: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000),
      lastRefreshedAt: new Date(),
      lastError: "",
      refreshLockUntil: null,
    },
  });
  return { token: t.access_token, email: row.email };
}

export async function identityFor(actor: string): Promise<{ email: string; connectedAt: string | null; shared?: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const me = (actor || "").toLowerCase().trim();
  if (!me) return null;

  const users = await listUsers().catch(() => null);
  const hasOwnSeat = !!users?.ok && users.data.some((u) => (u.email || "").toLowerCase() === me && u.is_active);

  let target = hasOwnSeat ? me : "";

  if (!target) {
    const grant = await DialerSeatGrant.findOne({ memberEmail: me, canCall: true })
      .select("seatEmail")
      .lean<{ seatEmail?: string } | null>()
      .catch(() => null);
    target = (grant?.seatEmail || "").toLowerCase().trim();
  }

  if (!target) {
    const own = await DialerIdentity.findOne({ email: me })
      .lean<{ email: string; updatedAt?: Date } | null>()
      || await DialerIdentity.findOne({ linkedBy: me })
        .sort({ updatedAt: -1 })
        .lean<{ email: string; updatedAt?: Date } | null>();
    if (!own) return null;
    return { email: own.email, connectedAt: own.updatedAt ? new Date(own.updatedAt).toISOString() : null };
  }

  const row = await DialerIdentity.findOne({ email: target })
    .lean<{ email: string; updatedAt?: Date } | null>()
    .catch(() => null);
  if (!row) return null;

  return {
    email: row.email,
    connectedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    shared: target !== me ? target : undefined,
  };
}

export const RECONNECT_MESSAGE = "Your calling connection has expired. Click Reconnect calling at the top of the Dialer to see your calls, numbers and lists again.";

export async function ownAccountStatus(email: string): Promise<{ own: boolean; token: string }> {
  const e = (email || "").toLowerCase().trim();
  if (!e || !oauthConfigured()) return { own: false, token: "" };
  await connectDB();
  const own = await DialerIdentity.findOne({ email: e }).select("email").lean<{ email: string } | null>().catch(() => null);
  if (!own) return { own: false, token: "" };
  const users = await listUsers().catch(() => null);
  if (users?.ok && users.data.some((u) => (u.email || "").toLowerCase() === e)) return { own: false, token: "" };
  const t = await accessTokenFor(e);
  return { own: true, token: t?.token || "" };
}

export async function ownAccountTokenFor(email: string): Promise<string> {
  return (await ownAccountStatus(email)).token;
}

export async function ownAccountMembers(): Promise<Array<{ email: string; token: string }>> {
  if (!oauthConfigured()) return [];
  await connectDB();
  const rows = await DialerIdentity.find({}).select("email").lean<Array<{ email: string }>>().catch(() => []);
  if (!rows.length) return [];
  const users = await listUsers().catch(() => null);
  const onMain = new Set(users?.ok ? users.data.map((u) => (u.email || "").toLowerCase()) : []);
  const own = [...new Set(rows.map((r) => (r.email || "").toLowerCase().trim()).filter((e) => e && !onMain.has(e)))];
  const out = await Promise.all(own.map(async (email) => ({ email, token: (await accessTokenFor(email).catch(() => null))?.token || "" })));
  return out.filter((m) => m.token);
}
