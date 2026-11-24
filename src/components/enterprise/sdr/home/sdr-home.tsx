"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, ArrowUp, BarChart3, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, Crosshair, Eye, FileText,
  CheckCircle2, Flame, Globe, Info, Mail, Megaphone, MoreVertical, Phone, Rocket, Star, Target, TrendingUp, Undo2, User,
  UserRoundPlus, Users, UsersRound, Video, CalendarCheck, Layers, BadgeDollarSign, BookOpen,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { LinkedinGlyph, SunriseArt } from "@/components/enterprise/sdr/home/glyphs";
import { todayKey, shiftDay, dayKeyToDate } from "@/lib/day-key";
import {
  DEMO_HOME_ACCOUNTS, DEMO_HOME_ACTIVITY, DEMO_HOME_KPIS, demoScheduleFor,
  type ActivityKind, type ChipTone, type HomeAccount, type HomePayload, type MemberSignal, type HomeScheduleItem, type HomeTag, type ReasonKind, type ScheduleKind,
} from "@/lib/enterprise/sdr-demo-home";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import CoachingPlans from "@/components/enterprise/coaching/coaching-plans";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { SIGNAL_META } from "@/components/enterprise/reveal-signals";

const CACHE: { key: string; data: HomePayload | null } = { key: "", data: null };

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function accountHref(a: { domain: string; projectId: string }): string {
  return `/accounts/${encodeURIComponent(a.domain)}${a.projectId ? `?p=${encodeURIComponent(a.projectId)}` : ""}`;
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", on);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", on); document.removeEventListener("keydown", key); };
  }, [open, close]);
  return ref;
}

const PILL: Record<"green" | "rose" | "blue" | "orange", string> = {
  green: "bg-emerald-50 text-emerald-700",
  rose: "bg-rose-50 text-rose-600",
  blue: "bg-blue-50 text-blue-700",
  orange: "bg-orange-50 text-orange-600",
};

function KpiCard({ icon: Icon, iconCls, value, label, pill, pillTone, href }: {
  icon: LucideIcon; iconCls: string; value: ReactNode; label: string; pill: ReactNode; pillTone: keyof typeof PILL; href: string;
}) {
  return (
    <Link href={href}
      className="group relative z-10 flex items-start gap-3 min-w-0 bg-white rounded-2xl border border-slate-200/80 px-4 py-4 shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:border-slate-300 hover:shadow-[0_4px_14px_rgba(15,23,42,0.07)] transition-all">
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", iconCls)}>
        <Icon size={24} strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[24px] leading-none font-bold text-slate-900 tracking-tight tabular-nums">{value}</p>
        <p className="text-[13px] text-slate-600 mt-1.5 truncate">{label}</p>
        <span className={cx("mt-2 inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md text-[11.5px] font-semibold", PILL[pillTone])}>
          <span className="truncate inline-flex items-center gap-1">{pill}</span>
        </span>
      </div>
      <ChevronRight size={17} className="text-slate-400 shrink-0 mt-3 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-transform" />
    </Link>
  );
}

const TAG_STYLE: Record<HomeTag, { cls: string; icon: LucideIcon }> = {
  "Prioritized by SDR Head": { cls: "bg-rose-50 text-[#C94C1E]", icon: User },
  "High Intent": { cls: "bg-emerald-50 text-emerald-700", icon: BarChart3 },
  "Intent Signal": { cls: "bg-violet-50 text-violet-700", icon: Crosshair },
  "Engagement Spike": { cls: "bg-orange-50 text-orange-600", icon: Star },
  "Harvin Priority": { cls: "bg-orange-50 text-orange-600", icon: Star },
  "Assigned to you": { cls: "bg-sky-50 text-sky-700", icon: User },
};

const REASON_ICON: Record<ReasonKind, { icon: LucideIcon; cls: string }> = {
  hiring: { icon: Flame, cls: "text-orange-500" },
  leader: { icon: UserRoundPlus, cls: "text-violet-500" },
  pricing: { icon: Flame, cls: "text-orange-500" },
  content: { icon: Target, cls: "text-blue-500" },
  funding: { icon: BadgeDollarSign, cls: "text-amber-500" },
  expansion: { icon: Globe, cls: "text-violet-500" },
  team: { icon: UsersRound, cls: "text-orange-500" },
  stack: { icon: Layers, cls: "text-blue-500" },
  launch: { icon: Rocket, cls: "text-rose-500" },
  traffic: { icon: TrendingUp, cls: "text-rose-500" },
  contacts: { icon: Users, cls: "text-blue-500" },
  fit: { icon: Target, cls: "text-emerald-500" },
};

