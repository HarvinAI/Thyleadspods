"use client";

import { useEffect, useState } from "react";
import { cx } from "@/components/enterprise/head/kit";
import { DEMO_ACCOUNTS, DEMO_ACCOUNT_TOTALS, type AccountStatus, type HeadAccount, type Intent } from "@/lib/enterprise/head-demo-accounts";

type Project = { id: string; clientName?: string; sdrEmail?: string };
type SignalDetail = { detected?: boolean; strength?: number; recencyDays?: number | null; evidence?: string[] };
type PageItem = {
  domain?: string; company?: string; extras?: Record<string, string>; tags?: string[]; leadCount?: number;
  verified?: boolean; campaignIds?: string[]; campaignNames?: Record<string, string>; inCampaignAt?: string | null;
  signalScore?: number | null; score?: number | null; signals?: Record<string, SignalDetail> | null; addedAt?: string;
};

export type AccountsState = {
  loading: boolean;
  live: boolean;
  accounts: HeadAccount[];
  totals: typeof DEMO_ACCOUNT_TOTALS;
  sdrs: string[];
};

function pick(ex: Record<string, string>, keys: string[]): string {
  for (const k of Object.keys(ex)) {
    if (keys.includes(k.toLowerCase().replace(/[^a-z]/g, ""))) {
      const v = String(ex[k] || "").trim();
      if (v) return v;
    }
  }
  return "";
}

function ago(iso?: string | null): { label: string; recent: boolean } {
  if (!iso) return { label: "—", recent: false };
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return { label: "—", recent: false };
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return { label: "Just now", recent: true };
  if (h < 24) return { label: `${h} hour${h === 1 ? "" : "s"} ago`, recent: h < 12 };
  const d = Math.floor(h / 24);
  if (d < 30) return { label: `${d} day${d === 1 ? "" : "s"} ago`, recent: false };
  const m = Math.floor(d / 30);
  return { label: `${m} month${m === 1 ? "" : "s"} ago`, recent: false };
}

const SIGNAL_KIND: Record<string, HeadAccount["signals"][number]["kind"]> = {
  hiring: "Hiring", bulkHiring: "Hiring", funding: "Funding", expansion: "Expansion", firing: "Layoffs",
};

function toAccount(it: PageItem, project: Project): HeadAccount | null {
  const domain = String(it.domain || "").trim();
  if (!domain) return null;
  const ex = it.extras || {};
  const score = Number(it.signalScore ?? 0) || Number(it.score ?? 0) || 0;
  const intent: Intent = score >= 60 ? "High" : score >= 30 ? "Medium" : "Low";
  const campaigns = Object.values(it.campaignNames || {}).filter(Boolean);
  const added = it.addedAt ? new Date(it.addedAt).getTime() : 0;
  const isNew = !!added && Date.now() - added < 14 * 86_400_000;
  const status: AccountStatus = it.verified && campaigns.length > 0 ? "Meeting Booked"
    : campaigns.length > 0 || (it.campaignIds || []).length > 0 ? "In Outreach"
      : isNew ? "New" : (it.leadCount || 0) > 0 ? "Nurturing" : "Not Started";
  const last = ago(it.inCampaignAt || it.addedAt);
  const signals: HeadAccount["signals"] = [];
  for (const [k, v] of Object.entries(it.signals || {})) {
    if (!v?.detected || !SIGNAL_KIND[k]) continue;
    signals.push({ kind: SIGNAL_KIND[k], text: String(v.evidence?.[0] || "").slice(0, 60) || SIGNAL_KIND[k], when: v.recencyDays != null ? `${v.recencyDays} days ago` : "" });
  }
  return {
    domain,
    name: it.company || domain,
    industry: pick(ex, ["industry", "category", "sector", "vertical"]) || "—",
    intent,
    status,
    sdr: project.clientName || "",
    campaign: campaigns[0] || "",
    lastActivity: last.label,
    lastActivityRecent: last.recent,
    employees: pick(ex, ["employees", "employeecount", "companysize", "size", "headcount"]) || "—",
    headquarters: pick(ex, ["headquarters", "hq", "location", "city", "country", "geography"]) || "—",
    tags: it.tags || [],
    leads: it.leadCount || 0,
    isNew,
    projectId: project.id,
    signals,
    score,
  };
}

