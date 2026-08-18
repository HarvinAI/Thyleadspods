import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ClientCampaign from "@/lib/models/client-campaign";
import { hasEmailProvider } from "./provider";
import type { ProviderId } from "./types";

// Which platform a given campaign runs on, answered in one place.
//
// The point of the whole exercise: product code asks "where does this campaign execute?"
// and never has to know the answer in advance. Changing DEFAULT_EMAIL_PROVIDER changes
// where NEW campaigns are published; campaigns already bound keep running where they are
// until they are explicitly migrated, because silently re-pointing a live campaign would
// abandon its in-flight leads.

export const FALLBACK_PROVIDER: ProviderId = "smartlead";

/** The provider new work should go to, from the environment. */
export function defaultProvider(): ProviderId {
  const fromEnv = (process.env.DEFAULT_EMAIL_PROVIDER || "").trim() as ProviderId;
  return fromEnv && hasEmailProvider(fromEnv) ? fromEnv : FALLBACK_PROVIDER;
}

export type ActiveBinding = { provider: ProviderId; externalId: string } | null;

/**
 * Where this campaign currently executes, or null if it has only ever existed in Harvin.
 * A null answer is normal, not an error — it means the campaign is authored but not yet
 * published anywhere.
 */
export async function activeBindingFor(harvinId: string): Promise<ActiveBinding> {
  await connectDB();

  // An explicit choice recorded on the campaign wins over anything inferred.
  const camp = await ClientCampaign.findOne({ id: harvinId })
    .select("activeProvider smartleadCampaignId").lean<{ activeProvider?: string; smartleadCampaignId?: number } | null>();

  if (camp?.activeProvider && hasEmailProvider(camp.activeProvider as ProviderId)) {
    const b = await ExecutionBinding.findOne({ kind: "campaign", harvinId, provider: camp.activeProvider })
      .select("externalId").lean<{ externalId?: string } | null>();
    if (b?.externalId) return { provider: camp.activeProvider as ProviderId, externalId: b.externalId };
  }

  const anyBinding = await ExecutionBinding.findOne({ kind: "campaign", harvinId, externalId: { $ne: "" } })
    .sort({ updatedAt: -1 }).select("provider externalId").lean<{ provider?: string; externalId?: string } | null>();
  if (anyBinding?.externalId && hasEmailProvider(anyBinding.provider as ProviderId)) {
    return { provider: anyBinding.provider as ProviderId, externalId: anyBinding.externalId };
  }

  // Campaigns created before bindings existed still carry the legacy column.
  if (camp?.smartleadCampaignId) {
    return { provider: "smartlead", externalId: String(camp.smartleadCampaignId) };
  }
  return null;
}

/** Resolve a Harvin campaign from a provider's own campaign id. */
export async function harvinIdForExternal(externalId: string): Promise<string | null> {
  await connectDB();
  const b = await ExecutionBinding.findOne({ kind: "campaign", externalId: String(externalId) })
    .select("harvinId").lean<{ harvinId?: string } | null>();
  if (b?.harvinId) return b.harvinId;
  const n = Number(externalId);
  if (!Number.isFinite(n)) return null;
  const c = await ClientCampaign.findOne({ smartleadCampaignId: n }).select("id").lean<{ id?: string } | null>();
  return c?.id || null;
}
