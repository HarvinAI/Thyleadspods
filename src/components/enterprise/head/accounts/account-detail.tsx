"use client";

import WatchlistButton from "@/components/enterprise/data-building/watchlist-button";
import { RevealSignalsPanel } from "@/components/enterprise/reveal-signals";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import IcpBadge from "@/components/enterprise/data-building/tal-panel";
import { Logo } from "@/components/enterprise/head/accounts/data";
import {
  ArrowLeft, ArrowRight, BarChart3, Building, CalendarDays, CalendarCheck, Check, ChevronDown, Copy, Download, ExternalLink, FileText, Flame,
  Globe, Link2, Loader2, Mail, MapPin, Newspaper, Briefcase, Star, Target, UserRound, Users, Clock, Megaphone, NotebookPen, X,
  Cpu, RefreshCw,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { Avatar, Badge, Card, Page, cx, type Tone } from "@/components/enterprise/head/kit";
import { DEMO_ACCOUNTS, DEMO_DETAIL } from "@/lib/enterprise/head-demo-accounts";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { useCanCampaign } from "@/lib/enterprise/use-modules";
import { EnrichButton } from "@/components/enterprise/enrich-leads";
import { useMembers } from "@/components/enterprise/data-building/assign-modal";

type NewsItem = { title: string; url: string; source: string; snippet?: string; publishedAt: string; category: string };
type PushTarget = { localId: string; smartleadId: string; name: string; status: string };
type Detail = {
  domain: string; company: string; tags: string[]; leadCount: number;
  profile: { industry: string; employees: string; location: string; owner: string; enrichSource: string; revenue?: string };
  editKeys?: Record<string, string>;
  pushTargets?: PushTarget[];
  scores: { final: number | null; fit: number | null; intent: number | null; band: string };
  scoreReasons: Array<{ label: string; detail: string }>;
  scoreSource?: { kind: string; label: string };
  scoresByList?: Array<{ listId: string; list: string; score: number; reason: string }>;
  leads: Array<{ id: string; name: string; title: string; email?: string }>;
  accountLeads?: Array<{ id: string; name: string; title: string; email: string }>;
  news: { items: NewsItem[] };
  campaigns: Array<{ id: string | number; name: string; status: string; leadCount: number }>;
  notesCount: number;
  meetings: Array<{ meetingDate: string; contactName: string; meetingStatus: string; salesRep: string; accountManager: string }>;
  technologies?: Tech[];
  techSource?: string;
};
type Tech = { name: string; category: string; icon: string };
type Note = { id: string; body: string; author: string; createdAt: string | null };

type Signal = { text: string; when: string; strength: string; color: string; source?: string; url?: string; snippet?: string };
type Contact = { name: string; title: string; email: string; primary: boolean };
type Activity = { icon: string; text: string; sub?: string };
type News = { date: string; title: string; url: string; source?: string };
type Camp = { id: string; name: string; sub: string; status: string; href?: string };

type View = {
  name: string; domain: string; location: string; industry: string; employees: string; description: string;
  fitScore: number | null; intentScore: number | null; intentDelta: number; engagement: string; engagementSub: string;
  lastActivity: string; lastActivityWhat: string; priority: string;
  reasons: Array<{ label: string; detail: string }>;
  scoreFor?: string;
  byList?: Array<{ listId: string; list: string; score: number }>;
  signals: Signal[];
  contactsTotal: number; contacts: Contact[];
  profile: { owner: string; industry: string; employees: string; location: string; revenue: string };
  snapshot: Array<[string, string]>;
  activity: Activity[];
  news: News[];
  campaigns: Camp[];
  notesTotal: number;
  tags: string[];
  editKeys: Record<string, string>;
  pushTargets: PushTarget[];
  tech: Tech[];
  techSource: string;
};

type ModalKind = "" | "fit" | "signals" | "contacts" | "activity" | "news" | "notes" | "campaigns" | "edit" | "owner";

const PRIORITY_TAG = "Priority";

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : String(iso);
}

