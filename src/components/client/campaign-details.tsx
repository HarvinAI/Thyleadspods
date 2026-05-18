"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Megaphone, ExternalLink, RefreshCw, Send, Reply, ThumbsUp, MailX, Users, Sparkles, Pause, Check } from "lucide-react";

type CampaignRow = {
  campaign_id: number;
  name: string;
  status: string;
  created_at?: string;
  sent_count?: number | string;
  total_count?: number | string;
  reply_count?: number | string;
  unique_reply_count?: number | string;
  positive_reply_count?: number | string;
  bounce_count?: number | string;
  unsubscribed_count?: number | string;
};

type StatTone = "violet" | "amber" | "emerald" | "rose" | "sky" | "slate";

const gridCols = "grid grid-cols-[minmax(280px,1.6fr)_repeat(6,minmax(70px,1fr))] gap-x-4";

function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") { const p = Number(v); return Number.isFinite(p) ? p : 0; }
  return 0;
}

function statusGroup(s: string): "active" | "paused" | "completed" | "other" {
  const v = (s || "").toLowerCase();
  if (v === "active") return "active";
  if (v === "paused") return "paused";
  if (v === "completed") return "completed";
  return "other";
}

function fmtCreated(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
}

function pct(part: number, whole: number): string {
  if (!whole) return "0%";
  const v = (part / whole) * 100;
  if (!Number.isFinite(v)) return "0%";
  return `${v.toFixed(v < 10 ? 2 : 1)}%`;
}

