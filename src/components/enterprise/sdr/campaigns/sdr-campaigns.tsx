"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, CalendarDays, Check, ChevronDown, FileText, Folder, Loader2, Plus, Send } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { DemoNote, cx } from "@/components/enterprise/head/kit";
import CampaignSetupWizard from "@/components/client/campaign-setup-wizard";
import LinkedInCampaignWizard, { type LeadList, type Sender } from "@/components/heyreach/linkedin-campaign-wizard";
import HeyReachCampaignIntelligence from "@/components/heyreach/heyreach-campaign-intelligence";
import { defaultCampaignName } from "@/lib/campaign-naming";
import { readableTextToHtml } from "@/lib/templates-helpers";
import { demoPayload, type SdrCampaignCard, type SdrCampaignsPayload, type SdrChannel } from "@/lib/enterprise/sdr-demo-campaigns";
import CampaignList, { type CardAction } from "./campaign-list";
import CampaignDashboard, { asDashTab } from "./campaign-dashboard";
import { ChannelTile, Modal, Toast, fmt, fmtDate, pct, useOutside } from "./campaign-ui";

type Project = { id: string; name: string };
type Override = { status?: SdrCampaignCard["status"]; archived?: boolean; pausedByYou?: boolean };
type EmailWizard = { smartleadCampaignId: number; campaignName: string; localCampaignId: string; projectId: string; clientName: string };
type LiWizard = { projectId: string; clientName: string; senders: Sender[]; lists: LeadList[] };

const RANGES: Array<{ days: number; label: string }> = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

const COPY: Record<SdrChannel, { title: string; subtitle: string; toggle: string; dashTitle: string; dashSubtitle: string }> = {
  email: {
    title: "Email campaigns",
    subtitle: "Create, launch and analyze your email campaigns.",
    toggle: "Email campaigns",
    dashTitle: "Email campaign dashboard",
    dashSubtitle: "Track engagement, replies and pipeline from your email outreach.",
  },
  linkedin: {
    title: "LinkedIn campaigns",
    subtitle: "Create, launch and manage your LinkedIn campaigns.",
    toggle: "Campaigns",
    dashTitle: "LinkedIn campaign dashboard",
    dashSubtitle: "Track engagement, replies and pipeline from your LinkedIn outreach.",
  },
};