function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (!Number.isFinite(days)) return "";
  if (days <= 0) return "Today";
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? "" : "s"} ago`;
  return `${Math.floor(days / 30)} month${days < 60 ? "" : "s"} ago`;
}

function cap(s: string): string { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function toView(d: Detail): View {
  const fit = d.scores.fit ?? d.scores.final;
  const intent = d.scores.intent ?? d.scores.final;
  const latest = d.news.items[0];
  const CAT: Record<string, string> = { funding: "#22C55E", hiring: "#22C55E", scaling: "#F97316", acquisition: "#F97316", layoff: "#EF4444" };
  const people = (d.accountLeads && d.accountLeads.length > d.leads.length ? d.accountLeads : d.leads)
    .filter((l) => l.name || l.email);
  const contactsTotal = people.length;
  const targets = d.pushTargets || [];
  const byExternal = new Map(targets.filter((t) => t.smartleadId).map((t) => [t.smartleadId, t.localId]));
  const byLocal = new Set(targets.map((t) => t.localId));
  const inCampaigns = d.campaigns.filter((c) => c.leadCount > 0);
  const priority = intent == null ? "Low" : intent >= 70 ? "High" : intent >= 40 ? "Medium" : "Low";
  const profile = {
    owner: d.profile.owner || "",
    industry: d.profile.industry || "",
    employees: d.profile.employees || "",
    location: d.profile.location || "",
    revenue: d.profile.revenue || "",
  };
  return {
    name: d.company,
    domain: d.domain,
    location: profile.location || "Not available",
    industry: profile.industry || "Not available",
    employees: profile.employees ? `${profile.employees} employees` : "Not available",
    description: d.scoreReasons.map((r) => r.detail).filter(Boolean).slice(0, 2).join(" · ") || `${contactsTotal} contact${contactsTotal === 1 ? "" : "s"} mapped.`,
    fitScore: fit == null ? null : Math.round(fit),
    intentScore: intent == null ? null : Math.round(intent),
    intentDelta: 0,
    engagement: contactsTotal > 5 ? "High" : contactsTotal > 0 ? "Medium" : "Low",
    engagementSub: `${contactsTotal} contact${contactsTotal === 1 ? "" : "s"} · ${d.news.items.length} signal${d.news.items.length === 1 ? "" : "s"}`,
    lastActivity: latest ? ago(latest.publishedAt) || "Recently" : "None yet",
    lastActivityWhat: latest ? `via ${latest.source || "news"}` : "No recent activity",
    priority,
    reasons: d.scoreReasons,
    scoreFor: d.scoreSource?.kind === "list" ? `Scored for ${d.scoreSource.label}` : d.scoreSource?.kind === "unscored" ? `${d.scoreSource.label} was built without fit scoring` : d.scoreSource?.kind === "target" ? "Target List score" : "",
    byList: (d.scoresByList || []).map(({ listId, list, score }) => ({ listId, list, score })),
    signals: d.news.items.map((n) => ({
      text: n.title, when: ago(n.publishedAt), strength: n.category === "funding" || n.category === "hiring" ? "High" : "Medium",
      color: CAT[n.category] || "#94A3B8", source: n.source, url: n.url, snippet: n.snippet,
    })),
    contactsTotal,
    contacts: people.map((l, i) => ({ name: l.name || l.email || "", title: l.title, email: l.email || "", primary: i === 0 })),
    profile,
    snapshot: [
      ["Account Owner", profile.owner || "Not available"],
      ["Account Status", inCampaigns.length ? "In Outreach" : "Not Started"],
      ["Account Executive", d.meetings[0]?.accountManager || "Not available"],
      ["Annual Revenue", profile.revenue || "Not available"],
      ["Enrichment Source", d.profile.enrichSource || "Not available"],
      ["Contacts", String(contactsTotal)],
    ],
    activity: [
      ...d.meetings.map((m) => ({ icon: "event", text: `Meeting with ${m.contactName || "contact"} (${m.meetingStatus || "booked"})`, sub: m.meetingDate })),
      ...d.news.items.map((n) => ({ icon: "news", text: `Mentioned in news: ${n.title}`, sub: ago(n.publishedAt) })),
    ],
    news: d.news.items.map((n) => ({ date: fmtDate(n.publishedAt), title: n.title, url: n.url, source: n.source })),
    campaigns: inCampaigns.map((c) => {
      const id = String(c.id);
      const local = byExternal.get(id) || (byLocal.has(id) ? id : "");
      return { id, name: c.name, sub: `${c.leadCount} lead${c.leadCount === 1 ? "" : "s"} from this account`, status: cap(c.status || "active"), href: local ? `/campaigns/${encodeURIComponent(local)}` : undefined };
    }),
    notesTotal: d.notesCount,
    tags: d.tags || [],
    editKeys: d.editKeys || {},
    pushTargets: targets,
    tech: d.technologies || [],
    techSource: d.techSource || "",
  };
}

function demoView(domain: string): View {
  const known = DEMO_ACCOUNTS.find((a) => a.domain === domain);
  const base = known
    ? { ...DEMO_DETAIL, name: known.name, domain: known.domain, industry: known.industry, location: known.headquarters, employees: `${known.employees} employees`, description: `${known.name} is a ${known.industry.toLowerCase()} company headquartered in ${known.headquarters}.` }
    : { ...DEMO_DETAIL };
  const snap = new Map(base.snapshot);
  return {
    name: base.name, domain: base.domain, location: base.location, industry: base.industry, employees: base.employees, description: base.description,
    fitScore: base.fitScore, intentScore: base.intentScore, intentDelta: base.intentDelta, engagement: base.engagement,
    engagementSub: "Multiple buying signals", lastActivity: base.lastActivity, lastActivityWhat: base.lastActivityWhat, priority: base.priority,
    reasons: [
      { label: "Industry match", detail: base.industry },
      { label: "Company size", detail: base.employees },
      { label: "Buying signals", detail: `${base.signals.length} recent signals` },
    ],
    signals: base.signals,
    contactsTotal: base.contacts.length,
    contacts: base.contacts,
    profile: { owner: snap.get("Account Owner") || "", industry: base.industry, employees: base.employees.replace(/ employees$/, ""), location: base.location, revenue: snap.get("Annual Revenue") || "" },
    snapshot: base.snapshot,
    activity: base.activity,
    news: base.news.map((n) => ({ ...n, url: "" })),
    campaigns: base.campaigns.map((c) => ({ id: c.name, ...c })),
    notesTotal: base.notesTotal,
    tags: [],
    editKeys: {},
    pushTargets: [],
    tech: [],
    techSource: "",
  };
}

const ACT_ICON: Record<string, typeof Globe> = { web: Globe, mail: Mail, job: Briefcase, news: FileText, event: CalendarDays };

function strengthTone(s: string): Tone { return s === "High" ? "green" : s === "Medium" ? "amber" : "slate"; }
function campTone(s: string): Tone { return /active/i.test(s) ? "green" : /plan|draft/i.test(s) ? "blue" : "slate"; }

function fitBand(score: number | null): { label: string; text: string; color: string; stroke: string } {
  if (score == null || score === 0) return { label: "Not scored", text: "This account doesn't have a fit score yet.", color: "text-slate-500", stroke: "#CBD5E1" };
  if (score >= 70) return { label: "High fit", text: "Strong Target Profile match across industry, size and signals.", color: "text-emerald-600", stroke: "#22C55E" };
  if (score >= 40) return { label: "Medium fit", text: "Partial Target Profile match on some criteria.", color: "text-amber-600", stroke: "#F59E0B" };
  return { label: "Low fit", text: "Weak Target Profile match on the current criteria.", color: "text-[#C94C1E]", stroke: "#C94C1E" };
}

function csvCell(v: string): string { return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }

function ViewAll({ onClick, label = "View all" }: { onClick: () => void; label?: string }) {
  return <button type="button" onClick={onClick} className="text-[13px] font-semibold text-[#C94C1E] hover:underline inline-flex items-center gap-1">{label} <ArrowRight size={13} /></button>;
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 grid place-items-center p-4" onClick={onClose}>
      <div className={cx("bg-white rounded-2xl shadow-xl w-full max-h-[85vh] flex flex-col", wide ? "max-w-3xl" : "max-w-xl")} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

function FitRing({ score, size }: { score: number | null; size: number }) {
  const band = fitBand(score);
  const C = 2 * Math.PI * 40;
  const pct = Math.max(0, Math.min(100, score ?? 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r="40" fill="none" stroke="#E2E8F0" strokeWidth="9" />
        {pct > 0 && <circle cx="50" cy="50" r="40" fill="none" stroke={band.stroke} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(pct / 100) * C} ${C}`} />}
      </svg>
      <span className="absolute inset-0 grid place-items-center font-bold text-slate-900" style={{ fontSize: size * 0.3 }}>{score == null || score === 0 ? <span className="text-slate-400" style={{ fontSize: size * 0.32 }}>–</span> : score}</span>
    </div>
  );
}

