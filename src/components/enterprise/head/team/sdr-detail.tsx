"use client";

import Link from "next/link";
import { enterSdrView } from "@/lib/enterprise/sdr-view";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  AlertCircle, BarChart3, CalendarDays, Check, Database, ExternalLink, Mail, MoreHorizontal, Phone, Plus,
  RefreshCw, Sparkles, Target, Users,
} from "lucide-react";
import {
  Avatar, Badge, BarChart, Breadcrumb, Button, Card, ChartLegend, HBars, Kpi, KpiRow, LineChart, Page, SelectPill, Table, Tabs, Td,
  TONE, ViewLink, cx, type Tone,
} from "@/components/enterprise/head/kit";
import { NoteModal } from "@/components/notes/note-modal";
import { useAuth } from "@/lib/auth-context";
import { REJECTION_REASONS } from "@/lib/enterprise/head-demo";
import { TEAM_WEEKS, profileFor, type SdrProfile } from "@/lib/enterprise/head-demo-team";
import { teamAverages, tenureLabel, useTeam, type TeamSdr } from "@/components/enterprise/head/team/use-team";

function liveProfile(sdr: TeamSdr): SdrProfile {
  return {
    phone: "",
    role: "SDR",
    kpis: {
      goal: sdr.goalPct, goalDelta: 0, activity: 0, activityVsTeam: 0, connect: 0, connectDelta: 0,
      meetings: sdr.meetings, meetingsDelta: 0, accepted: 0, acceptedVsTeam: 0, pipelineL: sdr.pipelineL, pipelineDelta: 0,
    },
    trend: { goal: [], activity: [], meetings: [], accepted: [] },
    vsTeam: [],
    takeaways: [],
    actions: [],
    activity: [],
    meetings: [],
    skills: [],
    notes: [],
    alert: null,
  };
}

function Blank({ text }: { text: string }) {
  return <p className="py-8 px-3 text-center text-[13px] text-slate-400">{text}</p>;
}

const isLive = (p: SdrProfile) => p.trend.goal.length === 0;

function Linkedin({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}

const OUTCOME_TONE: Record<string, Tone> = { Rejected: "red", Held: "green", Accepted: "green", Scheduled: "purple" };
const ACTIVITY_ICON = { email: Mail, call: Phone, linkedin: Linkedin, meeting: CalendarDays } as const;

type Note = { by: string; at: string; text: string };

function readNotes(key: string, seed: Note[]): Note[] {
  if (typeof window === "undefined") return seed;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Note[]) : seed;
  } catch { return seed; }
}

function useNotes(email: string, seed: Note[]): [Note[], (n: Note) => void] {
  const key = `head-notes:${email.toLowerCase()}`;
  const [saved, setSaved] = useState<{ key: string; notes: Note[] } | null>(null);
  const notes = saved && saved.key === key ? saved.notes : readNotes(key, seed);
  const add = (n: Note) => {
    const next = [n, ...notes];
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    setSaved({ key, notes: next });
  };
  return [notes, add];
}