const CACHE: { email: string; state: AccountsState | null } = { email: "", state: null };

export const EMPTY_ACCOUNT_TOTALS: typeof DEMO_ACCOUNT_TOTALS = { total: 0, withLeads: 0, highIntent: 0, meetingsBooked: 0, newAccounts: 0, totalDelta: 0, highIntentDelta: 0 };

export function useHeadAccounts(actor: string, version = 0, demo = false): AccountsState {
  const [state, setState] = useState<AccountsState>(() => (
    CACHE.email === actor && CACHE.state ? CACHE.state : { loading: true, live: false, accounts: [], totals: demo ? DEMO_ACCOUNT_TOTALS : EMPTY_ACCOUNT_TOTALS, sdrs: [] }
  ));
  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    (async () => {
      try {
        const pr = await fetch(`/api/projects?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
        const pj = await pr.json().catch(() => ({}));
        const projects: Project[] = Array.isArray(pj.projects) ? pj.projects.slice(0, 20) : [];
        const pages = await Promise.all(projects.map(async (p) => {
          try {
            const r = await fetch(`/api/accounts/page?actor=${encodeURIComponent(actor)}&projectId=${encodeURIComponent(p.id)}&limit=1000&cursor=0&withDnc=1`, { cache: "no-store" });
            if (!r.ok) return [] as HeadAccount[];
            const j = await r.json();
            return (Array.isArray(j.items) ? j.items : []).map((it: PageItem) => toAccount(it, p)).filter(Boolean) as HeadAccount[];
          } catch { return [] as HeadAccount[]; }
        }));
        const real = pages.flat();
        const live = real.length > 0 || !demo;
        const accounts = real.length > 0 ? real : demo ? DEMO_ACCOUNTS : [];
        const sdrs = Array.from(new Set([...projects.map((p) => p.clientName || "").filter(Boolean), ...(live ? [] : accounts.map((a) => a.sdr).filter(Boolean))]));
        const totals = live ? {
          total: real.length,
          withLeads: real.filter((a) => a.leads > 0).length,
          highIntent: real.filter((a) => a.intent === "High").length,
          meetingsBooked: real.filter((a) => a.status === "Meeting Booked").length,
          newAccounts: real.filter((a) => a.isNew).length,
          totalDelta: 0,
          highIntentDelta: 0,
        } : DEMO_ACCOUNT_TOTALS;
        const next = { loading: false, live, accounts, totals, sdrs };
        CACHE.email = actor; CACHE.state = next;
        if (!cancelled) setState(next);
      } catch {
        if (!cancelled) setState(demo
          ? { loading: false, live: false, accounts: DEMO_ACCOUNTS, totals: DEMO_ACCOUNT_TOTALS, sdrs: [] }
          : { loading: false, live: true, accounts: [], totals: EMPTY_ACCOUNT_TOTALS, sdrs: [] });
      }
    })();
    return () => { cancelled = true; };
  }, [actor, version, demo]);
  return state;
}

const TILE_COLORS = ["#F43F5E", "#0F172A", "#3B82F6", "#0EA5E9", "#6366F1", "#F59E0B", "#10B981", "#8B5CF6"];

export function Logo({ domain, name, size = 40, rounded = "rounded-xl" }: { domain: string; name: string; size?: number; rounded?: string }) {
  const [stage, setStage] = useState(0);
  const clean = String(domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  let h = 0;
  for (const ch of name || clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  if (!clean || stage >= 2) {
    return (
      <span className={cx("inline-grid place-items-center text-white font-bold shrink-0", rounded)}
        style={{ width: size, height: size, background: TILE_COLORS[h % TILE_COLORS.length], fontSize: Math.round(size * 0.4) }}>
        {(name || clean).slice(0, 1).toUpperCase()}
      </span>
    );
  }
  const src = stage === 0 ? `https://logo.clearbit.com/${clean}` : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(clean)}&sz=128`;
  return (
    <span className={cx("inline-grid place-items-center bg-white border border-slate-200 overflow-hidden shrink-0", rounded)} style={{ width: size, height: size }}>
      <img src={src} alt={name} width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} className="object-contain" onError={() => setStage((s) => s + 1)} />
    </span>
  );
}
