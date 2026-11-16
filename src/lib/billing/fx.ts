import { connectDB } from "@/lib/mongodb";
import { FxRate } from "@/lib/models/billing";

const PAIR = "USD_INR";
const FRESH_MS = 6 * 60 * 60 * 1000;

type Rate = { rate: number; at: Date; source: string };

let mem: Rate | null = null;
let inflight: Promise<Rate | null> | null = null;

const sane = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 40 && n < 250;

async function getJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchLive(): Promise<Rate | null> {
  const a = (await getJson("https://open.er-api.com/v6/latest/USD")) as { result?: string; rates?: Record<string, number> } | null;
  if (a?.result === "success" && sane(a.rates?.INR)) return { rate: a.rates!.INR, at: new Date(), source: "open.er-api.com" };
  const b = (await getJson("https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR")) as { rates?: Record<string, number> } | null;
  if (sane(b?.rates?.INR)) return { rate: b!.rates!.INR, at: new Date(), source: "frankfurter.dev" };
  return null;
}

function refresh(): Promise<Rate | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    const live = await fetchLive();
    if (!live) return null;
    await connectDB();
    await FxRate.updateOne({ pair: PAIR }, { $set: { rate: live.rate, source: live.source, fetchedAt: live.at } }, { upsert: true });
    mem = live;
    return live;
  })().catch(() => null).finally(() => { inflight = null; });
  return inflight;
}

export async function usdToInr(): Promise<Rate> {
  const now = Date.now();
  if (mem && now - mem.at.getTime() < FRESH_MS) return mem;
  await connectDB();
  const doc = await FxRate.findOne({ pair: PAIR }).lean<{ rate: number; fetchedAt: Date; source?: string } | null>();
  if (doc && sane(doc.rate)) {
    mem = { rate: doc.rate, at: new Date(doc.fetchedAt), source: doc.source || "" };
    if (now - mem.at.getTime() >= FRESH_MS) void refresh();
    return mem;
  }
  const live = await refresh();
  if (live) return live;
  const fallback = Number(process.env.USD_INR_RATE || "");
  if (sane(fallback)) return { rate: fallback, at: new Date(), source: "USD_INR_RATE" };
  throw new Error("The rupee exchange rate isn't available right now. Please try again in a minute.");
}

export const inrFromUsd = (usd: number, rate: number) => Math.round(Number(usd || 0) * rate * 100) / 100;
