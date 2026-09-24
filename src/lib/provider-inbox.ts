import { surrogateNumericId } from "@/lib/provider-ids";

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