function RangeMenu({ days, onChange }: { days: number; onChange: (d: number) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside<HTMLDivElement>(open, close);
  const label = RANGES.find((r) => r.days === days)?.label || "Last 30 days";
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="h-11 px-4 rounded-xl border border-slate-200 bg-white flex items-center gap-2.5 text-[13.5px] text-slate-700 hover:border-slate-300">
        <CalendarDays size={16} className="text-slate-500" />{label}<ChevronDown size={15} className="text-slate-400" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
          {RANGES.map((r) => (
            <button key={r.days} type="button" onClick={() => { onChange(r.days); close(); }}
              className={cx("w-full flex items-center justify-between px-3.5 py-2 text-left text-[13px] hover:bg-slate-50", r.days === days ? "font-semibold text-slate-900" : "text-slate-700")}>
              {r.label}{r.days === days && <Check size={14} className="text-[#8B2E3A]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DemoCampaignModal({ c, onClose }: { c: SdrCampaignCard; onClose: () => void }) {
  const rows: Array<[string, string]> = c.channel === "linkedin"
    ? [["Target leads", fmt(c.target)], ["Invites sent", fmt(c.sent)], ["Connections accepted", `${fmt(c.s3)} (${pct(c.s3, c.sent)})`], ["Replied", `${fmt(c.s4)} (${pct(c.s4, c.sent)})`], ["Interested", `${fmt(c.s5)} (${pct(c.s5, c.sent)})`]]
    : [["Target leads", fmt(c.target)], ["Emails sent", fmt(c.sent)], ["Replies", fmt(c.s3)], ["Positive", fmt(c.s4)], ["Meetings", fmt(c.s5)]];
  return (
    <Modal title={c.name} subtitle={`Sample campaign · started ${fmtDate(c.startedAt)}`} onClose={onClose}>
      {c.description && <p className="text-[13.5px] text-slate-600 mb-4">{c.description}</p>}
      <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
        {rows.map(([k, v]) => <li key={k} className="flex items-center justify-between px-4 py-2.5 text-[13.5px]"><span className="text-slate-500">{k}</span><span className="font-semibold text-slate-900 tabular-nums">{v}</span></li>)}
      </ul>
      <p className="mt-4 text-[12.5px] text-slate-500">This is sample data. Your campaigns open with full analytics, leads and sequence steps.</p>
    </Modal>
  );
}

export default function SdrCampaigns() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const channel: SdrChannel = params.get("ch") === "linkedin" ? "linkedin" : "email";
  const view = params.get("view") === "dashboard" ? "dashboard" : "campaigns";
  const actor = user?.email || "";
  const copy = COPY[channel];

  const [days, setDays] = useState(30);
  const [data, setData] = useState<SdrCampaignsPayload | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [extraDemo, setExtraDemo] = useState<SdrCampaignCard[]>([]);
  const [busyId, setBusyId] = useState("");
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);
  const [picker, setPicker] = useState(false);
  const [starting, setStarting] = useState(false);
  const [emailWizard, setEmailWizard] = useState<EmailWizard | null>(null);
  const [liWizard, setLiWizard] = useState<LiWizard | null>(null);
  const [intel, setIntel] = useState<SdrCampaignCard | null>(null);
  const [demoOpen, setDemoOpen] = useState<SdrCampaignCard | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const retries = useRef(0);
  const autoStarted = useRef(false);

  const key = `${channel}:${days}`;

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      fetch(`/api/sdr/campaigns?actor=${encodeURIComponent(actor)}&channel=${channel}&days=${days}`, { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(r.status === 403 ? "Campaigns are available to SDRs with an assigned workspace." : (j.error || "Couldn't load campaigns. Try again."));
          return j as SdrCampaignsPayload;
        })
        .then((j) => {
          if (cancelled) return;
          setError("");
          if (j.warming && retries.current < 6) {
            retries.current += 1;
            timer = setTimeout(load, 4000);
            setData(j);
          } else {
            retries.current = 0;
            setData(j.warming ? { ...j, warming: false } : j);
          }
          setLoadedKey(key);
        })
        .catch((e) => {
          if (cancelled) return;
          setError(e instanceof Error ? e.message : "Couldn't load campaigns. Try again.");
          setLoadedKey(key);
        });
    };
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [actor, channel, days, key, reloadTick]);

  const loading = loadedKey !== key;
  const warming = !!data?.warming && data.channel === channel;
  const real = data && data.channel === channel ? data : null;
  const isDemo = isDemoCompanyUser(user) && !loading && !warming && !!real && real.campaigns.length === 0;
  const projects = useMemo<Project[]>(() => real?.projects || [], [real]);

  const base = useMemo<SdrCampaignsPayload | null>(() => {
    if (loading || !real) return null;
    if (isDemo) {
      const d = demoPayload(channel, days);
      return { ...d, projects: real.projects, campaigns: [...extraDemo.filter((c) => c.channel === channel), ...d.campaigns] };
    }
    return real;
  }, [loading, real, isDemo, channel, days, extraDemo]);

  const payload = useMemo<SdrCampaignsPayload | null>(() => {
    if (!base) return null;
    const campaigns = base.campaigns
      .filter((c) => !overrides[c.id]?.archived)
      .map((c) => {
        const o = overrides[c.id];
        return o ? { ...c, ...(o.status ? { status: o.status } : {}), ...(o.pausedByYou !== undefined ? { pausedByYou: o.pausedByYou } : {}) } : c;
      });
    return { ...base, campaigns };
  }, [base, overrides]);

  const setParam = useCallback((next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) { if (v === null) sp.delete(k); else sp.set(k, v); }
    const qs = sp.toString();
    router.replace(qs ? `/campaigns?${qs}` : "/campaigns", { scroll: false });
  }, [params, router]);

  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => setToast({ msg, tone }), []);
  const clearToast = useCallback(() => setToast(null), []);

  const runAction = useCallback(async (c: SdrCampaignCard, a: CardAction | "open") => {
    if (a === "open") {
      if (c.demo) setDemoOpen(c); else if (c.channel === "linkedin") setIntel(c); else router.push(`/campaigns/${encodeURIComponent(c.id)}`);
      return;
    }
    if (c.demo) {
      if (a === "duplicate") {
        setExtraDemo((prev) => [{ ...c, id: `${c.id}-copy-${Date.now()}`, name: `${c.name} (copy)`, status: "draft", sent: 0, s3: 0, s4: 0, s5: 0, lastActivityCount: 0, startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastActivityAt: new Date().toISOString() }, ...prev]);
        notify("Sample campaign duplicated as a draft.");
      } else if (a === "archive") {
        setOverrides((o) => ({ ...o, [c.id]: { ...o[c.id], archived: true } }));
        notify("Campaign archived.");
      } else {
        setOverrides((o) => ({ ...o, [c.id]: { ...o[c.id], status: a === "pause" ? "paused" : "active", pausedByYou: a === "pause" } }));
        notify(a === "pause" ? "Campaign paused." : "Campaign resumed.");
      }
      return;
    }
    setBusyId(c.id);
    try {
      if (a === "duplicate") {
        const r = await fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}/duplicate`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Couldn't duplicate the campaign. Try again.");
        notify("Campaign duplicated. The copy is in Drafts.");
        setReloadTick((t) => t + 1);
        return;
      }
      const r = await fetch("/api/sdr/campaigns/action", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, channel: c.channel, id: c.id, action: a }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't update the campaign. Try again.");
      if (a === "archive") {
        setOverrides((o) => ({ ...o, [c.id]: { ...o[c.id], archived: true } }));
        notify("Campaign archived.");
      } else {
        setOverrides((o) => ({ ...o, [c.id]: { ...o[c.id], status: a === "pause" ? "paused" : "active", pausedByYou: a === "pause" } }));
        notify(a === "pause" ? "Campaign paused." : "Campaign resumed.");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Something went wrong. Try again.", "err");
    } finally {
      setBusyId("");
    }
  }, [actor, notify, router]);

  const seedTemplateDraft = useCallback(async (projectId: string, templateId: string) => {
    try {
      const r = await fetch(`/api/sdr/templates?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      const t = (j.templates || []).find((x: { id: string }) => x.id === templateId) as { subject?: string; text?: string } | undefined;
      if (!t) return;
      const k = `campaign-draft:v1:new:${projectId}`;
      let prev: Record<string, unknown> = {};
      try { prev = JSON.parse(window.localStorage.getItem(k) || "{}"); } catch {}
      window.localStorage.setItem(k, JSON.stringify({ ...prev, seqSteps: [{ subject: t.subject || "", body: readableTextToHtml(t.text || ""), delayDays: 0 }] }));
    } catch {}
  }, [actor]);

  const startFor = useCallback(async (p: Project) => {
    setPicker(false);
    if (starting) return;
    setStarting(true);
    try {
      if (channel === "linkedin") {
        const r = await fetch(`/api/heyreach/resources?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error === "Forbidden" ? "Your account can't create LinkedIn campaigns yet. Ask your SDR head for access." : (j.error || "Couldn't load LinkedIn senders. Try again."));
        if (j.configured === false) throw new Error("LinkedIn outreach isn't connected for your workspace yet.");
        setLiWizard({ projectId: p.id, clientName: p.name, senders: j.senders || [], lists: j.lists || [] });
        return;
      }
      const templateId = params.get("template");
      if (templateId) await seedTemplateDraft(p.id, templateId);
      const now = new Date();
      const r = await fetch("/api/client-campaigns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: defaultCampaignName(p.name), month: now.toLocaleString("en-US", { month: "long" }), year: now.getFullYear(),
          status: "planning", owner: user?.name || actor, pushToSmartlead: true, projectId: p.id, clientName: p.name,
          createdBy: actor, actor,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't create the campaign. Try again.");
      if (j.smartleadPushError || !j.campaign?.smartleadCampaignId) {
        setReloadTick((t) => t + 1);
        throw new Error(`Campaign saved as a draft, but the builder couldn't open: ${j.smartleadPushError || "no sending campaign was created."}`);
      }
      setEmailWizard({ smartleadCampaignId: Number(j.campaign.smartleadCampaignId), campaignName: j.campaign.name || defaultCampaignName(p.name), localCampaignId: j.campaign.id, projectId: p.id, clientName: p.name });
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't start the campaign. Try again.", "err");
    } finally {
      setStarting(false);
    }
  }, [actor, channel, notify, params, seedTemplateDraft, starting, user?.name]);

  const startNew = useCallback(() => {
    if (!projects.length) { notify("No workspace is assigned to you yet. Ask your SDR head to assign one.", "err"); return; }
    if (projects.length === 1) void startFor(projects[0]);
    else setPicker(true);
  }, [projects, startFor, notify]);

  useEffect(() => {
    if (autoStarted.current || loading || !real || params.get("new") !== "1") return;
    autoStarted.current = true;
    startNew();
    setParam({ new: null });
  }, [loading, real, params, startNew, setParam]);

  const reloadResources = useCallback(async () => {
    const r = await fetch(`/api/heyreach/resources?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    setLiWizard((w) => (w ? { ...w, senders: j.senders || w.senders, lists: j.lists || w.lists } : w));
  }, [actor]);

  if (liWizard) {
    return (
      <LinkedInCampaignWizard
        projectId={liWizard.projectId}
        clientName={liWizard.clientName}
        actorEmail={actor}
        senders={liWizard.senders}
        lists={liWizard.lists}
        resourcesLoading={false}
        onReloadResources={reloadResources}
        onClose={() => setLiWizard(null)}
        onCreated={() => { setLiWizard(null); notify("LinkedIn campaign created."); setReloadTick((t) => t + 1); }}
      />
    );
  }

  const toggleBtn = (active: boolean) => cx(
    "inline-flex items-center gap-2 h-11 px-5 rounded-xl text-[14px] font-semibold border transition-colors",
    active ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)] shadow-sm" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50",
  );

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setParam({ view: "dashboard" })} className={toggleBtn(view === "dashboard")}>
            <BarChart3 size={17} />Dashboard
          </button>
          <button type="button" onClick={() => setParam({ view: null, tab: null })} className={toggleBtn(view === "campaigns")}>
            <Send size={17} />{copy.toggle}
          </button>
        </div>
        {view === "dashboard" && <RangeMenu days={days} onChange={setDays} />}
      </div>

      <div className="flex items-start justify-between gap-5 flex-wrap mb-6">
        <div className="flex items-start gap-4 min-w-0">
          <ChannelTile channel={channel} size={52} />
          <div className="min-w-0">
            <h1 className="text-[26px] leading-tight font-bold text-slate-900 tracking-tight">{view === "dashboard" ? copy.dashTitle : copy.title}</h1>
            <p className="text-[14px] text-slate-500 mt-1">{view === "dashboard" ? copy.dashSubtitle : copy.subtitle}</p>
          </div>
        </div>
        {view === "campaigns" && (
          <div className="flex items-center gap-3 flex-wrap">
            <Link href="/templates" className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-800 hover:bg-slate-50">
              <FileText size={16} />View templates
            </Link>
            <button type="button" onClick={startNew} disabled={starting}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] shadow-sm disabled:opacity-70">
              {starting ? <Loader2 size={17} className="animate-spin" /> : <Plus size={17} />}New campaign
            </button>
          </div>
        )}
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-[14px] text-rose-700 flex items-center justify-between gap-3 flex-wrap">
          <span>{error}</span>
          <button type="button" onClick={() => setReloadTick((t) => t + 1)} className="text-[13px] font-semibold text-rose-700 underline underline-offset-2">Try again</button>
        </div>
      ) : warming && (real?.campaigns.length || 0) === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 flex flex-col items-center gap-3 text-center">
          <Loader2 size={22} className="animate-spin text-[#8B2E3A]" />
          <p className="text-[14px] font-semibold text-slate-700">Syncing your LinkedIn campaigns...</p>
          <p className="text-[12.5px] text-slate-500">The first sync takes a few seconds.</p>
        </div>
      ) : view === "dashboard" ? (
        !payload ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 @min-[1100px]:grid-cols-5 gap-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skln h-[104px] rounded-2xl" />)}</div>
            <div className="skln h-[320px] rounded-2xl" />
          </div>
        ) : (
          <CampaignDashboard channel={channel} data={payload} demo={isDemo} tab={asDashTab(params.get("tab"))}
            onTab={(t) => setParam({ tab: t === "trend" ? null : t })} onAction={runAction} />
        )
      ) : (
        <>
          <CampaignList campaigns={payload?.campaigns || []} loading={!payload} busyId={busyId}
            onAction={(c, a) => void runAction(c, a)} onOpen={(c) => void runAction(c, "open")} />
          {isDemo && <DemoNote>Sample campaigns. They are replaced when you start your first campaign.</DemoNote>}
        </>
      )}

      {picker && (
        <Modal title="New campaign" subtitle="Choose the workspace for this campaign." onClose={() => setPicker(false)} width="max-w-md">
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => void startFor(p)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <Folder size={16} className="text-slate-400" />
                  <span className="text-[13.5px] font-semibold text-slate-800">{p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {emailWizard && (
        <CampaignSetupWizard
          smartleadCampaignId={emailWizard.smartleadCampaignId}
          campaignName={emailWizard.campaignName}
          clientName={emailWizard.clientName}
          localCampaignId={emailWizard.localCampaignId}
          projectId={emailWizard.projectId}
          actorEmail={actor}
          enterprise
          onClose={() => { setEmailWizard(null); setReloadTick((t) => t + 1); }}
          onDone={() => { notify("Campaign saved."); setReloadTick((t) => t + 1); }}
        />
      )}

      {intel && intel.heyreachId != null && (
        <HeyReachCampaignIntelligence projectId={intel.projectId} actorEmail={actor} campaignId={intel.heyreachId} campaignName={intel.name} onClose={() => setIntel(null)} layout="drawer" />
      )}
      {demoOpen && <DemoCampaignModal c={demoOpen} onClose={() => setDemoOpen(null)} />}
      {toast && <Toast msg={toast.msg} tone={toast.tone} onDone={clearToast} />}
    </div>
  );
}
