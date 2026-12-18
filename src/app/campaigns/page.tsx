"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { useRouter } from "next/navigation";
import { Search, Loader2, ExternalLink, RefreshCw, Megaphone, Pause, Check } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { PageLoader } from "@/components/page-loader";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import SdrCampaigns from "@/components/enterprise/sdr/campaigns/sdr-campaigns";
import HeadCampaigns from "@/components/enterprise/head/campaigns/head-campaigns";

type CampaignRow = {
  id: number;
  name: string;
  status: string;
  createdAt: string | null;
  sentCount: number;
  openCount: number;
  clickCount: number;
  replyCount: number;
  bounceCount: number;
  unsubscribedCount: number;
  totalCount: number;
  uniqueOpenCount: number;
  uniqueClickCount: number;
  uniqueReplyCount: number;
  positiveReplyCount: number;
};

type Counts = { all: number; active: number; paused: number; stopped: number; completed: number; drafted: number };

type ListResponse = {
  campaigns: CampaignRow[];
  counts: Counts;
  source?: "cache" | "stale" | "fresh";
  refreshing?: boolean;
  updatedAt?: string | null;
};

type Tab = "all" | "active" | "paused" | "stopped" | "completed";

function pct(num: number, denom: number): string {
  if (!denom) return "0%";
  return `${((num / denom) * 100).toFixed(num / denom >= 0.1 ? 1 : 2)}%`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = String(d.getDate()).padStart(2, "0");
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12; if (h === 0) h = 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${month} ${day}, ${String(h).padStart(2, "0")}:${mm} ${ampm}`;
}

type StatusKind = "active" | "paused" | "stopped" | "completed" | "drafted" | "unknown";

function statusKind(s: string): StatusKind {
  const v = (s || "").toLowerCase();
  if (v === "active") return "active";
  if (v === "paused") return "paused";
  if (v === "stopped") return "stopped";
  if (v === "completed") return "completed";
  if (v === "drafted") return "drafted";
  return "unknown";
}

function statusLabel(k: StatusKind, raw: string): string {
  if (k === "unknown") return (raw || "Unknown").toUpperCase();
  return k.toUpperCase();
}

function statusTextColor(k: StatusKind): string {
  if (k === "active") return "text-emerald-700";
  if (k === "paused") return "text-amber-700";
  if (k === "stopped") return "text-rose-700";
  if (k === "completed") return "text-sky-700";
  return "text-slate-600";
}

function ringColor(k: StatusKind): string {
  if (k === "active") return "#10b981";
  if (k === "completed") return "#0ea5e9";
  if (k === "paused") return "#f59e0b";
  if (k === "stopped") return "#f43f5e";
  return "#cbd5e1";
}

function ProgressRing({ percent, kind }: { percent: number; kind: StatusKind }) {
  const size = 44;
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, percent)) / 100) * c;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e2e8f0" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={ringColor(kind)}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        {kind === "paused" ? (
          <Pause size={13} className="text-slate-400" fill="currentColor" />
        ) : kind === "completed" ? (
          <Check size={13} className="text-sky-600" strokeWidth={3} />
        ) : (
          <span className={`text-[9.5px] font-bold tabular-nums ${kind === "active" ? "text-emerald-700" : "text-slate-600"}`}>{percent}%</span>
        )}
      </div>
    </div>
  );
}

function AgencyCampaignsPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<Channel>("email");

  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "campaigns");

  const fetchList = useCallback(async (manual?: boolean) => {
    if (!user?.email) return;
    if (manual) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ actor: user.email });
      if (manual) params.set("fresh", "1");
      const res = await fetch(`/api/campaigns/list?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load campaigns"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.email]);

  useEffect(() => { if (canAccess) void fetchList(); }, [fetchList, canAccess]);

  useEffect(() => {
    if (data?.source === "stale" && data?.refreshing) {
      const t = setTimeout(() => { void fetchList(); }, 8_000);
      return () => clearTimeout(t);
    }
  }, [data?.source, data?.refreshing, fetchList]);

  const filtered = useMemo(() => {
    if (!data) return [];
    let rows = data.campaigns;
    if (tab !== "all") rows = rows.filter((r) => r.status === tab);
    const q = search.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    return rows;
  }, [data, tab, search]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) {
    return (
      <div className="p-8">
        <p className="text-sm text-slate-600">You don&apos;t have access to Master Campaigns.</p>
      </div>
    );
  }

  if (channel === "linkedin") {
    return (
      <div className="h-full flex flex-col bg-[#F8F8F7]">
        <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">LinkedIn Campaigns</h1>
            <p className="text-xs text-slate-500 mt-0.5">LinkedIn outreach campaigns</p>
          </div>
          <ChannelToggle value={channel} onChange={setChannel} />
        </header>
        <div className="flex-1 overflow-auto px-6 py-4">
          <HeyReachPanel section="campaigns" actorEmail={user?.email || ""} />
        </div>
      </div>
    );
  }

  const counts = data?.counts;

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "all", label: "All Campaigns", count: counts?.all },
    { key: "active", label: "Active", count: counts?.active },
    { key: "paused", label: "Paused", count: counts?.paused },
    { key: "stopped", label: "Stopped", count: counts?.stopped },
    { key: "completed", label: "Completed", count: counts?.completed },
  ];

  return (
    <div className="h-full flex flex-col bg-[#F8F8F7]">
      <header className="px-6 pt-6 pb-3 bg-white border-b border-slate-200">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Email Campaigns</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage and analyze your ongoing and completed outreach campaigns
              {data?.refreshing && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#8B2E3A]">
                  <Loader2 size={9} className="animate-spin" /> updating in background
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ChannelToggle value={channel} onChange={setChannel} />
            <button
              onClick={() => fetchList(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-60"
            >
              <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 mt-4">
          <div className="flex items-center gap-5 -mb-3">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`pb-2.5 -mb-px text-[12.5px] font-semibold uppercase tracking-wide transition-colors border-b-2 ${
                    active
                      ? "text-[var(--select)] border-[var(--select-border)]"
                      : "text-slate-500 hover:text-slate-700 border-transparent"
                  }`}
                >
                  {t.label}
                  <span className={`ml-1.5 ${active ? "text-[var(--select)]" : "text-slate-400"}`}>
                    ({t.count ?? 0})
                  </span>
                </button>
              );
            })}
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaigns…"
              className="w-64 pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-6 py-4">
        {loading ? (
          <PageLoader label="Loading campaigns" sublabel="Fetching the latest performance across clients" variant="cards" />
        ) : error ? (
          <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-sm text-slate-400">
            <Megaphone size={22} className="text-slate-300 mx-auto mb-2" />
            No campaigns found.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="grid grid-cols-[minmax(320px,2fr)_repeat(6,minmax(90px,1fr))] gap-x-4 px-5 py-3 border-b border-slate-200 bg-slate-50/60 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <div>Campaign</div>
              <div className="text-center">Leads</div>
              <div className="text-center">Sent</div>
              <div className="text-center">Positive Reply</div>
              <div className="text-center">Unique Reply</div>
              <div className="text-center">Replied</div>
              <div className="text-center">Bounced</div>
            </div>
            <ul className="divide-y divide-slate-100">
              {filtered.map((c) => {
                const kind = statusKind(c.status);
                const positiveReply = c.positiveReplyCount ?? 0;
                const uniqueReply = c.uniqueReplyCount ?? 0;
                const replyRate = pct(c.replyCount, c.sentCount);
                const positiveReplyRate = pct(positiveReply, c.sentCount);
                const uniqueReplyRate = pct(uniqueReply, c.sentCount);
                const bounceRate = pct(c.bounceCount, c.sentCount);
                const total = c.totalCount || 0;
                const completion = total > 0 ? Math.min(100, Math.round((c.sentCount / total) * 100)) : 0;
                return (
                  <li
                    key={c.id}
                    onClick={() => router.push(`/campaigns/${c.id}`)}
                    className="grid grid-cols-[minmax(320px,2fr)_repeat(6,minmax(90px,1fr))] gap-x-4 items-center px-5 py-3.5 hover:bg-slate-50/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <ProgressRing percent={completion} kind={kind} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13.5px] font-semibold text-[#8B2E3A] truncate" title={c.name}>{c.name}</span>
                          <a
                            href={`https://app.smartlead.ai/app/email-campaign/${c.id}/analytics`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open in sending platform"
                            onClick={(e) => e.stopPropagation()}
                            className="text-slate-400 hover:text-[#8B2E3A] shrink-0"
                          >
                            <ExternalLink size={12} />
                          </a>
                        </div>
                        <p className="text-[11.5px] text-slate-500 mt-0.5">
                          <span className={`font-bold tracking-wider uppercase ${statusTextColor(kind)}`}>{statusLabel(kind, c.status)}</span>
                          <span className="text-slate-300 mx-1.5">|</span>
                          <span>Created At: {fmtDate(c.createdAt)}</span>
                        </p>
                      </div>
                    </div>
                    <StatCell value={c.totalCount} />
                    <StatCell value={c.sentCount} sub={total > 0 ? pct(c.sentCount, total) : undefined} />
                    <StatCell value={positiveReply} sub={positiveReplyRate} />
                    <StatCell value={uniqueReply} sub={uniqueReplyRate} />
                    <StatCell value={c.replyCount} sub={replyRate} />
                    <StatCell value={c.bounceCount} sub={bounceRate} />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCell({ value, sub }: { value: number; sub?: string }) {
  const muted = value === 0;
  return (
    <div className="min-w-0 text-center">
      <p className={`text-[17px] font-semibold tabular-nums leading-tight ${muted ? "text-slate-400" : "text-slate-900"}`}>
        {value.toLocaleString()}
      </p>
      {sub && !muted && (
        <p className="text-[10.5px] font-medium text-slate-400 tabular-nums mt-0.5">{sub}</p>
      )}
    </div>
  );
}

export default function CampaignsPage() {
  const { user } = useAuth();
  if (isSdrUser(user)) return <Suspense fallback={null}><SdrCampaigns /></Suspense>;
  return isHeadUser(user) ? <HeadCampaigns /> : <AgencyCampaignsPage />;
}
