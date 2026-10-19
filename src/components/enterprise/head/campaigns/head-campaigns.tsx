"use client";

import Link from "next/link";
import { openSdrWorkspace } from "@/lib/enterprise/open-sdr-workspace";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarDays, Eye, LayoutGrid, List, Mail, MoreVertical, Plus, Send, Upload, Users, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";
import { Badge, Button, Kpi, KpiRow, Page, PageHeader, SearchBox, SelectPill, Table, Tabs, Td, cx } from "@/components/enterprise/head/kit";
import { DEMO_CAMPAIGN_KPIS, DEMO_HEAD_CAMPAIGNS, type HeadCampaignCard } from "@/lib/enterprise/head-demo-campaigns";

type ProjectRef = { id: string; name: string; sdrEmail: string; meetings: number };
type TabKey = "active" | "paused" | "completed" | "draft";

const fmt = (n: number) => n.toLocaleString("en-US");
const pctOf = (part: number, whole: number, digits = 1) => (whole ? `${((part / whole) * 100).toFixed(digits)}%` : "0%");

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function CompletionRing({ pct, size = 64, stroke = 6, color = "#22C55E", caption = "COMPLETED" }: { pct: number; size?: number; stroke?: number; color?: string; caption?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <div className="flex flex-col items-center shrink-0">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} stroke="#E2E8F0" strokeWidth={stroke} fill="none" />
          <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeDasharray={`${dash} ${c}`} strokeLinecap="round" />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-[13px] font-bold text-slate-800">{pct}%</span>
      </div>
      {caption && <span className="mt-1 text-[9px] font-semibold tracking-wider text-slate-400">{caption}</span>}
    </div>
  );
}

function StatusChip({ status }: { status: HeadCampaignCard["status"] }) {
  if (status === "active") return <Badge tone="green">ACTIVE</Badge>;
  if (status === "paused") return <Badge tone="orange">PAUSED</Badge>;
  if (status === "completed") return <Badge tone="sky">COMPLETED</Badge>;
  return <Badge tone="slate">DRAFT</Badge>;
}

export function ChannelChip({ channel }: { channel: HeadCampaignCard["channel"] }) {
  return channel === "linkedin" ? (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-700">
      <span className="w-5 h-5 rounded bg-[#0A66C2] text-white grid place-items-center text-[10px] font-bold">in</span>linkedin
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#FEF3EE] text-[#C94C1E] text-[12.5px] font-medium">
      <Mail size={12} />email
    </span>
  );
}

function Metric({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="rounded-xl bg-slate-50/80 border border-slate-100 px-2 py-2 text-center">
      <p className="text-[10px] font-semibold tracking-wider text-slate-500">{label}</p>
      <p className="text-[17px] font-bold text-slate-900 leading-tight mt-0.5">{fmt(value)}</p>
      <p className="text-[10.5px] text-slate-500">{sub}</p>
    </div>
  );
}

