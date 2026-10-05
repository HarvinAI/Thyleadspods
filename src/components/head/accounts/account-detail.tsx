"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, ArrowRight, BarChart3, Building, CalendarDays, CalendarCheck, ChevronDown, Download, ExternalLink, FileText, Flame,
  Globe, Link2, Mail, MapPin, MoreVertical, Newspaper, Briefcase, Star, Target, Users, Clock, Megaphone, NotebookPen,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, Badge, Card, Page, cx, type Tone } from "@/components/head/kit";
import { DEMO_ACCOUNTS, DEMO_DETAIL } from "@/lib/head-demo-accounts";

type NewsItem = { title: string; url: string; source: string; publishedAt: string; category: string };
type Detail = {
  domain: string; company: string; tags: string[]; leadCount: number;
  profile: { industry: string; employees: string; location: string; owner: string; enrichSource: string };
  scores: { final: number | null; fit: number | null; intent: number | null; band: string };
  scoreReasons: Array<{ label: string; detail: string }>;
  leads: Array<{ id: string; name: string; title: string; email?: string }>;
  news: { items: NewsItem[] };
  campaigns: Array<{ id: string | number; name: string; status: string; leadCount: number }>;
  notesCount: number;
  meetings: Array<{ meetingDate: string; contactName: string; meetingStatus: string; salesRep: string; accountManager: string }>;
};
type Note = { id: string; body: string; author: string; createdAt: string | null };

type View = {
  name: string; domain: string; location: string; industry: string; employees: string; description: string; fitScore: number;
  intentScore: number; intentDelta: number; engagement: string; lastActivity: string; lastActivityWhat: string; priority: string;
  signals: Array<{ text: string; when: string; strength: string; color: string }>;
  contactsTotal: number; contacts: Array<{ name: string; title: string; email: string; primary: boolean }>;
  snapshot: Array<[string, string]>;
  activity: Array<{ icon: string; text: string; sub?: string }>;
  news: Array<{ date: string; title: string; url: string }>;
  campaigns: Array<{ name: string; sub: string; status: string }>;
  notes: Array<{ author: string; when: string; body: string }>;
  notesTotal: number;
};

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : String(iso);
}

