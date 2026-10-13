"use client";

import Link from "next/link";
import { PageLoader } from "@/components/page-loader";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight, Building2, CalendarDays, ChevronDown, Download, ExternalLink, Flame, Plus, Radio, Star, Target,
  Upload, Users, X, MoreHorizontal, Briefcase, CircleDollarSign, Layers,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import {
  Avatar, Badge, Button, Page, PageHeader, Pagination, SearchBox, SelectPill, Table, Td, cx, type Tone,
} from "@/components/enterprise/head/kit";
import { Logo, useHeadAccounts } from "@/components/enterprise/head/accounts/data";
import HeadAccountImport from "@/components/enterprise/head/accounts/head-import";
import { DEMO_SDR_OPTIONS, type AccountStatus, type HeadAccount, type Intent } from "@/lib/enterprise/head-demo-accounts";

const STATUS_TONE: Record<AccountStatus, Tone> = {
  "In Outreach": "blue", New: "green", "Meeting Booked": "green", "Not Started": "slate", Nurturing: "teal",
};
const STATUSES: AccountStatus[] = ["In Outreach", "New", "Meeting Booked", "Nurturing", "Not Started"];

export function IntentBadge({ intent }: { intent: Intent }) {
  const tone: Tone = intent === "High" ? "red" : intent === "Medium" ? "orange" : "slate";
  const Icon = intent === "High" ? Flame : intent === "Medium" ? Star : Flame;
  return (
    <span className={cx("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] font-semibold",
      tone === "red" ? "bg-rose-50 text-rose-600" : tone === "orange" ? "bg-orange-50 text-orange-500" : "bg-slate-50 text-slate-500")}>
      <Icon size={13} strokeWidth={2.2} />{intent}
    </span>
  );
}

