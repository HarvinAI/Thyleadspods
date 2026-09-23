import {
  createSmartleadCampaign, updateCampaignStatus, addSmartleadSequences, fetchAllCampaigns,
  addLeadsToCampaign, deleteCampaignLead, setCampaignEmailAccounts,
  fetchCampaign, fetchCampaignAnalytics, renameSmartleadCampaign,
  fetchCampaignEmailAccounts, invalidateSmartleadCache, probeSmartleadRateHeaders,
  updateCampaignSchedule, updateCampaignGeneralSettings, fetchAllEmailAccounts,
  type SmartleadLeadInput, type TrackSetting,
} from "@/lib/smartlead";
import { getConnectionFlags } from "@/lib/mailbox-health";
import type { EmailExecutionProvider } from "../provider";
import type {
  CampaignStatusReport, LeadInput, ProviderResult, ProviderStatus, SequenceStepInput,
  ProviderMailbox, ScheduleInput, SettingsInput,
} from "../types";

// Everything vendor-specific lives behind this file. If Smartlead changes an endpoint,
// renames a status or is replaced entirely, only this adapter moves.

function mapStatus(raw: string): ProviderStatus {
  const v = (raw || "").toLowerCase().trim();
  if (v === "active" || v === "start" || v === "started" || v === "running") return "running";
  if (v === "paused" || v === "pause") return "paused";
  if (v === "stopped" || v === "stop") return "stopped";
  if (v === "completed" || v === "complete") return "completed";
  if (v === "drafted" || v === "draft") return "draft";
  return "unknown";
}