function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (!Number.isFinite(days)) return "";
  if (days <= 0) return "today";
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? "" : "s"} ago`;
  return `${Math.floor(days / 30)} month${days < 60 ? "" : "s"} ago`;
}

function toView(d: Detail): View {
  const fit = Math.round(d.scores.fit ?? d.scores.final ?? 0);
  const intent = Math.round(d.scores.intent ?? d.scores.final ?? 0);
  const latest = d.news.items[0];
  const CAT: Record<string, string> = { funding: "#22C55E", hiring: "#22C55E", scaling: "#F97316", acquisition: "#F97316", layoff: "#EF4444" };
  return {
    name: d.company,
    domain: d.domain,
    location: d.profile.location || "—",
    industry: d.profile.industry || "—",
    employees: d.profile.employees ? `${d.profile.employees} employees` : "—",
    description: d.scoreReasons.map((r) => r.detail).filter(Boolean).slice(0, 2).join(" · ") || `${d.company} · ${d.leadCount} contacts mapped.`,
    fitScore: fit,
    intentScore: intent,
    intentDelta: 0,
    engagement: d.leadCount > 5 ? "High" : d.leadCount > 0 ? "Medium" : "Low",
    lastActivity: latest ? ago(latest.publishedAt) || "—" : "—",
    lastActivityWhat: latest ? latest.source || "News" : "No recent activity",
    priority: intent >= 70 ? "High" : intent >= 40 ? "Medium" : "Low",
    signals: d.news.items.slice(0, 5).map((n) => ({
      text: n.title, when: ago(n.publishedAt), strength: n.category === "funding" || n.category === "hiring" ? "High" : "Medium", color: CAT[n.category] || "#94A3B8",
    })),
    contactsTotal: d.leadCount || d.leads.length,
    contacts: d.leads.slice(0, 3).map((l, i) => ({ name: l.name, title: l.title, email: l.email || "", primary: i === 0 })),
    snapshot: [
      ["Account Owner", d.profile.owner || "—"],
      ["Account Status", d.campaigns.length ? "In Outreach" : "Not Started"],
      ["Account Executive", d.meetings[0]?.accountManager || "—"],
      ["Annual Revenue", "—"],
      ["Enrichment Source", d.profile.enrichSource || "—"],
      ["Last Enriched", "—"],
    ],
    activity: [
      ...d.meetings.slice(0, 2).map((m) => ({ icon: "event", text: `Meeting with ${m.contactName || "contact"} (${m.meetingStatus || "booked"})`, sub: m.meetingDate })),
      ...d.news.items.slice(0, 3).map((n) => ({ icon: "news", text: `Mentioned in news: ${n.title}`, sub: ago(n.publishedAt) })),
    ],
    news: d.news.items.slice(0, 4).map((n) => ({ date: fmtDate(n.publishedAt), title: n.title, url: n.url })),
    campaigns: d.campaigns.slice(0, 3).map((c) => ({ name: c.name, sub: `${c.leadCount} leads`, status: c.status ? c.status[0].toUpperCase() + c.status.slice(1) : "Active" })),
    notes: [],
    notesTotal: d.notesCount,
  };
}

const ACT_ICON: Record<string, typeof Globe> = { web: Globe, mail: Mail, job: Briefcase, news: FileText, event: CalendarDays };

function strengthTone(s: string): Tone { return s === "High" ? "green" : s === "Medium" ? "amber" : "slate"; }
function campTone(s: string): Tone { return /active/i.test(s) ? "green" : /plan/i.test(s) ? "blue" : "slate"; }

export default function HeadAccountDetail({ domain }: { domain: string }) {
  const { user } = useAuth();
  const params = useSearchParams();
  const projectId = params.get("p") || "";
  const [view, setView] = useState<View>(() => {
    const known = DEMO_ACCOUNTS.find((a) => a.domain === domain);
    return known
      ? { ...DEMO_DETAIL, name: known.name, domain: known.domain, industry: known.industry, location: known.headquarters, employees: `${known.employees} employees`, description: `${known.name} is a ${known.industry.toLowerCase()} company headquartered in ${known.headquarters}.` }
      : { ...DEMO_DETAIL };
  });
  const [live, setLive] = useState(false);
  const [notes, setNotes] = useState<Array<{ author: string; when: string; body: string }>>(DEMO_DETAIL.notes);
  const [draft, setDraft] = useState("");
  const [priority, setPriority] = useState(false);
  const [campOpen, setCampOpen] = useState(false);

  useEffect(() => {
    if (!user?.email || !projectId || !domain) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/accounts/detail?actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(projectId)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as Detail;
        if (cancelled) return;
        setView(toView(d));
        setLive(true);
        const nr = await fetch(`/api/accounts/notes?actor=${encodeURIComponent(user.email)}&projectId=${encodeURIComponent(projectId)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" });
        const nj = await nr.json().catch(() => ({}));
        if (!cancelled && Array.isArray(nj.notes)) {
          setNotes((nj.notes as Note[]).map((n) => ({ author: n.author, when: n.createdAt ? new Date(n.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "", body: n.body })));
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [user?.email, projectId, domain]);

  async function addNote() {
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    const author = user?.name || user?.email || "You";
    setNotes((p) => [{ author, when: new Date().toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }), body }, ...p]);
    if (live && user?.email) {
      await fetch("/api/accounts/notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, projectId, domain, body }),
      }).catch(() => undefined);
    }
  }

  const v = view;
  const ring = Math.max(0, Math.min(100, v.fitScore));
  const C = 2 * Math.PI * 40;

  return (
    <Page>
      <Link href="/accounts" className="inline-flex items-center gap-2 text-[14px] text-slate-700 hover:text-slate-900 mb-4"><ArrowLeft size={16} /> Back to Accounts</Link>

      <div className="flex items-start justify-between gap-6 flex-wrap mb-5">
        <div className="flex items-start gap-5 min-w-0">
          <span className="w-20 h-20 rounded-2xl bg-slate-900 text-white grid place-items-center text-[26px] font-bold shrink-0">
            {v.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[30px] font-bold text-slate-900 tracking-tight">{v.name}</h1>
              {v.priority === "High" && <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-600 text-[14px] font-semibold"><Flame size={15} /> High Intent</span>}
            </div>
            <div className="flex items-center gap-4 flex-wrap mt-2 text-[14px] text-slate-600">
              <span className="inline-flex items-center gap-1.5"><Link2 size={15} />{v.domain}</span>
              <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{v.location}</span>
              <span className="inline-flex items-center gap-1.5"><Building size={15} />{v.industry}</span>
              <span className="w-px h-4 bg-slate-300" />
              <span className="inline-flex items-center gap-1.5"><Users size={15} />{v.employees}</span>
            </div>
            <p className="text-[13.5px] text-slate-600 mt-2 max-w-3xl">{v.description}</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-4">
          <div className="flex items-center gap-3">
            <button type="button" className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700"><Download size={15} /> Export</button>
            <div className="relative">
              <button type="button" onClick={() => setCampOpen((o) => !o)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700">Add to Campaign <ChevronDown size={15} /></button>
              {campOpen && (
                <div className="absolute right-0 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30">
                  {v.campaigns.map((c) => <button key={c.name} type="button" onClick={() => setCampOpen(false)} className="block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50">{c.name}</button>)}
                  <Link href="/campaigns" className="block px-3.5 py-2 text-[13px] text-[#C94C1E] hover:bg-slate-50">New campaign…</Link>
                </div>
              )}
            </div>
            <button type="button" onClick={() => setPriority((p) => !p)} className="inline-flex items-center gap-2 h-10 px-3 text-[14px] font-semibold text-slate-700">
              <Star size={17} className={priority ? "fill-amber-400 text-amber-500" : ""} /> {priority ? "Priority Account" : "Mark as Priority Account"}
            </button>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-[15px] text-slate-700">Fit Score</span>
            <div className="relative w-24 h-24">
              <svg viewBox="0 0 100 100" className="w-24 h-24 -rotate-90">
                <circle cx="50" cy="50" r="40" fill="none" stroke="#E2E8F0" strokeWidth="8" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#22C55E" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(ring / 100) * C} ${C}`} />
              </svg>
              <span className="absolute inset-0 grid place-items-center text-[26px] font-bold text-slate-900">{v.fitScore}</span>
            </div>
            <div className="max-w-[220px]">
              <p className="text-[16px] font-semibold text-[#C94C1E]">{v.fitScore >= 70 ? "High fit" : v.fitScore >= 40 ? "Medium fit" : "Low fit"}</p>
              <p className="text-[12.5px] text-slate-500">Strong ICP match across industry, size and signals.</p>
              <button type="button" className="text-[13px] font-semibold text-[#C94C1E] mt-1 inline-flex items-center gap-1">View Fit Breakdown <ArrowRight size={13} /></button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-5 gap-4 mb-5">
        {[
          { icon: Flame, cls: "bg-orange-50 text-orange-500", label: "Intent Score", value: String(v.intentScore), sub: v.intentDelta ? <span className="text-emerald-600 font-semibold">↑ {v.intentDelta}% from last week</span> : "from live signals" },
          { icon: BarChart3, cls: "bg-blue-50 text-blue-600", label: "Engagement", value: v.engagement, sub: "Multiple buying signals" },
          { icon: CalendarCheck, cls: "bg-orange-50 text-orange-500", label: "Last Activity", value: v.lastActivity, sub: v.lastActivityWhat },
          null,
          { icon: Star, cls: "bg-amber-50 text-amber-500", label: "Account Priority", value: v.priority, sub: "Recommended for outreach" },
        ].map((k, i) => {
          if (!k) return <div key={i} className="hidden xl:block" />;
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-4">
              <span className={cx("w-14 h-14 rounded-xl grid place-items-center shrink-0", k.cls)}><Icon size={24} /></span>
              <div className="min-w-0">
                <p className="text-[13px] text-slate-600">{k.label}</p>
                <p className="text-[22px] font-bold text-slate-900 leading-tight">{k.value}</p>
                <p className="text-[12.5px] text-slate-500 truncate">{k.sub}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-4">
        <Card title="Key Signals" icon={<Target size={18} className="text-[#C94C1E]" />} action={<button type="button" className="text-[13px] font-semibold text-[#C94C1E] inline-flex items-center gap-1">View all signals <ArrowRight size={13} /></button>}>
          <ul className="space-y-3.5">
            {v.signals.length === 0 && <li className="text-[13px] text-slate-500">No live signals yet.</li>}
            {v.signals.map((s, i) => (
              <li key={i} className="flex items-center gap-3 text-[13.5px]">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                <span className="flex-1 text-slate-800 truncate">{s.text}</span>
                <span className="text-[12.5px] text-slate-500 w-24 shrink-0">{s.when}</span>
                <Badge tone={strengthTone(s.strength)}>{s.strength}</Badge>
              </li>
            ))}
          </ul>
          <button type="button" className="mt-4 w-full h-10 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50">View Intent Details</button>
        </Card>

        <Card title={`Key Contacts (${v.contactsTotal})`} icon={<CalendarDays size={18} className="text-[#C94C1E]" />} action={<button type="button" className="text-[13px] font-semibold text-[#C94C1E] inline-flex items-center gap-1">View all <ArrowRight size={13} /></button>}>
          <ul className="space-y-4">
            {v.contacts.length === 0 && <li className="text-[13px] text-slate-500">No contacts mapped yet.</li>}
            {v.contacts.map((c) => (
              <li key={c.email || c.name} className="flex items-start gap-3">
                <Avatar name={c.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900">{c.name}</p>
                  <p className="text-[12.5px] text-slate-600">{c.title}</p>
                  <p className="text-[12.5px] text-slate-500 truncate">{c.email}</p>
                </div>
                {c.primary && <Badge tone="blue">Primary</Badge>}
                <span className="w-[18px] h-[18px] rounded-[4px] bg-[#0A66C2] text-white text-[10px] font-bold grid place-items-center shrink-0">in</span>
                <a href={c.email ? `mailto:${c.email}` : undefined}><Mail size={18} className="text-slate-700 shrink-0" /></a>
                <MoreVertical size={16} className="text-slate-400 shrink-0" />
              </li>
            ))}
          </ul>
          <button type="button" className="mt-4 w-full h-10 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50">View All Contacts</button>
        </Card>

        <Card title="Account Snapshot" action={<button type="button" className="px-3 h-8 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700">Edit</button>}>
          <dl className="space-y-3 text-[13.5px]">
            {v.snapshot.map(([k, val]) => (
              <div key={k} className="grid grid-cols-2 gap-3">
                <dt className="text-slate-600">{k}</dt>
                <dd className="text-slate-900 font-medium">{k === "Account Status" ? <Badge tone="blue">{val}</Badge> : val}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title="Recent Activity" icon={<Clock size={18} className="text-[#C94C1E]" />} action={<button type="button" className="text-[13px] font-semibold text-[#C94C1E] inline-flex items-center gap-1">View all <ArrowRight size={13} /></button>}>
          <ul className="space-y-4">
            {v.activity.length === 0 && <li className="text-[13px] text-slate-500">No activity yet.</li>}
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
        </Card>

        <div className="space-y-4">
          <Card title="Recent Company News" icon={<Newspaper size={18} className="text-violet-500" />} action={<button type="button" className="px-3 h-8 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600">View All</button>}>
            <ul className="divide-y divide-slate-100">
              {v.news.length === 0 && <li className="py-2 text-[13px] text-slate-500">No recent news.</li>}
              {v.news.map((n, i) => (
                <li key={i} className="flex items-center gap-4 py-3 text-[13.5px]">
                  <span className="text-slate-500 w-24 shrink-0">{n.date}</span>
                  <span className="flex-1 text-slate-700 truncate">{n.title}</span>
                  {n.url ? <a href={n.url} target="_blank" rel="noreferrer"><ExternalLink size={15} className="text-slate-400" /></a> : <ExternalLink size={15} className="text-slate-400" />}
                </li>
              ))}
            </ul>
          </Card>
          <Card title={`Notes (${Math.max(v.notesTotal, notes.length)})`} icon={<NotebookPen size={18} className="text-[#C94C1E]" />} action={<button type="button" className="text-[13px] font-semibold text-[#C94C1E] inline-flex items-center gap-1">View all <ArrowRight size={13} /></button>}>
            <div className="flex items-center gap-3">
              <Avatar name={user?.name || "You"} size={34} />
              <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addNote(); }} placeholder="Add a note..."
                className="flex-1 h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#C94C1E]" />
              <button type="button" onClick={() => void addNote()} className="h-10 px-4 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold">Add Note</button>
            </div>
            <ul className="mt-3 space-y-3">
              {notes.slice(0, 3).map((n, i) => (
                <li key={i} className="flex items-start gap-3">
                  <Avatar name={n.author} size={34} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px]"><span className="font-semibold text-slate-900">{n.author}</span> <span className="text-slate-500">• {n.when}</span></p>
                    <p className="text-[13px] text-slate-700 mt-0.5">{n.body}</p>
                  </div>
                  <MoreVertical size={15} className="text-slate-400" />
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <Card title={`Active Campaigns (${v.campaigns.length})`} icon={<Megaphone size={18} className="text-[#C94C1E]" />} action={<Link href="/campaigns" className="text-[13px] font-semibold text-[#C94C1E] inline-flex items-center gap-1">View all <ArrowRight size={13} /></Link>}>
          <ul className="space-y-4">
            {v.campaigns.length === 0 && <li className="text-[13px] text-slate-500">Not in any campaign yet.</li>}
            {v.campaigns.map((c) => (
              <li key={c.name} className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-lg bg-violet-50 text-violet-500 grid place-items-center shrink-0"><Megaphone size={16} /></span>
                <div className="flex-1 min-w-0"><p className="text-[14px] font-semibold text-slate-900 truncate">{c.name}</p><p className="text-[12.5px] text-slate-500">{c.sub}</p></div>
                <Badge tone={campTone(c.status)}>{c.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