export function StatusBadge({ status }: { status: AccountStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{status}</Badge>;
}

const ALL = "All";

function SidePanel({ account, sdrs, demo, onClose }: { account: HeadAccount; sdrs: string[]; demo: boolean; onClose: () => void }) {
  const [tab, setTab] = useState("Overview");
  const [owner, setOwner] = useState(account.sdr || "Unassigned");
  const [status, setStatus] = useState<string>(account.status);
  const [tags, setTags] = useState<string[]>(account.tags.length ? account.tags : demo ? ["Enterprise"] : []);
  const [adding, setAdding] = useState("");
  const [assignTo, setAssignTo] = useState(account.sdr || sdrs[0] || "");
  const [assigned, setAssigned] = useState("");
  const [priority, setPriority] = useState(false);
  const detailHref = `/accounts/${encodeURIComponent(account.domain)}${account.projectId ? `?p=${encodeURIComponent(account.projectId)}` : ""}`;
  const ICON = { Hiring: Briefcase, Funding: CircleDollarSign, "Tech Stack": Layers, Expansion: Building2, Layoffs: Users };
  return (
    <aside className="w-full min-w-0 bg-white rounded-2xl border border-slate-200/80 p-5 self-start sticky top-4">
      <div className="flex items-start gap-3">
        <Logo domain={account.domain} name={account.name} size={56} rounded="rounded-2xl" />
        <div className="min-w-0 flex-1">
          <p className="text-[20px] font-bold text-slate-900 truncate">{account.name}</p>
          <a href={`https://${account.domain}`} target="_blank" rel="noreferrer" className="text-[13px] text-slate-500 underline underline-offset-2">{account.domain}</a>
        </div>
        <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="flex justify-end -mt-2">
        <Link href={detailHref} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 underline underline-offset-2"><ExternalLink size={13} /> See Details</Link>
      </div>
      <div className="flex items-center gap-5 border-b border-slate-200 mt-3 text-[13.5px]">
        {["Overview", "Intent Signals", `Leads (${account.leads})`, "Activity"].map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={cx("relative pb-2.5", tab === t ? "text-[#C94C1E] font-semibold" : "text-slate-600")}>
            {t}{tab === t && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#C94C1E]" />}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <div className="pt-4 space-y-4">
          <div className="grid grid-cols-2 gap-4 text-[13px]">
            <div><p className="text-slate-500">Industry</p><p className="text-slate-800 font-medium mt-0.5">{account.industry}</p></div>
            <div><p className="text-slate-500">Employees</p><p className="text-slate-800 font-medium mt-0.5">{account.employees}</p></div>
            <div><p className="text-slate-500">Headquarters</p><p className="text-slate-800 font-medium mt-0.5">{account.headquarters}</p></div>
            <div>
              <p className="text-slate-500">Account Owner</p>
              <div className="mt-1"><SelectPill value={owner} options={["Unassigned", ...sdrs]} onChange={setOwner} /></div>
            </div>
            <div>
              <p className="text-slate-500">Account Status</p>
              <div className="mt-1 w-40"><SelectPill value={status} options={STATUSES} onChange={setStatus} /></div>
            </div>
          </div>
          <div>
            <p className="text-[13px] text-slate-500 mb-1.5">Tags</p>
            <div className="flex flex-wrap items-center gap-2">
              {tags.map((t) => <span key={t} className="px-2.5 py-1 rounded-lg bg-[#FEF3EE] text-[#C94C1E] text-[12.5px] font-medium">{t}</span>)}
              <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="+"
                onKeyDown={(e) => { if (e.key === "Enter" && adding.trim()) { setTags((p) => Array.from(new Set([...p, adding.trim()]))); setAdding(""); } }}
                className="w-16 h-7 px-2 rounded-full border border-slate-200 text-[12px] focus:outline-none focus:border-[#C94C1E]" />
            </div>
          </div>
          <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3.5">
            <div className="flex items-center gap-2">
              <Flame size={15} className="text-[#C94C1E]" />
              <span className="text-[13.5px] font-semibold text-slate-800">Intent Signals</span>
              <Badge tone={account.intent === "High" ? "red" : account.intent === "Medium" ? "orange" : "slate"}>{account.intent} Intent</Badge>
              <button type="button" onClick={() => setTab("Intent Signals")} className="ml-auto text-[12.5px] text-[#C94C1E] underline">View all</button>
            </div>
            <p className="text-[12px] text-slate-500 underline mt-1 ml-6">{account.signals.length} recent signal{account.signals.length === 1 ? "" : "s"}</p>
            <div className="mt-3 space-y-2 bg-white rounded-lg p-3">
              {account.signals.length === 0 && <p className="text-[12.5px] text-slate-500">No live signals yet.</p>}
              {account.signals.slice(0, 3).map((s, i) => {
                const Icon = ICON[s.kind] || Radio;
                return (
                  <div key={i} className="flex items-start gap-2 text-[12.5px]">
                    <Icon size={13} className="text-slate-600 mt-0.5 shrink-0" />
                    <span className="w-20 shrink-0 font-semibold text-slate-700">{s.kind}</span>
                    <span className="text-slate-600">{s.text}{s.when ? ` (${s.when})` : ""}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-[14px] font-semibold text-slate-800 mb-2">Assign to SDR</p>
            {(sdrs.length || demo)
              ? <SelectPill value={assignTo} options={sdrs.length ? sdrs : DEMO_SDR_OPTIONS} onChange={setAssignTo} />
              : <p className="text-[12.5px] text-slate-500">No SDRs in your team yet. Invite SDRs from Team Settings to assign accounts.</p>}
            <button type="button" disabled={!assignTo} onClick={() => { setAssigned(assignTo); setOwner(assignTo); }}
              className="mt-3 w-full h-11 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2">
              <ArrowRight size={16} /> {assigned ? `Assigned to ${assigned}` : "Assign Account"}
            </button>
            <button type="button" onClick={() => setPriority((p) => !p)}
              className={cx("mt-2.5 w-full h-11 rounded-xl text-[14px] font-semibold inline-flex items-center justify-center gap-2",
                priority ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-[#FEF3EE] text-[#C94C1E]")}>
              <Star size={16} className={priority ? "fill-amber-400 text-amber-500" : ""} /> {priority ? "Priority Account" : "Mark as Priority Account"}
            </button>
          </div>
        </div>
      )}
      {tab === "Intent Signals" && (
        <ul className="pt-4 space-y-3">
          {account.signals.length === 0 && <li className="text-[13px] text-slate-500">No live signals yet.</li>}
          {account.signals.map((s, i) => (
            <li key={i} className="flex items-start gap-3 text-[13px]">
              <span className="w-2 h-2 rounded-full bg-[#C94C1E] mt-1.5" />
              <div><p className="font-semibold text-slate-800">{s.kind}</p><p className="text-slate-600">{s.text}</p><p className="text-[12px] text-slate-400">{s.when}</p></div>
            </li>
          ))}
        </ul>
      )}
      {tab.startsWith("Leads") && (
        <div className="pt-4 text-[13px] text-slate-600">
          <p>{account.leads} contacts mapped to this account.</p>
          <Link href={detailHref} className="inline-flex items-center gap-1 mt-2 text-[#C94C1E] font-semibold">Open account <ArrowRight size={13} /></Link>
        </div>
      )}
      {tab === "Activity" && (
        <ul className="pt-4 space-y-3 text-[13px]">
          <li className="flex gap-2"><span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5" /><span>Last activity {account.lastActivity}</span></li>
          {account.campaign && <li className="flex gap-2"><span className="w-2 h-2 rounded-full bg-blue-500 mt-1.5" /><span>In campaign {account.campaign}</span></li>}
          {account.sdr && <li className="flex gap-2"><span className="w-2 h-2 rounded-full bg-violet-500 mt-1.5" /><span>Owned by {account.sdr}</span></li>}
        </ul>
      )}
    </aside>
  );
}

export default function HeadAccountsPage() {
  const { user } = useAuth();
  const params = useSearchParams();
  const [dataVersion, setDataVersion] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const demo = isDemoCompanyUser(user);
  const data = useHeadAccounts(user?.email || "", dataVersion, demo);
  const [tab, setTab] = useState<"total" | "new">("total");
  const [q, setQ] = useState(params.get("q") || "");
  const [industry, setIndustry] = useState(ALL);
  const [intent, setIntent] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [sdr, setSdr] = useState(ALL);
  const [campaign, setCampaign] = useState(ALL);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  const PER = 10;

  const options = useMemo(() => {
    const uniq = (xs: string[]) => [ALL, ...Array.from(new Set(xs.filter((x) => x && x !== "—"))).sort()];
    return {
      industry: uniq(data.accounts.map((a) => a.industry)),
      sdr: uniq([...data.accounts.map((a) => a.sdr), ...data.sdrs]),
      campaign: uniq(data.accounts.map((a) => a.campaign)),
    };
  }, [data.accounts, data.sdrs]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.accounts.filter((a) => {
      if (tab === "new" && !a.isNew) return false;
      if (needle && !`${a.name} ${a.domain} ${a.industry}`.toLowerCase().includes(needle)) return false;
      if (industry !== ALL && a.industry !== industry) return false;
      if (intent !== ALL && a.intent !== intent) return false;
      if (status !== ALL && a.status !== status) return false;
      if (sdr !== ALL && a.sdr !== sdr) return false;
      if (campaign !== ALL && a.campaign !== campaign) return false;
      return true;
    });
  }, [data.accounts, tab, q, industry, intent, status, sdr, campaign]);

  const pages = Math.max(1, Math.ceil((data.live ? rows.length : Math.max(rows.length, data.totals.total)) / PER));
  const shown = rows.slice((page - 1) * PER, page * PER).length ? rows.slice((page - 1) * PER, page * PER) : rows.slice(0, PER);
  const current = shown.find((a) => a.domain === selected) || (selected === null ? shown[0] : undefined);
  const t = data.totals;
  const totalShown = data.live ? rows.length : t.total;

  function exportCsv() {
    const head = ["Account", "Domain", "Industry", "Intent", "Status", "Assigned SDR", "Campaign", "Last Activity"];
    const lines = [head, ...rows.map((a) => [a.name, a.domain, a.industry, a.intent, a.status, a.sdr, a.campaign, a.lastActivity])]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "accounts.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  if (data.loading) return <Page><PageLoader variant="cards" /></Page>;
  return (
    <Page>
      <PageHeader
        icon={Building2}
        tone="orange"
        title="Accounts"
        subtitle="Track your target accounts, monitor lead progression and assign them to the right SDRs."
        quote="Pipeline starts with the right accounts."
        right={
          <div className="relative">
            <button type="button" onClick={() => setAddOpen((o) => !o)}
              className="inline-flex items-center gap-2 h-11 pl-4 pr-3 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold">
              <Plus size={16} /> Add Accounts <span className="w-px h-5 bg-white/30 mx-1" /><ChevronDown size={15} />
            </button>
            {addOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30">
                <Link href="/signals" className="block px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">From Live Signals</Link>
                <button type="button" onClick={() => { setAddOpen(false); setImportOpen(true); }} className="block w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Import CSV / Excel</button>
                <button type="button" onClick={() => setAddOpen(false)} className="block w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Add a single account</button>
              </div>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-4 gap-4 mb-5">
        {[
          { icon: Building2, tone: "orange" as Tone, label: "Total Accounts", value: t.total.toLocaleString(), sub: t.totalDelta ? <span className="text-emerald-600 font-semibold">↑ {t.totalDelta}% from last week</span> : "across your team" },
          { icon: Users, tone: "blue" as Tone, label: "Accounts with Leads", value: t.withLeads.toLocaleString(), sub: `${t.total ? Math.round((t.withLeads / t.total) * 100) : 0}% of total` },
          { icon: Target, tone: "red" as Tone, label: "High Intent Accounts", value: t.highIntent.toLocaleString(), sub: t.highIntentDelta ? <span className="text-emerald-600 font-semibold">↑ {t.highIntentDelta}% from last week</span> : "scored from live signals" },
          { icon: CalendarDays, tone: "orange" as Tone, label: "Meetings Booked", value: t.meetingsBooked.toLocaleString(), sub: `${t.total ? ((t.meetingsBooked / t.total) * 100).toFixed(1) : 0}% of total` },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200/80 px-4 py-4 flex items-center gap-4 min-w-0">
              <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", k.tone === "blue" ? "bg-blue-50 text-blue-600" : k.tone === "red" ? "bg-rose-50 text-rose-500" : "bg-orange-50 text-[#C94C1E]")}><Icon size={22} strokeWidth={1.7} /></span>
              <div className="min-w-0">
                <p className="text-[13px] text-slate-600 truncate">{k.label}</p>
                <p className="text-[24px] font-bold text-slate-900 leading-tight truncate">{k.value}</p>
                <p className="text-[12.5px] text-slate-500 truncate">{k.sub}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-end justify-between gap-4 border-b border-slate-200 mb-4">
        <div className="flex items-center gap-8">
          {([["total", "Total Accounts"], ["new", `New Accounts (${t.newAccounts.toLocaleString()})`]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => { setTab(k); setPage(1); }}
              className={cx("relative pb-3 text-[15px] font-semibold whitespace-nowrap", tab === k ? "text-[#C94C1E]" : "text-slate-600")}>
              {label}{tab === k && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#C94C1E]" />}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 pb-2.5">
          <Button icon={Upload} onClick={() => setImportOpen(true)}>Import</Button>
          <Button icon={Download} onClick={exportCsv}>Export</Button>
        </div>
      </div>

      <div className={cx("grid grid-cols-1 gap-4 items-start", current && "@min-[1180px]:grid-cols-[minmax(0,1fr)_340px]")}>
        <div className="min-w-0 bg-white rounded-2xl border border-slate-200/80 p-4">
          <div className="flex items-center gap-2.5 flex-wrap mb-3">
            <SearchBox placeholder="Search accounts by name, domain, industry..." value={q} onChange={(v) => { setQ(v); setPage(1); }} className={cx("flex-1 min-w-[220px]", current && "basis-full")} />
            <SelectPill value={industry === ALL ? "Industry" : industry} options={options.industry} onChange={(v) => { setIndustry(v); setPage(1); }} />
            <SelectPill value={intent === ALL ? "Intent Level" : intent} options={[ALL, "High", "Medium", "Low"]} onChange={(v) => { setIntent(v); setPage(1); }} />
            <SelectPill value={status === ALL ? "Account Status" : status} options={[ALL, ...STATUSES]} onChange={(v) => { setStatus(v); setPage(1); }} />
            <SelectPill value={sdr === ALL ? "Assigned SDR" : sdr} options={options.sdr} onChange={(v) => { setSdr(v); setPage(1); }} />
            <SelectPill value={campaign === ALL ? "Campaign" : campaign} options={options.campaign} onChange={(v) => { setCampaign(v); setPage(1); }} />
          </div>
          <Table head={[
            <input key="c" type="checkbox" className="w-4 h-4 accent-[#C94C1E]" checked={shown.length > 0 && shown.every((a) => checked.has(a.domain))}
              onChange={(e) => setChecked(e.target.checked ? new Set(shown.map((a) => a.domain)) : new Set())} />,
            "Account", "Industry", "Intent Level", "Status", "Assigned SDR", "Campaigns", "Last Activity", "Actions",
          ]}>
            {data.loading && shown.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-10 text-center text-slate-400">Loading accounts…</td></tr>
            )}
            {!data.loading && shown.length === 0 && data.accounts.length > 0 && (
              <tr><td colSpan={9} className="px-3 py-10 text-center text-slate-400">No accounts match these filters.</td></tr>
            )}
            {!data.loading && data.accounts.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-14 text-center">
                <p className="text-[15px] font-semibold text-slate-800">No accounts yet</p>
                <p className="mt-1 text-[13px] text-slate-500">Import your target accounts to start assigning them to SDRs and tracking intent.</p>
                <button type="button" onClick={() => setImportOpen(true)}
                  className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold">
                  <Upload size={15} /> Import CSV / Excel
                </button>
              </td></tr>
            )}
            {shown.map((a) => (
              <tr key={a.domain + a.projectId} onClick={() => setSelected(a.domain)}
                className={cx("cursor-pointer hover:bg-slate-50/80", current?.domain === a.domain && "bg-[#FEF3EE]/40")}>
                <Td><input type="checkbox" className="w-4 h-4 accent-[#C94C1E]" checked={checked.has(a.domain)} onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setChecked((p) => { const n = new Set(p); if (e.target.checked) n.add(a.domain); else n.delete(a.domain); return n; })} /></Td>
                <Td>
                  <span className="flex items-center gap-3">
                    <Logo domain={a.domain} name={a.name} size={36} />
                    <span><span className="block font-semibold text-slate-800">{a.name}</span><span className="block text-[12px] text-slate-500">{a.domain}</span></span>
                  </span>
                </Td>
                <Td>{a.industry}</Td>
                <Td><IntentBadge intent={a.intent} /></Td>
                <Td><StatusBadge status={a.status} /></Td>
                <Td>{a.sdr ? <span className="flex items-center gap-2"><Avatar name={a.sdr} size={28} />{a.sdr}</span> : <span className="flex items-center gap-2 text-slate-500"><span className="w-7 h-7 rounded-full bg-slate-100" />Unassigned</span>}</Td>
                <Td>{a.campaign || "-"}</Td>
                <Td><span className="flex items-center gap-2"><span className={cx("w-2 h-2 rounded-full", a.lastActivityRecent ? "bg-emerald-500" : "bg-slate-300")} />{a.lastActivity}</span></Td>
                <Td><button type="button" onClick={(e) => e.stopPropagation()} className="p-1 rounded text-slate-500 hover:bg-slate-100"><MoreHorizontal size={18} /></button></Td>
              </tr>
            ))}
          </Table>
          <Pagination page={page} pages={pages} onChange={setPage}
            summary={`Showing ${shown.length ? (page - 1) * PER + 1 : 0}–${(page - 1) * PER + shown.length} of ${totalShown.toLocaleString()} accounts`} />
        </div>

        {current && <SidePanel key={current.domain} account={current} demo={demo} sdrs={options.sdr.filter((s) => s !== ALL)} onClose={() => setSelected("")} />}
      </div>
      {importOpen && <HeadAccountImport actorEmail={user?.email || ""} onClose={() => setImportOpen(false)} onDone={() => { setDataVersion((v) => v + 1); window.setTimeout(() => setDataVersion((v) => v + 1), 5000); }} />}
    </Page>
  );
}