function Header({ sdr, profile, onCoaching }: { sdr: TeamSdr; profile: SdrProfile; onCoaching: () => void }) {
  const [menu, setMenu] = useState(false);
  const { user } = useAuth();
  const router = useRouter();
  const first = sdr.name.split(" ")[0];
  const workspace = !!sdr.email && sdr.real !== false;
  const openWorkspace = () => {
    if (!user?.email || !sdr.email) return;
    enterSdrView({ email: sdr.email, name: sdr.name, owner: user.email, from: window.location.pathname });
    router.push("/");
  };
  return (
    <div className="mb-5">
      <Breadcrumb items={[{ label: "Team", href: "/team" }, { label: sdr.name }]} />
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div className="flex items-start gap-5 min-w-0">
          <span className="w-[84px] h-[84px] rounded-full bg-[#FCE3D4] text-[#C94C1E] grid place-items-center text-[28px] font-bold shrink-0">
            {sdr.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
          </span>
          <div className="min-w-0 pt-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[30px] font-bold text-slate-900 tracking-tight leading-tight">{sdr.name}</h1>
              {sdr.health === "At Risk" && <span className="px-2.5 py-1 rounded-md bg-rose-50 text-rose-600 text-[13px] font-semibold">At Risk</span>}
              {sdr.health === "Watch" && <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-600 text-[13px] font-semibold">Watch</span>}
              {sdr.health === "Healthy" && <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-600 text-[13px] font-semibold">Healthy</span>}
            </div>
            <p className="text-[14px] text-slate-500 mt-1">{profile.role} <span className="mx-2 text-slate-300">|</span> {sdr.territory} <span className="mx-2 text-slate-300">|</span> {tenureLabel(sdr.tenureMonths)} tenure</p>
            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap mt-2.5 text-[14px] text-slate-600">
              <a href={`mailto:${sdr.email}`} className="inline-flex items-center gap-1.5 hover:text-slate-900"><Mail size={16} />{sdr.email}</a>
              {profile.phone && <span className="text-slate-300">|</span>}
              {profile.phone && <span className="inline-flex items-center gap-1.5"><Phone size={16} />{profile.phone}</span>}
              <span className="text-slate-300">|</span>
              <a href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(sdr.name)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-blue-700 hover:underline"><Linkedin size={16} className="text-[#0A66C2]" />LinkedIn</a>
              <span className="text-slate-300">|</span>
              <Link href="/meetings" className="inline-flex items-center gap-1.5 text-blue-700 hover:underline"><CalendarDays size={16} />Book 1:1</Link>
              {workspace
                ? <button type="button" onClick={openWorkspace} className="inline-flex items-center gap-1.5 text-[15px] font-medium text-slate-900 hover:text-[#C94C1E]">open {first} Workspace <ExternalLink size={14} /></button>
                : <span className="text-[15px] font-medium text-slate-900">open {first} Workspace</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex items-center gap-2">
            <Button href={`mailto:${sdr.email}`}>Send Message</Button>
            <button type="button" onClick={onCoaching} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold bg-white border border-violet-300 text-violet-700 hover:bg-violet-50">
              <Sparkles size={15} />Create Coaching Plan
            </button>
            <div className="relative">
              <button type="button" onClick={() => setMenu((m) => !m)} className="w-10 h-10 rounded-xl border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50"><MoreHorizontal size={18} /></button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                  <div className="absolute right-0 mt-1 z-40 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 text-[13px]">
                    <Link href="/members" className="block px-3.5 py-2 text-slate-700 hover:bg-slate-50">Adjust target</Link>
                    <Link href="/accounts" className="block px-3.5 py-2 text-slate-700 hover:bg-slate-50">Assign accounts</Link>
                    <Link href="/dialer" className="block px-3.5 py-2 text-slate-700 hover:bg-slate-50">Review calls</Link>
                    {workspace && <button type="button" onClick={openWorkspace} className="block w-full text-left px-3.5 py-2 text-slate-700 hover:bg-slate-50">Open workspace</button>}
                  </div>
                </>
              )}
            </div>
          </div>
          {profile.alert && (
            <div className="flex items-start gap-3 max-w-[500px] px-4 py-3 rounded-xl bg-rose-50 border border-rose-100">
              <AlertCircle size={20} className="text-rose-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-[14px] font-semibold text-slate-900">{profile.alert.title}</p>
                <p className="text-[13px] text-slate-600 mt-0.5">{profile.alert.body}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiStrip({ p }: { p: SdrProfile }) {
  const k = p.kpis;
  if (isLive(p)) {
    return (
      <KpiRow cols={4}>
        <Kpi icon={Target} tone="green" value={`${k.goal}%`} label="Goal Attainment" sub="This month" />
        <Kpi icon={CalendarDays} tone="blue" value={k.meetings} label="Meetings Booked" sub="This month" />
        <Kpi icon={Database} tone="purple" value={`₹${k.pipelineL}L`} label="Pipeline Created" sub="This month" />
        <Kpi icon={Check} tone="green" value="—" label="AE Acceptance" sub="Appears once AEs review meetings" />
      </KpiRow>
    );
  }
  return (
    <KpiRow cols={6}>
      <Kpi icon={Target} tone="green" value={`${k.goal}%`} label="Goal Attainment" delta={{ value: k.goalDelta, suffix: "%", plain: "vs last month" }} />
      <Kpi icon={BarChart3} tone="purple" value={`${k.activity}%`} label="Activity Target" delta={{ value: k.activityVsTeam, suffix: "%", plain: "vs team avg" }} />
      <Kpi icon={Users} tone="blue" value={`${k.connect}%`} label="Connection Rate" delta={{ value: k.connectDelta, suffix: "%", plain: "vs last month" }} />
      <Kpi icon={CalendarDays} tone="blue" value={k.meetings} label="Meetings Booked" delta={{ value: k.meetingsDelta, suffix: "%", plain: "vs last month" }} />
      <Kpi icon={Check} tone="green" value={`${k.accepted}%`} label="AE Acceptance" delta={{ value: k.acceptedVsTeam, suffix: "%", plain: "vs team avg" }} />
      <Kpi icon={Database} tone="purple" value={`₹${k.pipelineL}L`} label="Pipeline Created" delta={{ value: k.pipelineDelta, suffix: "%", plain: "vs last month" }} />
    </KpiRow>
  );
}

function TrendCard({ p, title = "Performance Trend" }: { p: SdrProfile; title?: string }) {
  return (
    <Card title={title} action={<SelectPill options={["Last 8 Weeks", "Last 4 Weeks", "Last 12 Weeks"]} value="Last 8 Weeks" />}>
      <ChartLegend items={[
        { label: "Goal Attainment %", color: "#3B82F6" }, { label: "Activity %", color: "#8B5CF6" },
        { label: "Meetings Booked", color: "#22C55E" }, { label: "AE Acceptance %", color: "#F59E0B" },
      ]} />
      {isLive(p) ? <Blank text="The weekly trend appears after a few weeks of activity." /> : <div className="mt-2">
        <LineChart labels={TEAM_WEEKS} max={100} unit="%" series={[
          { name: "goal", color: "#3B82F6", values: p.trend.goal },
          { name: "activity", color: "#8B5CF6", values: p.trend.activity },
          { name: "meetings", color: "#22C55E", values: p.trend.meetings },
          { name: "accepted", color: "#F59E0B", values: p.trend.accepted },
        ]} />
      </div>}
    </Card>
  );
}

function VsTeamCard({ p, first }: { p: SdrProfile; first: string }) {
  return (
    <Card title="Performance vs Team" action={<SelectPill options={["This Month", "Last Month", "This Quarter"]} value="This Month" />}>
      <div className="flex justify-center"><ChartLegend items={[{ label: first, color: "#93C5FD", kind: "square" }, { label: "Team Avg", color: "#CBD5E1", kind: "square" }]} /></div>
      {p.vsTeam.length === 0 ? <Blank text="Comparison with the team appears once there is activity to compare." /> : <div className="mt-2">
        <BarChart labels={p.vsTeam.map((v) => v.label)} max={110} ticks={2} valueLabels
          series={[
            { name: first, color: "#93C5FD", values: p.vsTeam.map((v) => v.me) },
            { name: "Team", color: "#CBD5E1", values: p.vsTeam.map((v) => v.team) },
          ]} />
      </div>}
    </Card>
  );
}

function AiSummary({ p, onCoaching }: { p: SdrProfile; onCoaching: () => void }) {
  if (p.takeaways.length === 0) {
    return (
      <Card title={<span className="inline-flex items-center gap-2"><Sparkles size={18} className="text-violet-600" />AI Summary</span>}>
        <Blank text="A summary appears once this SDR has calls, meetings and AE feedback to analyse." />
      </Card>
    );
  }
  return (
    <Card title={<span className="inline-flex items-center gap-2"><Sparkles size={18} className="text-violet-600" />AI Summary</span>}>
      <div className="rounded-xl bg-slate-50/80 p-3.5">
        <p className="text-[14px] font-semibold text-slate-900 mb-2">Key Takeaways</p>
        <ul className="space-y-1.5">
          {p.takeaways.map((t) => <li key={t} className="flex items-start gap-2 text-[13px] text-slate-600"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />{t}</li>)}
        </ul>
      </div>
      <div className="rounded-xl bg-rose-50/70 p-3.5 mt-3">
        <p className="text-[14px] font-semibold text-slate-900 mb-2 inline-flex items-center gap-2"><RefreshCw size={15} className="text-blue-600" />Recommended Actions</p>
        <ol className="space-y-2">
          {p.actions.map((a, i) => (
            <li key={a} className="flex items-center gap-2.5 text-[13px] text-slate-700">
              <span className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 text-[12px] font-bold grid place-items-center shrink-0">{i + 1}</span>{a}
            </li>
          ))}
        </ol>
      </div>
      <button type="button" onClick={onCoaching} className="mt-3 w-full h-10 rounded-xl border border-violet-300 bg-violet-50/60 text-[13.5px] font-semibold text-violet-700 hover:bg-violet-100">Create Coaching Plan</button>
    </Card>
  );
}

function RecentActivity({ p }: { p: SdrProfile }) {
  return (
    <Card title="Recent Activity" action={<ViewLink>View All</ViewLink>}>
      {p.activity.length === 0 && <Blank text="No activity recorded yet." />}
      <ul className="space-y-2.5">
        {p.activity.map((a) => {
          const Icon = ACTIVITY_ICON[a.key];
          return (
            <li key={a.key} className="grid grid-cols-[34px_minmax(0,1fr)_auto_auto] items-center gap-2.5 px-2.5 py-2.5 rounded-xl border border-slate-100">
              <span className="w-[34px] h-[34px] rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><Icon size={16} /></span>
              <span className="text-[13px] text-slate-700 leading-tight">{a.label}</span>
              <span className="text-[13.5px] font-semibold text-slate-900 tabular-nums text-right">{a.value}</span>
              <span className={cx("text-[12px] font-semibold whitespace-nowrap text-right", a.delta >= 0 ? "text-emerald-600" : "text-rose-600")}>{a.delta >= 0 ? "↑" : "↓"} {Math.abs(a.delta)}%</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function MeetingsTable({ p, full = false }: { p: SdrProfile; full?: boolean }) {
  return (
    <Card title="Recent Meetings" action={full ? undefined : <ViewLink href="/meetings">View All</ViewLink>}>
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] font-semibold text-slate-500 border-b border-slate-200 bg-slate-50/60">
              {(full ? ["Date", "Prospect / Account", "Campaign", "AE", "Outcome", "AE Feedback"] : ["Date", "Prospect / Account", "Outcome", "AE Feedback"]).map((h) => (
                <th key={h} className="px-2 py-2 font-semibold whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {p.meetings.length === 0 && <tr><td colSpan={6} className="px-2 py-8 text-center text-[13px] text-slate-400">No meetings booked yet.</td></tr>}
            {p.meetings.map((m) => (
              <tr key={m.date + m.account}>
                <td className="px-2 py-2 text-slate-700 whitespace-nowrap">{m.date}</td>
                <td className="px-2 py-2 text-slate-800">{m.account}</td>
                {full && <td className="px-2 py-2 text-slate-700">{m.campaign}</td>}
                {full && <td className="px-2 py-2 text-slate-700 whitespace-nowrap">{m.ae}</td>}
                <td className="px-2 py-2"><Badge tone={OUTCOME_TONE[m.outcome]}>{m.outcome}</Badge></td>
                <td className="px-2 py-2 text-slate-500 leading-snug">{m.feedback || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function SkillGaps({ p }: { p: SdrProfile }) {
  return (
    <Card title={<span>Top Skill Gaps <span className="font-normal text-slate-500 text-[13px]">(from call analysis)</span></span>}>
      {p.skills.length === 0
        ? <Blank text="Skill gaps appear once calls have been reviewed." />
        : <HBars labelWidth={118} valueWidth={40} rows={p.skills.map((s) => ({ label: s.label, value: s.pct, max: 50, display: `${s.pct}%`, color: s.color }))} />}
    </Card>
  );
}

function ManagerNotes({ notes, onAdd }: { notes: Note[]; onAdd: () => void }) {
  return (
    <Card title="Manager Notes" action={<ViewLink>View All</ViewLink>}>
      {notes.length === 0 && <Blank text="No notes yet." />}
      <ul className="space-y-3.5">
        {notes.slice(0, 3).map((n, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <Avatar name={n.by} size={30} />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px]"><b className="text-slate-800">{n.by}</b> <span className="text-slate-400 ml-1">{n.at}</span></p>
              <p className="text-[12.5px] text-slate-600 leading-snug mt-0.5">{n.text}</p>
            </div>
            <MoreHorizontal size={15} className="text-slate-400 shrink-0" />
          </li>
        ))}
      </ul>
      <div className="flex justify-end mt-3">
        <button type="button" onClick={onAdd} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><Plus size={14} />Add a Note</button>
      </div>
    </Card>
  );
}

function CoachingModal({ sdr, p, onClose, onSave }: { sdr: TeamSdr; p: SdrProfile; onClose: () => void; onSave: (plan: string) => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(p.actions));
  const [focus, setFocus] = useState(p.skills[0]?.label || "");
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/40" onClick={onClose} />
      <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
        <h3 className="text-[17px] font-bold text-slate-900 inline-flex items-center gap-2"><Sparkles size={18} className="text-violet-600" />Coaching plan for {sdr.name}</h3>
        <label className="block mt-4 text-[12.5px] font-semibold text-slate-700">Focus skill</label>
        {p.skills.length > 0 ? (
          <select value={focus} onChange={(e) => setFocus(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px]">
            {p.skills.map((s) => <option key={s.label}>{s.label}</option>)}
          </select>
        ) : (
          <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Qualification" className="mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px]" />
        )}
        <p className="mt-4 text-[12.5px] font-semibold text-slate-700">Actions</p>
        {p.actions.length === 0 && <p className="mt-1 text-[12.5px] text-slate-400">Add the focus above; the plan is saved as a manager note.</p>}
        <ul className="mt-2 space-y-2">
          {p.actions.map((a) => (
            <li key={a}>
              <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
                <input type="checkbox" className="accent-[#C94C1E]" checked={picked.has(a)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(a)) n.delete(a); else n.add(a); return n; })} />{a}
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave(`Coaching plan — focus: ${focus}. ${Array.from(picked).join("; ")}.`)}>Save plan</Button>
        </div>
      </div>
    </>
  );
}

function FeedbackTab({ p, first }: { p: SdrProfile; first: string }) {
  const rejected = p.meetings.filter((m) => m.outcome === "Rejected");
  if (isLive(p)) {
    return (
      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
        <Card title={`Reasons ${first}'s meetings were rejected`}><Blank text="No rejected meetings yet." /></Card>
        <Card title="AE Feedback"><Blank text="AE feedback on this SDR's meetings will appear here." /></Card>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
      <Card title={`Reasons ${first}'s meetings were rejected`}>
        <HBars labelWidth={190} valueWidth={70} rows={REJECTION_REASONS.map((r, i) => ({
          label: r.label, value: r.count, display: `${r.count} (${r.pct}%)`, color: ["#EF4444", "#F87171", "#A78BFA", "#C4B5FD", "#CBD5E1", "#CBD5E1"][i],
        }))} />
      </Card>
      <Card title="AE Feedback">
        <ul className="divide-y divide-slate-100">
          {rejected.map((m) => (
            <li key={m.account} className="py-3 flex items-start gap-3">
              <Avatar name={m.ae} size={30} />
              <div className="min-w-0">
                <p className="text-[13px]"><b className="text-slate-800">{m.ae}</b> <span className="text-slate-400">on {m.account} · {m.date}</span></p>
                <p className="text-[13px] text-slate-600 mt-0.5">{m.feedback}</p>
              </div>
              <Badge tone="red">Rejected</Badge>
            </li>
          ))}
          {rejected.length === 0 && <li className="py-6 text-center text-[13px] text-slate-400">No rejected meetings in this period.</li>}
        </ul>
      </Card>
    </div>
  );
}

function ActivityTab({ p }: { p: SdrProfile }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const calls = p.activity.find((a) => a.key === "call")?.value || 0;
  const emails = p.activity.find((a) => a.key === "email")?.value || 0;
  const spread = (n: number) => days.map((_, i) => Math.round((n / 20) * [0.9, 1.2, 1.1, 0.95, 0.85][i]));
  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1fr_2fr] gap-5">
      <RecentActivity p={p} />
      <Card title="Activity this week" action={<ChartLegend items={[{ label: "Calls", color: "#F97316", kind: "square" }, { label: "Emails", color: "#8B5CF6", kind: "square" }]} />}>
        <BarChart labels={days} series={[{ name: "Calls", color: "#F97316", values: spread(calls) }, { name: "Emails", color: "#8B5CF6", values: spread(emails) }]} />
      </Card>
    </div>
  );
}

export default function SdrDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const { sdrs, loading, demo } = useTeam();
  const [tab, setTab] = useState("overview");
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [coaching, setCoaching] = useState(false);
  const email = decodeURIComponent(id).toLowerCase();
  const sdr = useMemo(() => sdrs.find((s) => s.email.toLowerCase() === email) || null, [sdrs, email]);
  const avg = useMemo(() => teamAverages(sdrs), [sdrs]);
  const profile = useMemo(() => (sdr ? (demo ? profileFor(sdr, avg) : liveProfile(sdr)) : null), [sdr, avg, demo]);
  const seed = useMemo(() => profile?.notes || [], [profile]);
  const [notes, addNote] = useNotes(email, seed);

  if (!sdr || !profile) {
    return (
      <Page>
        <Breadcrumb items={[{ label: "Team", href: "/team" }, { label: "SDR" }]} />
        <p className="text-[14px] text-slate-500 py-16 text-center">{loading ? "Loading…" : "This SDR is not on your team."}</p>
      </Page>
    );
  }
  const first = sdr.name.split(" ")[0];
  const me = user?.name || "You";
  const stamp = () => new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <Page>
      <Header sdr={sdr} profile={profile} onCoaching={() => setCoaching(true)} />
      <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[
        { key: "overview", label: "Overview" }, { key: "performance", label: "Performance" }, { key: "activity", label: "Activity" },
        { key: "calls", label: "Calls & Meetings" }, { key: "feedback", label: "AE Feedback" },
      ]} />

      {tab === "overview" && (
        <>
          <KpiStrip p={profile} />
          <div className="grid gap-5 grid-cols-1 [grid-template-areas:'trend'_'vs'_'ai'_'act'_'meet'_'skill'_'notes'] @min-[760px]:grid-cols-2 @min-[760px]:[grid-template-areas:'trend_vs'_'ai_skill'_'ai_act'_'meet_notes'] @min-[1240px]:grid-cols-[0.66fr_1.05fr_1fr_1.02fr] @min-[1240px]:[grid-template-areas:'trend_trend_vs_ai'_'act_meet_skill_notes'] [&>div>section]:h-full">
            <div className="[grid-area:trend]"><TrendCard p={profile} /></div>
            <div className="[grid-area:vs]"><VsTeamCard p={profile} first={first} /></div>
            <div className="[grid-area:ai]"><AiSummary p={profile} onCoaching={() => setCoaching(true)} /></div>
            <div className="[grid-area:act]"><RecentActivity p={profile} /></div>
            <div className="[grid-area:meet]"><MeetingsTable p={profile} /></div>
            <div className="[grid-area:skill]"><SkillGaps p={profile} /></div>
            <div className="[grid-area:notes]"><ManagerNotes notes={notes} onAdd={() => setNoteOpen(true)} /></div>
          </div>
        </>
      )}

      {tab === "performance" && (
        <>
          <KpiStrip p={profile} />
          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
            <TrendCard p={profile} title="Performance Trend" />
            <VsTeamCard p={profile} first={first} />
            <SkillGaps p={profile} />
            <Card title="Goal progress">
              <HBars labelWidth={160} valueWidth={90} rows={[
                { label: "Meetings vs target", value: sdr.meetings, max: Math.max(sdr.target, sdr.meetings), display: `${sdr.meetings} / ${sdr.target}`, color: TONE.blue.solid },
                { label: "Goal attainment", value: profile.kpis.goal, max: Math.max(100, profile.kpis.goal), display: `${profile.kpis.goal}%`, color: TONE.green.solid },
                { label: "AE acceptance", value: profile.kpis.accepted, max: 100, display: `${profile.kpis.accepted}%`, color: TONE.amber.solid },
                { label: "Activity target", value: profile.kpis.activity, max: Math.max(100, profile.kpis.activity), display: `${profile.kpis.activity}%`, color: TONE.purple.solid },
              ]} />
            </Card>
          </div>
        </>
      )}

      {tab === "activity" && <ActivityTab p={profile} />}

      {tab === "calls" && (
        <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[2fr_1fr] gap-5">
          <MeetingsTable p={profile} full />
          <Card title="Calls" action={<ViewLink href="/dialer">Open Dialer</ViewLink>}>
            <ul className="space-y-3 text-[13.5px]">
              <li className="flex justify-between"><span className="text-slate-600">Calls made</span><b>{profile.activity.find((a) => a.key === "call")?.value ?? "—"}</b></li>
              <li className="flex justify-between"><span className="text-slate-600">Connection rate</span><b>{profile.kpis.connect}%</b></li>
              <li className="flex justify-between"><span className="text-slate-600">Meetings booked</span><b>{profile.kpis.meetings}</b></li>
              <li className="flex justify-between"><span className="text-slate-600">AE acceptance</span><b>{profile.kpis.accepted}%</b></li>
            </ul>
          </Card>
        </div>
      )}

      {tab === "feedback" && <FeedbackTab p={profile} first={first} />}

      {noteOpen && (
        <NoteModal
          title={`Note on ${sdr.name}`}
          value={noteText}
          onChange={setNoteText}
          canSave={!!noteText.trim()}
          onClose={() => { setNoteOpen(false); setNoteText(""); }}
          onSave={() => { addNote({ by: me, at: stamp(), text: noteText.trim() }); setNoteOpen(false); setNoteText(""); }}
        />
      )}
      {coaching && (
        <CoachingModal sdr={sdr} p={profile} onClose={() => setCoaching(false)}
          onSave={(plan) => { addNote({ by: me, at: stamp(), text: plan }); setCoaching(false); }} />
      )}
    </Page>
  );
}
