"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useEffect, useState } from "react";
import { ExternalLink, Search, Users, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Pager, type Option } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, ColResizer, EmptyState, LinkedInLink, PersonAvatar, SortLabel, TableShell, stickyTd, stickyTh, tdCls, thCls, useColumnWidths, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { nameParts } from "@/lib/enterprise/person-name";
import { FilterToggleButton, LeadFilterSidebar, companyFilterCols, moreFilterCols, countActive, serializeFilters, type AccountFilters, type FacetCounts, type LeadFilters } from "@/components/enterprise/data-building/filter-sidebar";
import { useSideOpen } from "@/components/enterprise/data-building/db-leads";
import { FilterSelect, ViewTabs } from "@/components/enterprise/data-building/candidates";
import { EnrichButton, type EnrichLead } from "@/components/enterprise/enrich-leads";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { TableLoading } from "@/components/enterprise/table-loading";

type Lead = { company?: Record<string, string>; id: string; projectId: string; name: string; title: string; email: string; phone: string; linkedin: string; photo?: string; accountName: string; accountDomain: string; status: string; owner: string; profileName: string; employees?: string; extra?: Record<string, string>; location?: string };
type Kpi = { value: number; delta: number };
type Resp = Base & {
  stats: { leads: number; accounts: number; accountsWithLeads: number; withEmail: number; withPhone: number };
  statuses: Option[];
  facets?: FacetCounts;
  kpis?: { total?: Kpi; engaged: Kpi; interested: Kpi; notInterested: Kpi; meetings: Kpi };
  options?: { seniority: Array<{ value: string; count: number }>; countries: Array<{ value: string; count: number }>; industries: Array<{ value: string; count: number }>; statuses: Array<{ value: string; count: number }>; more?: Record<string, Array<{ value: string; count: number }>> };
  total: number; page: number; pages: number; per: number; locked?: boolean; items: Lead[];
  extraColumns?: Array<{ key: string; label: string }>;
};

const STATUS_CLS: Record<string, string> = {
  New: "bg-slate-100 text-slate-600", Contacted: "bg-blue-50 text-blue-600", Engaged: "bg-emerald-50 text-emerald-700",
  Interested: "bg-emerald-50 text-emerald-700", "Not Interested": "bg-rose-50 text-rose-600", "Meeting Booked": "bg-violet-50 text-violet-600",
};