function TechLogo({ src, name }: { src: string; name: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className="w-5 h-5 rounded bg-slate-100 text-slate-500 grid place-items-center text-[10px] font-bold">{name.slice(0, 1).toUpperCase()}</span>;
  return <img src={src} alt="" width={20} height={20} loading="lazy" onError={() => setBroken(true)} className="w-5 h-5 object-contain" />;
}

function ContactRow({ c, company, onCopy, domain, projectId, employees }: { c: Contact; company: string; onCopy: (email: string) => void; domain: string; projectId: string; employees: string }) {
  const li = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${c.name} ${company}`)}`;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 text-slate-500 grid place-items-center shrink-0" aria-hidden><UserRound size={19} strokeWidth={1.75} /></span>
      <div className="min-w-[160px] flex-1">
        <p className="text-[14px] font-semibold text-slate-900 truncate" title={c.name}>{c.name}</p>
        <p className="text-[12.5px] text-slate-600 flex items-center gap-2 min-w-0"><span className="truncate">{c.title || "Not available"}</span>{c.primary && <span className="shrink-0 text-[11px] font-semibold text-blue-600 bg-blue-50 rounded px-1.5 py-px">Primary</span>}</p>
        {c.email && <p className="text-[12.5px] text-slate-500 truncate">{c.email}</p>}
      </div>
      {!c.email && (
        <div className="flex flex-wrap items-center gap-1.5">
          <RevealContact kind="email" projectId={projectId} contact={{ name: c.name, title: c.title, company, domain, employeeCount: employees }} />
          <RevealContact kind="phone" projectId={projectId} contact={{ name: c.name, title: c.title, company, domain, employeeCount: employees }} />
        </div>
      )}
      <div className="flex items-center gap-1 shrink-0">
        <a href={li} target="_blank" rel="noreferrer" title="Find on LinkedIn" className="p-1.5 rounded-lg hover:bg-slate-100">
          <span className="w-[18px] h-[18px] rounded-[4px] bg-[#0A66C2] text-white text-[10px] font-bold grid place-items-center">in</span>
        </a>
        {c.email ? (
          <>
            <a href={`mailto:${c.email}`} title="Email" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"><Mail size={17} /></a>
            <button type="button" onClick={() => onCopy(c.email)} title="Copy email" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><Copy size={15} /></button>
          </>
        ) : null}
      </div>
    </li>
  );
}

