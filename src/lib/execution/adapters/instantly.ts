import {
  instantlyConfigured, instantlyGet,
  createInstantlyCampaign, patchInstantlyCampaign, getInstantlyCampaign,
  activateInstantlyCampaign, pauseInstantlyCampaign,
  addInstantlyLeads, deleteInstantlyLead, listInstantlyAccounts, getInstantlyAnalytics,
  type InstantlySchedule,
} from "@/lib/instantly";
import type { EmailExecutionProvider } from "../provider";
import type {
  CampaignStatusReport, LeadInput, ProviderMailbox, ProviderResult, ProviderStatus,
  ScheduleInput, SequenceStepInput, SettingsInput,
} from "../types";

// Second implementation of the same contract. Its value is not only that Instantly can
// run campaigns — it is that writing it proves the seam is real: nothing outside this
// file had to change to gain a provider.

/** Instantly reports campaign state as a number. Negative values are stalls, not pauses. */
function mapStatus(raw: number | undefined): ProviderStatus {
  switch (Number(raw)) {
    case 0: return "draft";
    case 1: return "running";
    case 2: return "paused";
    case 3: return "completed";
    case 4: return "running";      // running subsequences
    case -1: case -2: case -99:
      // Not sending, but the operator did not ask for that — reporting it as "paused"
      // would let reconciliation call a stalled campaign healthy.
      return "stopped";
    default: return "unknown";
  }
}

function isPermanent(message: string): boolean {
  return /\b(400|401|402|403|404|409|422)\b|invalid|unauthor|not found|no active paid plan/i.test(message || "");
}

async function call<T>(fn: () => Promise<T>): Promise<ProviderResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, raw: data };
  } catch (e) {
    const error = e instanceof Error ? e.message : "provider call failed";
    return { ok: false, error, permanent: isPermanent(error) };
  }
}

/**
 * Harvin (like Smartlead) states a delay as "wait this long BEFORE this email".
 * Instantly states it as "wait this long before the NEXT email". Passing our numbers
 * through unchanged would shift every follow-up by one gap — the opener would inherit
 * step 2's wait and the final email would go out immediately. So the delays are shifted
 * one step forward, and the last step carries none.
 */
export function toInstantlySteps(steps: SequenceStepInput[]): Array<Record<string, unknown>> {
  const ordered = [...steps].sort((a, b) => a.step - b.step);
  return ordered.map((s, i) => ({
    type: "email",
    delay: Number(ordered[i + 1]?.delayDays ?? 0) || 0,
    delay_unit: "days",
    variants: [{ subject: s.subject || "", body: s.body || "", v_disabled: false }],
  }));
}

/** Instantly wants days as {"0":true,…}; Harvin holds an array of day numbers. */
export function toInstantlyDays(daysOfWeek: number[]): Record<string, boolean> {
  const set = new Set((daysOfWeek || []).map(Number));
  const out: Record<string, boolean> = {};
  for (let d = 0; d <= 6; d++) out[String(d)] = set.has(d);
  return out;
}

export function toInstantlySchedule(s: ScheduleInput): InstantlySchedule {
  return {
    start_date: s.startDate ? new Date(s.startDate).toISOString().slice(0, 10) : null,
    schedules: [{
      name: "Sending window",
      timing: { from: s.startHour || "09:00", to: s.endHour || "18:00" },
      days: toInstantlyDays(s.daysOfWeek),
      timezone: s.timezone || "Asia/Kolkata",
    }],
  };
}

function settingsPayload(s: SettingsInput): Record<string, unknown> {
  return {
    // Instantly only stops on reply. The capability descriptor already warns that a
    // click/open rule cannot be carried over, so this falls back rather than pretending.
    stop_on_reply: true,
    open_tracking: !!s.trackOpens,
    link_tracking: !!s.trackClicks,
    text_only: !!s.plainText,
    match_lead_esp: !!s.espMatching,
  };
}

