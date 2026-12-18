"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { Archive, ArrowRight, Check, ChevronDown, Copy, Filter, Loader2, MoreHorizontal, Pause, Play, Search, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import type { SdrCampaignCard, SdrCampaignStatus, SdrChannel } from "@/lib/enterprise/sdr-demo-campaigns";
import { ChannelTile, StatusChip, fmt, fmtDate, fmtDateTime, pct, useOutside } from "./campaign-ui";

export type CardAction = "pause" | "resume" | "duplicate" | "archive";
type TabKey = Exclude<SdrCampaignStatus, never>;

const SORTS = ["Last updated", "Newest first", "Oldest first", "Name A–Z", "Most sent", "Best reply rate"];

const LABELS: Record<SdrChannel, { stats: [string, string, string, string, string]; unit: string }> = {
  email: { stats: ["Target leads", "Emails sent", "Replies", "Positive", "Meetings"], unit: "emails" },
  linkedin: { stats: ["Target leads", "Invites sent", "Accepted", "Replied", "Interested"], unit: "invites" },
};

const ACTION_COPY: Record<CardAction, { label: string; confirm: string; verb: string }> = {
  pause: { label: "Pause campaign", confirm: "Sending stops until you resume it.", verb: "Pause" },
  resume: { label: "Resume campaign", confirm: "Sending picks up on the next schedule window.", verb: "Resume" },
  duplicate: { label: "Duplicate", confirm: "Copies the sequence, schedule and senders. Leads are not copied and the copy starts as a draft.", verb: "Duplicate" },
  archive: { label: "Archive", confirm: "Removes it from your campaign lists. All data is kept.", verb: "Archive" },
};

function StatBox({ value, label, sub }: { value: number; label: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
      <p className="text-[17px] font-bold text-slate-900 leading-tight tabular-nums truncate">{fmt(value)}</p>
      <p className="text-[12px] text-slate-500 mt-0.5 truncate">{label}</p>
      {sub !== undefined && <p className="text-[12px] text-slate-500 tabular-nums">{sub}</p>}
    </div>
  );
}

function Owners({ names }: { names: string[] }) {
  const shown = names.slice(0, 2);
  const extra = names.length - shown.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {shown.map((n) => <span key={n} title={n} className="ring-2 ring-white rounded-full"><Avatar name={n} size={30} /></span>)}
      {extra > 0 && (
        <span title={names.slice(2).join(", ")} className="ring-2 ring-white rounded-full w-[30px] h-[30px] grid place-items-center bg-slate-100 text-slate-600 text-[11px] font-bold">+{extra}</span>
      )}
    </div>
  );
}

function LastActivity({ c, unit }: { c: SdrCampaignCard; unit: string }) {
  const dot = c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-400" : c.status === "completed" ? "bg-sky-400" : "bg-slate-300";
  const line = c.status === "paused"
    ? (c.pausedByYou ? "Paused by you" : "Campaign paused")
    : c.status === "completed" ? "Campaign completed"
      : c.status === "draft" ? "Not launched yet"
        : c.lastActivityCount > 0 ? `${fmt(c.lastActivityCount)} ${unit} sent today` : `No ${unit} sent today`;
  return (
    <div className="min-w-0">
      <p className="text-[12.5px] font-semibold text-slate-800">Last activity</p>
      <p className="flex items-center gap-2 text-[12.5px] text-slate-700 mt-1 min-w-0">
        <span className={cx("w-2 h-2 rounded-full shrink-0", dot)} />
        <span className="truncate">{fmtDateTime(c.lastActivityAt)}</span>
      </p>
      <p className="text-[12px] text-slate-500 mt-0.5 pl-4 truncate">{line}</p>
    </div>
  );
}

