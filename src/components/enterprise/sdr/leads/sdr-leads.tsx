"use client";

import SelectBox from "@/components/enterprise/select-box";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Ban, Building2, CalendarDays, Copy, Download, Ellipsis, Filter, Info, Mail, Phone, Plus, Send, Target, Trash2, Upload, UserCheck, UserRound, Users, X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useCanCampaign } from "@/lib/enterprise/use-modules";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { resolveRange, type DateRange, type RangePreset } from "@/lib/enterprise/command-center";
import SheetTemplateModal from "@/components/client/sheet-template-modal";
import { DeleteLeadsModal } from "@/components/enterprise/sdr/accounts/delete-modal";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { EnrichButton } from "@/components/enterprise/enrich-leads";
import {
  CampaignModal, Field, GhostBtn, KebabMenu, LabeledSelect, LinkedInGlyph, LocationCell, Modal, Pager, PrimaryBtn, ProjectSelect, SplitButton,
  inputCls, useToast, type CampaignTarget, type Option,
} from "@/components/enterprise/sdr/accounts/ui";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";

type Status = "New" | "Contacted" | "Engaged" | "Interested" | "Not Interested" | "Meeting Booked";

type Lead = {
  id: string; projectId: string; name: string; email: string; title: string; accountName: string; accountDomain: string;
  industry: string; location: string; country: string; linkedin: string; phone: string; status: Status; owner: string; ownerIsMe: boolean;
  source: string; inCampaign: boolean;
};

type Stat = { value: number; period: number; delta: number };

type Resp = {
  live: boolean;
  head?: boolean;
  me: { name: string; email: string };
  projects: Array<{ id: string; clientName: string }>;
  stats: { total: Stat; engaged: Stat; interested: Stat; notInterested: Stat; meetings: Stat };
  tabs: Array<{ key: string; count: number }>;
  options: { account: Array<{ value: string; label: string; count: number }>; industry: Option[]; status: Option[]; source: Option[]; owner: Option[]; location: Option[] };
  filteredTotal: number; page: number; pages: number; per: number;
  items: Lead[];
  campaigns: CampaignTarget[];
};

const ZERO: Stat = { value: 0, period: 0, delta: 0 };
const EMPTY: Resp = {
  live: true, me: { name: "", email: "" }, projects: [],
  stats: { total: ZERO, engaged: ZERO, interested: ZERO, notInterested: ZERO, meetings: ZERO },
  tabs: [], options: { account: [], industry: [], status: [], source: [], owner: [], location: [] },
  filteredTotal: 0, page: 1, pages: 1, per: 10, items: [], campaigns: [],
};

const TABS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All leads" },
  { key: "engaged", label: "Engaged" },
  { key: "interested", label: "Interested" },
  { key: "not_interested", label: "Not interested" },
  { key: "meeting", label: "Meeting booked" },
];

const STATUS_STYLE: Record<Status, string> = {
  New: "bg-slate-100 text-slate-600 border-slate-200",
  Contacted: "bg-sky-50 text-sky-700 border-sky-100",
  Engaged: "bg-emerald-50 text-emerald-700 border-emerald-100",
  Interested: "bg-blue-50 text-blue-600 border-blue-100",
  "Not Interested": "bg-rose-50 text-rose-600 border-rose-100",
  "Meeting Booked": "bg-violet-50 text-violet-700 border-violet-100",
};

function handleOf(url: string): string {
  const m = /linkedin\.com\/(?:in|pub|company)\/([^/?#]+)/i.exec(url);
  if (m) return `/${decodeURIComponent(m[1])}`;
  return url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 28);
}

function StatCard({ icon: Icon, tile, value, label, stat, invert, active, onClick }: {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; tile: string; value: number; label: string; stat: Stat; invert?: boolean; active: boolean; onClick: () => void;
}) {
  const up = stat.delta >= 0;
  const good = invert ? !up : up;
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("@container text-left bg-white rounded-2xl border px-4 py-4 min-w-0 transition-all shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200/80 hover:border-slate-300 hover:shadow-sm")}>
      <div className="flex items-center gap-3.5">
        <span className={cx("hidden @min-[230px]:grid w-14 h-14 rounded-2xl place-items-center shrink-0", tile)}><Icon size={26} strokeWidth={1.8} /></span>
        <div className="min-w-0">
          <p className="text-[24px] font-bold text-slate-900 leading-none tabular-nums">{value.toLocaleString()}</p>
          <p className="text-[13.5px] text-slate-600 mt-1.5 truncate">{label}</p>
          <p className="mt-1 text-[12px] leading-snug">
            <span className={cx("font-semibold whitespace-nowrap", good ? "text-emerald-600" : "text-rose-600")}>{up ? "↑" : "↓"} {Math.abs(stat.delta)}%</span>
            <span className="text-slate-500"> vs previous period</span>
          </p>
        </div>
      </div>
    </button>
  );
}