export default function CampaignDetails({ projectId }: { projectId: string }) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(false);
  const [reason, setReason] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "completed">("all");
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/portal/smartlead?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok && res.status !== 503) setError(data.error || "Failed to load campaigns");
        setCampaigns(data.campaigns || []);
        setConfigured(!!data.configured);
        setReason(data.reason);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, refreshTick]);

  const counts = useMemo(() => {
    const c = { total: campaigns.length, active: 0, paused: 0, completed: 0 };
    for (const x of campaigns) {
      const g = statusGroup(x.status);
      if (g === "active") c.active++;
      else if (g === "paused") c.paused++;
      else if (g === "completed") c.completed++;
    }
    return c;
  }, [campaigns]);

  const filtered = useMemo(() => {
    if (statusFilter === "all") return campaigns;
    return campaigns.filter((c) => statusGroup(c.status) === statusFilter);
  }, [campaigns, statusFilter]);

  if (loading) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-center py-20 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin mr-2" /> Loading campaigns…
        </div>
      </section>
    );
  }
  if (error) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-6 text-sm text-amber-700 bg-amber-50">{error}</div>
      </section>
    );
  }
  if (!configured) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-8 text-sm text-slate-500 leading-relaxed">
          {reason === "no-key" ? (
            <span>Set <code className="px-1 py-0.5 bg-slate-100 rounded text-[11px] font-mono">SMARTLEAD_API_KEY</code> in <code className="px-1 py-0.5 bg-slate-100 rounded text-[11px] font-mono">.env.local</code> and restart the server.</span>
          ) : reason === "no-name-match" ? (
            <span>No Smartlead campaigns match this client name. Attach specific campaign IDs from the &ldquo;Smartlead campaigns&rdquo; card above.</span>
          ) : (
            <span>No campaigns linked to this client yet.</span>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center">
            <Megaphone size={15} />
          </div>
          <div>
            <h2 className="text-[14px] font-bold text-slate-900">Campaign performance</h2>
            <p className="text-[11px] text-slate-500">
              {counts.total} {counts.total === 1 ? "campaign" : "campaigns"} linked
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="grid grid-cols-4 gap-0.5 bg-slate-100 rounded-md p-0.5">
            {(["all", "active", "paused", "completed"] as const).map((s) => {
              const active = statusFilter === s;
              const lbl = s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1);
              const count = s === "all" ? counts.total : counts[s];
              return (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  <span>{lbl}</span>
                  <span className={`tabular-nums text-[10px] ${active ? "text-slate-500" : "text-slate-400"}`}>{count}</span>
                </button>
              );
            })}
          </div>
          <button
            onClick={() => setRefreshTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
          >
            <RefreshCw size={12} /> Sync
          </button>
        </div>
      </header>

      <div className={`${gridCols} px-5 py-2.5 border-b border-slate-200 bg-slate-50/60 text-[10px] font-bold uppercase tracking-wider text-slate-500`}>
        <div>Campaign Details</div>
        <ColHead icon={Users}    tone="slate"   label="Leads" />
        <ColHead icon={Send}     tone="violet"  label="Sent" />
        <ColHead icon={ThumbsUp} tone="emerald" label="Positive Reply" />
        <ColHead icon={Sparkles} tone="amber"   label="Unique Reply" />
        <ColHead icon={Reply}    tone="sky"     label="Replied" />
        <ColHead icon={MailX}    tone="rose"    label="Bounced" />
      </div>

      {filtered.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-400">
          No campaigns match this filter.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {filtered.map((c) => (
            <CampaignStatRow key={c.campaign_id} campaign={c} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CampaignStatRow({ campaign }: { campaign: CampaignRow }) {
  const leads = toNum(campaign.total_count);
  const sent = toNum(campaign.sent_count);
  const positive = toNum(campaign.positive_reply_count);
  const unique = toNum(campaign.unique_reply_count);
  const replied = toNum(campaign.reply_count);
  const bounced = toNum(campaign.bounce_count);
  const completion = leads > 0 ? Math.min(100, Math.round((sent / leads) * 100)) : 0;
  const group = statusGroup(campaign.status);

  return (
    <li className={`${gridCols} items-center px-5 py-4 hover:bg-slate-50/40 transition-colors`}>
      <div className="flex items-start gap-3 min-w-0">
        <ProgressRing percent={completion} status={group} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <a
              href={`https://app.smartlead.ai/app/email-campaign/${campaign.campaign_id}/analytics`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[13.5px] font-semibold text-[#6800FF] hover:underline truncate"
              title={campaign.name}
            >
              {campaign.name}
            </a>
            <a
              href={`https://app.smartlead.ai/app/email-campaign/${campaign.campaign_id}/analytics`}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in Smartlead"
              className="text-slate-400 hover:text-[#6800FF] shrink-0"
            >
              <ExternalLink size={11} />
            </a>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            <span className="capitalize font-medium text-slate-600">{campaign.status || "—"}</span>
            <span className="text-slate-300 mx-1.5">|</span>
            <span>Created At: {fmtCreated(campaign.created_at)}</span>
          </p>
        </div>
      </div>

      <StatCell value={leads} />
      <StatCell value={sent}     sub={leads > 0 ? pct(sent, leads) : undefined} />
      <StatCell value={positive} sub={unique > 0 ? pct(positive, unique) : pct(positive, replied)} />
      <StatCell value={unique}   sub={pct(unique, sent)} />
      <StatCell value={replied}  sub={pct(replied, sent)} />
      <StatCell value={bounced}  sub={pct(bounced, sent)} />
    </li>
  );
}

function ColHead({ icon: Icon, label, tone }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; tone: StatTone }) {
  const text =
    tone === "violet" ? "text-[#6800FF]" :
    tone === "amber" ? "text-amber-600" :
    tone === "emerald" ? "text-emerald-700" :
    tone === "rose" ? "text-rose-600" :
    tone === "sky" ? "text-sky-700" :
    "text-slate-500";
  return (
    <div className={`flex items-center gap-1 min-w-0 ${text}`}>
      <Icon size={11} className="shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  );
}

function StatCell({ value, sub }: { value: number; sub?: string }) {
  const muted = value === 0;
  return (
    <div className="min-w-0">
      <p className={`text-[18px] font-bold tabular-nums leading-none ${muted ? "text-slate-400" : "text-slate-900"}`}>
        {value.toLocaleString()}
      </p>
      {sub && !muted && (
        <p className="text-[10.5px] font-semibold text-slate-400 tabular-nums mt-1">{sub}</p>
      )}
    </div>
  );
}

function ProgressRing({ percent, status }: { percent: number; status: "active" | "paused" | "completed" | "other" }) {
  const size = 44;
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (percent / 100) * c;
  const ringColor =
    status === "active" ? "#10b981" :
    status === "completed" ? "#10b981" :
    status === "paused" ? "#94a3b8" :
    "#cbd5e1";
  const bgColor = "#e2e8f0";

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={bgColor} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={ringColor}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        {status === "paused" ? (
          <Pause size={14} className="text-slate-400" fill="currentColor" />
        ) : status === "completed" ? (
          <Check size={14} className="text-emerald-600" strokeWidth={3} />
        ) : (
          <span className="text-[10px] font-bold text-emerald-700 tabular-nums">{percent}%</span>
        )}
      </div>
    </div>
  );
}
