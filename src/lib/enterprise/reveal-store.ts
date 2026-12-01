import { connectDB } from "@/lib/mongodb";
import { BuildLead } from "@/lib/models/build-run";
import { fillLeadContact } from "@/lib/enterprise/build-import";
import { linkedinKey, nameKey, splitName, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal";
import { normDomain } from "@/lib/enterprise/build-fields";

export async function saveRevealToWorkspace(companyId: string, projectId: string, kind: RevealKind, input: RevealInput, value: string, opts: { relink?: boolean } = {}): Promise<void> {
  await connectDB();
  const { first, last, full } = splitName(input);
  const person: Record<string, string> = {
    full_name: full, first_name: first, last_name: last, job_title: input.title || "",
    linkedin_url: input.linkedin || "", company_name: input.company || "", company_domain: normDomain(input.domain || ""),
  };
  await fillLeadContact(projectId, person, kind, value, opts);
  const li = linkedinKey(input.linkedin);
  const nk = nameKey(first, last, full);
  const d = normDomain(input.domain || "");
  const leads = await BuildLead.find({ companyId, projectId, ...(d ? { accountDomain: d } : {}) })
    .select("_id input enriched").limit(500).lean<Array<{ _id: unknown; input?: Record<string, string>; enriched?: Record<string, string> }>>();
  const hits = leads.filter((l) => {
    const i = l.input || {};
    if (li && linkedinKey(i.linkedin_url) === li) return true;
    return !!nk && nameKey(i.first_name, i.last_name, i.full_name) === nk;
  });
  for (const h of hits) {
    if ((h.input || {})[kind] || (h.enriched || {})[kind]) continue;
    await BuildLead.updateOne({ _id: h._id }, { $set: { [`enriched.${kind}`]: value } });
  }
}
