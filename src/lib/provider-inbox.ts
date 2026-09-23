/**
 * One inbox, several sending platforms.
 *
 * The Inbox keys every thread on a numeric (leadId, campaignId) pair, because Smartlead
 * — the only platform there has ever been — issues numeric ids. Instantly issues UUIDs.
 * Widening those columns would mean touching every query, route and component that reads
 * a thread, so instead a provider's own identifiers are folded into a numeric surrogate
 * and the real ones are stored alongside.
 *
 * The surrogate is deterministic: the same campaign and the same lead always land on the
 * same thread, which is what makes a webhook safe to receive twice. It is reserved far
 * above any id Smartlead will plausibly issue (their newest campaigns are around four
 * million), so a surrogate can never be mistaken for — or collide with — a real one.
 */

const PROVIDER_ID_FLOOR = 1_000_000_000_000;

/** FNV-1a, 32 bits, done in integer arithmetic so it holds at this compile target. */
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
 * one, because 32 bits over a growing inbox is close enough to a birthday collision to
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
 * The lead is keyed on its EMAIL, not on the provider's lead id.
 *
 * A reply is the one event where the address is always present, while the lead id is not
 * — and if the same person is re-imported they get a new lead id but the same address.
 * Keying on the address keeps their replies in one thread either way.
 */
export function instantlyThreadIds(campaignExternalId: string, leadEmail: string): {
  leadId: number; campaignId: number; threadKey: string;
} {
  const campaign = String(campaignExternalId || "").trim().toLowerCase();
  const email = String(leadEmail || "").trim().toLowerCase();
  const campaignId = surrogateNumericId(`instantly:campaign:${campaign}`);
  const leadId = surrogateNumericId(`instantly:lead:${campaign}:${email}`);
  return { leadId, campaignId, threadKey: `${leadId}:${campaignId}` };
}