export const instantlyAdapter: EmailExecutionProvider = {
  id: "instantly",

  async health() {
    if (!instantlyConfigured()) return { ok: false, error: "INSTANTLY_API_KEY is not set" };
    const started = Date.now();
    try {
      await instantlyGet("/campaigns?limit=1");
      return { ok: true, data: { latencyMs: Date.now() - started } };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "unreachable" };
    }
  },

  async createCampaign({ name }) {
    // campaign_schedule is required at creation, so a default window goes up front and
    // the real one is applied by setSchedule a moment later.
    const r = await call(() => createInstantlyCampaign({
      name,
      campaign_schedule: toInstantlySchedule({
        timezone: "Asia/Kolkata", daysOfWeek: [1, 2, 3, 4, 5],
        startHour: "09:00", endHour: "18:00",
        minGapMinutes: 20, maxNewLeadsPerDay: 100, startDate: null,
      }),
    }));
    if (!r.ok || !r.data?.id) return { ok: false, error: r.error || "create failed", permanent: r.permanent };
    return { ok: true, data: { externalId: String(r.data.id) }, raw: r.raw };
  },

  updateCampaign(externalId, input) {
    if (!input.name) return Promise.resolve({ ok: true });
    return call(() => patchInstantlyCampaign(externalId, { name: input.name }));
  },

  startCampaign(externalId) { return call(() => activateInstantlyCampaign(externalId)); },
  pauseCampaign(externalId) { return call(() => pauseInstantlyCampaign(externalId)); },
  // Instantly has no distinct "stopped" state; pausing is the closest honest equivalent.
  stopCampaign(externalId) { return call(() => pauseInstantlyCampaign(externalId)); },

  async addLeads(externalId, leads: LeadInput[]) {
    // Their bulk endpoint takes at most 1000 per call.
    const CHUNK = 1000;
    let accepted = 0;
    for (let i = 0; i < leads.length; i += CHUNK) {
      const batch = leads.slice(i, i + CHUNK).map((l) => ({
        email: l.email,
        first_name: l.firstName || "",
        last_name: l.lastName || "",
        company_name: l.companyName || "",
        custom_variables: l.customFields,
      }));
      const r = await call(() => addInstantlyLeads(externalId, batch));
      if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
      // The response is a summary; trust its count over the batch size so silently
      // skipped or invalid rows are not reported as accepted.
      accepted += Number(r.data?.leads_uploaded ?? batch.length) || 0;
    }
    return { ok: true, data: { accepted } };
  },

  removeLead(_externalId, providerLeadId) {
    return call(() => deleteInstantlyLead(providerLeadId));
  },

  async connectMailbox(externalId, ids) {
    // Senders are attached as an array of ADDRESSES on the campaign itself, so the ids
    // handed down here are already emails — which is exactly how Harvin stores them.
    const current = await call(() => getInstantlyCampaign(externalId));
    const existing = (current.data?.email_list || []).map((e) => String(e).toLowerCase());
    const merged = [...new Set([...existing, ...ids.map((i) => String(i).toLowerCase())])].filter(Boolean);
    return call(() => patchInstantlyCampaign(externalId, { email_list: merged }));
  },

  async disconnectMailbox(externalId, ids) {
    const current = await call(() => getInstantlyCampaign(externalId));
    const drop = new Set(ids.map((i) => String(i).toLowerCase()));
    const remaining = (current.data?.email_list || [])
      .map((e) => String(e).toLowerCase())
      .filter((e) => !drop.has(e));
    return call(() => patchInstantlyCampaign(externalId, { email_list: remaining }));
  },

  pushSequence(externalId, steps: SequenceStepInput[]) {
    // Only sequences[0] is read, per their own documentation.
    return call(() => patchInstantlyCampaign(externalId, {
      sequences: [{ steps: toInstantlySteps(steps) }],
    }));
  },

  setSchedule(externalId, schedule: ScheduleInput) {
    return call(() => patchInstantlyCampaign(externalId, {
      campaign_schedule: toInstantlySchedule(schedule),
      daily_limit: schedule.maxNewLeadsPerDay,
      email_gap: schedule.minGapMinutes,
    }));
  },

  applySettings(externalId, settings: SettingsInput) {
    return call(() => patchInstantlyCampaign(externalId, settingsPayload(settings)));
  },

  async listMailboxes(): Promise<ProviderResult<ProviderMailbox[]>> {
    const r = await call(() => listInstantlyAccounts());
    if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
    const rows = (r.data || []).map((a) => {
      const st = Number(a.status);
      // 1 active and 3 (temporary maintenance pause, auto-resumes) can still send;
      // anything negative is a connection or sending failure.
      const healthy = st === 1 || st === 3;
      return {
        externalId: String(a.email || "").toLowerCase(),   // addresses are the key here
        email: String(a.email || "").toLowerCase(),
        name: [a.first_name, a.last_name].filter(Boolean).join(" "),
        healthy,
        dailyLimit: Number(a.daily_limit || 0) || undefined,
        issue: healthy ? undefined : (a.status_message?.e_message || a.status_message?.response || `account status ${st}`),
      } satisfies ProviderMailbox;
    }).filter((m) => m.email);
    return { ok: true, data: rows };
  },

  async getCampaignStatus(externalId): Promise<ProviderResult<CampaignStatusReport>> {
    const r = await call(() => getInstantlyCampaign(externalId));
    if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
    return { ok: true, data: { status: mapStatus(r.data?.status), raw: r.raw }, raw: r.raw };
  },

  async getCampaignStats(externalId) {
    const r = await call(() => getInstantlyAnalytics(externalId));
    if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
    const a = r.data || {};
    // Normalised into the counter names the rest of Harvin already reads, so the cards
    // and reports work against either provider without knowing which one answered.
    return {
      ok: true,
      data: {
        sent_count: a.emails_sent_count ?? 0,
        total_count: a.leads_count ?? 0,
        unique_open_count: a.open_count_unique ?? a.open_count ?? 0,
        unique_reply_count: a.reply_count_unique ?? a.reply_count ?? 0,
        bounce_count: a.bounced_count ?? 0,
        unsubscribed_count: a.unsubscribed_count ?? 0,
        campaign_lead_stats: {
          total: a.leads_count ?? 0,
          completed: a.completed_count ?? 0,
          notStarted: Math.max(0, (a.leads_count ?? 0) - (a.contacted_count ?? 0)),
        },
      } as Record<string, unknown>,
      raw: r.raw,
    };
  },
};