function fitCls(n: number): string {
  if (n >= 85) return "bg-emerald-50 text-emerald-700 border-emerald-100";
  if (n >= 70) return "bg-amber-50 text-amber-700 border-amber-100";
  return "bg-slate-50 text-slate-600 border-slate-200";
}

function Menu({ open, children, align = "right" }: { open: boolean; children: ReactNode; align?: "right" | "left" }) {
  if (!open) return null;
  return (
    <div className={cx("absolute z-40 top-full mt-1.5 min-w-[190px] bg-white border border-slate-200 rounded-xl shadow-lg py-1.5", align === "right" ? "right-0" : "left-0")}>
      {children}
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, tone }: { icon: LucideIcon; children: ReactNode; onClick: () => void; tone?: "danger" }) {
  return (
    <button type="button" onClick={onClick}
      className={cx("w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-left hover:bg-slate-50", tone === "danger" ? "text-rose-600" : "text-slate-700")}>
      <Icon size={15} className={tone === "danger" ? "text-rose-500" : "text-slate-400"} />{children}
    </button>
  );
}

function AccountRow({ a, live, onPriority, say }: {
  a: HomeAccount; live: boolean; onPriority: (a: HomeAccount, next: boolean) => void; say: (ok: boolean, text: string) => void;
}) {
  const router = useRouter();
  const [outreach, setOutreach] = useState(false);
  const [kebab, setKebab] = useState(false);
  const closeOutreach = useCallback(() => setOutreach(false), []);
  const closeKebab = useCallback(() => setKebab(false), []);
  const outRef = useOutside(outreach, closeOutreach);
  const kebabRef = useOutside(kebab, closeKebab);
  const tag = TAG_STYLE[a.tag];
  const TagIcon = tag.icon;
  const href = accountHref(a);
  const isHeadPriority = a.tag === "Prioritized by SDR Head";

  function go(path: string) { setOutreach(false); setKebab(false); router.push(path); }

  return (
    <div className="grid items-center gap-x-4 gap-y-3 px-4 py-3.5 rounded-xl border border-slate-200/80 bg-white hover:border-slate-300 transition-colors grid-cols-[minmax(0,1fr)_auto] @min-[860px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1.25fr)_64px_minmax(0,1fr)_auto]">
      <Link href={href} className="order-1 flex items-center gap-3.5 min-w-0 group">
        <Logo domain={a.domain} name={a.name} size={52} rounded="rounded-xl" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="text-[15px] font-bold text-slate-900 truncate group-hover:text-[#C94C1E]">{a.name}</span>
          </div>
          <p className="text-[12.5px] text-slate-500 truncate mt-0.5">
            {a.industry}{a.employees && <><span className="mx-1.5 text-slate-300">|</span>{a.employees}</>}
          </p>
          <span className={cx("mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold max-w-full", tag.cls)}>
            <TagIcon size={12} className="shrink-0" /><span className="truncate">{a.tag}</span>
          </span>
        </div>
      </Link>

      <div className="order-3 col-span-2 grid grid-cols-[minmax(0,1.2fr)_64px_minmax(0,1fr)] gap-x-4 items-center pt-3 border-t border-slate-100 @min-[860px]:contents">
        <div className="min-w-0 @min-[860px]:order-2 @min-[860px]:border-l @min-[860px]:border-slate-100 @min-[860px]:pl-4">
          <p className="text-[11.5px] text-slate-500 mb-1">Why now</p>
          <ul className="space-y-1">
            {a.reasons.map((r, i) => {
              const R = REASON_ICON[r.kind];
              const Icon = R.icon;
              return (
                <li key={i} className="flex items-start gap-2 text-[12.5px] text-slate-700 leading-snug min-w-0">
                  <Icon size={14} className={cx("shrink-0 mt-[1px]", R.cls)} /><span className="min-w-0 line-clamp-2">{r.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="@min-[860px]:order-2">
          <p className="text-[11.5px] text-slate-500 mb-1 whitespace-nowrap">Fit score</p>
          <span className={cx("grid place-items-center w-12 h-11 rounded-lg border text-[18px] font-bold tabular-nums", fitCls(a.fit))}>{a.fit}</span>
        </div>
        <div className="min-w-0 @min-[860px]:order-2">
          <p className="text-[11.5px] text-slate-500 mb-1">Last activity</p>
          {a.lastActivity ? (
            <>
              <p className="text-[12.5px] text-slate-700 leading-snug line-clamp-2">{a.lastActivity}</p>
              <p className="text-[12px] text-slate-500 mt-0.5">{a.lastActivityAgo}</p>
            </>
          ) : (
            <>
              <p className="text-[12.5px] text-slate-500">No recent activity</p>
              <p className="text-[12px] text-slate-400">—</p>
            </>
          )}
        </div>
      </div>

      <div className="order-2 @min-[860px]:order-3 flex items-center gap-1.5 justify-end">
        {DATA_BUILDING_ONLY ? (
          <>
            <Link href={href} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13px] font-semibold shadow-sm whitespace-nowrap">
              View account <ArrowRight size={14} />
            </Link>
            <button type="button" onClick={() => navigator.clipboard?.writeText(a.domain).then(() => say(true, "Domain copied."), () => say(false, "Couldn't copy the domain."))}
              aria-label={`Copy ${a.domain}`} title="Copy domain" className="w-9 h-10 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              <Copy size={16} />
            </button>
          </>
        ) : (<>
        <div ref={outRef} className="relative">
          <button type="button" onClick={() => setOutreach((o) => !o)}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13px] font-semibold shadow-sm whitespace-nowrap">
            Start Outreach <ArrowRight size={14} />
          </button>
          <Menu open={outreach}>
            <MenuItem icon={Mail} onClick={() => go(`/inbox?q=${encodeURIComponent(a.domain)}`)}>Send email</MenuItem>
            <MenuItem icon={Phone} onClick={() => go(`/dialer?q=${encodeURIComponent(a.name)}`)}>Call a contact</MenuItem>
            <MenuItem icon={Megaphone} onClick={() => go("/campaigns?ch=linkedin")}>LinkedIn outreach</MenuItem>
            <MenuItem icon={Megaphone} onClick={() => go("/campaigns")}>Add to email campaign</MenuItem>
          </Menu>
        </div>
        <div ref={kebabRef} className="relative">
          <button type="button" onClick={() => setKebab((o) => !o)} aria-label="More actions"
            className="w-8 h-10 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            <MoreVertical size={17} />
          </button>
          <Menu open={kebab}>
            <MenuItem icon={Eye} onClick={() => go(href)}>View account</MenuItem>
            <MenuItem icon={Users} onClick={() => go(`/leads?q=${encodeURIComponent(a.domain)}`)}>View contacts</MenuItem>
            <MenuItem icon={Copy} onClick={() => {
              setKebab(false);
              navigator.clipboard?.writeText(a.domain).then(() => say(true, "Domain copied."), () => say(false, "Couldn't copy the domain."));
            }}>Copy domain</MenuItem>
            {live && a.projectId ? (
              <MenuItem icon={Star} tone={isHeadPriority ? "danger" : undefined} onClick={() => { setKebab(false); onPriority(a, !isHeadPriority); }}>
                {isHeadPriority ? "Remove from priority" : "Mark as priority"}
              </MenuItem>
            ) : (
              <MenuItem icon={Star} onClick={() => { setKebab(false); say(false, "This is a sample account. Priorities apply to your real accounts."); }}>Mark as priority</MenuItem>
            )}
          </Menu>
        </div>
        </>)}
      </div>
    </div>
  );
}

const KIND_STYLE: Record<ScheduleKind, { bar: string; bg: string; icon: LucideIcon; iconCls: string; chip: string; label: string }> = {
  call: { bar: "border-l-rose-400", bg: "bg-rose-50/70 hover:bg-rose-50", icon: Phone, iconCls: "text-slate-600", chip: "bg-white/80 text-rose-500 border-rose-100", label: "Call" },
  meeting: { bar: "border-l-blue-500", bg: "bg-blue-50/70 hover:bg-blue-50", icon: Video, iconCls: "text-blue-600", chip: "bg-white/80 text-blue-600 border-blue-100", label: "Meeting" },
  internal: { bar: "border-l-slate-300", bg: "bg-slate-50 hover:bg-slate-100/70", icon: Users, iconCls: "text-slate-500", chip: "bg-white text-slate-500 border-slate-200", label: "Internal" },
};

function clock(mins: number): string {
  if (mins >= 24 * 60) return "All day";
  const h = Math.floor(mins / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mins % 60).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

function DayPicker({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  const today = todayKey();
  const opts = [
    { label: "Yesterday", key: shiftDay(today, -1) },
    { label: "Today", key: today },
    { label: "Tomorrow", key: shiftDay(today, 1) },
  ];
  const label = opts.find((o) => o.key === day)?.label || dayKeyToDate(day).toLocaleDateString("en-US", { weekday: "short" });
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center justify-between gap-2 h-8 w-[96px] px-2.5 rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 hover:border-slate-300">
        {label}<ChevronDown size={13} className="text-slate-400" />
      </button>
      {open && (
        <div className="absolute z-40 right-0 mt-1 w-[140px] bg-white border border-slate-200 rounded-xl shadow-lg py-1">
          {opts.map((o) => (
            <button key={o.key} type="button" onClick={() => { onChange(o.key); setOpen(false); }}
              className={cx("block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-50", o.key === day ? "font-semibold text-slate-900" : "text-slate-700")}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Schedule({ day, items, loading, onDay }: { day: string; items: HomeScheduleItem[]; loading: boolean; onDay: (d: string) => void }) {
  const date = dayKeyToDate(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-4 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h3 className="text-[18px] font-bold text-slate-900">Today&apos;s schedule</h3>
        <Link href="/meetings" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap">View calendar <ArrowRight size={14} /></Link>
      </header>
      <div className="flex items-center justify-between gap-2 mt-3 mb-3 flex-wrap">
        <p className="text-[15px] font-semibold text-slate-800">{date}</p>
        <div className="flex items-center gap-1.5">
          <DayPicker day={day} onChange={onDay} />
          <button type="button" aria-label="Previous day" onClick={() => onDay(shiftDay(day, -1))}
            className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><ChevronLeft size={15} /></button>
          <button type="button" aria-label="Next day" onClick={() => onDay(shiftDay(day, 1))}
            className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><ChevronRight size={15} /></button>
        </div>
      </div>
      <div className={cx("space-y-2 transition-opacity", loading && "opacity-50")}>
        {items.length === 0 && (
          <div className="py-8 text-center">
            <CalendarDays size={22} className="mx-auto text-slate-300" />
            <p className="text-[13px] text-slate-500 mt-2">Nothing is scheduled for this day.</p>
          </div>
        )}
        {items.map((it) => {
          const k = KIND_STYLE[it.kind];
          const Icon = k.icon;
          return (
            <div key={it.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 items-stretch">
              <span className="text-[12.5px] text-slate-500 pt-2.5 whitespace-nowrap">{clock(it.minutes)}</span>
              <Link href={it.href} className={cx("flex items-center gap-3 min-w-0 rounded-lg border-l-[3px] px-3 py-2 transition-colors", k.bar, k.bg)}>
                <Icon size={17} className={cx("shrink-0", k.iconCls)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-slate-900 truncate">{it.title}</span>
                  <span className="block text-[12px] text-slate-500 truncate">{it.sub}</span>
                </span>
                <span className={cx("shrink-0 px-2 py-0.5 rounded-md border text-[11.5px] font-medium", k.chip)}>{k.label}</span>
              </Link>
            </div>
          );
        })}
      </div>
      <div className="text-center mt-3">
        <Link href="/meetings" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700">View full day <ArrowRight size={14} /></Link>
      </div>
    </section>
  );
}

const ACT_ICON: Record<ActivityKind, { icon: LucideIcon | "linkedin"; cls: string }> = {
  reply: { icon: Mail, cls: "text-emerald-600" },
  open: { icon: Eye, cls: "text-orange-500" },
  linkedin: { icon: "linkedin", cls: "text-[#0A66C2]" },
  download: { icon: FileText, cls: "text-slate-600" },
  ooo: { icon: Undo2, cls: "text-violet-600" },
  meeting: { icon: CalendarCheck, cls: "text-blue-600" },
};

const CHIP: Record<ChipTone, string> = {
  green: "bg-emerald-50 text-emerald-700",
  orange: "bg-orange-50 text-orange-600",
  slate: "bg-slate-100 text-slate-600",
  blue: "bg-blue-50 text-blue-700",
  red: "bg-rose-50 text-rose-600",
};

const EMPTY_KPIS: HomePayload["kpis"] = {
  newReplies: 0, newRepliesDelta: 0, priorityAccounts: 0, priorityFromHead: 0, followUpsDue: 0, followUpsHigh: 0,
  meetingsToday: 0, meetingsTodaySub: "Nothing booked today", callsRemaining: 0, callsOnTrack: true, meetingsBooked: 0, meetingsBookedDelta: 0,
};

function signalAgo(iso: string): string {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? `${days}d ago` : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function LatestSignals({ items }: { items: MemberSignal[] }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-4 pb-3">
      <header className="flex items-center justify-between gap-3 mb-2">
        <h3 className="text-[18px] font-bold text-slate-900">Latest signals</h3>
        <Link href="/signals" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700">View all <ArrowRight size={14} /></Link>
      </header>
      {items.length === 0 && (
        <p className="py-6 text-center text-[13px] text-slate-500">No signals yet. Funding, hiring, M&amp;A and expansion news about your companies will appear here.</p>
      )}
      <ul className="divide-y divide-slate-100">
        {items.map((it, i) => {
          const m = SIGNAL_META[it.type] || { label: "News", chip: "bg-slate-50 text-slate-600 border-slate-200", dot: "bg-slate-400" };
          return (
            <li key={`${it.url}-${i}`} className="py-2.5 flex items-start gap-3 min-w-0">
              <span className={cx("shrink-0 mt-0.5 inline-flex h-6 items-center rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap", m.chip)}>{m.label}</span>
              <span className="min-w-0 flex-1">
                <a href={it.url} target="_blank" rel="noreferrer" className="block text-[13px] font-medium text-slate-900 line-clamp-2 hover:text-[#C94C1E]">{it.title}</a>
                <span className="block text-[12px] text-slate-500 truncate mt-0.5">{[it.company, it.source, signalAgo(it.at)].filter(Boolean).join(" · ")}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecentActivity({ items }: { items: HomePayload["activity"] }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-4 pb-3">
      <header className="flex items-center justify-between gap-3 mb-2">
        <h3 className="text-[18px] font-bold text-slate-900">Recent activity</h3>
        <Link href="/inbox" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700">View all <ArrowRight size={14} /></Link>
      </header>
      {items.length === 0 && (
        <p className="py-6 text-center text-[13px] text-slate-500">No activity yet. Replies, calls and meetings on your accounts will appear here.</p>
      )}
      <ul className="divide-y divide-slate-100">
        {items.map((it) => {
          const I = ACT_ICON[it.kind];
          return (
            <li key={it.id}>
              <Link href={it.href} className="flex items-start gap-3 py-2.5 -mx-2 px-2 rounded-lg hover:bg-slate-50">
                <span className={cx("w-8 h-8 grid place-items-center shrink-0", I.cls)}>
                  {I.icon === "linkedin" ? <LinkedinGlyph size={20} /> : <I.icon size={20} strokeWidth={1.8} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-900 truncate">{it.name}{it.company && ` (${it.company})`}</span>
                  <span className="block text-[12px] text-slate-500 truncate">{it.action}</span>
                </span>
                <span className="shrink-0 flex flex-col items-end gap-1">
                  <span className="text-[11.5px] text-slate-400 whitespace-nowrap">{it.ago}</span>
                  {it.chip && <span className={cx("px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap", CHIP[it.chip.tone])}>{it.chip.label}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function SdrHome() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const actor = user?.email || "";
  const today = todayKey();
  const [data, setData] = useState<HomePayload | null>(() => (CACHE.key === actor && CACHE.data ? CACHE.data : null));
  const [loaded, setLoaded] = useState(() => CACHE.key === actor && !!CACHE.data);
  const [day, setDay] = useState(today);
  const [schedule, setSchedule] = useState<{ day: string; items: HomeScheduleItem[] } | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/home?actor=${encodeURIComponent(actor)}&day=${today}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as HomePayload;
      CACHE.key = actor; CACHE.data = j;
      setData(j);
    } catch {
      setData((d) => d || null);
    } finally {
      setLoaded(true);
    }
  }, [actor, today]);

  useEffect(() => { load(); }, [load]);

  async function changeDay(next: string) {
    setDay(next);
    if (demo && !data?.live.schedule) {
      setSchedule({ day: next, items: demoScheduleFor(next, today) });
      return;
    }
    setScheduleLoading(true);
    try {
      const r = await fetch(`/api/sdr/home?actor=${encodeURIComponent(actor)}&day=${next}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as HomePayload;
      setSchedule(j.schedule);
    } catch {
      say(false, "Couldn't load the schedule for that day.");
    } finally {
      setScheduleLoading(false);
    }
  }

  async function setPriority(a: HomeAccount, next: boolean) {
    const r = await fetch("/api/sdr/home/priority", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, projectId: a.projectId, domain: a.domain, priority: next }),
    }).catch(() => null);
    if (!r?.ok) { say(false, "Couldn't update the priority. Try again."); return; }
    say(true, next ? `${a.name} marked as priority.` : `${a.name} removed from priority.`);
    load();
  }

  const k = data?.kpis || (demo ? DEMO_HOME_KPIS : EMPTY_KPIS);
  const accounts = data?.priority || (demo ? DEMO_HOME_ACCOUNTS : []);
  const activity = data?.activity || (demo ? DEMO_HOME_ACTIVITY : []);
  const sched = schedule && schedule.day === day ? schedule.items : day === today ? (data ? data.schedule.items : demo ? demoScheduleFor(today, today) : []) : [];
  const firstName = String(data?.name || user?.name || "").trim().split(/\s+/)[0] || "there";
  const member = DATA_BUILDING_ONLY ? data?.member || null : null;
  if (!loaded) return <div className="px-8 pt-6 pb-10 max-w-[1680px]"><PageLoader variant="cards" /></div>;
  const up = (n: number) => (n >= 0 ? <ArrowUp size={12} strokeWidth={2.6} /> : <ArrowUp size={12} strokeWidth={2.6} className="rotate-180" />);

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="relative">
        {!member && <SunriseArt className="pointer-events-none select-none absolute -top-2 right-0 h-[190px] w-[min(640px,62%)] opacity-90" />}
        <div className="relative pt-3 pb-5">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">
            {greeting()}, {firstName}! <span className="inline-block">👋</span>
          </h1>
          <p className="text-[15px] text-slate-500 mt-1">{member ? "Your assigned companies, with the latest news and signals on each." : "Your priorities for today, ranked so you can focus on what moves pipeline."}</p>
        </div>

        {member ? (
          <div className="relative grid grid-cols-2 @min-[1100px]:grid-cols-4 gap-4 mb-6">
            <KpiCard icon={Target} iconCls="bg-rose-50 text-rose-500" value={member.assigned} label="Assigned to you" href="/" pillTone="blue" pill={`${member.newThisWeek} new this week`} />
            <KpiCard icon={Crosshair} iconCls="bg-violet-50 text-violet-600" value={member.withSignals} label="With signals" href="/signals" pillTone="green" pill="Funding, hiring, M&A" />
            <KpiCard icon={BarChart3} iconCls="bg-emerald-50 text-emerald-600" value={member.strongFit} label="High fit" href="/" pillTone="green" pill="Fit 70 and up" />
            <KpiCard icon={Flame} iconCls="bg-orange-50 text-orange-500" value={member.signals.length} label="Recent news" href="/signals" pillTone="orange" pill="Latest 8" />
          </div>
        ) : (
        <div className="relative grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1320px]:grid-cols-6 gap-4 mb-6">
          <KpiCard icon={Mail} iconCls="bg-blue-50 text-blue-600" value={k.newReplies} label="New replies" href="/inbox"
            pillTone={k.newRepliesDelta >= 0 ? "green" : "rose"} pill={<>{up(k.newRepliesDelta)}{Math.abs(k.newRepliesDelta)}% from last week</>} />
          <KpiCard icon={Target} iconCls="bg-rose-50 text-rose-500" value={k.priorityAccounts} label="Priority accounts" href="/accounts?priority=1"
            pillTone="rose" pill={<><User size={12} />{k.priorityFromHead} from your SDR head</>} />
          <KpiCard icon={Clock} iconCls="bg-orange-50 text-orange-500" value={k.followUpsDue} label="Follow-ups due" href="/tasks"
            pillTone="rose" pill={<><span className="w-2 h-2 rounded-full bg-rose-500" />{k.followUpsHigh} high priority</>} />
          <KpiCard icon={CalendarDays} iconCls="bg-blue-50 text-blue-600" value={k.meetingsToday} label="Meetings today" href="/meetings"
            pillTone="blue" pill={k.meetingsTodaySub} />
          <KpiCard icon={Phone} iconCls="bg-emerald-50 text-emerald-600" value={k.callsRemaining} label="Calls remaining" href="/dialer"
            pillTone={k.callsOnTrack ? "green" : "orange"} pill={k.callsOnTrack ? "On track" : "Behind pace"} />
          <KpiCard icon={BarChart3} iconCls="bg-blue-50 text-blue-600" value={k.meetingsBooked} label="Meetings booked" href="/meetings"
            pillTone={k.meetingsBookedDelta >= 0 ? "green" : "rose"} pill={<>{up(k.meetingsBookedDelta)}{Math.abs(k.meetingsBookedDelta)}% from last month</>} />
        </div>
        )}
      </div>

      {!member && <CoachingPlans mode="member" title="Your coaching plan" hideWhenEmpty limit={3} className="mb-5" />}
      <div className="grid gap-5 items-start @min-[1180px]:grid-cols-[minmax(0,1fr)_360px] @min-[1450px]:grid-cols-[minmax(0,1fr)_400px]">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 pt-4 pb-4 min-w-0">
          <header className="flex items-start justify-between gap-3 px-1 mb-3 flex-wrap">
            <div className="min-w-0">
              <h3 className="text-[19px] font-bold text-slate-900 flex items-center gap-2">
                {member ? "Your assigned companies" : "Your priority accounts"}
                {!member && <span title="Ranked by SDR head priority, intent signals and recent engagement" className="text-slate-400 cursor-help"><Info size={16} /></span>}
              </h3>
              <p className="text-[13.5px] text-slate-500 mt-0.5">{member ? "Newest assignments first. Companies with recent news are tagged Intent Signal." : <>Based on intent signals, recent engagement and your SDR head&apos;s priorities.</>}</p>
            </div>
            {member
              ? <Link href="/signals" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap mt-1">Account Intelligence <ArrowRight size={14} /></Link>
              : <Link href="/accounts" className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap mt-1">View all accounts <ArrowRight size={14} /></Link>}
          </header>
          <div className="@container space-y-2.5">
            {(member && !showAll ? accounts.slice(0, 10) : accounts).map((a) => (
              <AccountRow key={`${a.projectId}|${a.domain}`} a={a} live={!!data?.live.priority} onPriority={setPriority} say={say} />
            ))}
            {member && !showAll && accounts.length > 10 && (
              <button type="button" onClick={() => setShowAll(true)} className="w-full h-10 rounded-xl border border-dashed border-slate-300 text-[13px] font-semibold text-slate-600 hover:border-slate-400 hover:text-slate-900">
                Show all {accounts.length.toLocaleString()} companies
              </button>
            )}
            {member && accounts.length === 0 && (
              <div className="py-10 text-center text-[13px] text-slate-500">
                <BookOpen size={22} className="mx-auto text-slate-300 mb-2" />
                <p className="font-semibold text-slate-700">Nothing assigned to you yet</p>
                <p className="mt-0.5">Companies an admin assigns to you will appear here.</p>
              </div>
            )}
            {!member && accounts.length === 0 && (
              <div className="py-10 text-center text-[13px] text-slate-500">
                <BookOpen size={22} className="mx-auto text-slate-300 mb-2" />
                <p className="font-semibold text-slate-700">No priority accounts yet</p>
                <p className="mt-0.5">Accounts your SDR head prioritizes, or that show buying signals, will appear here.</p>
                <Link href="/accounts" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700">Go to accounts <ArrowRight size={14} /></Link>
              </div>
            )}
          </div>
        </section>

        <div className="space-y-5 min-w-0">
          {member ? <LatestSignals items={member.signals} /> : (<>
          <Schedule day={day} items={sched} loading={scheduleLoading} onDay={changeDay} />
          <RecentActivity items={activity} />
          </>)}
        </div>
      </div>

      {toast && (
        <div role="status" className={cx("fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lg text-[13.5px] font-medium inline-flex items-center gap-2", toast.ok ? "bg-slate-900 text-white" : "bg-rose-600 text-white")}>
          {toast.ok ? <CheckCircle2 size={15} /> : <Info size={15} />}{toast.text}
        </div>
      )}
    </div>
  );
}