export default function TalLeads({ ctx }: { ctx: Ctx }) {
  const cw = useColumnWidths("tal-people");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [status, setStatus] = useState("");
  const [lf, setLf] = useState<LeadFilters>({});
  const [af, setAf] = useState<AccountFilters>({});
  const fcols = companyFilterCols(af);
  const mcols = moreFilterCols(lf);
  const fParam = serializeFilters(af);
  const [sort, setSort] = useState("");
  const [sideOpen, setSideOpen] = useSideOpen();
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [picked, setPicked] = useState<Map<string, Lead>>(new Map());
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const query: Record<string, string | number> = { view: "leads", q: debQ, status, sort, page, per, ...lf, f: fParam };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const xcols = (data?.extraColumns || []).filter((c) => !mcols.some((m) => m.key === c.key));
  const rows = data?.items || [];
  const rk = (l: Lead) => `${l.projectId}:${l.id}`;
  const firstOf = async (): Promise<Lead[] | null> => {
    const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
    for (const [k2, v] of Object.entries(query)) if (v !== "" && v != null && k2 !== "page" && k2 !== "per") sp.set(k2, String(v));
    const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Lead[] } | null;
    return j?.items || null;
  };
  const toEnrich: EnrichLead[] = Array.from(picked.values()).map((l) => ({ id: rk(l), name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees, projectId: l.projectId, email: l.email, phone: l.phone }));

  const lfCount = Object.values(lf).reduce((n, v) => n + String(v).split("|").filter(Boolean).length, 0) + countActive(af);
  const sortBy = (next: string) => { setSort(next); setPage(1); };
  const head = (label: string, key: string) => <SortLabel label={label} sortKey={key} sort={sort} onSort={sortBy} />;

  const statusTabs: Array<{ key: string; label: string; count?: number }> = [
    { key: "", label: "All people", count: data?.kpis?.total?.value },
    { key: "Engaged", label: "Engaged", count: data?.kpis?.engaged?.value },
    { key: "Interested", label: "Interested", count: data?.kpis?.interested?.value },
    { key: "Not Interested", label: "Not interested", count: data?.kpis?.notInterested?.value },
    { key: "Meeting Booked", label: "Meetings", count: data?.kpis?.meetings?.value },
  ];

  return (
    <div>
      {error && <p className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
      {sideOpen && (
        <LeadFilterSidebar value={lf} onChange={(next) => { setLf(next); setPage(1); }} account={af} onAccountChange={(next) => { setAf(next); setPage(1); }} facets={data?.facets} options={data?.options} loading={loading} onClose={() => setSideOpen(false)} titleSource={(t) => `/api/data-building?${new URLSearchParams({ actor: ctx.actor, view: "titles", q: t }).toString()}`}
          owners={data?.head ? (data.projects || []).map((p) => ({ value: p.id, label: p.clientName })) : undefined} />
      )}
      <section className="flex-1 min-w-0 bg-white rounded-lg border border-slate-200">
        <ViewTabs value={statusTabs.some((t) => t.key === status) ? status : "__other"} onChange={(v) => { setStatus(v); setPage(1); }} tabs={statusTabs} />
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 min-h-[53px]">
          <FilterToggleButton count={lfCount} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />
          <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-white w-[280px] max-w-full focus-within:border-slate-400">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, title, email or company" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} allLabel="All" options={data?.statuses || []} />
          {(debQ || status || lfCount > 0) && <button type="button" onClick={() => { setQ(""); setDebQ(""); setStatus(""); setLf({}); setAf({}); setPage(1); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
          <button type="button" onClick={() => ctx.go("candidates", { kind: "leads" })} className="ml-auto inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">View all people<ExternalLink size={13} /></button>
        </div>
        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
            <span className="text-[13px] font-semibold text-slate-900 mr-2 tabular-nums">{picked.size.toLocaleString()} selected</span>
            <EnrichButton leads={toEnrich} />
            <button type="button" onClick={() => setPicked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        {data && data.stats.accounts === 0 ? (
          <EmptyState icon={<Users size={26} />} title="No Target List yet" body="This view shows people at the companies you're targeting. Add companies to your Target List to get started."
            action={<Btn variant="primary" size="sm" onClick={() => ctx.go("candidates", { status: "relevant" })}>Review companies</Btn>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[980px]">
              <thead><tr>
                <th className={stickyTh(0)}><SelectBox noun="people" rows={rows} total={data?.total || 0} max={5000} load={firstOf} isPicked={(r) => picked.has(rk(r))} count={picked.size}
                    onPick={(list, replace) => setPicked((m) => { const n = new Map(replace ? [] : m); for (const r of list) n.set(rk(r), r); return n; })} onClear={() => setPicked(new Map())} /></th>
                <th className={stickyTh(1)} style={cw.colStyle("name")}>{head("Full name", "name")}<ColResizer {...cw.handle("name")} /></th><th className={thCls} style={cw.colStyle("first")}>First name<ColResizer {...cw.handle("first")} /></th><th className={thCls} style={cw.colStyle("last")}>Last name<ColResizer {...cw.handle("last")} /></th><th className={thCls} style={cw.colStyle("title")}>{head("Title", "title")}<ColResizer {...cw.handle("title")} /></th><th className={thCls} style={cw.colStyle("company")}>{head("Company", "company")}<ColResizer {...cw.handle("company")} /></th><th className={thCls} style={cw.colStyle("profile")}>Target Profile<ColResizer {...cw.handle("profile")} /></th>
                {fcols.map((c) => <th key={`fc:${c.key}`} className={thCls}>{c.label}</th>)}
                {mcols.map((c) => <th key={`mc:${c.key}`} className={thCls}>{c.label}</th>)}
                <th className={thCls} style={cw.colStyle("status")}>{head("Status", "status")}<ColResizer {...cw.handle("status")} /></th>{data?.head && <th className={thCls} style={cw.colStyle("owner")}>{head("Owner", "owner")}<ColResizer {...cw.handle("owner")} /></th>}<th className={thCls} style={cw.colStyle("email")}>{head("Email", "email")}<ColResizer {...cw.handle("email")} /></th><th className={thCls} style={cw.colStyle("phone")}>{head("Phone", "phone")}<ColResizer {...cw.handle("phone")} /></th><th className={thCls} style={cw.colStyle("location")}>{head("Location", "location")}<ColResizer {...cw.handle("location")} /></th>
                {xcols.map((c) => <th key={`x:${c.key}`} className={thCls} style={cw.colStyle(`x:${c.key}`)}>{c.label}<ColResizer {...cw.handle(`x:${c.key}`)} /></th>)}
              </tr></thead>
              <tbody>
                {loading && !data && <tr><td colSpan={13 + fcols.length + mcols.length + xcols.length} className="p-0"><TableLoading rows={7} label="Loading people" /></td></tr>}
                {data && data.items.length === 0 && <tr><td colSpan={13 + fcols.length + mcols.length + xcols.length} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{debQ || status || lfCount ? "No people match these filters." : "No people found at your Target List companies yet. Upload contacts that use these companies' domains."}</td></tr>}
                {rows.map((l) => (
                  <tr key={l.id} className={cx("group", picked.has(rk(l)) ? "bg-[#FDF8F9]" : "hover:bg-slate-50")}>
                    <td className={stickyTd(0, picked.has(rk(l)))}><Checkbox label={`Select ${l.name}`} checked={picked.has(rk(l))} onChange={() => setPicked((m) => { const n = new Map(m); if (n.has(rk(l))) n.delete(rk(l)); else n.set(rk(l), l); return n; })} /></td>
                    <td className={stickyTd(1, picked.has(rk(l)))} style={cw.colStyle("name")}><span className="flex items-center gap-2.5 min-w-0"><PersonAvatar photo={l.photo} name={l.name} size={32} /><span className="flex items-center gap-1.5 font-semibold text-slate-900 max-w-[240px] min-w-0"><span className="truncate">{l.name}</span><LinkedInLink url={l.linkedin} label={`${l.name} on LinkedIn`} /></span></span></td>
                    <td className={cx(tdCls, "text-slate-700 truncate max-w-[160px]")} style={cw.colStyle("first")}>{nameParts(l.name).first || "Not available"}</td>
                    <td className={cx(tdCls, "text-slate-700 truncate max-w-[160px]")} style={cw.colStyle("last")}>{nameParts(l.name).last || "Not available"}</td>
                    <td className={cx(tdCls, "text-slate-600 truncate max-w-[200px]")} style={cw.colStyle("title")}>{l.title || "Not available"}</td>
                    <td className={tdCls} style={cw.colStyle("company")}><button type="button" onClick={() => ctx.openAccount({ projectId: l.projectId, domain: l.accountDomain })} className="text-left min-w-0"><span className="block font-medium text-slate-800 truncate max-w-[180px] hover:text-[#8B2E3A]">{l.accountName}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[180px]">{l.accountDomain}</span></button></td>
                    <td className={cx(tdCls, "text-slate-600 truncate max-w-[160px]")} style={cw.colStyle("profile")}>{l.profileName || "Not available"}</td>
                    {fcols.map((c) => <td key={`fc:${c.key}`} className={tdCls}><span className="block truncate max-w-[200px]" title={l.company?.[c.key] || ""}>{l.company?.[c.key] || <span className="text-slate-300">Not found</span>}</span></td>)}
                    {mcols.map((c) => <td key={`mc:${c.key}`} className={tdCls}><span className="block truncate max-w-[220px]" title={l.extra?.[c.key] || ""}>{l.extra?.[c.key] || <span className="text-slate-300">Not found</span>}</span></td>)}
                    <td className={tdCls} style={cw.colStyle("status")}><span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap", STATUS_CLS[l.status] || "bg-slate-100 text-slate-600")}>{l.status}</span></td>
                    {data?.head && <td className={cx(tdCls, "text-slate-600 truncate max-w-[140px]")} style={cw.colStyle("owner")}>{l.owner}</td>}
                    <td className={tdCls} style={cw.colStyle("email")}><RevealContact kind="email" value={l.email} projectId={l.projectId} contact={{ name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees }} /></td>
                    <td className={tdCls} style={cw.colStyle("phone")}><RevealContact kind="phone" value={l.phone} projectId={l.projectId} contact={{ name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees }} /></td>
                    <td className={cx(tdCls, "max-w-[180px]")} style={cw.colStyle("location")}><span className="block truncate text-slate-600">{l.location || "Not available"}</span></td>
                    {xcols.map((c) => { const v = l.extra?.[c.key] || ""; return <td key={`x:${c.key}`} className={cx(tdCls, "max-w-[260px]")} style={cw.colStyle(`x:${c.key}`)}>{v ? <span className="block truncate" title={v}>{v}</span> : <span className="text-[12.5px] text-slate-400">Not available</span>}</td>; })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        )}
        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} locked={data.locked} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={data.locked ? `Showing ${data.items.length.toLocaleString()} of ${data.total.toLocaleString()} people` : `Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} people`} />
        )}
      </section>
      </div>
    </div>
  );
}
