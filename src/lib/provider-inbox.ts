import { surrogateNumericId } from "@/lib/provider-ids";

export function instantlyThreadIds(campaignExternalId: string, leadEmail: string): {
  leadId: number; campaignId: number; threadKey: string;
} {
  const campaign = String(campaignExternalId || "").trim().toLowerCase();
  const email = String(leadEmail || "").trim().toLowerCase();
  const campaignId = surrogateNumericId(`instantly:campaign:${campaign}`);
  const leadId = surrogateNumericId(`instantly:lead:${campaign}:${email}`);
  return { leadId, campaignId, threadKey: `${leadId}:${campaignId}` };
}