function CardMenu({ c, busy, onAction }: { c: SdrCampaignCard; busy: boolean; onAction: (a: CardAction) => void }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<CardAction | null>(null);
  const close = useCallback(() => { setOpen(false); setConfirm(null); }, []);
  const ref = useOutside<HTMLDivElement>(open, close);
  const items: Array<{ key: CardAction; icon: typeof Pause }> = [];
  if (c.status === "active") items.push({ key: "pause", icon: Pause });
  if (c.status === "paused") items.push({ key: "resume", icon: Play });
  if (c.channel === "email") items.push({ key: "duplicate", icon: Copy });
  items.push({ key: "archive", icon: Archive });
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="Campaign actions" onClick={() => { setOpen((o) => !o); setConfirm(null); }}
        className="w-9 h-9 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100 hover:text-slate-800">
        {busy ? <Loader2 size={17} className="animate-spin" /> : <MoreHorizontal size={19} />}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-40 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
          {confirm ? (
            <div className="px-3.5 py-2">
              <p className="text-[13px] font-semibold text-slate-900">{ACTION_COPY[confirm].verb} “{c.name}”?</p>
              <p className="text-[12px] text-slate-500 mt-1 leading-snug">{ACTION_COPY[confirm].confirm}</p>
              <div className="flex items-center justify-end gap-2 mt-3">
                <button type="button" onClick={() => setConfirm(null)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
                <button type="button" onClick={() => { const a = confirm; close(); onAction(a); }}
                  className={cx("h-8 px-3 rounded-lg text-[12.5px] font-semibold text-white", confirm === "archive" ? "bg-rose-600 hover:bg-rose-700" : "bg-[#8B2E3A] hover:bg-[#70232E]")}>
                  {ACTION_COPY[confirm].verb}
                </button>
              </div>
            </div>
          ) : (
            <>
              {items.map((it) => (
                <button key={it.key} type="button" onClick={() => setConfirm(it.key)}
                  className={cx("w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[13px] hover:bg-slate-50", it.key === "archive" ? "text-rose-600" : "text-slate-700")}>
                  <it.icon size={15} className={it.key === "archive" ? "text-rose-500" : "text-slate-400"} />{ACTION_COPY[it.key].label}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function CampaignCardView({ c, busy, onAction, onOpen }: { c: SdrCampaignCard; busy: boolean; onAction: (c: SdrCampaignCard, a: CardAction) => void; onOpen: (c: SdrCampaignCard) => void }) {
  const L = LABELS[c.channel];
  const done = Math.min(c.sent, c.target || c.sent);
  const total = c.target || c.sent;
  const progress = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const extraTags = Math.max(0, c.tags.length - 3);
  const openBtn = c.channel === "email" && !c.id.includes("-copy-") ? (
    <Link href={`/campaigns/${encodeURIComponent(c.id)}`}
      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap">
      Open campaign <ArrowRight size={15} />
    </Link>
  ) : (
    <button type="button" onClick={() => onOpen(c)}
      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap">
      Open campaign <ArrowRight size={15} />
    </button>
  );
  return (
    <article className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] @min-[1180px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1.55fr)_minmax(0,0.85fr)] gap-x-6 gap-y-4">
      <div className="min-w-0 flex gap-3.5">
        <ChannelTile channel={c.channel} size={44} solid={c.channel === "linkedin"} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[15.5px] font-bold text-slate-900 leading-snug min-w-0 break-words">{c.name}</h3>
            <StatusChip status={c.status} />
          </div>
          <p className="text-[12.5px] text-slate-500 mt-1">
            Started {fmtDate(c.startedAt)}<span className="mx-2 text-slate-300">|</span>Target: {fmt(c.target)} leads
            {c.clientName && <><span className="mx-2 text-slate-300">|</span>{c.clientName}</>}
          </p>
          {c.description && <p className="text-[13px] text-slate-600 mt-2 leading-snug line-clamp-2">{c.description}</p>}
          {c.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {c.tags.slice(0, 3).map((t) => <span key={t} className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 text-[12px]">{t}</span>)}
              {extraTags > 0 && <span title={c.tags.slice(3).join(", ")} className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 text-[12px]">+{extraTags}</span>}
            </div>
          )}
        </div>
      </div>

      <div className="min-w-0 @min-[1060px]:border-l @min-[1060px]:border-slate-100 @min-[1060px]:pl-6">
        <div className="grid grid-cols-5 gap-2">
          <StatBox value={c.target} label={L.stats[0]} />
          <StatBox value={c.sent} label={L.stats[1]} />
          <StatBox value={c.s3} label={L.stats[2]} sub={pct(c.s3, c.sent)} />
          <StatBox value={c.s4} label={L.stats[3]} sub={pct(c.s4, c.sent)} />
          <StatBox value={c.s5} label={L.stats[4]} sub={pct(c.s5, c.sent)} />
        </div>
        <div className="flex items-center gap-3 mt-3.5">
          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full bg-[#E4572E]" style={{ width: `${progress}%` }} />
          </div>
          <span className="text-[12.5px] text-slate-600 tabular-nums whitespace-nowrap">{fmt(done)} / {fmt(total)} ({progress}%)</span>
        </div>
      </div>

      <div className="min-w-0 @min-[1060px]:col-span-2 @min-[1180px]:col-span-1 @min-[1180px]:border-l @min-[1180px]:border-slate-100 @min-[1180px]:pl-6 border-t border-slate-100 pt-4 @min-[1180px]:border-t-0 @min-[1180px]:pt-0 flex flex-wrap @min-[1180px]:flex-nowrap items-start justify-between gap-4">
        <div className="min-w-0 flex flex-wrap @min-[1180px]:flex-col gap-x-10 gap-y-3">
          <div>
            <p className="text-[12.5px] font-semibold text-slate-800 mb-1.5">Campaign owners</p>
            <Owners names={c.owners} />
          </div>
          <LastActivity c={c} unit={L.unit} />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {openBtn}
          <CardMenu c={c} busy={busy} onAction={(a) => onAction(c, a)} />
        </div>
      </div>
    </article>
  );
}

function FilterPopover({ campaigns, value, onChange }: {
  campaigns: SdrCampaignCard[];
  value: { client: string; owner: string; tag: string; started: string };
  onChange: (v: { client: string; owner: string; tag: string; started: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside<HTMLDivElement>(open, close);
  const opts = useMemo(() => ({
    client: Array.from(new Set(campaigns.map((c) => c.clientName).filter(Boolean))).sort(),
    owner: Array.from(new Set(campaigns.flatMap((c) => c.owners))).sort(),
    tag: Array.from(new Set(campaigns.flatMap((c) => c.tags))).sort(),
  }), [campaigns]);
  const active = [value.client, value.owner, value.tag, value.started].filter(Boolean).length;
  const row = (label: string, key: "client" | "owner" | "tag" | "started", options: Array<[string, string]>) => (
    <label className="block">
      <span className="text-[11.5px] font-semibold text-slate-500 uppercase tracking-wider">{label}</span>
      <div className="relative mt-1">
        <select value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          className="w-full h-9 pl-3 pr-8 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 appearance-none focus:outline-none focus:border-[#8B2E3A]">
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      </div>
    </label>
  );
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="Filters" onClick={() => setOpen((o) => !o)}
        className={cx("relative w-10 h-10 rounded-xl border grid place-items-center", active ? "border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
        <Filter size={16} />
        {active > 0 && <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#8B2E3A] text-white text-[10px] font-bold grid place-items-center">{active}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-4 space-y-3">
          {opts.client.length > 1 && row("Client", "client", [["", "All clients"], ...opts.client.map((x) => [x, x] as [string, string])])}
          {row("Owner", "owner", [["", "Any owner"], ...opts.owner.map((x) => [x, x] as [string, string])])}
          {opts.tag.length > 0 && row("Tag", "tag", [["", "Any tag"], ...opts.tag.map((x) => [x, x] as [string, string])])}
          {row("Started", "started", [["", "Any time"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["180", "Last 6 months"]])}
          <div className="flex items-center justify-between pt-1">
            <button type="button" onClick={() => onChange({ client: "", owner: "", tag: "", started: "" })} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>
            <button type="button" onClick={close} className="h-8 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold hover:bg-[#70232E]">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SortMenu({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside<HTMLDivElement>(open, close);
  return (
    <div ref={ref} className="relative w-full @min-[820px]:w-[210px]">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-[13px] text-slate-800 hover:border-slate-300">
        <span className="truncate">{value}</span><ChevronDown size={15} className="text-slate-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-40 w-full min-w-[200px] bg-white border border-slate-200 rounded-xl shadow-lg py-1">
          {SORTS.map((s) => (
            <button key={s} type="button" onClick={() => { onChange(s); close(); }}
              className={cx("w-full flex items-center justify-between px-3.5 py-2 text-left text-[13px] hover:bg-slate-50", s === value ? "font-semibold text-slate-900" : "text-slate-700")}>
              {s}{s === value && <Check size={14} className="text-[#8B2E3A]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CampaignList({ campaigns, loading, busyId, onAction, onOpen }: {
  campaigns: SdrCampaignCard[];
  loading: boolean;
  busyId: string;
  onAction: (c: SdrCampaignCard, a: CardAction) => void;
  onOpen: (c: SdrCampaignCard) => void;
}) {
  const [tab, setTab] = useState<TabKey>("active");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(SORTS[0]);
  const [filters, setFiltersRaw] = useState({ client: "", owner: "", tag: "", started: "" });
  const [sinceMs, setSinceMs] = useState(0);
  const setFilters = useCallback((v: { client: string; owner: string; tag: string; started: string }) => {
    setFiltersRaw(v);
    setSinceMs(v.started ? Date.now() - Number(v.started) * 86_400_000 : 0);
  }, []);

  const counts = useMemo(() => ({
    active: campaigns.filter((c) => c.status === "active").length,
    paused: campaigns.filter((c) => c.status === "paused").length,
    completed: campaigns.filter((c) => c.status === "completed").length,
    draft: campaigns.filter((c) => c.status === "draft").length,
  }), [campaigns]);

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = campaigns.filter((c) => c.status === tab);
    if (ql) list = list.filter((c) => `${c.name} ${c.description} ${c.tags.join(" ")} ${c.owners.join(" ")} ${c.clientName}`.toLowerCase().includes(ql));
    if (filters.client) list = list.filter((c) => c.clientName === filters.client);
    if (filters.owner) list = list.filter((c) => c.owners.includes(filters.owner));
    if (filters.tag) list = list.filter((c) => c.tags.includes(filters.tag));
    if (sinceMs) list = list.filter((c) => c.startedAt && new Date(c.startedAt).getTime() >= sinceMs);
    const by = [...list];
    const rate = (c: SdrCampaignCard) => (c.sent ? c.s3 / c.sent : 0);
    if (sort === "Last updated") by.sort((a, b) => (b.lastActivityAt || b.updatedAt).localeCompare(a.lastActivityAt || a.updatedAt));
    if (sort === "Newest first") by.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    if (sort === "Oldest first") by.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    if (sort === "Name A–Z") by.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "Most sent") by.sort((a, b) => b.sent - a.sent);
    if (sort === "Best reply rate") by.sort((a, b) => rate(b) - rate(a));
    return by;
  }, [campaigns, tab, q, filters, sinceMs, sort]);

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "active", label: `Active (${counts.active})` },
    { key: "paused", label: `Paused (${counts.paused})` },
    { key: "completed", label: `Completed (${counts.completed})` },
    { key: "draft", label: `Drafts (${counts.draft})` },
  ];
  const filtered = !!(q || filters.client || filters.owner || filters.tag || filters.started);

  return (
    <>
      <div className="flex flex-col @min-[1060px]:flex-row @min-[1060px]:items-center gap-3 mb-5">
        <div className="flex items-center gap-2.5 flex-wrap">
          {tabs.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={cx("h-10 px-5 rounded-full text-[13px] font-semibold border transition-colors",
                tab === t.key ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)] shadow-sm" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50")}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-2.5 flex-wrap @min-[820px]:flex-nowrap">
          <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 @min-[820px]:w-[340px] @min-[820px]:flex-none min-w-0">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaigns..."
              className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <SortMenu value={sort} onChange={setSort} />
          <FilterPopover campaigns={campaigns} value={filters} onChange={setFilters} />
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skln h-[170px] rounded-2xl border border-slate-200 bg-white" />)}</div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          <p className="text-[14px] font-semibold text-slate-700">{filtered ? "No campaigns match your search or filters." : `You have no ${tab === "draft" ? "draft" : tab} campaigns.`}</p>
          {filtered && (
            <button type="button" onClick={() => { setQ(""); setFilters({ client: "", owner: "", tag: "", started: "" }); }}
              className="mt-2 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Clear search and filters</button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {shown.map((c) => <CampaignCardView key={c.id} c={c} busy={busyId === c.id} onAction={onAction} onOpen={onOpen} />)}
        </div>
      )}
    </>
  );
}
