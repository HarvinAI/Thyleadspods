"use client";

export type WizardSeqStep = { subject: string; body: string; delayDays: number };
export type WizardLead = { email: string; first_name: string; last_name: string; company_name: string };

export async function loadWizardSeed(opts: { localId: string; smartleadId: number; actor: string }): Promise<{ initialSequences?: WizardSeqStep[]; initialLeads?: WizardLead[] }> {
  let initialSequences: WizardSeqStep[] | undefined;
  let initialLeads: WizardLead[] | undefined;
  try {
    const [seqRes, audRes] = await Promise.all([
      fetch(`/api/smartlead/campaigns/${opts.smartleadId}/sequences?actor=${encodeURIComponent(opts.actor)}`, { cache: "no-store" }),
      fetch(`/api/client-campaigns/${encodeURIComponent(opts.localId)}/audience?actor=${encodeURIComponent(opts.actor)}`, { cache: "no-store" }),
    ]);
    if (seqRes.ok) {
      const data = await seqRes.json();
      const editorRaw = Array.isArray(data?.editorSequences) ? data.editorSequences : [];
      if (editorRaw.length) {
        initialSequences = (editorRaw as Array<Record<string, unknown>>)
          .map((s) => ({ step: Number(s.step) || 0, subject: String(s.subject || ""), body: String(s.body || ""), delayDays: Number(s.delayDays) || 0 }))
          .sort((a, b) => a.step - b.step)
          .map((s) => ({ subject: s.subject, body: s.body, delayDays: s.delayDays }));
      }
      if (!initialSequences) {
        const raw = Array.isArray(data?.sequences) ? (data.sequences as Array<Record<string, unknown>>) : [];
        const mapped = raw
          .map((s) => {
            const variants = (s.sequence_variants || s.seq_variants) as Array<{ subject?: string; email_body?: string }> | undefined;
            const v = Array.isArray(variants) ? variants[0] : undefined;
            const dd = s.seq_delay_details as { delay_in_days?: number; delayInDays?: number } | undefined;
            return {
              step: Number(s.seq_number) || 0,
              subject: String(v?.subject ?? s.subject ?? "").trim(),
              body: String(v?.email_body ?? s.email_body ?? "").trim(),
              delayDays: Number(dd?.delay_in_days ?? dd?.delayInDays ?? 0) || 0,
            };
          })
          .sort((a, b) => a.step - b.step)
          .map((s) => ({ subject: s.subject, body: s.body, delayDays: s.delayDays }));
        if (mapped.length) initialSequences = mapped;
      }
    }
    if (audRes.ok) {
      const aud = await audRes.json();
      const leadRows = Array.isArray(aud?.leads) ? (aud.leads as Array<Record<string, unknown>>) : [];
      const mappedLeads = leadRows
        .map((l) => ({ email: String(l.email || ""), first_name: String(l.firstName || l.first_name || ""), last_name: String(l.lastName || l.last_name || ""), company_name: String(l.company || l.company_name || "") }))
        .filter((l) => l.email);
      if (mappedLeads.length) initialLeads = mappedLeads;
    }
  } catch {  }
  return { initialSequences, initialLeads };
}
