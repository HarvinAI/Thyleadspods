import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Stream a call recording through our own origin.
 *
 * The platform hands out a signed URL that 301s to add a slash, then 302s to S3. A media
 * element following that chain never got a playable response — it sat in NETWORK_LOADING
 * with nothing buffered and no error to explain itself, and a plain fetch of the same URL
 * failed CORS, because a cross-origin redirect drops the permission unless every hop
 * grants it and the S3 leg does not.
 *
 * Proxying sidesteps all of it: same origin, one hop, no preflight. Range headers are
 * passed through in both directions so the player can still seek instead of downloading
 * the whole file to jump to the end.
 */

/** Only the platform's own recordings — this must never become a general fetcher. */
const ALLOWED_HOSTS = new Set(["api.frejun.com"]);

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("u") || "";
  if (!raw) return NextResponse.json({ error: "u required" }, { status: 400 });

  let target: URL;
  try { target = new URL(raw); } catch { return NextResponse.json({ error: "bad url" }, { status: 400 }); }
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    return NextResponse.json({ error: "That is not a recording URL." }, { status: 400 });
  }

  const range = req.headers.get("range");
  try {
    const upstream = await fetch(target.toString(), {
      headers: range ? { Range: range } : {},
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json({ error: `Recording unavailable (${upstream.status})` }, { status: upstream.status });
    }

    const headers = new Headers();
    headers.set("Content-Type", upstream.headers.get("content-type") || "audio/wav");
    for (const h of ["content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    if (!headers.has("accept-ranges")) headers.set("Accept-Ranges", "bytes");
    // A recording never changes once the call is over.
    headers.set("Cache-Control", "private, max-age=3600");

    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    const aborted = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return NextResponse.json({ error: aborted ? "The recording took too long to fetch." : "Could not fetch the recording." }, { status: 504 });
  }
}
