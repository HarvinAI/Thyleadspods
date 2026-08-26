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
    // A failure body carries the reason; returning null threw it away and left every
    // caller guessing.
    if (!res.ok) return j?.message ? ({ message: j.message } as TokenResponse) : null;
    return j;
  } catch { return null; }
}

/** Exchange the one-time code (valid ten minutes) for a token pair, and remember it. */
export async function exchangeCode(code: string, email: string, linkedBy: string): Promise<{ ok: boolean; error?: string }> {
  if (!oauthConfigured()) return { ok: false, error: "Browser calling is not configured." };
  const t = await tokenCall("/oauth/token/", { code });
  if (!t?.access_token) {
    // The platform's own wording, carried through. "That could not be completed" told
    // nobody anything — an expired code, a mismatched redirect and a rejected app all
    // looked identical, and the page said nothing at all.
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

/**
 * A usable access token for this person, refreshed if it is close to expiring.
 *
 * Returns "" rather than throwing when there is nothing usable — the caller's job is then
 * to show a "connect calling" prompt, which is a normal state, not an error.
 */
/**
 * Is this token still good?
 *
 * An access token can stop working before it expires — the authorisation revoked, the
 * person re-authorised somewhere else — and nothing in the token itself says so. Trusting
 * the expiry alone is how three seats came to be reported as connected while every one of
 * their tokens was dead, leaving the badge to blame the audio.
 *
 * Cached, because this runs on a page load and the answer changes rarely.
 */
const VERIFY_TTL_MS = 5 * 60_000;
const verified = new Map<string, { ok: boolean; at: number }>();

async function tokenWorks(token: string): Promise<boolean> {
  const hit = verified.get(token);
  if (hit && Date.now() - hit.at < VERIFY_TTL_MS) return hit.ok;
  try {
    const res = await fetch(`${API}/oauth/verify-token/`, {
      method: "POST",
      headers: { Authorization: appAuth(), "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean } | null;
    const ok = !!j?.success;
    verified.set(token, { ok, at: Date.now() });
    return ok;
  } catch {
    // Unreachable is not the same as invalid — let the caller try the token.
    return true;
  }
}

export async function accessTokenFor(email: string): Promise<{ token: string; email: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const e = email.toLowerCase().trim();
  const row = await DialerIdentity.findOne({ email: e })
    .lean<{ email: string; accessToken?: string; refreshToken?: string; expiresAt?: Date } | null>();
  if (!row?.accessToken) return null;

  const stale = !row.expiresAt || new Date(row.expiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS;
  // Checked even when it looks fresh: a token can be revoked long before it expires, and
  // handing a dead one to the browser produces a softphone that fails with no explanation.
  if (!stale && await tokenWorks(row.accessToken)) return { token: row.accessToken, email: row.email };

  if (!row.refreshToken) {
    await DialerIdentity.updateOne({ email: e }, { $set: { lastError: "Authorisation expired — reconnect calling." } });
    return null;
  }
  const t = await tokenCall("/oauth/token/refresh/", { refresh: row.refreshToken });
  if (!t?.access_token) {
    await DialerIdentity.updateOne({ email: e }, { $set: { lastError: "Could not refresh — reconnect calling." } });
    // Returning the old token here was the bug: the refresh had definitively failed, so it
    // is dead, and handing it over produced a badge that said "audio unavailable" and a
    // retry that could never succeed. Saying "not connected" is what leads somewhere —
    // reconnecting works.
    return null;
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

/**
 * Which calling account this person's softphone should register as.
 *
 * Resolved from the *seat*, never from who happened to authorise it.
 *
 * There is one stored authorisation per platform account — that is what the softphone
 * needs — and it carries a `linkedBy` recording who set it up. Reading the answer out of
 * `linkedBy` made the connection belong to that one person: when a second colleague on
 * the same line authorised the same account, `linkedBy` moved to them and the first one's
 * softphone went quiet, showing "Enable browser calling" again on the next page load.
 * Each would take it back in turn, forever.
 *
 * So the question asked here is "which account should this person be on?" — their own
 * seat if they have one, otherwise the seat their line sits on — and then simply "is that
 * account authorised?". Connecting once is enough, for everyone on the line, permanently.
 */
export async function identityFor(actor: string): Promise<{ email: string; connectedAt: string | null; shared?: string } | null> {
  if (!oauthConfigured()) return null;
  await connectDB();
  const me = (actor || "").toLowerCase().trim();
  if (!me) return null;

  const users = await listUsers().catch(() => null);
  const hasOwnSeat = !!users?.ok && users.data.some((u) => (u.email || "").toLowerCase() === me && u.is_active);

  // A seat of your own is always the one to register as. Registering as a colleague
  // instead knocks both of you off — a registration is single-occupancy.
  let target = hasOwnSeat ? me : "";

  if (!target) {
    // No seat: the line's seat, if the grant carries calling rights.
    const grant = await DialerSeatGrant.findOne({ memberEmail: me, canCall: true })
      .select("seatEmail")
      .lean<{ seatEmail?: string } | null>()
      .catch(() => null);
    target = (grant?.seatEmail || "").toLowerCase().trim();
  }

  if (!target) {
    // Neither a seat nor a line — whatever they authorised themselves, if anything.
    const own = await DialerIdentity.findOne({ linkedBy: me })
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
    // Flagged when it is not their own seat: only one browser at a time can hold it, and
    // the badge says so rather than reporting a fault.
    shared: target !== me ? target : undefined,
  };
}