function MoreFilters({ location, setLocation, locations, hasPhone, setHasPhone, hasLinkedin, setHasLinkedin, inCampaign, setInCampaign }: {
  location: string; setLocation: (v: string) => void; locations: Option[]; hasPhone: boolean; setHasPhone: (v: boolean) => void;
  hasLinkedin: boolean; setHasLinkedin: (v: boolean) => void; inCampaign: string; setInCampaign: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const active = [location, hasPhone, hasLinkedin, inCampaign].filter(Boolean).length;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[data-floating]")) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={cx("inline-flex items-center gap-2 h-[52px] px-3.5 rounded-xl border bg-white text-[13px] font-semibold whitespace-nowrap",
          active ? "border-[#E9C3C8] text-[var(--select)]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
        <Filter size={15} /> More filters{active ? ` (${active})` : ""}
      </button>
      {open && (
        <div className="absolute right-0 @min-[820px]:left-0 @min-[820px]:right-auto z-40 mt-2 w-[290px] bg-white border border-slate-200 rounded-xl shadow-lg p-4 space-y-3.5">
          <Field label="Location">
            <select value={location} onChange={(e) => setLocation(e.target.value)} className={inputCls}>
              <option value="">All locations</option>
              {locations.map((l) => <option key={l.value} value={l.value}>{l.value} ({l.count})</option>)}
            </select>
          </Field>
          <Field label="In a campaign">
            <select value={inCampaign} onChange={(e) => setInCampaign(e.target.value)} className={inputCls}>
              <option value="">Any</option>
              <option value="yes">In a campaign</option>
              <option value="no">Not in a campaign yet</option>
            </select>
          </Field>
          <label className="flex items-center gap-2.5 text-[13px] text-slate-700"><input type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={hasPhone} onChange={(e) => setHasPhone(e.target.checked)} /> Has a phone number</label>
          <label className="flex items-center gap-2.5 text-[13px] text-slate-700"><input type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={hasLinkedin} onChange={(e) => setHasLinkedin(e.target.checked)} /> Has a LinkedIn profile</label>
          <div className="flex justify-between pt-1">
            <button type="button" onClick={() => { setLocation(""); setHasPhone(false); setHasLinkedin(false); setInCampaign(""); }} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Reset</button>
            <button type="button" onClick={() => setOpen(false)} className="h-8 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SdrLeads() {
  const { user } = useAuth();
  const canCampaign = useCanCampaign();
  const router = useRouter();
  const actor = user?.email || "";
  const [toastNode, say] = useToast();
  const creditExport = useCreditExport(actor, say);

  const [preset, setPreset] = useState<RangePreset>("this-month");
  const [range, setRange] = useState<DateRange>(() => resolveRange("this-month"));
  const [tab, setTab] = useState("all");
  const startQ = useSearchParams().get("q") || "";
  const [q, setQ] = useState(startQ);
  const [debQ, setDebQ] = useState(startQ);
  const [account, setAccount] = useState("");
  const [industry, setIndustry] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const headMode = isHeadUser(user) && !isSdrUser(user);
  const defaultOwner = headMode ? "" : "me";
  const [owner, setOwner] = useState(defaultOwner);
  const [workspace, setWorkspace] = useState("");
  const [location, setLocation] = useState("");
  const [hasPhone, setHasPhone] = useState(false);
  const [hasLinkedin, setHasLinkedin] = useState(false);
  const [inCampaign, setInCampaign] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [data, setData] = useState<Resp>(EMPTY);
  const [doneKey, setDoneKey] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [checked, setChecked] = useState<Map<string, Lead>>(new Map());
  const [modal, setModal] = useState<"" | "import" | "single" | "campaign">("");
  const [deleteLeads, setDeleteLeads] = useState<Array<{ projectId: string; id: string; name: string }>>([]);
  const [campaignLeads, setCampaignLeads] = useState<Lead[]>([]);
  const [tick, setTick] = useState(0);
  const fresh = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const query = useMemo(() => {
    const sp = new URLSearchParams({ actor, from: range.from, to: range.to, tab, page: String(page), per: String(per), owner: owner || "all" });
    if (debQ.trim()) sp.set("q", debQ.trim());
    if (account) sp.set("account", account);
    if (industry) sp.set("industry", industry);
    if (status) sp.set("status", status);
    if (source) sp.set("source", source);
    if (location) sp.set("location", location);
    if (hasPhone) sp.set("hasPhone", "1");
    if (hasLinkedin) sp.set("hasLinkedin", "1");
    if (inCampaign) sp.set("inCampaign", inCampaign);
    if (workspace) sp.set("workspace", workspace);
    return sp;
  }, [actor, range, tab, page, per, owner, debQ, account, industry, status, source, location, hasPhone, hasLinkedin, inCampaign, workspace]);

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    const key = `${query.toString()}#${tick}`;
    const sp = new URLSearchParams(query);
    if (fresh.current) { sp.set("fresh", "1"); fresh.current = false; }
    fetch(`/api/sdr/leads?${sp.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (cancelled) return;
        if (!r.ok || !j) { say(false, j?.error || "Couldn't load your leads. Try again."); return; }
        setData(j as Resp);
        if ((j as Resp).page !== page) setPage((j as Resp).page);
      })
      .catch(() => { if (!cancelled) say(false, "Couldn't load your leads. Try again."); })
      .finally(() => { if (!cancelled) { setDoneKey(key); setLoaded(true); } });
    return () => { cancelled = true; };
  }, [actor, query, tick, say, page]);

  const loading = doneKey !== `${query.toString()}#${tick}`;
  const reload = useCallback(() => { fresh.current = true; setTick((t) => t + 1); }, []);
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  const live = data.live;
  const rows = data.items;
  const firstOf = async () => {
    const sp = new URLSearchParams(query);
    sp.set("all", "1"); sp.delete("page");
    const j = await fetch(`/api/sdr/leads?${sp.toString()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Resp | null;
    return j?.items || null;
  };
  const tabCount = (k: string) => data.tabs.find((t) => t.key === k)?.count ?? 0;
  const anyFilter = !!(debQ.trim() || account || industry || status || source || owner !== defaultOwner || workspace || location || hasPhone || hasLinkedin || inCampaign || tab !== "all");
  const st = data.stats;

  function clearAll() {
    setQ(""); setDebQ(""); setAccount(""); setIndustry(""); setStatus(""); setSource(""); setOwner(defaultOwner); setWorkspace("");
    setLocation(""); setHasPhone(false); setHasLinkedin(false); setInCampaign(""); setTab("all"); setPage(1);
  }

  const accountHref = (l: Lead) => `/accounts/${encodeURIComponent(l.accountDomain)}${l.projectId ? `?p=${encodeURIComponent(l.projectId)}` : ""}`;

  async function copyEmail(l: Lead) {
    if (!l.email) { say(false, "This lead has no email address."); return; }
    try { await navigator.clipboard.writeText(l.email); say(true, `Copied ${l.email}`); }
    catch { say(false, "Couldn't copy to the clipboard."); }
  }

  function call(l: Lead) {
    if (!l.phone) { say(false, "This lead has no phone number."); return; }
    router.push(`/dialer?number=${encodeURIComponent(l.phone)}`);
  }

  function openCampaign(list: Lead[]) {
    if (!live) { say(false, "These are sample leads. Import your own leads to add them to a campaign."); return; }
    const withEmail = list.filter((l) => l.email);
    if (withEmail.length === 0) { say(false, "None of the selected leads have an email address."); return; }
    setCampaignLeads(withEmail);
    setModal("campaign");
  }

  async function pushToCampaign(t: CampaignTarget) {
    const mine = campaignLeads.filter((l) => l.projectId === t.projectId);
    if (mine.length === 0) { say(false, "None of the selected leads belong to that campaign's client."); return; }
    const r = await fetch("/api/accounts/add-to-campaign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, projectId: t.projectId, emails: mine.map((l) => l.email), smartleadCampaignId: t.id, campaignName: t.name }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { say(false, j.error || "Couldn't add these leads to the campaign."); return; }
    setModal("");
    setChecked(new Map());
    const skipped = campaignLeads.length - mine.length;
    say(true, `Added ${j.pushed ?? 0} lead${j.pushed === 1 ? "" : "s"} to ${t.name}${skipped ? ` (${skipped} from another client skipped)` : ""}.`);
    reload();
  }

  async function exportLeads(list?: Lead[]) {
    const sp = new URLSearchParams(query);
    sp.set("format", "csv");
    sp.delete("page"); sp.delete("per");
    if (list && list.length) sp.set("ids", list.map((l) => l.id).join(","));
    await creditExport.run((partial) => { if (partial) sp.set("partial", "1"); return fetch(`/api/sdr/leads?${sp.toString()}`, { cache: "no-store" }); }, "leads.csv");
  }

  const campaignTargets = useMemo(() => {
    const pids = new Set(campaignLeads.map((l) => l.projectId));
    return data.campaigns.filter((c) => pids.has(c.projectId));
  }, [campaignLeads, data.campaigns]);

  const ownerOptions: Option[] = [...(headMode ? [] : [{ value: "me", label: "Me" }]), ...data.options.owner.filter((o) => o.value).map((o) => ({ value: o.value.toLowerCase(), label: o.value, count: o.count }))];
  const selected = Array.from(checked.values());
  const askDelete = (list: typeof selected) => {
    if (!live) { say(false, "These are sample leads. Import your own leads to manage them."); return; }
    if (list.length === 0) return;
    setDeleteLeads(list.map((l) => ({ projectId: l.projectId, id: l.id, name: l.name })));
  };
  const from = data.filteredTotal ? (data.page - 1) * data.per + 1 : 0;
  const to = Math.min(data.filteredTotal, data.page * data.per);
  const pickTab = (k: string) => { setTab(k); setPage(1); };

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap @min-[1000px]:flex-nowrap items-start justify-between gap-x-6 gap-y-3 mb-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Leads</h1>
          <p className="text-[15px] text-slate-500 mt-1">{headMode ? "Every lead across your team, with engagement and progress toward meetings." : "Track engagement and move every lead from first touch to a booked meeting."}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <RangePicker preset={preset} range={range} onChange={({ preset: p, range: r }) => { setPreset(p); setRange(r || resolveRange(p)); setPage(1); }} />
          <button type="button" onClick={() => setModal("import")}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 hover:bg-slate-50">
            <Upload size={16} /> Import Leads
          </button>
          <SplitButton label="Add lead" icon={<Plus size={17} />} onMain={() => setModal("single")}
            items={[
              { label: "Add one lead", icon: Plus, onClick: () => setModal("single") },
              { label: "Import CSV / Excel", icon: Upload, onClick: () => setModal("import") },
              { label: "Find leads in your accounts", icon: Building2, onClick: () => router.push("/accounts") },
            ]} />
          <HeadCorner />
        </div>
      </div>

      {!live && loaded && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">
          <Info size={15} className="shrink-0" />
          <span className="flex-1 min-w-[200px]">You don&apos;t have any leads yet, so you&apos;re viewing sample data. Import or add leads to start working real contacts.</span>
          <button type="button" onClick={() => setModal("import")} className="font-semibold underline underline-offset-2">Import leads</button>
        </div>
      )}

      <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-3 @min-[1100px]:grid-cols-5 gap-4 mb-5">
        <StatCard icon={Users} tile="bg-orange-50 text-[#8B2E3A]" value={st.total.value} label="Total leads" stat={st.total} active={false} onClick={() => pickTab("all")} />
        <StatCard icon={Target} tile="bg-emerald-50 text-emerald-600" value={st.engaged.value} label="Engaged leads" stat={st.engaged} active={tab === "engaged"} onClick={() => pickTab(tab === "engaged" ? "all" : "engaged")} />
        <StatCard icon={UserCheck} tile="bg-blue-50 text-blue-600" value={st.interested.value} label="Interested leads" stat={st.interested} active={tab === "interested"} onClick={() => pickTab(tab === "interested" ? "all" : "interested")} />
        <StatCard icon={Ban} tile="bg-rose-50 text-rose-500" value={st.notInterested.value} label="Not interested" stat={st.notInterested} invert active={tab === "not_interested"} onClick={() => pickTab(tab === "not_interested" ? "all" : "not_interested")} />
        <StatCard icon={CalendarDays} tile="bg-blue-50 text-blue-600" value={st.meetings.value} label="Converted to meetings" stat={st.meetings} active={tab === "meeting"} onClick={() => pickTab(tab === "meeting" ? "all" : "meeting")} />
      </div>

      <div className="flex flex-wrap items-center gap-2.5 mb-4">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => pickTab(t.key)}
            className={cx("h-10 px-5 rounded-full text-[13.5px] font-semibold border transition-colors",
              tab === t.key ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)] shadow-sm" : "bg-white border-slate-200 text-slate-700 hover:border-slate-300")}>
            {t.label} ({tabCount(t.key).toLocaleString()})
          </button>
        ))}
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5">
          <label className="flex items-center gap-2 h-[52px] px-3.5 rounded-xl border border-slate-200 bg-white grow basis-[300px] min-w-[260px] max-w-[460px] focus-within:border-[#8B2E3A]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-400 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, account or title"
              className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            {q && <button type="button" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={14} /></button>}
          </label>
          <LabeledSelect label="Account" value={account} options={data.options.account} onChange={reset(setAccount)} width={136} searchable />
          <LabeledSelect label="Industry" value={industry} options={data.options.industry} onChange={reset(setIndustry)} width={124} />
          <LabeledSelect label="Lead status" value={status} options={data.options.status} onChange={reset(setStatus)} width={128} />
          <LabeledSelect label="Source" value={source} options={data.options.source} onChange={reset(setSource)} width={116} />
          {data.head && data.projects.length > 1 && (
            <LabeledSelect label="SDR" value={workspace} allLabel="All SDRs" options={data.projects.map((p) => ({ value: p.id, label: p.clientName }))} onChange={reset(setWorkspace)} width={136} />
          )}
          <LabeledSelect label="Assigned to" value={owner} options={ownerOptions} onChange={reset(setOwner)} allLabel="Everyone" width={128} />
          <MoreFilters location={location} setLocation={reset(setLocation)} locations={data.options.location}
            hasPhone={hasPhone} setHasPhone={reset(setHasPhone)} hasLinkedin={hasLinkedin} setHasLinkedin={reset(setHasLinkedin)}
            inCampaign={inCampaign} setInCampaign={reset(setInCampaign)} />
          <div className="flex-1" />
          {anyFilter && (
            <button type="button" onClick={clearAll} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 px-1">
              <X size={13} /> Clear
            </button>
          )}
          <button type="button" onClick={() => exportLeads()} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0">
            <Download size={16} /> Export
          </button>
        </div>

        {selected.length > 0 && (
          <div className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#E9C3C8] bg-[#FDF8F9] px-3.5 py-2">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            <EnrichButton leads={selected.map((l) => ({ id: `${l.projectId}:${l.id}`, name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, projectId: l.projectId, email: l.email, phone: l.phone }))} />
            {canCampaign && <BulkBtn icon={Send} onClick={() => openCampaign(selected)}>Add to campaign</BulkBtn>}
            <BulkBtn icon={Download} onClick={() => exportLeads(selected)}>Export</BulkBtn>
            <BulkBtn icon={Trash2} danger onClick={() => askDelete(selected)}>Delete</BulkBtn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        <div className={cx("overflow-x-auto transition-opacity", loading && loaded && "opacity-60")}>
          <table className="w-full min-w-[1360px] text-[13px]">
            <thead>
              <tr className="text-left text-[12.5px] font-semibold text-slate-500 border-y border-slate-200 bg-slate-50/70">
                <th className="pl-4 pr-2 py-3 w-10"><SelectBox noun="people" rows={rows} total={data.filteredTotal} max={10000} load={firstOf} isPicked={(r) => checked.has(r.id)} count={checked.size}
                    onPick={(list, replace) => setChecked((m) => { const n = new Map(replace ? [] : m); for (const r of list) n.set(r.id, r); return n; })} onClear={() => setChecked(new Map())} /></th>
                {["Lead name", "Account name", "Title", "Company", "Industry", "Location", "LinkedIn", "Email", "Phone", "Status", "Owner"].map((h) => (
                  <th key={h} className="px-3 py-3 font-semibold whitespace-nowrap">{h}</th>
                ))}
                <th className="px-3 py-3 font-semibold text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loaded && Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}><td colSpan={13} className="px-4 py-4"><div className="h-6 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
              ))}
              {loaded && rows.length === 0 && live && data.stats.total.value === 0 && (
                <tr><td colSpan={13} className="px-4 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No leads yet</p>
                  <p className="text-[13px] text-slate-500 mt-1">Import or add leads to start working real contacts.</p>
                  <button type="button" onClick={() => setModal("import")} className="mt-3 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Import leads</button>
                </td></tr>
              )}
              {loaded && rows.length === 0 && !(live && data.stats.total.value === 0) && (
                <tr><td colSpan={13} className="px-4 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No leads match these filters</p>
                  <p className="text-[13px] text-slate-500 mt-1">{owner === "me" ? "Showing leads assigned to you. " : ""}Try another search or <button type="button" onClick={clearAll} className="text-[#8B2E3A] font-semibold">clear all filters</button>.</p>
                </td></tr>
              )}
              {rows.map((l) => (
                <tr key={l.id} className={cx("hover:bg-slate-50/70", checked.has(l.id) && "bg-[#FDF8F9]")}>
                  <td className="pl-4 pr-2 py-3">
                    <input type="checkbox" className="w-4 h-4 accent-[var(--select)] align-middle" checked={checked.has(l.id)} aria-label={`Select ${l.name}`}
                      onChange={(e) => setChecked((p) => { const n = new Map(p); if (e.target.checked) n.set(l.id, l); else n.delete(l.id); return n; })} />
                  </td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-[30px] h-[30px] rounded-full bg-slate-100 border border-slate-200 text-slate-500 grid place-items-center shrink-0" aria-hidden><UserRound size={15} strokeWidth={1.75} /></span>
                      <span className="font-medium text-slate-800 truncate max-w-[150px]" title={l.name}>{l.name}</span>
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    {l.accountDomain ? (
                      <Link href={accountHref(l)} className="flex items-center gap-2 min-w-0 group">
                        <Logo domain={l.accountDomain} name={l.accountName} size={24} rounded="rounded-md" />
                        <span className="truncate max-w-[140px] text-slate-800 group-hover:text-[#8B2E3A]" title={l.accountName}>{l.accountName}</span>
                      </Link>
                    ) : <span className="text-slate-700">{l.accountName || "—"}</span>}
                  </td>
                  <td className="px-3 py-3 text-slate-700"><span className="block truncate max-w-[170px]" title={l.title}>{l.title || "—"}</span></td>
                  <td className="px-3 py-3 text-slate-500 whitespace-nowrap">{l.accountDomain || "—"}</td>
                  <td className="px-3 py-3 text-slate-700"><span className="block truncate max-w-[130px]" title={l.industry}>{l.industry || "—"}</span></td>
                  <td className="px-3 py-3 text-slate-700 whitespace-nowrap"><LocationCell country={l.country} location={l.location} /></td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {l.linkedin ? (
                      <a href={/^https?:/i.test(l.linkedin) ? l.linkedin : `https://${l.linkedin}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-slate-700 hover:text-[#0A66C2]">
                        <LinkedInGlyph size={17} /><span className="truncate max-w-[120px]">{handleOf(l.linkedin)}</span>
                      </a>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {l.email ? (
                      <a href={`mailto:${l.email}`} className="inline-flex items-center gap-2 text-slate-700 hover:text-blue-600">
                        <Mail size={16} className="text-blue-600 shrink-0" /><span className="truncate max-w-[190px]">{l.email}</span>
                      </a>
                    ) : <RevealContact kind="email" projectId={l.projectId} contact={{ name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain }} />}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {l.phone ? <button type="button" onClick={() => call(l)} className="text-slate-700 hover:text-[#8B2E3A] tabular-nums" title="Call with the dialer">{l.phone}</button> : <RevealContact kind="phone" projectId={l.projectId} contact={{ name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain }} />}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className={cx("inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold", STATUS_STYLE[l.status])}>{l.status}</span>
                  </td>
                  <td className="px-3 py-3"><span title={l.owner}><Avatar name={l.owner || data.me.name} size={30} /></span></td>
                  <td className="px-3 py-3 text-center">
                    <KebabMenu trigger={<Ellipsis size={18} />} items={[
                      { label: "View account", icon: Building2, onClick: () => router.push(accountHref(l)), hidden: !l.accountDomain },
                      { label: "Email", icon: Mail, onClick: () => { if (l.email) window.location.href = `mailto:${l.email}`; else say(false, "This lead has no email address."); } },
                      { label: "Call", icon: Phone, onClick: () => call(l) },
                      ...(canCampaign ? [{ label: "Add to campaign", icon: Send, onClick: () => openCampaign([l]) }] : []),
                      { label: "Copy email", icon: Copy, onClick: () => copyEmail(l) },
                      { label: "Delete lead", icon: Trash2, danger: true, onClick: () => askDelete([l]) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
          summary={`Showing ${from.toLocaleString()}–${to.toLocaleString()} of ${data.filteredTotal.toLocaleString()} leads`} />
      </section>

      {deleteLeads.length > 0 && (
        <DeleteLeadsModal actor={actor} rows={deleteLeads} onClose={() => setDeleteLeads([])}
          onDone={(m) => { setDeleteLeads([]); setChecked(new Map()); say(true, m); reload(); }} />
      )}
      {modal === "import" && <ImportLeadsModal actor={actor} projects={data.projects} head={!!data.head} onClose={() => setModal("")} onDone={(m) => { setModal(""); say(true, m); reload(); }} />}
      {modal === "single" && <AddLeadModal actor={actor} projects={data.projects} head={!!data.head} onClose={() => setModal("")} onDone={(m) => { setModal(""); say(true, m); reload(); }} />}
      {modal === "campaign" && <CampaignModal targets={campaignTargets} count={campaignLeads.length} noun="lead" onClose={() => setModal("")} onPick={pushToCampaign} />}
      {toastNode}
      {creditExport.modal}
    </div>
  );
}

function BulkBtn({ icon: Icon, onClick, children, danger }: { icon: React.ComponentType<{ size?: number }>; onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border bg-white text-[12.5px] font-semibold", danger ? "border-rose-200 text-rose-600 hover:bg-rose-50" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
      <Icon size={14} />{children}
    </button>
  );
}

function ImportLeadsModal({ actor, projects, onClose, onDone, head = false }: { actor: string; projects: Array<{ id: string; clientName: string }>; onClose: () => void; onDone: (m: string) => void; head?: boolean }) {
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0].id : "");
  const [opened, setOpened] = useState(projects.length === 1);
  const [uploading, setUploading] = useState(false);
  const [flash, setFlash] = useState("");
  const [err, setErr] = useState("");

  async function upload(file: File, columnsJson?: string, mappingJson?: string) {
    setErr(""); setFlash(""); setUploading(true);
    const fd = new FormData();
    fd.set("actor", actor); fd.set("projectId", projectId); fd.set("file", file);
    if (columnsJson) fd.set("columnsJson", columnsJson);
    if (mappingJson) fd.set("mappingJson", mappingJson);
    const r = await fetch("/api/sdr/leads/upload", { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setUploading(false);
    if (!r?.ok) { setErr(j.error || "Upload failed. Try again."); return; }
    const msg = `Imported ${j.uploaded ?? 0} lead${j.uploaded === 1 ? "" : "s"}${j.rejectedMandatory ? `, ${j.rejectedMandatory} missing required fields` : ""}.`;
    setFlash(msg);
    onDone(msg);
  }

  if (opened && projectId) {
    const name = projects.find((p) => p.id === projectId)?.clientName || "";
    return (
      <SheetTemplateModal kind="leads" projectId={projectId} actorEmail={actor} clientName={name}
        onClose={onClose} onUpload={upload} uploading={uploading} uploadFlash={flash} uploadError={err} />
    );
  }

  return (
    <Modal title="Import leads" subtitle={head ? "Choose which SDR workspace these leads are for. You'll set the format and match your columns next." : "Choose which client these leads are for. You'll set the format and match your columns next."} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => { if (projects.length === 0) { setErr(head ? "No SDR workspaces yet. Add SDRs in Team settings first." : "No client is assigned to you yet. Ask your SDR head to assign one."); return; } if (!projectId) { setErr(head ? "Choose which SDR workspace these leads are for." : "Choose which client these leads are for."); return; } setOpened(true); }} busy={false}>Continue</PrimaryBtn></>}>
      <div className="space-y-4">
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={head ? "SDR workspace" : "Client"} />
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}

function AddLeadModal({ actor, projects, onClose, onDone, head = false }: { actor: string; projects: Array<{ id: string; clientName: string }>; onClose: () => void; onDone: (m: string) => void; head?: boolean }) {
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0].id : "");
  const [f, setF] = useState({ firstName: "", lastName: "", email: "", title: "", company: "", domain: "", linkedin: "", phone: "", location: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    if (projects.length === 0) { setErr(head ? "No SDR workspaces yet. Add SDRs in Team settings first." : "No client is assigned to you yet. Ask your SDR head to assign one."); return; }
    if (!projectId) { setErr(head ? "Choose which SDR workspace this lead is for." : "Choose which client this lead is for."); return; }
    if (!f.firstName.trim() && !f.lastName.trim()) { setErr("Enter the lead's name."); return; }
    if (!f.email.trim() && !f.linkedin.trim()) { setErr("Add a work email or a LinkedIn profile."); return; }
    setBusy(true);
    const r = await fetch("/api/sdr/leads/create", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, projectId, ...f }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error || "Couldn't add the lead. Try again."); return; }
    onDone(`${`${f.firstName} ${f.lastName}`.trim()} added to your leads.`);
  }

  return (
    <Modal title="Add a lead" onClose={onClose} width={560}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => submit()} busy={busy}>Add lead</PrimaryBtn></>}>
      <form onSubmit={submit} className="grid grid-cols-1 @min-[400px]:grid-cols-2 gap-3.5">
        <div className="@min-[400px]:col-span-2"><ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={head ? "SDR workspace" : "Client"} /></div>
        <Field label="First name *"><input className={inputCls} value={f.firstName} onChange={set("firstName")} placeholder="Divya" /></Field>
        <Field label="Last name"><input className={inputCls} value={f.lastName} onChange={set("lastName")} placeholder="Patel" /></Field>
        <Field label="Work email"><input className={inputCls} type="email" value={f.email} onChange={set("email")} placeholder="divya@acme.com" /></Field>
        <Field label="Job title"><input className={inputCls} value={f.title} onChange={set("title")} placeholder="Head of Growth" /></Field>
        <Field label="Company"><input className={inputCls} value={f.company} onChange={set("company")} placeholder="Acme Corp" /></Field>
        <Field label="Company domain" hint="Taken from the email when left empty"><input className={inputCls} value={f.domain} onChange={set("domain")} placeholder="acme.com" /></Field>
        <Field label="LinkedIn URL"><input className={inputCls} value={f.linkedin} onChange={set("linkedin")} placeholder="linkedin.com/in/divya-patel" /></Field>
        <Field label="Phone"><input className={inputCls} value={f.phone} onChange={set("phone")} placeholder="+91 98765 43210" /></Field>
        <div className="@min-[400px]:col-span-2"><Field label="Location"><input className={inputCls} value={f.location} onChange={set("location")} placeholder="Bengaluru, India" /></Field></div>
        {err && <p className="@min-[400px]:col-span-2 text-[12.5px] text-rose-600">{err}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
