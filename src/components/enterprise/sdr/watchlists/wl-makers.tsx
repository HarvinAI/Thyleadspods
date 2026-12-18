"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown, Copy, Download, ExternalLink, Eye, Filter, Info, Loader2, MapPin, Pencil, Search, Send, SquareCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, SelectPill, cx } from "@/components/enterprise/head/kit";
import type { Icp } from "@/lib/enterprise/sdr-watchlist-icp";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import {
  Checkbox, FitPill, Kebab, LinkedInGlyph, Logo, Pager, Popover, SortHead, Stepper, WlTitle, downloadCsv, icpKey, readError, readSession, useToast,
} from "./ui";

type Contact = {
  key: string; projectId: string; leadId: string; name: string; firstName: string; lastName: string; title: string;
  email: string; linkedin: string; location: string; domain: string; company: string; accountRef: string;
  seniority: string; fit: number; signals: string[];
  fields?: Record<string, string | number>;
};
type Facet = Array<{ value: string; count: number }>;
type Campaign = { id: string; name: string; status: string; projectId: string; client: string };

const SIGNAL_DOT: Record<string, string> = { Hiring: "#22C55E", "Tech stack": "#8B5CF6", Funding: "#F59E0B", Expansion: "#3B82F6", News: "#EC4899" };
const ALL = { title: "All titles", seniority: "All seniority levels", location: "All locations", account: "All accounts" };

export const CAMPAIGN_SEED_KEY = "sdr:campaign-seed";