// A 4xx will never succeed on retry; anything else (timeout, 429, 5xx) is worth retrying.
function isPermanent(message: string): boolean {
  return /\b(400|401|403|404|409|422)\b|not found|forbidden|invalid|unauthor/i.test(message || "");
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

export const smartleadAdapter: EmailExecutionProvider = {
  id: "smartlead",

  async health() {
    // Probe a real listing endpoint. Asking for a bogus campaign id came back 400
    // ("campaign_id must be a number"), which the control centre then displayed as an
    // outage — a validation error proves the API is *up*, not down.
    const started = Date.now();
    try {
      const r = await probeSmartleadRateHeaders("/campaigns?offset=0&limit=1");
      const latencyMs = Date.now() - started;
      if (r.status >= 200 && r.status < 300) return { ok: true, data: { latencyMs } };
      // 401/403 means the key is wrong, 5xx means they are down — both are real outages
      // for us; 429 is throttling, which is degraded but alive.
      return { ok: false, error: `HTTP ${r.status}${r.bodySnippet ? ` — ${r.bodySnippet.slice(0, 120)}` : ""}` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "unreachable" };
    }
  },

  async createCampaign({ name, clientId }) {
    const r = await call(() => createSmartleadCampaign(name, clientId ? { clientId } : undefined));
    if (!r.ok || !r.data) return { ok: false, error: r.error || "create failed", permanent: r.permanent };
    return { ok: true, data: { externalId: String(r.data.id) }, raw: r.raw };
  },

  updateCampaign(externalId, input) {
    if (!input.name) return Promise.resolve({ ok: true });
    return call(() => renameSmartleadCampaign(externalId, input.name as string));
  },

  startCampaign(externalId) { return call(() => updateCampaignStatus(externalId, "START")); },
  pauseCampaign(externalId) { return call(() => updateCampaignStatus(externalId, "PAUSED")); },
  stopCampaign(externalId) { return call(() => updateCampaignStatus(externalId, "STOPPED")); },

  async addLeads(externalId, leads: LeadInput[]) {
    const payload: SmartleadLeadInput[] = leads.map((l) => ({
      email: l.email,
      first_name: l.firstName || "",
      last_name: l.lastName || "",
      company_name: l.companyName || "",
      custom_fields: l.customFields,
    })) as SmartleadLeadInput[];
    const r = await call(() => addLeadsToCampaign(externalId, payload));
    return r.ok ? { ok: true, data: { accepted: leads.length }, raw: r.raw } : r as ProviderResult<{ accepted: number }>;
  },

  removeLead(externalId, providerLeadId) {
    return call(() => deleteCampaignLead(externalId, providerLeadId));
  },

  async connectMailbox(externalId, ids) {
    const current = await call(() => fetchCampaignEmailAccounts(externalId));
    const existing = (current.data || []).map((a) => String(a.id ?? ""));
    const merged = [...new Set([...existing, ...ids])].filter(Boolean).map(Number);
    return call(() => setCampaignEmailAccounts(externalId, merged));
  },

  async disconnectMailbox(externalId, ids) {
    const current = await call(() => fetchCampaignEmailAccounts(externalId));
    const existing = (current.data || []).map((a) => String(a.id ?? ""));
    const remaining = existing.filter((id) => !ids.includes(id)).filter(Boolean).map(Number);
    return call(() => setCampaignEmailAccounts(externalId, remaining));
  },

  pushSequence(externalId, steps: SequenceStepInput[]) {
    // The vendor helper already speaks this shape; the adapter's job is only to keep
    // Harvin's neutral SequenceStepInput from leaking vendor field names outward.
    return call(() => addSmartleadSequences(Number(externalId), steps.map((s) => ({
      step: s.step, delayDays: s.delayDays, subject: s.subject, body: s.body,
    }))));
  },

  setSchedule(externalId, schedule: ScheduleInput) {
    return call(() => updateCampaignSchedule(externalId, {
      timezone: schedule.timezone,
      days_of_the_week: schedule.daysOfWeek,
      start_hour: schedule.startHour,
      end_hour: schedule.endHour,
      min_time_btw_emails: schedule.minGapMinutes,
      max_new_leads_per_day: schedule.maxNewLeadsPerDay,
      schedule_start_time: schedule.startDate,
    }));
  },

  applySettings(externalId, settings: SettingsInput) {
    // Smartlead expresses tracking as opt-OUT flags, so Harvin's positive "trackOpens"
    // becomes the absence of a DONT_TRACK entry.
    const track: TrackSetting[] = [];
    if (!settings.trackOpens) track.push("DONT_TRACK_EMAIL_OPEN");
    if (!settings.trackClicks) track.push("DONT_TRACK_LINK_CLICK");
    return call(() => updateCampaignGeneralSettings(externalId, {
      stop_lead_settings: settings.stopOn === "click" ? "CLICK_ON_A_LINK"
        : settings.stopOn === "open" ? "OPEN_AN_EMAIL" : "REPLY_TO_AN_EMAIL",
      track_settings: track,
      send_as_plain_text: settings.plainText,
      follow_up_percentage: settings.followUpPercentage,
      enable_ai_esp_matching: settings.espMatching,
      unsubscribe_text: settings.unsubscribeText,
    }));
  },

  async listMailboxes(): Promise<ProviderResult<ProviderMailbox[]>> {
    const r = await call(() => fetchAllEmailAccounts());
    if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
    const rows = (r.data || []).map((a) => {
      const flags = getConnectionFlags(a);
      return {
        externalId: String((a as { id?: number }).id ?? ""),
        email: String(a.from_email || "").toLowerCase(),
        name: String((a as { from_name?: string }).from_name || ""),
        healthy: flags.smtpOk,
        dailyLimit: Number(a.message_per_day || 0) || undefined,
        issue: flags.smtpOk ? undefined : "sender cannot currently send",
      } satisfies ProviderMailbox;
    }).filter((m) => m.email && m.externalId);
    return { ok: true, data: rows };
  },

  async getCampaignStatus(externalId): Promise<ProviderResult<CampaignStatusReport>> {
    // Verification is worthless if it can be answered by the same stale cache entry the
    // write just invalidated, so force a fresh read of both sources.
    await invalidateSmartleadCache(`/campaigns/${externalId}`).catch(() => undefined);

    const single = await call(() => fetchCampaign(externalId, { force: true }));
    const fromSingle = single.ok ? mapStatus(String(single.data?.status || "")) : "unknown";
    if (fromSingle !== "unknown") {
      return { ok: true, data: { status: fromSingle, raw: single.raw }, raw: single.raw };
    }

    // The per-campaign endpoint returns an EMPTY status for some campaigns while the
    // list reports it correctly. Without this fallback every verification resolves to
    // "unknown", which would parade real, in-sync campaigns as drifted.
    await invalidateSmartleadCache("/campaigns").catch(() => undefined);
    const list = await call(() => fetchAllCampaigns());
    if (!list.ok) return { ok: false, error: list.error || "status read failed", permanent: list.permanent };
    const match = (list.data || []).find((c) => String(c.id) === String(externalId));
    if (!match) return { ok: false, error: `campaign ${externalId} not found at provider`, permanent: true };
    return { ok: true, data: { status: mapStatus(String(match.status || "")), raw: match }, raw: match };
  },

  async getCampaignStats(externalId) {
    const r = await call(() => fetchCampaignAnalytics(externalId));
    return r.ok
      ? { ok: true, data: (r.data || {}) as Record<string, unknown>, raw: r.raw }
      : { ok: false, error: r.error, permanent: r.permanent };
  },
};
