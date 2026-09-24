import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
    headers.set("Cache-Control", "private, max-age=3600");

    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    const aborted = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return NextResponse.json({ error: aborted ? "The recording took too long to fetch." : "Could not fetch the recording." }, { status: 504 });
  }
}