function CampaignCard({ c, onMenu }: { c: HeadCampaignCard; onMenu: (c: HeadCampaignCard) => void }) {
  const base = c.done || 1;
  const ringColor = c.status === "paused" ? "#94A3B8" : "#22C55E";
  return (
    <article className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h3 className="text-[15px] font-bold text-slate-900 leading-snug flex-1 min-w-0">{c.name}</h3>
            <StatusChip status={c.status} />
            <button type="button" onClick={() => onMenu(c)} className="p-0.5 -mr-1 rounded text-slate-400 hover:text-slate-700"><MoreVertical size={16} /></button>
          </div>
          {c.audience && <p className="text-[12.5px] text-slate-500 mt-0.5">{c.audience}</p>}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 mt-3">
        <p className="text-[13px] text-slate-700 min-w-0">{c.summary || " "}</p>
        <CompletionRing pct={c.completionPct} color={ringColor} />
      </div>
      <div className="flex items-center justify-between mt-1 mb-2">
        <span className="text-[11px] font-semibold tracking-wider text-slate-500">OUTREACH PROGRESS</span>
        <span className="text-[11.5px] text-slate-500">{fmt(c.done)} / {fmt(c.planned)} {c.unit}</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {c.unit === "invites"
          ? <Metric label="ACCEPTS" value={c.opens} sub={pctOf(c.opens, c.done)} />
          : <Metric label="OPENS" value={c.opens} sub={pctOf(c.opens, base)} />}
        <Metric label="REPLIES" value={c.replies} sub={pctOf(c.replies, base, c.replies / base >= 0.1 ? 1 : 2)} />
        <Metric label="POSITIVE" value={c.positive} sub={pctOf(c.positive, c.replies || 1)} />
        <Metric label="BOUNCES" value={c.bounces} sub={pctOf(c.bounces, base, 2)} />
      </div>
      <div className="flex items-center justify-between mt-3 text-[12px] text-slate-500">
        <span>Started {fmtDate(c.startedAt)}</span>
        <span>{fmt(c.unsubscribed)} unsubscribed</span>
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
        <div className="flex items-center gap-3">
          <ChannelChip channel={c.channel} />
          <span className="text-[12.5px] text-slate-500">Campaign #{c.number}</span>
        </div>
        <Link href={`/campaigns/${encodeURIComponent(c.id)}`} className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#C94C1E] hover:text-[#A93D18]">
          <Eye size={15} />Open →
        </Link>
      </div>
    </article>
  );
}

