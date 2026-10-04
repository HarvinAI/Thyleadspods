
const PROVIDER_ID_FLOOR = 1_000_000_000_000;

function fnv32(seed: string, offset: number): number {
  let h = offset >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function surrogateNumericId(seed: string): number {
  const high = fnv32(seed, 0x811c9dc5) % 1_000_000_000;
  const low = fnv32(`${seed}#`, 0x9e3779b9) % 1_000_000;
  return PROVIDER_ID_FLOOR + high * 1_000_000 + low;
}

export function isSurrogateId(id: number | null | undefined): boolean {
  return typeof id === "number" && Number.isFinite(id) && id >= PROVIDER_ID_FLOOR;
}

export function portalCampaignId(harvinId: string): number {
  return surrogateNumericId(`portal:campaign:${String(harvinId || "").trim()}`);
}
