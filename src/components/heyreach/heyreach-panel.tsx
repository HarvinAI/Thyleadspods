"use client";

import { useEffect, useState } from "react";
import { Users, Loader2, AlertTriangle, Inbox as InboxIcon, Megaphone, BarChart3 } from "lucide-react";

type Section = "campaigns" | "inbox" | "reports" | "accounts" | "infra" | "templates";

type Status = { configured: boolean; connected: boolean };

function str(o: Record<string, unknown> | undefined, keys: string[]): string {
  if (!o) return "";
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

const SECTION_META: Record<Section, { title: string; Icon: typeof Megaphone; endpoint?: string; resource?: "senders" | "lists"; note: string }> = {
  campaigns: { title: "LinkedIn Campaigns", Icon: Megaphone, endpoint: "campaigns", note: "Live LinkedIn outreach campaigns." },
  inbox: { title: "LinkedIn Inbox", Icon: InboxIcon, endpoint: "inbox", note: "LinkedIn conversations across your connected sender accounts." },
  reports: { title: "LinkedIn Performance", Icon: BarChart3, endpoint: "stats", note: "Aggregate LinkedIn outreach stats." },
  accounts: { title: "LinkedIn Lists", Icon: Users, resource: "lists", note: "Lead lists and how many people are on each." },
  infra: { title: "LinkedIn Sender Accounts", Icon: Users, resource: "senders", note: "The accounts your LinkedIn outreach sends from." },
  // Sequences are the one thing the API genuinely does not expose — they live inside a
  // campaign and there is no endpoint for their steps.
  templates: { title: "LinkedIn Sequences", Icon: Users, endpoint: undefined, note: "Message sequences live inside each LinkedIn campaign." },
};

export function HeyReachPanel({ section, actorEmail }: { section: Section; actorEmail: string }) {
  const meta = SECTION_META[section];
  const [status, setStatus] = useState<Status | null>(null);
  const [data, setData] = useState<{ items?: unknown[]; stats?: Record<string, unknown> | null; error?: string } | null>(null);
  type Sender = { id: number; name: string; email: string; isActive: boolean; authIsValid: boolean; activeCampaigns: number; profileUrl: string };
  type ListRow = { id: number; name: string; count: number };
  const [resources, setResources] = useState<{ senders: Sender[]; lists: ListRow[] } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const s = (await (await fetch("/api/heyreach/status", { cache: "no-store" })).json()) as Status;
        if (cancelled) return;
        setStatus(s);
        if (s.configured && s.connected && meta.endpoint) {
          const r = await fetch(`/api/heyreach/${meta.endpoint}?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
          const j = await r.json();
          if (!cancelled) setData(j);
        }
        if (s.configured && s.connected && meta.resource) {
          const r = await fetch(`/api/heyreach/resources?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
          const j = await r.json();
          if (!cancelled) setResources({ senders: j.senders || [], lists: j.lists || [] });
        }
      } catch {
        if (!cancelled) setStatus({ configured: false, connected: false });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [section, actorEmail, meta.endpoint, meta.resource]);

  const Icon = meta.Icon;
  const Shell = ({ children }: { children: React.ReactNode }) => (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
      <div className="flex items-center gap-2.5 mb-1">
        <span className="w-8 h-8 rounded-xl bg-[#0a66c2]/10 text-[#0a66c2] flex items-center justify-center"><Icon size={16} /></span>
        <div>
          <h3 className="text-[15px] font-bold text-slate-900">{meta.title}</h3>
          <p className="text-[11.5px] text-slate-500">{meta.note}</p>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );

  if (loading) return <Shell><div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div></Shell>;

  if (!status?.configured) {
    return (
      <Shell>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-[12.5px] text-amber-800 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">LinkedIn isn&apos;t connected yet.</p>
            <p className="mt-0.5">Add a <code className="bg-white/60 px-1 rounded">HEYREACH_API_KEY</code> on the server and point the LinkedIn platform&apos;s webhooks at <code className="bg-white/60 px-1 rounded">/api/heyreach/webhook</code> to activate the LinkedIn channel.</p>
          </div>
        </div>
      </Shell>
    );
  }
  if (!status.connected) {
    return <Shell><div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-[12.5px] text-rose-700">The LinkedIn API key is set but the connection check failed. Verify the key on the LinkedIn platform → Settings → API.</div></Shell>;
  }

  // The sender accounts the outreach goes out from — read from the API rather than
  // pointing somebody at another product and hoping they find it.
  if (meta.resource === "senders") {
    const senders = resources?.senders || [];
    if (senders.length === 0) return <Shell><p className="text-[12.5px] text-slate-400">No LinkedIn sender accounts connected yet.</p></Shell>;
    const broken = senders.filter((a) => !a.authIsValid).length;
    return (
      <Shell>
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="text-[11.5px] font-semibold text-slate-600">{senders.length} account{senders.length === 1 ? "" : "s"}</span>
          <span className="text-[11.5px] text-slate-400">·</span>
          <span className="text-[11.5px] text-emerald-700">{senders.filter((a) => a.isActive).length} active</span>
          {broken > 0 && (
            <span className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-full px-2 py-0.5">
              {broken} need re-authentication
            </span>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {senders.map((a) => (
            <li key={a.id} className="py-2.5 flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#0a66c2]/10 text-[#0a66c2] flex items-center justify-center text-[11px] font-bold shrink-0">
                {(a.name || "?").charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-900 truncate">{a.name}</p>
                {a.email && <p className="text-[11.5px] text-slate-500 truncate">{a.email}</p>}
              </div>
              {a.activeCampaigns > 0 && (
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{a.activeCampaigns} campaign{a.activeCampaigns === 1 ? "" : "s"}</span>
              )}
              <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${
                !a.authIsValid ? "bg-rose-50 text-rose-700" : a.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
              }`}>
                {!a.authIsValid ? "Re-auth" : a.isActive ? "Active" : "Paused"}
              </span>
            </li>
          ))}
        </ul>
      </Shell>
    );
  }

  if (meta.resource === "lists") {
    const lists = resources?.lists || [];
    if (lists.length === 0) return <Shell><p className="text-[12.5px] text-slate-400">No LinkedIn lead lists yet.</p></Shell>;
    const total = lists.reduce((n, l) => n + (l.count || 0), 0);
    return (
      <Shell>
        <p className="text-[11.5px] font-semibold text-slate-600 mb-3">
          {lists.length} list{lists.length === 1 ? "" : "s"} · {total.toLocaleString()} lead{total === 1 ? "" : "s"}
        </p>
        <ul className="divide-y divide-slate-100">
          {lists.map((l) => (
            <li key={l.id} className="py-2.5 flex items-center justify-between gap-3">
              <p className="text-[13px] font-medium text-slate-800 truncate">{l.name}</p>
              <span className="text-[12px] text-slate-500 tabular-nums shrink-0">{(l.count || 0).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </Shell>
    );
  }

  if (!meta.endpoint) {
    return (
      <Shell>
        <p className="text-[12.5px] text-slate-400">
          A campaign carries its own sequence, and the steps aren&apos;t exposed through the API —
          open a campaign from <span className="font-semibold text-slate-600">LinkedIn Campaigns</span> to see or change them.
        </p>
      </Shell>
    );
  }

  if (section === "reports") {
    const stats = (data?.stats || {}) as Record<string, unknown>;
    const entries = Object.entries(stats).filter(([, v]) => typeof v === "number" || typeof v === "string");
    if (entries.length === 0) return <Shell><p className="text-[12.5px] text-slate-400">No LinkedIn stats yet.</p></Shell>;
    return (
      <Shell>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {entries.slice(0, 12).map(([k, v]) => (
            <div key={k} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">{k.replace(/([A-Z])/g, " $1").trim()}</p>
              <p className="text-[20px] font-extrabold text-slate-900 tabular-nums mt-1">{String(v)}</p>
            </div>
          ))}
        </div>
      </Shell>
    );
  }

  const items = Array.isArray(data?.items) ? (data!.items as Array<Record<string, unknown>>) : [];
  if (data?.error && items.length === 0) {
    return <Shell><p className="text-[12.5px] text-slate-400">Couldn&apos;t load LinkedIn {section} right now.</p></Shell>;
  }
  if (items.length === 0) {
    return <Shell><p className="text-[12.5px] text-slate-400">No LinkedIn {section} yet.</p></Shell>;
  }

  return (
    <Shell>
      <ul className="divide-y divide-slate-100">
        {items.slice(0, 50).map((it, i) => {
          if (section === "inbox") {
            const corr = (it.correspondentProfile || it.lead || it.profile || {}) as Record<string, unknown>;
            const name = str(corr, ["name", "fullName", "firstName"]) || str(it, ["name", "leadName"]) || "LinkedIn contact";
            const last = str(it, ["lastMessageText", "lastMessage", "message", "snippet"]);
            const camp = str(it, ["campaignName"]);
            return (
              <li key={i} className="py-2.5 flex items-start gap-2.5">
                <span className="w-7 h-7 rounded-full bg-[#0a66c2]/10 text-[#0a66c2] flex items-center justify-center text-[11px] font-bold shrink-0">{name.charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-slate-900 truncate">{name}{camp ? <span className="text-[11px] font-normal text-slate-400"> · {camp}</span> : null}</p>
                  {last && <p className="text-[11.5px] text-slate-500 truncate">{last}</p>}
                </div>
              </li>
            );
          }
          const name = str(it, ["name", "campaignName", "title"]) || `Campaign #${str(it, ["id", "campaignId"]) || i + 1}`;
          const statusTxt = str(it, ["status", "campaignStatus"]);
          return (
            <li key={i} className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-slate-800 truncate">{name}</span>
              {statusTxt && <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">{statusTxt}</span>}
            </li>
          );
        })}
      </ul>
    </Shell>
  );
}
