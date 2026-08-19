import crypto from "crypto";
import Project from "@/lib/models/project";
import Template from "@/lib/models/template";
import { fetchAllCampaigns, fetchCampaignSequences } from "@/lib/smartlead";

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function contentHash(subject: string, body: string): string {
  const normSubject = subject.trim();
  const normBody = body.replace(/\s+/g, " ").trim();
  const h = crypto.createHash("sha256");
  h.update(`${normSubject}::${normBody}`);
  return h.digest("hex").slice(0, 24);
}

export type SmartleadSyncResult = { created: number; updated: number; total: number; campaigns: number };

export async function resolveClientCampaignIds(projectId: string): Promise<number[]> {
  const project = await Project.findOne({ id: projectId }).select("id clientName smartleadCampaignIds").lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>();
  if (!project) return [];
  const explicit = (project.smartleadCampaignIds || [])
    .map((s) => Number(String(s).trim()))
    .filter((n) => Number.isFinite(n));
  if (explicit.length > 0) return Array.from(new Set(explicit));
  if (!project.clientName) return [];
  const all = await fetchAllCampaigns().catch(() => []);
  const cName = normalize(project.clientName);
  if (!cName) return [];
  return Array.from(new Set(all.filter((c) => normalize(c.name || "").includes(cName)).map((c) => c.id)));
}

export async function resolveAllClientCampaignIds(projectId: string): Promise<number[]> {
  const project = await Project.findOne({ id: projectId }).select("id clientName smartleadCampaignIds").lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>();
  if (!project) return [];
  const ids = new Set<number>(
    (project.smartleadCampaignIds || [])
      .map((s) => Number(String(s).trim()))
      .filter((n) => Number.isFinite(n))
  );
  const cName = normalize(project.clientName || "");
  if (cName) {
    const all = await fetchAllCampaigns().catch(() => []);
    for (const c of all) {
      if (normalize(c.name || "").includes(cName)) ids.add(c.id);
    }
  }
  return Array.from(ids);
}

type TemplateLookup = { _id: unknown; id: string; linkedCampaignIds?: number[]; contentHash?: string; subject?: string; body?: string };

export async function syncSmartleadTemplates(projectId: string): Promise<SmartleadSyncResult> {
  if (!process.env.SMARTLEAD_API_KEY) return { created: 0, updated: 0, total: 0, campaigns: 0 };

  const campaignIds = await resolveClientCampaignIds(projectId);
  if (campaignIds.length === 0) return { created: 0, updated: 0, total: 0, campaigns: 0 };

  const sequencesByCampaign = await Promise.all(campaignIds.map(async (id) => {
    const seqs = await fetchCampaignSequences(String(id)).catch(() => []);
    return { campaignId: id, sequences: seqs };
  }));

  type Bucket = { subject: string; body: string; campaigns: Set<number>; stepNumbers: Set<number> };
  const buckets = new Map<string, Bucket>();

  for (const { campaignId, sequences } of sequencesByCampaign) {
    for (const step of sequences) {
      const variants = step.sequence_variants && step.sequence_variants.length > 0
        ? step.sequence_variants.map((v) => ({ subject: v.subject || step.subject || "", body: v.email_body || step.email_body || "" }))
        : [{ subject: step.subject || "", body: step.email_body || "" }];
      for (const v of variants) {
        if (!v.subject && !v.body) continue;
        const hash = contentHash(v.subject, v.body);
        let bucket = buckets.get(hash);
        if (!bucket) {
          bucket = { subject: v.subject, body: v.body, campaigns: new Set(), stepNumbers: new Set() };
          buckets.set(hash, bucket);
        }
        bucket.campaigns.add(campaignId);
        if (typeof step.seq_number === "number") bucket.stepNumbers.add(step.seq_number);
      }
    }
  }

  const existingImported = await Template.find({ projectId, source: "smartlead-import" })
    .select("_id id linkedCampaignIds contentHash subject body")
    .lean<TemplateLookup[]>();
  const byHash = new Map<string, TemplateLookup>();
  for (const t of existingImported) {
    if (t.contentHash) byHash.set(t.contentHash, t);
  }
  const byContent = new Map<string, TemplateLookup>();
  for (const t of existingImported) {
    if (!t.contentHash && (t.subject || t.body)) {
      const h = contentHash(t.subject || "", t.body || "");
      byContent.set(h, t);
    }
  }

  let created = 0;
  let updated = 0;
  const now = new Date();

  for (const [hash, bucket] of buckets.entries()) {
    const existing = byHash.get(hash) || byContent.get(hash);
    const campaignList = Array.from(bucket.campaigns);
    const stepList = Array.from(bucket.stepNumbers).sort((a, b) => a - b);

    if (existing) {
      const merged = Array.from(new Set([...(existing.linkedCampaignIds || []), ...campaignList]));
      await Template.updateOne(
        { _id: existing._id },
        {
          $set: {
            linkedCampaignIds: merged,
            lastSeenInSmartleadAt: now,
            contentHash: hash,
          },
        },
      );
      updated++;
    } else {
      const stepStr = stepList.join(", ");
      await Template.create({
        id: crypto.randomUUID(),
        projectId,
        name: bucket.subject ? bucket.subject.slice(0, 80) : `Campaign Step ${stepStr || "?"}`,
        subject: bucket.subject,
        body: bucket.body,
        description: stepStr ? `Campaign sequence step ${stepStr}` : "",
        tags: [],
        status: "active",
        linkedCampaignIds: campaignList,
        createdBy: "auto-sync",
        source: "smartlead-import",
        sourceMeta: { stepNumbers: stepList },
        contentHash: hash,
        lastSeenInSmartleadAt: now,
      });
      created++;
    }
  }

  return { created, updated, total: buckets.size, campaigns: campaignIds.length };
}

/**
 * Remove templates a client only ever had because of a campaign link that has since been
 * taken away.
 *
 * Imported templates are attributed to whichever client the campaign was linked to at the
 * time. Unlinking or archiving that campaign removes the campaign from the client — but
 * left the copy it pulled in behind, where it kept counting towards that client's Top
 * Performing. A CleverTap template was ranked as Creatium's best-performing email, with
 * CleverTap's send volume, months after the link was corrected.
 *
 * Only auto-imported templates are touched; anything a human wrote or uploaded is left
 * alone even if it happens to carry the same campaign link.
 */
export async function removeImportedTemplatesForCampaign(
  projectId: string,
  campaignId: number | string,
): Promise<number> {
  const id = Number(campaignId);
  if (!projectId || !Number.isFinite(id)) return 0;
  const res = await Template.deleteMany({
    projectId,
    source: "smartlead-import",
    linkedCampaignIds: id,
  });
  return res.deletedCount || 0;
}
