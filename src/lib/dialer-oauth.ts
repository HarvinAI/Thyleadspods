import { connectDB } from "@/lib/mongodb";
import DialerIdentity from "@/lib/models/dialer-identity";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import { listUsers } from "@/lib/dialer";

/**
 * The browser-calling half of the integration.
 *
 * Two different credentials do two different jobs here, and conflating them is the
 * mistake to avoid: the account-wide API key reads call logs and places network calls,
 * while a softphone — the thing that actually carries audio in the browser — must
 * authenticate as a *person*, which the key cannot do. Hence OAuth.
 */

const AUTH_BASE = "https://product.frejun.com/oauth/authorize/";
const API = "https://api.frejun.com/api/v2";
const TIMEOUT_MS = 15_000;
/** Refresh a little early; a token that expires mid-call is a dropped call. */
const REFRESH_MARGIN_MS = 5 * 60_000;

/**
 * The address the outside world reaches us on.
 *
 * `nextUrl.origin` is the address the *container* was addressed on — behind the load
 * balancer that is 0.0.0.0:3000, which is useless as a redirect target and wrong as the
 * URL a webhook signature is computed over. So the configured public URL wins, and the
 * forwarded headers are the fallback.
 */
export function publicOrigin(req: { headers: Headers; nextUrl: URL }): string {
  // DIALER_PUBLIC_URL first and deliberately: it must match the URL registered with the
  // calling platform character for character — a stray "www." makes a redirect fail and a
  // webhook signature mismatch, and APP_URL is not always the canonical host.
  const configured = (process.env.DIALER_PUBLIC_URL || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : req.nextUrl.origin;
}

export function oauthConfigured(): boolean {
  return !!(process.env.DIALER_OAUTH_CLIENT_ID || "").trim() && !!(process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
}

/** The token endpoints authenticate the APP, as base64(client id:secret). */
function appAuth(): string {
  const id = (process.env.DIALER_OAUTH_CLIENT_ID || "").trim();
  const secret = (process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
  return `Bearer ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const p = new URLSearchParams({
    client_id: (process.env.DIALER_OAUTH_CLIENT_ID || "").trim(),
    // Passed explicitly so one registered app can serve both environments — the platform
    // preserves it and hands the user back here rather than to the fixed one.
    redirect_uri: redirectUri,
    state,
  });
  return `${AUTH_BASE}?${p}`;
}

type TokenResponse = {
  success?: boolean; message?: string;
  access_token?: string; refresh_token?: string; expires_in?: number;
  token_type?: string; org_identifier?: string;
};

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
    return res.ok ? j : null;
  } catch { return null; }
}

/** Exchange the one-time code (valid ten minutes) for a token pair, and remember it. */
export async function exchangeCode(code: string, email: string, linkedBy: string): Promise<{ ok: boolean; error?: string }> {
  if (!oauthConfigured()) return { ok: false, error: "Browser calling is not configured." };
  const t = await tokenCall("/oauth/token/", { code });
  if (!t?.access_token) return { ok: false, error: "That authorisation could not be completed." };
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

/**
 * A usable access token for this person, refreshed if it is close to expiring.
 *
 * Returns "" rather than throwing when there is nothing usable — the caller's job is then
 * to show a "connect calling" prompt, which is a normal state, not an error.
 */
export async function accessTokenFor(email: string): Promise<{ token: string; email: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const e = email.toLowerCase().trim();
  const row = await DialerIdentity.findOne({ email: e })
    .lean<{ email: string; accessToken?: string; refreshToken?: string; expiresAt?: Date } | null>();
  if (!row?.accessToken) return null;

  const stale = !row.expiresAt || new Date(row.expiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS;
  if (!stale) return { token: row.accessToken, email: row.email };

  if (!row.refreshToken) return { token: row.accessToken, email: row.email };
  const t = await tokenCall("/oauth/token/refresh/", { refresh: row.refreshToken });
  if (!t?.access_token) {
    await DialerIdentity.updateOne({ email: e }, { $set: { lastError: "Could not refresh — reconnect calling." } });
    // The old token may still have minutes left; better to try it than to fail outright.
    return { token: row.accessToken, email: row.email };
  }
  await DialerIdentity.updateOne({ email: e }, {
    $set: {
      accessToken: t.access_token,
      refreshToken: t.refresh_token || row.refreshToken,
      expiresAt: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000),
      lastRefreshedAt: new Date(),
      lastError: "",
    },
  });
  return { token: t.access_token, email: row.email };
}

/** Which calling identity, if any, this Harvin user has connected. */
export async function identityFor(actor: string): Promise<{ email: string; connectedAt: string | null; shared?: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const me = (actor || "").toLowerCase().trim();
  const own = await DialerIdentity.findOne({ linkedBy: me })
    .sort({ updatedAt: -1 })
    .lean<{ email: string; updatedAt?: Date } | null>();

  const users = await listUsers().catch(() => null);
  const hasOwnSeat = !!users?.ok && users.data.some((u) => (u.email || "").toLowerCase() === me && u.is_active);

  if (own) {
    // Authorised somebody else's account by mistake.
    //
    // The consent screen lets you pick any account on the organisation, and people who
    // have a seat of their own have picked a colleague's — which registers them as that
    // colleague and knocks both of them off, since a registration is single-occupancy.
    // Refusing is the only outcome that leads anywhere: the badge asks them to connect,
    // and connecting as themselves works.
    if (hasOwnSeat && (own.email || "").toLowerCase() !== me) return null;
    return { email: own.email, connectedAt: own.updatedAt ? new Date(own.updatedAt).toISOString() : null };
  }

  // Somebody with a seat of their own must use it.
  //
  // A SIP registration is single-occupancy: two browsers registering as the same platform
  // user fight, and the loser gets a dead softphone with no explanation. Handing a seat
  // holder somebody else's identity was doing exactly that — Sandeep has his own seat and
  // was being registered as Krishna, so whichever of them connected second had no audio.
  //
  // Returning null here is the honest answer: the badge then asks them to connect their
  // own, which works and does not collide. Sharing a *number* is the supported way for two
  // people to work one line; sharing a *login* is not.
  if (hasOwnSeat) {
    return null;
  }

  // Falling back to a shared seat's softphone, for somebody with no seat at all.
  //
  // The network path rings the *seat owner's* handset, which is no use to the person
  // actually making the call, so registering their browser as the seat is the only way to
  // put the audio where they are. Narrow on purpose — only for a grant explicitly given
  // calling rights — and still single-occupancy, which is why the badge says so.
  const grant = await DialerSeatGrant.findOne({ memberEmail: me, canCall: true })
    .select("seatEmail")
    .lean<{ seatEmail?: string } | null>()
    .catch(() => null);
  const seat = (grant?.seatEmail || "").toLowerCase().trim();
  if (!seat) return null;

  // Matched on the ACCOUNT the link authorises, not on who created it.
  //
  // Looking it up by `linkedBy` asked "what did the seat owner connect?" — and if they
  // had connected a colleague's account by mistake, everybody borrowing the seat was
  // quietly registered as that colleague instead. Four people ended up on one
  // registration that way. What is wanted is a link that authorises *this seat*, whoever
  // happened to set it up.
  const shared = await DialerIdentity.findOne({ email: seat })
    .sort({ updatedAt: -1 })
    .lean<{ email: string; updatedAt?: Date } | null>();
  if (!shared) return null;
  return {
    email: shared.email,
    connectedAt: shared.updatedAt ? new Date(shared.updatedAt).toISOString() : null,
    shared: seat,
  };
}