export default function HeadAccountDetail({ domain, variant = "default" }: { domain: string; variant?: "default" | "ae" }) {
  const { user } = useAuth();
  const router = useRouter();
  const ae = variant === "ae";
  const demo = isDemoCompanyUser(user);
  const params = useSearchParams();
  const fromRaw = params.get("from") || "";
  const fromDb = !ae && (fromRaw.startsWith("/data-building") || fromRaw.startsWith("/active-tal") || fromRaw.startsWith("/watchlists") || fromRaw.startsWith("/signals"));
  const fromLabel = fromRaw.startsWith("/active-tal") ? "Back to Target List" : fromRaw.startsWith("/watchlists") ? "Back to Watchlist" : fromRaw.startsWith("/signals") ? "Back to Account Intelligence" : fromRaw.includes("tab=candidates") ? "Back to Discover" : "Back to Data Building";
  const back = ae ? { href: "/ae/meetings", label: "Back to Meetings" } : fromDb ? { href: fromRaw, label: fromLabel } : DATA_BUILDING_ONLY ? { href: "/data-building?tab=candidates", label: "Back to Discover" } : { href: "/accounts", label: "Back to Accounts" };
  const projectId = params.get("p") || "";
  const [view, setView] = useState<View>(() => demoView(domain));
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<Tech[] | null>(null);
  const [techNote, setTechNote] = useState("");
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [pid, setPid] = useState(projectId);
  const [failed, setFailed] = useState(false);
  const [notes, setNotes] = useState<Array<{ author: string; when: string; body: string }>>([]);
  const [draft, setDraft] = useState("");
  const [priority, setPriority] = useState(false);
  const [campOpen, setCampOpen] = useState(false);
  const canCampaign = useCanCampaign();
  const [modal, setModal] = useState<ModalKind>(() => (params.get("view") === "contacts" ? "contacts" : ""));
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const dbOwners = DATA_BUILDING_ONLY && !ae;
  const [owner, setOwner] = useState<{ head: boolean; owner: { email: string; name: string } | null } | null>(null);
  const [ownerPick, setOwnerPick] = useState("");
  const members = useMembers(dbOwners && owner?.head ? user?.email || "" : "");
  useEffect(() => {
    if (!dbOwners || !user?.email || !pid || !domain) return;
    let off = false;
    fetch(`/api/data-building?view=owner&actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(pid)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j) setOwner({ head: !!j.head, owner: j.owner || null }); }).catch(() => undefined);
    return () => { off = true; };
  }, [dbOwners, user?.email, pid, domain]);
  const [form, setForm] = useState(view.profile);
  const campRef = useRef<HTMLDivElement>(null);

  function say(ok: boolean, text: string) {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 4000);
  }

  useEffect(() => {
    if (!campOpen) return;
    const onDown = (e: MouseEvent) => { if (campRef.current && !campRef.current.contains(e.target as Node)) setCampOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [campOpen]);

  useEffect(() => {
    if (!user?.email || !domain) return;
    let cancelled = false;
    const fromList = new URLSearchParams(fromRaw.split("?")[1] || "").get("build") || "";
    const detailUrl = (p: string) => `/api/accounts/detail?actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(p)}&domain=${encodeURIComponent(domain)}${fromList ? `&list=${encodeURIComponent(fromList)}` : ""}`;
    (async () => {
      try {
        let projectId = pid;
        let r: Response | null = projectId ? await fetch(detailUrl(projectId), { cache: "no-store" }) : null;
        if (!projectId) {
          const pr = await fetch(`/api/projects?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
          const pj = await pr.json().catch(() => ({}));
          const ids: string[] = (Array.isArray(pj.projects) ? pj.projects : []).map((x: { id?: string }) => String(x.id || "")).filter(Boolean).slice(0, 30);
          const hits = await Promise.all(ids.map(async (id) => {
            const res = await fetch(detailUrl(id), { cache: "no-store" }).catch(() => null);
            return res && res.ok ? { id, res } : null;
          }));
          const hit = hits.find(Boolean) || null;
          if (hit) { projectId = hit.id; r = hit.res; if (!cancelled) setPid(hit.id); }
        }
        if (!r || !r.ok) {
          if (cancelled) return;
          if (demo && DEMO_ACCOUNTS.some((a) => a.domain === domain)) { setNotes(DEMO_DETAIL.notes); setReady(true); return; }
          setFailed(true); setReady(true); return;
        }
        const d = (await r.json()) as Detail;
        if (cancelled) return;
        const v = toView(d);
        setView(v);
        setReady(true);
        setPriority(v.tags.some((t) => t.toLowerCase() === PRIORITY_TAG.toLowerCase()));
        setLive(true);
        const nr = await fetch(`/api/accounts/notes?actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(projectId)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" });
        const nj = await nr.json().catch(() => ({}));
        if (!cancelled && Array.isArray(nj.notes)) {
          setNotes((nj.notes as Note[]).map((n) => ({ author: n.author, when: n.createdAt ? new Date(n.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "", body: n.body })));
        }
      } catch { if (!cancelled) { setFailed(true); setReady(true); } }
    })();
    return () => { cancelled = true; };
  }, [user?.email, projectId, domain, demo, fromRaw]);

  async function addNote() {
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    const author = user?.name || user?.email || "You";
    setNotes((p) => [{ author, when: new Date().toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }), body }, ...p]);
    if (live && user?.email) {
      const r = await fetch("/api/accounts/notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, projectId: pid, domain, body }),
      }).catch(() => null);
      if (!r?.ok) say(false, "Couldn't save your note. Try again.");
    }
  }

  async function togglePriority() {
    const next = !priority;
    setPriority(next);
    if (!live || !user?.email) return;
    setBusy("priority");
    const r = await fetch("/api/accounts/tags", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, projectId: pid, domains: [domain], ...(next ? { add: [PRIORITY_TAG] } : { remove: [PRIORITY_TAG] }) }),
    }).catch(() => null);
    setBusy("");
    if (!r?.ok) { setPriority(!next); say(false, "Couldn't update priority. Try again."); return; }
    say(true, next ? "Marked as a priority account." : "Removed from priority accounts.");
  }

  async function addToCampaign(t: PushTarget) {
    setCampOpen(false);
    if (!live || !user?.email) { say(false, "Open this account from a client list to add it to a campaign."); return; }
    setBusy("campaign");
    const r = await fetch("/api/accounts/add-to-campaign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, projectId: pid, domains: [domain], smartleadCampaignId: t.smartleadId, campaignName: t.name }),
    }).catch(() => null);
    setBusy("");
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { say(false, j.error || "Couldn't add this account to the campaign. Try again."); return; }
    say(true, `Added ${j.pushed ?? 0} contact${j.pushed === 1 ? "" : "s"} to ${t.name}.`);
  }

  async function saveEdit() {
    const keys = view.editKeys;
    const next = { ...form };
    if (live && user?.email) {
      setBusy("edit");
      const updates: Record<string, string> = {};
      (Object.keys(next) as Array<keyof typeof next>).forEach((k) => { if (next[k] !== view.profile[k]) updates[keys[k] || k] = next[k]; });
      if (Object.keys(updates).length) {
        const r = await fetch("/api/accounts/edit", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user.email, projectId: pid, domain, updates }),
        }).catch(() => null);
        setBusy("");
        if (!r?.ok) { say(false, "Couldn't save account details. Try again."); return; }
      }
      setBusy("");
    }
    setView((v) => ({
      ...v,
      profile: next,
      industry: next.industry || "Not available",
      location: next.location || "Not available",
      employees: next.employees ? `${next.employees} employees` : "Not available",
      snapshot: v.snapshot.map(([k, val]) => [k, k === "Account Owner" ? next.owner || "Not available" : k === "Annual Revenue" ? next.revenue || "Not available" : val] as [string, string]),
    }));
    setModal("");
    say(true, "Account details saved.");
  }

  async function saveOwner() {
    if (!user?.email || !pid) return;
    const sdr = ownerPick || owner?.owner?.email || "unassigned";
    setBusy("owner");
    const r = await fetch("/api/data-building", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "assign", mode: "one", sdr, stakeholders: true, notify: true, items: [{ projectId: pid, domain: view.domain || domain, name: view.name }] }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) { say(false, String(j.error || "Couldn't change the owner. Try again.")); return; }
    const m = (members || []).find((x) => x.email === sdr);
    setOwner((o) => ({ head: o?.head ?? true, owner: m ? { email: m.email, name: m.name } : null }));
    setModal("");
    say(true, m ? `${m.name} now owns this account.` : "Owner removed.");
  }

  function exportCsv() {
    const v = view;
    const lines: string[][] = [
      ["Account", v.name], ["Domain", v.domain], ["Industry", v.industry], ["Location", v.location], ["Employees", v.employees],
      ["Fit score", v.fitScore == null ? "" : String(v.fitScore)], ["Intent score", v.intentScore == null ? "" : String(v.intentScore)],
      ["Priority", priority ? "Marked priority" : v.priority],
      ...v.snapshot.map(([k, val]) => [k, val]),
      [],
      ["Contact", "Title", "Email"], ...v.contacts.map((c) => [c.name, c.title, c.email]),
      [],
      ["Signal", "When", "Strength", "Link"], ...v.signals.map((s) => [s.text, s.when, s.strength, s.url || ""]),
      [],
      ["Campaign", "Status", "Leads"], ...v.campaigns.map((c) => [c.name, c.status, c.sub]),
      [],
      ["Note", "Author", "When"], ...notes.map((n) => [n.body, n.author, n.when]),
    ];
    const csv = lines.map((r) => r.map((x) => csvCell(String(x ?? ""))).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${v.domain || "account"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function copy(email: string) {
    void navigator.clipboard?.writeText(email).then(() => say(true, `Copied ${email}`), () => say(false, "Couldn't copy. Try again."));
  }

  if (!ready) {
    return <Page><PageLoader variant="cards" /></Page>;
  }
  if (failed) {
    return (
      <Page>
        <Link href={back.href} className="inline-flex items-center gap-2 text-[14px] text-slate-700 hover:text-slate-900 mb-4"><ArrowLeft size={16} /> {back.label}</Link>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-[14px] text-slate-500">We couldn&apos;t load this account. It may have been removed or belong to another workspace.</div>
      </Page>
    );
  }

  const v = view;
  const techList = scanned || v.tech;
  async function scanTech() {
    setScanning(true);
    setTechNote("");
    const r = await fetch("/api/accounts/tech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: user?.email || "", domain: v.domain || domain, force: true }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setScanning(false);
    if (!r?.ok) { setTechNote(j.error || "Couldn't scan this website. Try again."); return; }
    setScanned(j.technologies || []);
    setTechNote(j.technologies?.length ? (j.message || "") : j.message || "No technologies detected on this website.");
  }
  const band = fitBand(v.fitScore);
  const pushable = v.pushTargets.filter((t) => t.smartleadId);
  const drafts = v.pushTargets.filter((t) => !t.smartleadId);
  const priorityValue = priority ? "Priority" : v.priority;
  const KPIS = [
    { icon: Flame, cls: "bg-orange-50 text-orange-500", label: "Intent score", value: v.intentScore == null || v.intentScore === 0 ? "Not scored" : String(v.intentScore), sub: v.intentDelta ? <span className="text-emerald-600 font-semibold">↑ {v.intentDelta}% from last week</span> : "From live signals" },
    { icon: BarChart3, cls: "bg-blue-50 text-blue-600", label: "Engagement", value: v.engagement, sub: v.engagementSub },
    { icon: CalendarCheck, cls: "bg-orange-50 text-orange-500", label: "Last activity", value: v.lastActivity, sub: v.lastActivityWhat },
    { icon: Star, cls: "bg-amber-50 text-amber-500", label: "Account priority", value: priorityValue, sub: priority ? "Marked by your team" : v.priority === "High" ? "Reach out this week" : "Keep nurturing" },
  ];

  return (
    <Page>
      <Link href={back.href} className="inline-flex items-center gap-2 text-[14px] text-slate-700 hover:text-slate-900 mb-4"><ArrowLeft size={16} /> {back.label}</Link>

      <div className="flex items-start justify-between gap-x-6 gap-y-4 flex-wrap mb-5">
        <div className="flex items-start gap-5 min-w-0 flex-1">
          <span className="shrink-0"><Logo domain={v.domain || domain} name={v.name} size={72} rounded="rounded-2xl" /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">{v.name}</h1>
              {priority && <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-600 text-[13px] font-semibold"><Star size={14} className="fill-amber-400" /> Priority</span>}
              {v.priority === "High" && <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-600 text-[13px] font-semibold"><Flame size={14} /> High intent</span>}
              {!ae && user?.email && (pid || projectId) && <IcpBadge actor={user.email} projectId={pid || projectId} domain={domain} />}
            </div>
            <div className="flex items-center gap-x-4 gap-y-1 flex-wrap mt-2 text-[14px] text-slate-600">
              <a href={`https://${v.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-slate-900 hover:underline"><Link2 size={15} />{v.domain}</a>
              <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{v.location}</span>
              <span className="inline-flex items-center gap-1.5"><Building size={15} />{v.industry}</span>
              <span className="inline-flex items-center gap-1.5"><Users size={15} />{v.employees}</span>
            </div>
            <p className="text-[13.5px] text-slate-500 mt-2 max-w-3xl">{v.description}</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[14px] font-semibold text-slate-700"><Download size={15} /> Export</button>
          {!ae && canCampaign && <div className="relative" ref={campRef}>
            <button type="button" onClick={() => setCampOpen((o) => !o)} disabled={busy === "campaign"}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[14px] font-semibold text-slate-700 disabled:opacity-60">
              {busy === "campaign" ? <Loader2 size={15} className="animate-spin" /> : <Megaphone size={15} />} Add to campaign <ChevronDown size={15} />
            </button>
            {campOpen && (
              <div className="absolute right-0 mt-1.5 w-80 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30 max-h-80 overflow-y-auto">
                {pushable.length === 0 && drafts.length === 0 && <p className="px-3.5 py-2 text-[13px] text-slate-500">No campaigns for this client yet.</p>}
                {pushable.length > 0 && <p className="px-3.5 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Add this account&apos;s contacts to</p>}
                {pushable.map((t) => (
                  <button key={t.localId} type="button" onClick={() => void addToCampaign(t)} className="flex w-full items-center justify-between gap-3 text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
                    <span className="truncate">{t.name}</span><Badge tone={campTone(t.status)}>{cap(t.status || "active")}</Badge>
                  </button>
                ))}
                {drafts.length > 0 && <p className="px-3.5 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Not launched yet</p>}
                {drafts.map((t) => (
                  <Link key={t.localId} href={`/campaigns/${encodeURIComponent(t.localId)}`} className="flex items-center justify-between gap-3 px-3.5 py-2 text-[13px] text-slate-500 hover:bg-slate-50">
                    <span className="truncate">{t.name}</span><span className="text-[12px] text-[#C94C1E] shrink-0">Open</span>
                  </Link>
                ))}
                <div className="border-t border-slate-100 mt-1.5 pt-1.5">
                  <Link href="/campaigns" className="block px-3.5 py-2 text-[13px] font-semibold text-[#C94C1E] hover:bg-slate-50">Go to campaigns</Link>
                </div>
              </div>
            )}
          </div>}
          {!ae && user?.email && pid && <WatchlistButton actor={user.email} size="md" rows={[{ projectId: pid, domain, name: v.name }]} onDone={(text) => say(true, text)} />}
          <button type="button" onClick={() => void togglePriority()} disabled={busy === "priority"}
            className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-[14px] font-semibold disabled:opacity-60",
              priority ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700")}>
            <Star size={16} className={priority ? "fill-amber-400 text-amber-500" : ""} /> {priority ? "Priority account" : "Mark as priority"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-[1.25fr_1fr_1fr_1fr_1fr] gap-4 mb-5">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-4 min-w-0 @min-[620px]:col-span-2 @min-[1060px]:col-span-1">
          <FitRing score={v.fitScore} size={64} />
          <div className="min-w-0">
            <p className="text-[13px] text-slate-600">Fit score</p>
            <p className={cx("text-[18px] font-bold leading-tight", band.color)}>{band.label}</p>
            {v.scoreFor && <p className="text-[12px] text-slate-500 truncate" title={v.scoreFor}>{v.scoreFor}</p>}
            <button type="button" onClick={() => setModal("fit")} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline inline-flex items-center gap-1 mt-0.5">View breakdown <ArrowRight size={12} /></button>
          </div>
        </div>
        {KPIS.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3 min-w-0">
              <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0", k.cls)}><Icon size={20} /></span>
              <div className="min-w-0">
                <p className="text-[13px] text-slate-600 truncate">{k.label}</p>
                <p className="text-[18px] font-bold text-slate-900 leading-tight whitespace-nowrap">{k.value}</p>
                <p className="text-[12.5px] text-slate-500 truncate">{k.sub}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="columns-1 @min-[1100px]:columns-2 gap-4">
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title={`Key contacts (${v.contactsTotal})`} icon={<Users size={18} className="text-[#C94C1E]" />} action={v.contacts.length ? (
            <span className="flex items-center gap-2">
              <EnrichButton leads={v.contacts.map((c, i) => ({ id: `${i}:${c.email || c.name}`, name: c.name, title: c.title, company: v.name, domain: v.domain || domain, employeeCount: v.profile.employees, projectId, email: c.email }))} />
              {v.contacts.length > 5 && <ViewAll onClick={() => setModal("contacts")} />}
            </span>
          ) : undefined}>
            <ul className="space-y-4">
              {v.contacts.length === 0 && <li className="text-[13px] text-slate-500">No contacts mapped yet.</li>}
              {v.contacts.slice(0, 5).map((c) => <ContactRow key={c.email || c.name} c={c} company={v.name} onCopy={copy} domain={v.domain || domain} projectId={projectId} employees={v.profile.employees} />)}
            </ul>
            {v.contacts.length > 5 && <button type="button" onClick={() => setModal("contacts")} className="mt-4 w-full h-10 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50">View all contacts</button>}
          </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title="Account snapshot" action={<button type="button" onClick={() => { setForm(v.profile); setModal("edit"); }} className="px-3 h-8 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Edit</button>}>
            <dl className="space-y-3 text-[13.5px]">
              {v.snapshot.map(([k, val]) => (
                <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3 items-center">
                  <dt className="text-slate-600">{k}</dt>
                  <dd className="text-slate-900 font-medium truncate">{k === "Account Status" ? <Badge tone={val === "In Outreach" ? "blue" : "slate"}>{val}</Badge>
                    : k === "Account Owner" && dbOwners ? (
                      <span className="inline-flex items-center gap-2 min-w-0 max-w-full">
                        {owner?.owner ? <><Avatar name={owner.owner.name} size={22} /><span className="truncate">{owner.owner.name}</span></> : <span className="text-slate-500 font-normal">Not assigned</span>}
                        {owner?.head && <button type="button" onClick={() => { setOwnerPick(owner.owner?.email || ""); setModal("owner"); }} className="shrink-0 text-[12.5px] font-semibold text-[#C94C1E] hover:underline">Change</button>}
                      </span>
                    ) : val}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title="Signals and news" icon={<Target size={18} className="text-[#C94C1E]" />} action={ae
            ? <button type="button" onClick={() => router.push(`/ae/signals?domain=${encodeURIComponent(v.domain || domain)}&company=${encodeURIComponent(v.name)}`)} className="h-8 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">View all</button>
            : v.signals.length > 0 ? <ViewAll label="View all signals" onClick={() => setModal("signals")} /> : v.news.length > 3 ? <ViewAll onClick={() => setModal("news")} /> : undefined}>
            <ul className="space-y-3.5">
              {v.signals.length === 0 && v.news.length === 0 && <li className="text-[13px] text-slate-500">No live signals or recent news yet.</li>}
              {v.signals.slice(0, 4).map((s, i) => (
                <li key={i} className="flex items-center gap-3 text-[13.5px] min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                  <span className="flex-1 min-w-0 text-slate-800 truncate" title={s.text}>{s.text}</span>
                  <span className="text-[12.5px] text-slate-500 shrink-0 whitespace-nowrap">{s.when}</span>
                  <Badge tone={strengthTone(s.strength)}>{s.strength}</Badge>
                </li>
              ))}
            </ul>
            {v.news.length > 0 && (
              <div className={cx(v.signals.length > 0 && "mt-4 pt-3 border-t border-slate-100")}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><Newspaper size={13} className="text-violet-500" />Recent company news</p>
                  {!ae && v.news.length > 3 && v.signals.length > 0 && <ViewAll onClick={() => setModal("news")} />}
                </div>
                <ul className="divide-y divide-slate-100">
              {v.news.slice(0, 3).map((n, i) => (
                <li key={i} className="flex items-center gap-4 py-3 text-[13.5px] min-w-0">
                  <span className="text-slate-500 w-[92px] shrink-0 whitespace-nowrap">{n.date}</span>
                  {n.url
                    ? <a href={n.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 text-slate-700 truncate hover:text-slate-900 hover:underline" title={n.title}>{n.title}</a>
                    : <span className="flex-1 min-w-0 text-slate-700 truncate" title={n.title}>{n.title}</span>}
                  {n.url && <a href={n.url} target="_blank" rel="noreferrer" className="shrink-0"><ExternalLink size={15} className="text-slate-400 hover:text-slate-700" /></a>}
                </li>
              ))}
            </ul>
              </div>
            )}
            {v.signals.length > 0 && <button type="button" onClick={() => setModal("signals")} className="mt-4 w-full h-10 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50">View intent details</button>}
            {(v.domain || domain) && <RevealSignalsPanel domain={v.domain || domain} name={v.name} />}
          </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title="Recent activity" icon={<Clock size={18} className="text-[#C94C1E]" />} action={v.activity.length > 3 ? <ViewAll onClick={() => setModal("activity")} /> : undefined}>
            <ul className="space-y-4">
              {v.activity.length === 0 && <li className="text-[13px] text-slate-500">No activity yet.</li>}
              {v.activity.slice(0, 3).map((a, i) => {
                const Icon = ACT_ICON[a.icon] || Globe;
                return (
                  <li key={i} className="flex items-start gap-4 text-[13.5px] text-slate-800">
                    <Icon size={19} className="text-slate-700 shrink-0 mt-0.5" />
                    <div className="min-w-0"><p className="line-clamp-2">{a.text}</p>{a.sub && <p className="text-[12.5px] text-slate-500">{a.sub}</p>}</div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
            <Card title={`Technologies${techList.length ? ` (${techList.length})` : ""}`} icon={<Cpu size={18} className="text-[#C94C1E]" />}
              action={<button type="button" onClick={() => void scanTech()} disabled={scanning || !(v.domain || domain)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{scanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{scanning ? "Scanning…" : techList.length ? "Rescan" : "Scan now"}</button>}>
              {scanning && techList.length === 0 ? <p className="text-[13px] text-slate-500">Scanning {v.domain || domain}. This takes about 10 seconds.</p>
                : techList.length === 0 ? <p className="text-[13px] text-slate-500">{techNote || "No technologies detected yet. Select Scan now to check this website."}</p> : (
                <>
                  <ul className="flex flex-wrap gap-2">
                    {techList.map((t) => (
                      <li key={t.name} title={t.category || t.name} className="inline-flex items-center gap-2 h-8 pl-1.5 pr-2.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700">
                        <TechLogo src={t.icon} name={t.name} />{t.name}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[11.5px] text-slate-400">{techNote || (scanned ? "Harvin tech scan" : v.techSource)}</p>
                </>
              )}
            </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title={`Notes (${Math.max(v.notesTotal, notes.length)})`} icon={<NotebookPen size={18} className="text-[#C94C1E]" />} action={notes.length > 3 ? <ViewAll onClick={() => setModal("notes")} /> : undefined}>
            <div className="flex items-center gap-3">
              <Avatar name={user?.name || "You"} size={34} />
              <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addNote(); }} placeholder="Add a note…"
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#C94C1E]" />
              <button type="button" onClick={() => void addNote()} disabled={!draft.trim()} className="h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-50">Add note</button>
            </div>
            <ul className="mt-3 grid grid-cols-1 @min-[900px]:grid-cols-2 gap-3">
              {notes.length === 0 && <li className="text-[13px] text-slate-500">No notes yet.</li>}
              {notes.slice(0, 3).map((n, i) => (
                <li key={i} className="flex items-start gap-3 rounded-xl bg-slate-50/70 p-3 min-w-0">
                  <Avatar name={n.author} size={30} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] truncate"><span className="font-semibold text-slate-900">{n.author}</span> <span className="text-slate-500">• {n.when}</span></p>
                    <p className="text-[13px] text-slate-700 mt-0.5 line-clamp-3">{n.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="break-inside-avoid mb-4 min-w-0">
          <Card title={`Active Campaigns (${v.campaigns.length})`} icon={<Megaphone size={18} className="text-[#C94C1E]" />} action={v.campaigns.length > 3 ? <ViewAll onClick={() => setModal("campaigns")} /> : undefined}>
            <ul className="space-y-4">
              {v.campaigns.length === 0 && <li className="text-[13px] text-slate-500">{ae || !canCampaign ? "None of this account's contacts are in a campaign yet." : <>None of this account&apos;s contacts are in a campaign yet. Use <span className="font-semibold">Add to campaign</span> above.</>}</li>}
              {v.campaigns.slice(0, 3).map((c) => {
                const body = (
                  <>
                    <span className="w-9 h-9 rounded-lg bg-violet-50 text-violet-500 grid place-items-center shrink-0"><Megaphone size={16} /></span>
                    <div className="flex-1 min-w-0"><p className="text-[14px] font-semibold text-slate-900 truncate">{c.name}</p><p className="text-[12.5px] text-slate-500">{c.sub}</p></div>
                    <Badge tone={campTone(c.status)}>{c.status}</Badge>
                  </>
                );
                return (
                  <li key={c.id}>
                    {c.href && !ae ? <Link href={c.href} className="flex items-center gap-3 rounded-lg -mx-1 px-1 hover:bg-slate-50">{body}</Link> : <div className="flex items-center gap-3">{body}</div>}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>


      {modal === "fit" && (
        <Modal title="Fit breakdown" onClose={() => setModal("")}>
          <div className="flex items-center gap-5 mb-4">
            <FitRing score={v.fitScore} size={88} />
            <div>
              <p className={cx("text-[18px] font-bold", band.color)}>{band.label}</p>
              <p className="text-[13.5px] text-slate-600">{band.text}</p>
              <p className="text-[12.5px] text-slate-500 mt-1">Intent score: {v.intentScore == null ? "not scored" : v.intentScore}</p>
              {v.scoreFor && <p className="text-[12.5px] text-slate-500">{v.scoreFor}</p>}
            </div>
          </div>
          {(v.byList?.length || 0) > 1 && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-[12.5px] font-semibold text-slate-700 mb-1.5">Score in each list</p>
              <p className="text-[12px] text-slate-500 mb-2">Each list scores against its own Target Profile, so the same company can score differently.</p>
              <ul className="space-y-1">
                {v.byList!.map((r) => (
                  <li key={r.listId} className="flex items-center justify-between gap-3 text-[13px]"><span className="truncate text-slate-700">{r.list}</span><span className="font-semibold tabular-nums text-slate-900">{r.score}</span></li>
                ))}
              </ul>
            </div>
          )}
          <ul className="divide-y divide-slate-100">
            {v.reasons.length === 0 && <li className="py-3 text-[13px] text-slate-500">No scoring factors recorded yet. Add fit or intent score columns to this client&apos;s account data to see them here.</li>}
            {v.reasons.map((r, i) => (
              <li key={i} className="flex items-start gap-3 py-3">
                <Check size={16} className="text-emerald-500 mt-0.5 shrink-0" />
                <div><p className="text-[13.5px] font-semibold text-slate-900">{r.label}</p><p className="text-[13px] text-slate-600">{r.detail}</p></div>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {modal === "signals" && (
        <Modal title={`Intent signals (${v.signals.length})`} onClose={() => setModal("")} wide>
          <ul className="divide-y divide-slate-100">
            {v.signals.map((s, i) => (
              <li key={i} className="flex items-start gap-3 py-3">
                <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5" style={{ background: s.color }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-900">{s.text}</p>
                  {s.snippet && <p className="text-[13px] text-slate-600 mt-0.5 line-clamp-2">{s.snippet}</p>}
                  <p className="text-[12px] text-slate-500 mt-1">{[s.source, s.when].filter(Boolean).join(" · ")}</p>
                </div>
                <Badge tone={strengthTone(s.strength)}>{s.strength}</Badge>
                {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="shrink-0 p-1"><ExternalLink size={15} className="text-slate-400 hover:text-slate-700" /></a>}
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {modal === "contacts" && (
        <Modal title={`Contacts (${v.contacts.length})`} onClose={() => setModal("")}>
          <ul className="space-y-4">{v.contacts.map((c) => <ContactRow key={c.email || c.name} c={c} company={v.name} onCopy={copy} domain={v.domain || domain} projectId={projectId} employees={v.profile.employees} />)}</ul>
        </Modal>
      )}

      {modal === "activity" && (
        <Modal title="Activity" onClose={() => setModal("")}>
          <ul className="space-y-4">
            {v.activity.map((a, i) => {
              const Icon = ACT_ICON[a.icon] || Globe;
              return (
                <li key={i} className="flex items-start gap-4 text-[13.5px] text-slate-800">
                  <Icon size={19} className="text-slate-700 shrink-0 mt-0.5" />
                  <div><p>{a.text}</p>{a.sub && <p className="text-[12.5px] text-slate-500">{a.sub}</p>}</div>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}

      {modal === "news" && (
        <Modal title="Company news" onClose={() => setModal("")} wide>
          <ul className="divide-y divide-slate-100">
            {v.news.map((n, i) => (
              <li key={i} className="flex items-center gap-4 py-3 text-[13.5px]">
                <span className="text-slate-500 w-[92px] shrink-0">{n.date}</span>
                <span className="flex-1 min-w-0 text-slate-700">{n.title}{n.source && <span className="text-slate-400"> · {n.source}</span>}</span>
                {n.url && <a href={n.url} target="_blank" rel="noreferrer" className="shrink-0"><ExternalLink size={15} className="text-slate-400 hover:text-slate-700" /></a>}
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {modal === "campaigns" && (
        <Modal title="Campaigns with this account" onClose={() => setModal("")}>
          <ul className="space-y-3">
            {v.campaigns.map((c) => (
              <li key={c.id} className="flex items-center gap-3">
                <div className="flex-1 min-w-0"><p className="text-[14px] font-semibold text-slate-900 truncate">{c.href && !ae ? <Link href={c.href} className="hover:underline">{c.name}</Link> : c.name}</p><p className="text-[12.5px] text-slate-500">{c.sub}</p></div>
                <Badge tone={campTone(c.status)}>{c.status}</Badge>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {modal === "notes" && (
        <Modal title={`Notes (${notes.length})`} onClose={() => setModal("")}>
          <ul className="space-y-4">
            {notes.map((n, i) => (
              <li key={i} className="flex items-start gap-3">
                <Avatar name={n.author} size={32} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px]"><span className="font-semibold text-slate-900">{n.author}</span> <span className="text-slate-500">• {n.when}</span></p>
                  <p className="text-[13.5px] text-slate-700 mt-0.5 whitespace-pre-wrap">{n.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {modal === "owner" && (
        <Modal title="Change account owner" onClose={() => setModal("")}>
          <p className="text-[13.5px] text-slate-600 mb-3">The owner sees this account and its contacts on their Home page and in Discover.</p>
          {members === null ? (
            <div className="space-y-2" aria-busy>{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-11 rounded-lg skln" />)}</div>
          ) : members.length === 0 ? (
            <p className="text-[13.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">No members on your team yet. Invite them from Team settings first.</p>
          ) : (
            <div role="radiogroup" aria-label="Owner" className="max-h-[320px] overflow-y-auto -mx-1 px-1 space-y-1">
              {[...members, { email: "unassigned", name: "Unassigned" }].map((m) => {
                const on = (ownerPick || owner?.owner?.email || "unassigned") === m.email;
                return (
                  <button key={m.email} type="button" role="radio" aria-checked={on} onClick={() => setOwnerPick(m.email)}
                    className={cx("w-full flex items-center gap-3 px-3 h-11 rounded-lg border text-left text-[13.5px]", on ? "border-[#C94C1E]/60 bg-[#C94C1E]/[0.06] font-semibold text-slate-900" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
                    {m.email === "unassigned" ? <span className="w-7 h-7 rounded-full border border-dashed border-slate-300 shrink-0" /> : <Avatar name={m.name} size={28} />}
                    <span className="flex-1 min-w-0 truncate">{m.email === "unassigned" ? "Unassigned" : m.name}</span>
                    {on && <Check size={15} className="text-[#C94C1E] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" onClick={() => setModal("")} className="h-10 px-4 rounded-lg border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => void saveOwner()} disabled={busy === "owner" || !members?.length} className="h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-60 inline-flex items-center gap-2">
              {busy === "owner" && <Loader2 size={15} className="animate-spin" />} Save changes
            </button>
          </div>
        </Modal>
      )}

      {modal === "edit" && (
        <Modal title="Edit account details" onClose={() => setModal("")}>
          <div className="grid grid-cols-1 @min-[420px]:grid-cols-2 gap-3">
            {([["owner", "Account owner"], ["industry", "Industry"], ["employees", "Employees"], ["location", "Location"], ["revenue", "Annual revenue"]] as const).filter(([k]) => !(dbOwners && k === "owner")).map(([k, label]) => (
              <label key={k} className="block">
                <span className="text-[12.5px] font-semibold text-slate-600">{label}</span>
                <input value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
                  className="mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#C94C1E]" />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" onClick={() => setModal("")} className="h-10 px-4 rounded-lg border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => void saveEdit()} disabled={busy === "edit"} className="h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-60 inline-flex items-center gap-2">
              {busy === "edit" && <Loader2 size={15} className="animate-spin" />} Save changes
            </button>
          </div>
        </Modal>
      )}

      {toast && (
        <div className={cx("fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lg text-[13.5px] font-medium", toast.ok ? "bg-slate-900 text-white" : "bg-rose-600 text-white")}>{toast.text}</div>
      )}
    </Page>
  );
}
