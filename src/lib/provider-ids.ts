/**
 * Numeric stand-ins for a provider's own identifiers.
 *
 * Harvin's older surfaces key campaigns and leads on numbers, because Smartlead — the
 * only platform there has ever been — issues numbers. Instantly issues UUIDs. Widening
 * those columns would mean touching every query, route and component that reads one, so
 * a provider's identifier is folded into a deterministic surrogate and the real one is
 * kept alongside.
 *
 * Deterministic matters: the same campaign always lands on the same number, which is
 * what makes a webhook safe to receive twice and a portal link safe to bookmark. The
 * range is reserved far above any id Smartlead will plausibly issue — their newest
 * campaigns are around four million — so a surrogate can never be mistaken for a real
 * one, and `isSurrogateId` is how a route tells which it is holding.
 */

const PROVIDER_ID_FLOOR = 1_000_000_000_000;

/** FNV-1a, 32 bits, in integer arithmetic so it holds at this compile target. */
function fnv32(seed: string, offset: number): number {
  let h = offset >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * A stable number for a provider's string id: ≥ 1e12, and comfortably inside the range
 * JavaScript counts exactly. Two independently seeded hashes are interleaved rather than
 * one, because 32 bits over a growing set is close enough to a birthday collision to
 * matter and 50 is not.
 */
export function surrogateNumericId(seed: string): number {
  const high = fnv32(seed, 0x811c9dc5) % 1_000_000_000;
  const low = fnv32(`${seed}#`, 0x9e3779b9) % 1_000_000;
  return PROVIDER_ID_FLOOR + high * 1_000_000 + low;
}

/** True when this id was minted here rather than issued by Smartlead. */
export function isSurrogateId(id: number | null | undefined): boolean {
  return typeof id === "number" && Number.isFinite(id) && id >= PROVIDER_ID_FLOOR;
}

/**
 * The number the client portal uses for a campaign that has no Smartlead id.
 *
 * Seeded on the Harvin campaign id rather than the provider's, so the portal keeps
 * pointing at the same card if the campaign is ever rebuilt on another platform.
 */
export function portalCampaignId(harvinId: string): number {
  return surrogateNumericId(`portal:campaign:${String(harvinId || "").trim()}`);
}