export default function WatchlistMakers({ id }: { id: string }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const [icpOverride] = useState<Icp | null>(() => readSession<Icp | null>(icpKey(id), null));
  const [meta, setMeta] = useState<{ name: string; starred: boolean; count: number } | null>(null);
  const [icp, setIcp] = useState<Icp | null>(null);
  const [demo, setDemo] = useState(false);
  const [rows, setRows] = useState<Contact[]>([]);
  const [total, setTotal] = useState(0);
  const [matched, setMatched] = useState(0);
  const [facets, setFacets] = useState<{ titles: Facet; seniorities: Facet; locations: Facet; accounts: Facet }>({ titles: [], seniorities: [], locations: [], accounts: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [title, setTitle] = useState(ALL.title);
  const [seniority, setSeniority] = useState(ALL.seniority);
  const [location, setLocation] = useState(ALL.location);
  const [account, setAccount] = useState(ALL.account);
  const [withEmail, setWithEmail] = useState(false);
  const [withLinkedin, setWithLinkedin] = useState(false);
  const [minFit, setMinFit] = useState(0);
  const [signal, setSignal] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [sort, setSort] = useState("fit");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [selected, setSelected] = useState<Map<string, Contact>>(new Map());
  const [campOpen, setCampOpen] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [pushing, setPushing] = useState("");
  const [exporting, setExporting] = useState(false);
  const [toastNode, toast] = useToast();

  useEffect(() => { const t = window.setTimeout(() => { setQd(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const filters = useMemo(() => ({
    q: qd,
    title: title === ALL.title ? "" : title,
    seniority: seniority === ALL.seniority ? "" : seniority,
    location: location === ALL.location ? "" : location,
    account: account === ALL.account ? "" : account,
    withEmail, withLinkedin, minFit, signal, sort, dir,
  }), [qd, title, seniority, location, account, withEmail, withLinkedin, minFit, signal, sort, dir]);

  const post = useCallback(async (extra: Record<string, unknown>) => {
    const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}/makers`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, icp: DATA_BUILDING_ONLY ? {} : icpOverride || undefined, ...filters, ...extra }),
    });
    if (!r.ok) throw Object.assign(new Error(await readError(r, "Couldn't load decision makers. Try again.")), { status: r.status });
    return r.json();
  }, [actor, id, icpOverride, filters]);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const j = await post({ page, limit });
      setMeta(j.watchlist);
      setIcp(j.icp);
      setDemo(!!j.demo);
      setRows(j.rows || []);
      setTotal(Number(j.total) || 0);
      setMatched(Number(j.matched) || 0);
      setFacets(j.facets);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load decision makers. Try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, post, page, limit]);

  useEffect(() => { void load(); }, [load]);

  async function fetchAll(): Promise<Contact[]> {
    const j = await post({ all: true });
    return j.rows || [];
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const j = await post({ all: true });
      const columns: Array<{ key: string; label: string }> = j.columns || [];
      const every: Contact[] = j.rows || [];
      const list = selected.size > 0 ? every.filter((c) => selected.has(c.key)) : every;
      downloadCsv(`${(meta?.name || "watchlist").replace(/[^\w-]+/g, "_")}-decision-makers.csv`,
        ["Name", "First name", "Last name", "Title", "Seniority", "Company", "Domain", "Email", "Location", "LinkedIn", "Fit score", "Signals", ...columns.map((c) => c.label)],
        list.map((c) => [c.name, c.firstName, c.lastName, c.title, c.seniority, c.company, c.domain, c.email, c.location, c.linkedin, c.fit, c.signals.join("; "), ...columns.map((k) => c.fields?.[k.key] ?? "")]));
      toast(true, `Exported ${list.length} contact${list.length === 1 ? "" : "s"}`);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't export. Try again.");
    } finally {
      setExporting(false);
    }
  }

  async function openCampaigns() {
    setCampOpen((o) => !o);
    if (campaigns || !actor) return;
    try {
      const r = await fetch(`/api/sdr/watchlists/campaigns?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load campaigns. Try again."));
      const j = await r.json();
      setCampaigns(j.campaigns || []);
    } catch (e) {
      setCampaigns([]);
      toast(false, e instanceof Error ? e.message : "Couldn't load campaigns. Try again.");
    }
  }

  async function addToCampaign(c: Campaign) {
    if (selected.size === 0) { toast(false, "Select the contacts you want to add."); return; }
    setCampOpen(false);
    setPushing(c.id);
    try {
      const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}/enrol`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, campaignId: c.id, keys: Array.from(selected.keys()), icp: icpOverride || undefined }),
      });
      if (!r.ok) throw new Error(await readError(r, "Couldn't add contacts to the campaign. Try again."));
      const j = await r.json();
      const extra = [j.suppressed ? `${j.suppressed} suppressed` : "", j.noEmail ? `${j.noEmail} without email skipped` : ""].filter(Boolean).join(" · ");
      toast(true, `Adding ${j.submitted} contact${j.submitted === 1 ? "" : "s"} to ${j.campaign}${extra ? ` (${extra})` : ""}`);
      setSelected(new Map());
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't add contacts to the campaign. Try again.");
    } finally {
      setPushing("");
    }
  }

  function startNewCampaign() {
    if (selected.size === 0) { toast(false, "Select the contacts you want in the new campaign."); return; }
    const leads = Array.from(selected.values()).map((c) => ({
      email: c.email, first_name: c.firstName, last_name: c.lastName, company_name: c.company, title: c.title,
      linkedin_profile: c.linkedin, website: c.domain, location: c.location, projectId: c.projectId,
    }));
    try {
      window.sessionStorage.setItem(CAMPAIGN_SEED_KEY, JSON.stringify({ source: "watchlist", watchlistId: id, watchlistName: meta?.name || "", createdAt: Date.now(), leads }));
    } catch {
      toast(false, "Couldn't open the campaign builder with this selection. Try again.");
      return;
    }
    router.push("/campaigns?ch=email&new=1");
  }

  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "fit" || key === "seniority" ? "desc" : "asc"); }
    setPage(1);
  }
  function clearAll() {
    setQ(""); setTitle(ALL.title); setSeniority(ALL.seniority); setLocation(ALL.location); setAccount(ALL.account);
    setWithEmail(false); setWithLinkedin(false); setMinFit(0); setSignal(""); setPage(1);
  }

  const pageAll = rows.length > 0 && rows.every((r) => selected.has(r.key));
  const pageSome = rows.some((r) => selected.has(r.key));
  function togglePage() {
    setSelected((s) => { const n = new Map(s); for (const r of rows) { if (pageAll) n.delete(r.key); else n.set(r.key, r); } return n; });
  }
  function toggleOne(c: Contact) {
    setSelected((s) => { const n = new Map(s); if (n.has(c.key)) n.delete(c.key); else n.set(c.key, c); return n; });
  }
  async function selectAllMatching() {
    try {
      const all = await fetchAll();
      setSelected(new Map(all.map((c) => [c.key, c])));
      toast(true, `Selected ${all.length} contact${all.length === 1 ? "" : "s"}`);
    } catch (e) { toast(false, e instanceof Error ? e.message : "Couldn't select contacts. Try again."); }
  }

  const noIcp = !DATA_BUILDING_ONLY && !!icp && icp.titles.length === 0 && icp.categories.length === 0;
  const moreCount = (withEmail ? 1 : 0) + (withLinkedin ? 1 : 0) + (minFit ? 1 : 0) + (signal ? 1 : 0);
  const th = "px-3 py-3.5 text-left text-[12.5px] font-semibold text-slate-500 whitespace-nowrap";
  const opts = (all: string, f: Facet) => [all, ...f.map((x) => x.value)];

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
      {!DATA_BUILDING_ONLY && <Stepper step={4} watchlistId={id} />}
      <Link href={`/watchlists/${encodeURIComponent(id)}`} className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-3"><ArrowLeft size={16} />Back to watchlist</Link>

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 mb-5">
        <div className="min-w-0">
          {meta ? <WlTitle name={meta.name} count={meta.count} starred={meta.starred} onStar={() => {
            const next = !meta.starred;
            setMeta({ ...meta, starred: next });
            void fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, starred: next }) })
              .then(async (r) => { if (!r.ok) { setMeta((m) => (m ? { ...m, starred: !next } : m)); toast(false, await readError(r, "Couldn't update the star. Try again.")); } });
          }} /> : <div className="h-10" />}
          <p className="text-[15px] text-slate-500 mt-1.5">{loading && !meta ? (DATA_BUILDING_ONLY ? "Finding people…" : "Finding decision makers…") : DATA_BUILDING_ONLY ? `${matched.toLocaleString("en-US")} ${matched === 1 ? "person" : "people"} at the accounts in this watchlist.` : `${matched.toLocaleString("en-US")} decision maker${matched === 1 ? "" : "s"} match your Target Profile. Select contacts to add them to a campaign.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!DATA_BUILDING_ONLY && <Link href={`/watchlists/${encodeURIComponent(id)}?step=icp`} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 hover:bg-slate-50"><Pencil size={15} />Edit Target Profile</Link>}
          <button type="button" disabled={exporting} onClick={() => void exportCsv()} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}Export
          </button>
          {!DATA_BUILDING_ONLY && <>
          <div className="relative">
            <button type="button" onClick={() => void openCampaigns()} disabled={!!pushing}
              className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-[#8B2E3A] bg-white text-[14px] font-semibold text-[#8B2E3A] hover:bg-[#FAEFF1] disabled:opacity-60">
              {pushing && <Loader2 size={15} className="animate-spin" />}Add to Existing Campaign<ChevronDown size={16} />
            </button>
            <Popover open={campOpen} onClose={() => setCampOpen(false)} className="right-0 w-80 py-1.5 max-h-80 overflow-y-auto">
              <p className="px-3.5 py-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">{selected.size > 0 ? `Add ${selected.size} selected to…` : "Select contacts, then choose a campaign"}</p>
              {campaigns === null ? <div className="py-6 grid place-items-center text-slate-400"><Loader2 size={16} className="animate-spin" /></div>
                : campaigns.length === 0 ? <p className="px-3.5 py-4 text-[13px] text-slate-500">No live campaigns yet. Use New campaign instead.</p>
                  : campaigns.map((c) => (
                    <button key={c.id} type="button" onClick={() => void addToCampaign(c)} className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-800 truncate">{c.name}</span>
                        {c.client && <span className="block text-[11.5px] text-slate-500 truncate">{c.client}</span>}
                      </span>
                      <span className={cx("text-[11px] font-semibold px-2 py-0.5 rounded-md capitalize shrink-0", c.status === "active" ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500")}>{c.status || "draft"}</span>
                    </button>
                  ))}
            </Popover>
          </div>
          <button type="button" onClick={startNewCampaign} className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] shadow-sm"><Send size={16} />New campaign</button>
          </>}
        </div>
      </div>

      {demo && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">These are sample contacts. Build a watchlist from your own accounts to see real people.</div>}

      <div className="border-b border-slate-200 mb-4">
        <span className="relative inline-block px-5 pb-3 text-[15px] font-semibold text-[#8B2E3A]">
          {DATA_BUILDING_ONLY ? "People" : "Decision makers"} ({matched.toLocaleString("en-US")})
          <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px]">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, title, company or location" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
        </label>
        <SelectPill options={opts(ALL.title, facets.titles)} value={title} onChange={(v) => { setTitle(v); setPage(1); }} width={160} />
        <SelectPill options={opts(ALL.seniority, facets.seniorities)} value={seniority} onChange={(v) => { setSeniority(v); setPage(1); }} width={160} />
        <SelectPill options={opts(ALL.location, facets.locations)} value={location} onChange={(v) => { setLocation(v); setPage(1); }} width={170} />
        <SelectPill options={opts(ALL.account, facets.accounts)} value={account} onChange={(v) => { setAccount(v); setPage(1); }} width={170} />
        <div className="relative">
          <button type="button" onClick={() => setMoreOpen((o) => !o)} className={cx("inline-flex items-center gap-2 h-11 px-4 rounded-xl border bg-white text-[13.5px] font-semibold", moreCount ? "border-[#8B2E3A] text-[#8B2E3A]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            <Filter size={15} />More Filters{moreCount ? ` (${moreCount})` : ""}
          </button>
          <Popover open={moreOpen} onClose={() => setMoreOpen(false)} className="right-0 w-72 p-4">
            <label className="flex items-center gap-2.5 text-[13px] text-slate-700 mb-2.5 cursor-pointer"><Checkbox checked={withEmail} onChange={() => { setWithEmail((v) => !v); setPage(1); }} />Has email address</label>
            <label className="flex items-center gap-2.5 text-[13px] text-slate-700 mb-4 cursor-pointer"><Checkbox checked={withLinkedin} onChange={() => { setWithLinkedin((v) => !v); setPage(1); }} />Has LinkedIn profile</label>
            <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Minimum fit score</p>
            <div className="flex flex-wrap gap-2 mb-4">
              {[0, 60, 70, 80, 90].map((v) => (
                <button key={v} type="button" onClick={() => { setMinFit(v); setPage(1); }} className={cx("h-8 px-3 rounded-lg border text-[12.5px] font-medium", minFit === v ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{v ? `${v}+` : "Any"}</button>
              ))}
            </div>
            <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Account signal</p>
            <div className="flex flex-wrap gap-2">
              {["", "Hiring", "Funding", "Tech stack", "Expansion", "News"].map((v) => (
                <button key={v || "any"} type="button" onClick={() => { setSignal(v); setPage(1); }} className={cx("h-8 px-3 rounded-lg border text-[12.5px] font-medium", signal === v ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{v || "Any"}</button>
              ))}
            </div>
          </Popover>
        </div>
        <button type="button" onClick={clearAll} className="h-11 px-2 text-[14px] font-semibold text-[#8B2E3A] hover:underline">Clear all</button>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] min-w-[1120px]">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pl-5 pr-2 py-3.5 w-10"><Checkbox checked={pageAll} indeterminate={!pageAll && pageSome} onChange={togglePage} label="Select page" /></th>
                <th className={th}><SortHead label="Name" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} /></th>
                <th className={th}><SortHead label="Title" active={sort === "title"} dir={dir} onClick={() => sortBy("title")} /></th>
                <th className={th}><SortHead label="Company" active={sort === "company"} dir={dir} onClick={() => sortBy("company")} /></th>
                <th className={th}>Account</th>
                <th className={th}><SortHead label="Location" active={sort === "location"} dir={dir} onClick={() => sortBy("location")} /></th>
                <th className={th}>LinkedIn</th>
                <th className={th}><SortHead label={<span className="inline-flex items-center gap-1">Fit score<span title="Account fit combined with the contact's seniority, from 0 to 100"><Info size={13} className="text-slate-400" /></span></span>} active={sort === "fit"} dir={dir} onClick={() => sortBy("fit")} /></th>
                <th className={th}><span className="inline-flex items-center gap-1">Signals<span title="Live signals on the contact's account: hiring, funding, tech stack, expansion and news"><Info size={13} className="text-slate-400" /></span></span></th>
                <th className="pr-5 py-3.5 text-right text-[12.5px] font-semibold text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={10} className="py-16 text-center text-slate-400"><Loader2 size={20} className="inline animate-spin" /></td></tr>
              ) : error ? (
                <tr><td colSpan={10} className="py-14 text-center text-[13.5px] text-rose-600">{error}</td></tr>
              ) : noIcp ? (
                <tr><td colSpan={10} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">Set up your decision-maker Target Profile first</p>
                  <Link href={`/watchlists/${encodeURIComponent(id)}?step=icp`} className="inline-block mt-2 text-[13px] font-semibold text-[#8B2E3A] hover:underline">Go to Target Profile setup</Link>
                </td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">{matched ? "No contacts match these filters" : "No decision makers match this Target Profile yet"}</p>
                  <p className="text-[13px] text-slate-500 mt-1">{matched ? "Try clearing some filters." : "Try adding more job titles or categories, or add leads to these accounts."}</p>
                </td></tr>
              ) : rows.map((c) => {
                const on = selected.has(c.key);
                const acctHref = `/accounts/${encodeURIComponent(c.domain)}?p=${encodeURIComponent(c.projectId)}&from=${encodeURIComponent(`/watchlists/${id}`)}`;
                return (
                  <tr key={c.key} className={cx("hover:bg-slate-50/70", on && "bg-[#FAEFF1]/50")}>
                    <td className="pl-5 pr-2 py-3"><Checkbox checked={on} onChange={() => toggleOne(c)} label={`Select ${c.name}`} /></td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-3 min-w-0 max-w-[200px]"><Avatar name={c.name} size={34} /><span className="font-semibold text-slate-900 truncate">{c.name}</span></span>
                    </td>
                    <td className="px-3 py-3 text-slate-600 max-w-[200px] truncate" title={c.title}>{c.title || "—"}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-2.5 min-w-0 max-w-[180px]"><Logo domain={c.domain} name={c.company} size={30} rounded="rounded-lg" /><span className="font-semibold text-slate-900 truncate">{c.company}</span></span>
                    </td>
                    <td className="px-3 py-3 max-w-[150px] truncate"><Link href={acctHref} className="text-slate-600 hover:text-[#8B2E3A]">{c.company}</Link></td>
                    <td className="px-3 py-3 text-slate-600">
                      {c.location ? <span className="inline-flex items-center gap-1.5 max-w-[190px]"><MapPin size={15} className="text-slate-500 shrink-0" /><span className="truncate">{c.location}</span></span> : "—"}
                    </td>
                    <td className="px-3 py-3">
                      {c.linkedin
                        ? <a href={c.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`${c.name} on LinkedIn`} className="inline-grid place-items-center w-7 h-7 rounded-md bg-[#0A66C2] text-white hover:opacity-90"><LinkedInGlyph size={14} /></a>
                        : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-3"><FitPill value={c.fit} /></td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        {c.signals.length === 0 ? <span className="text-slate-400">—</span> : c.signals.slice(0, 2).map((s) => (
                          <span key={s} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-50 border border-slate-100 text-[12.5px] text-slate-700 whitespace-nowrap">
                            <span className="w-2 h-2 rounded-full" style={{ background: SIGNAL_DOT[s] || "#94A3B8" }} />{s}
                          </span>
                        ))}
                        {c.signals.length > 2 && <span className="text-[12px] text-slate-500" title={c.signals.slice(2).join(", ")}>+{c.signals.length - 2}</span>}
                      </div>
                    </td>
                    <td className="pr-5 py-3 text-right">
                      <Kebab items={[
                        { label: on ? "Unselect" : "Select", icon: SquareCheck, onClick: () => toggleOne(c) },
                        { label: "View account", icon: Eye, href: acctHref },
                        ...(c.linkedin ? [{ label: "Open LinkedIn profile", icon: ExternalLink, onClick: () => { window.open(c.linkedin, "_blank", "noopener,noreferrer"); } }] : []),
                        ...(c.email ? [{ label: "Copy email", icon: Copy, onClick: () => { void navigator.clipboard.writeText(c.email).then(() => toast(true, "Email copied."), () => toast(false, "Couldn't copy the email.")); } }] : []),
                      ]} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100">
          <Pager page={page} total={total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} noun="contacts"
            summaryLeft={(
              <span className="inline-flex items-center gap-3">
                <span className="font-medium text-slate-700">{selected.size} selected</span>
                {total > 0 && <button type="button" onClick={() => void selectAllMatching()} className="font-semibold text-[#8B2E3A] hover:underline">Select all {total.toLocaleString("en-US")}</button>}
                {selected.size > 0 && <button type="button" onClick={() => setSelected(new Map())} className="font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
              </span>
            )} />
        </div>
      </section>
      {toastNode}
    </div>
  );
}
