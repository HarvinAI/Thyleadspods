import type { ProviderId } from "./types";

// What each provider can actually do.
//
// Providers are interchangeable in role, not identical in feature set. Without this,
// swapping one for another silently drops whatever the new one does not support — the
// campaign looks migrated and quietly behaves differently. Declaring capabilities turns
// that into something the migration preview can show before anyone commits.

export type Capability =
  | "schedule"            // send window, days, timezone
  | "sendGap"             // minimum minutes between sends
  | "dailyCap"            // max new leads per day
  | "stopOnReply"
  | "stopOnClick"
  | "stopOnOpen"
  | "trackOpens"
  | "trackClicks"
  | "plainText"
  | "espMatching"
  | "followUpPercentage"
  | "unsubscribeText"
  | "customFields"
  | "deleteCampaign"
  | "perLeadRemoval";

export type ProviderCapabilities = {
  id: ProviderId;
  label: string;
  supports: Set<Capability>;
  /** Hard ceilings worth knowing before a migration, not enforced by us. */
  limits?: { maxLeadsPerCampaign?: number; maxSequenceSteps?: number };
};

const caps = (id: ProviderId, label: string, list: Capability[], limits?: ProviderCapabilities["limits"]): ProviderCapabilities =>
  ({ id, label, supports: new Set(list), limits });

const REGISTRY: Partial<Record<ProviderId, ProviderCapabilities>> = {
  smartlead: caps("smartlead", "Sending platform", [
    "schedule", "sendGap", "dailyCap",
    "stopOnReply", "stopOnClick", "stopOnOpen",
    "trackOpens", "trackClicks", "plainText", "espMatching",
    "followUpPercentage", "unsubscribeText", "customFields",
    "deleteCampaign", "perLeadRemoval",
  ]),
  instantly: caps("instantly", "Instantly", [
    "schedule", "sendGap", "dailyCap",
    "stopOnReply",                 // stop_on_reply is boolean — no click/open variant
    "trackOpens", "trackClicks", "plainText", "espMatching",
    "customFields", "deleteCampaign", "perLeadRemoval",
  ], { maxLeadsPerCampaign: undefined }),
};

export function capabilitiesOf(id: ProviderId): ProviderCapabilities {
  // An unknown provider is assumed to support only the basics rather than everything —
  // guessing high would hide exactly the gaps this exists to reveal.
  return REGISTRY[id] || caps(id, id, ["schedule", "stopOnReply"]);
}

export function supports(id: ProviderId, c: Capability): boolean {
  return capabilitiesOf(id).supports.has(c);
}

/**
 * Which parts of a spec the target provider cannot honour. Each entry is written for an
 * operator deciding whether to go ahead, not for a log.
 */
export function unsupportedForSpec(
  target: ProviderId,
  spec: { settings: { stopOn: string; trackOpens: boolean; trackClicks: boolean; plainText: boolean; espMatching: boolean; followUpPercentage: number; unsubscribeText: string }; schedule: { minGapMinutes: number; maxNewLeadsPerDay: number }; sequence: unknown[] },
): string[] {
  const c = capabilitiesOf(target);
  const out: string[] = [];
  const need = (cap: Capability, msg: string) => { if (!c.supports.has(cap)) out.push(msg); };

  if (spec.settings.stopOn === "reply") need("stopOnReply", `${c.label} cannot stop a lead on reply`);
  if (spec.settings.stopOn === "click") need("stopOnClick", `${c.label} cannot stop a lead on click — it will fall back to stopping on reply`);
  if (spec.settings.stopOn === "open") need("stopOnOpen", `${c.label} cannot stop a lead on open — it will fall back to stopping on reply`);
  if (spec.settings.espMatching) need("espMatching", `${c.label} has no ESP matching — the setting will be dropped`);
  if (spec.settings.followUpPercentage !== 100) need("followUpPercentage", `${c.label} cannot split sending between new leads and follow-ups`);
  if (spec.settings.unsubscribeText) need("unsubscribeText", `${c.label} cannot append a custom unsubscribe line`);
  if (spec.settings.plainText) need("plainText", `${c.label} cannot force plain-text sending`);
  if (spec.schedule.minGapMinutes) need("sendGap", `${c.label} cannot set a minimum gap between sends`);
  if (spec.schedule.maxNewLeadsPerDay) need("dailyCap", `${c.label} cannot cap new leads per day`);

  const max = c.limits?.maxSequenceSteps;
  if (max && spec.sequence.length > max) out.push(`${c.label} allows at most ${max} sequence steps (this campaign has ${spec.sequence.length})`);
  return out;
}