function WorkspacePicker({ title, projects, onClose, onPick }: { title: string; projects: ProjectRef[]; onClose: () => void; onPick: (p: ProjectRef) => void }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
            <p className="text-[12.5px] text-slate-500 mt-1">Choose the SDR workspace this campaign belongs to.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <ul className="mt-4 max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {projects.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-slate-500">No SDR workspaces yet. Add an SDR in Team Settings first.</li>}
          {projects.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="w-full text-left px-4 py-3 hover:bg-slate-50">
                <span className="block text-[13.5px] font-semibold text-slate-800">{p.name}</span>
                {p.sdrEmail && <span className="block text-[12px] text-slate-500">{p.sdrEmail}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export default function HeadCampaigns() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const router = useRouter();
  const [rows, setRows] = useState<HeadCampaignCard[] | null>(null);
  const [projects, setProjects] = useState<ProjectRef[]>([]);
  const [tab, setTab] = useState<TabKey>("active");
  const [q, setQ] = useState("");
  const [sdr, setSdr] = useState("All SDRs");
  const [channel, setChannel] = useState("All channels");
  const [status, setStatus] = useState("Any status");
  const [sort, setSort] = useState("Last activity");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [picker, setPicker] = useState<"" | "new" | "import">("");
  const [menuFor, setMenuFor] = useState<HeadCampaignCard | null>(null);

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    fetch(`/api/head/campaigns?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { campaigns?: HeadCampaignCard[]; projects?: ProjectRef[] }) => {
        if (cancelled) return;
        setProjects(j.projects || []);
        const real = j.campaigns || [];
        setRows(isDemoLogin(user.email) ? [...real, ...DEMO_HEAD_CAMPAIGNS] : real.length > 0 ? real : demo ? DEMO_HEAD_CAMPAIGNS : []);
      })
      .catch(() => { if (!cancelled) setRows(demo ? DEMO_HEAD_CAMPAIGNS : []); });
    return () => { cancelled = true; };
  }, [user?.email, demo]);

  const all = useMemo(() => rows || [], [rows]);
  const isDemo = all.length > 0 && all.every((r) => r.demo);

  const kpis = useMemo(() => {
    if (isDemo) return { ...DEMO_CAMPAIGN_KPIS, real: false };
    const active = all.filter((r) => r.status === "active");
    const sent = active.reduce((a, r) => a + r.done, 0);
    const opens = active.reduce((a, r) => a + r.opens, 0);
    return {
      active: active.length, activeDelta: 0,
      leadsInMotion: active.reduce((a, r) => a + r.leads, 0),
      meetings: projects.reduce((a, p) => a + p.meetings, 0), meetingsDelta: 0,
      openRate: sent ? Math.round((opens / sent) * 1000) / 10 : 0, openRateDelta: 0,
      real: true,
    };
  }, [all, isDemo, projects]);

  const owners = useMemo(() => ["All SDRs", ...Array.from(new Set(all.map((r) => r.owner).filter(Boolean))).sort()], [all]);

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = all.filter((r) => r.status === tab);
    if (ql) list = list.filter((r) => `${r.name} ${r.audience} ${r.owner} ${r.summary}`.toLowerCase().includes(ql));
    if (sdr !== "All SDRs") list = list.filter((r) => r.owner === sdr);
    if (channel !== "All channels") list = list.filter((r) => r.channel === channel.toLowerCase());
    if (status !== "Any status") list = list.filter((r) => r.status === status.toLowerCase());
    const by = [...list];
    if (sort === "Last activity") by.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
    if (sort === "Newest") by.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    if (sort === "Name") by.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "Completion") by.sort((a, b) => b.completionPct - a.completionPct);
    return by;
  }, [all, tab, q, sdr, channel, status, sort]);

  const counts = {
    active: all.filter((r) => r.status === "active").length,
    draft: all.filter((r) => r.status === "draft").length,
    paused: all.filter((r) => r.status === "paused").length,
    completed: all.filter((r) => r.status === "completed").length,
  };
  const tabLabel = tab === "active" ? "Active Campaigns" : tab === "paused" ? "Paused Campaigns" : tab === "draft" ? "Draft Campaigns" : "Completed Campaigns";

  function goWorkspace(p: ProjectRef) {
    setPicker("");
    void openSdrWorkspace({ actor: user?.email || "", projectId: p.id, path: "/campaigns?new=1", navigate: (h) => router.push(h) });
  }

  return (
    <Page>
      <PageHeader
        title="Campaigns"
        subtitle="Plan, monitor and analyze your outbound campaigns across email and LinkedIn."
        right={<>
          <Button icon={Upload} onClick={() => setPicker("import")}>Import campaign</Button>
          <Button variant="primary" icon={Plus} onClick={() => setPicker("new")}>New Campaign</Button>
        </>}
      />

      <Tabs
        className="mb-5"
        value={tab}
        onChange={(k) => setTab(k as TabKey)}
        tabs={[
          { key: "active", label: "Active Campaigns" },
          { key: "paused", label: "Paused" },
          { key: "completed", label: "Completed" },
          ...(counts.draft > 0 ? [{ key: "draft", label: `Drafts (${counts.draft})` }] : []),
        ]}
      />

      <div className="flex items-center gap-3 flex-wrap mb-5">
        <SearchBox className="flex-1 min-w-[260px] max-w-[520px]" placeholder="Search campaigns by name, client, or goal..." value={q} onChange={setQ} />
        <SelectPill width={160} options={owners} value={sdr} onChange={setSdr} />
        <SelectPill width={160} options={["All channels", "Email", "LinkedIn"]} value={channel} onChange={setChannel} />
        <div className="flex-1" />
        <SelectPill width={160} options={["Any status", "Active", "Paused", "Completed", "Draft"]} value={status} onChange={setStatus} />
        <SelectPill width={200} options={["Last activity", "Newest", "Name", "Completion"]} value={sort} onChange={setSort} label={`Sort by: ${sort}`} />
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          <button type="button" onClick={() => setView("grid")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "grid" ? "bg-slate-800 text-white" : "text-slate-500")}><LayoutGrid size={15} /></button>
          <button type="button" onClick={() => setView("list")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "list" ? "bg-slate-800 text-white" : "text-slate-500")}><List size={15} /></button>
        </div>
      </div>

      <KpiRow cols={4}>
        <Kpi icon={Send} tone="orange" value={fmt(kpis.active)} label="Active Campaigns" {...(kpis.real ? { sub: `${counts.paused} paused · ${counts.completed} completed` } : { delta: { value: kpis.activeDelta, suffix: "%", plain: "from last week" } })} />
        <Kpi icon={Users} tone="blue" value={fmt(kpis.leadsInMotion)} label="Total Leads in Motion" sub="Across all active campaigns" />
        <Kpi icon={CalendarDays} tone="orange" value={fmt(kpis.meetings)} label="Meetings Booked" {...(kpis.real ? { sub: "Across your SDR workspaces" } : { delta: { value: kpis.meetingsDelta, suffix: "%", plain: "from last week" } })} />
        <Kpi icon={BarChart3} tone="blue" value={`${kpis.openRate}%`} label="Avg. Open Rate" {...(kpis.real ? { sub: "Active campaigns" } : { delta: { value: kpis.openRateDelta, suffix: "%", plain: "from last week" } })} />
      </KpiRow>

      <h2 className="text-[18px] font-bold text-slate-900 mb-4">{tabLabel} <span className="font-medium text-slate-500">({shown.length})</span></h2>

      {rows === null ? (
        <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[300px] rounded-2xl border border-slate-200 bg-white skln" />)}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          {all.length === 0 ? (
            <>
              <p className="text-[15px] font-semibold text-slate-800">No campaigns yet</p>
              <p className="mt-1 text-[13px] text-slate-500">Create your first email or LinkedIn campaign for one of your SDR workspaces.</p>
              <div className="mt-4 flex justify-center"><Button variant="primary" icon={Plus} onClick={() => setPicker("new")}>New Campaign</Button></div>
            </>
          ) : <p className="text-[14px] text-slate-500">No campaigns here yet.</p>}
        </div>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-3 gap-5">
          {shown.map((c) => <CampaignCard key={c.id} c={c} onMenu={setMenuFor} />)}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <Table head={["Campaign", "Status", "Channel", "Owner", "Progress", "Opens", "Replies", "Positive", "Bounces", "Started", ""]}>
            {shown.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/60">
                <Td><span className="font-semibold text-slate-900">{c.name}</span><span className="block text-[11.5px] text-slate-500">Campaign #{c.number}</span></Td>
                <Td><StatusChip status={c.status} /></Td>
                <Td><ChannelChip channel={c.channel} /></Td>
                <Td>{c.owner || "—"}</Td>
                <Td>{c.completionPct}% · {fmt(c.done)} / {fmt(c.planned)}</Td>
                <Td>{fmt(c.opens)}</Td>
                <Td>{fmt(c.replies)}</Td>
                <Td>{fmt(c.positive)}</Td>
                <Td>{fmt(c.bounces)}</Td>
                <Td>{fmtDate(c.startedAt)}</Td>
                <Td><Link href={`/campaigns/${encodeURIComponent(c.id)}`} className="font-semibold text-[#C94C1E]">Open →</Link></Td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      {menuFor && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/30" onClick={() => setMenuFor(null)} />
          <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-xs bg-white rounded-2xl shadow-2xl border border-slate-200 py-2">
            <p className="px-4 pt-2 pb-2 text-[13px] font-bold text-slate-900 truncate">{menuFor.name}</p>
            <Link href={`/campaigns/${encodeURIComponent(menuFor.id)}`} className="block px-4 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">Open campaign</Link>
            {menuFor.projectId && (
              <button type="button" onClick={() => { const pid = menuFor.projectId; const cid = menuFor.id; setMenuFor(null); void openSdrWorkspace({ actor: user?.email || "", projectId: pid, path: `/campaigns/${encodeURIComponent(cid)}`, navigate: (h) => router.push(h) }); }}
                className="block w-full text-left px-4 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">Open in SDR workspace</button>
            )}
            <button type="button" onClick={() => setMenuFor(null)} className="block w-full text-left px-4 py-2 text-[13.5px] text-slate-500 hover:bg-slate-50">Close</button>
          </div>
        </>
      )}

      {picker && <WorkspacePicker title={picker === "new" ? "New campaign" : "Import a campaign"} projects={projects} onClose={() => setPicker("")} onPick={goWorkspace} />}
    </Page>
  );
}
