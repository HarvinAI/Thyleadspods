"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Download, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { PANE_HEIGHT } from "@/components/enterprise/data-building/dropdown";
import { WatchAdd, type WatchPerson } from "@/components/enterprise/data-building/watchlist-button";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Pager } from "@/components/enterprise/sdr/accounts/ui";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import { Btn, Checkbox, ColResizer, LinkedInLink, PersonAvatar, SelectAllBar, SortLabel, TableShell, stickyTd, stickyTh, tdCls, thCls, useColumnWidths, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { FilterToggleButton, LeadFilterSidebar, companyFilterCols, countActive, serializeFilters, type AccountFilters, type FacetCounts, type LeadFilters } from "@/components/enterprise/data-building/filter-sidebar";
import { EnrichButton, type EnrichLead } from "@/components/enterprise/enrich-leads";
import { FilterSelect, ViewTabs } from "@/components/enterprise/data-building/candidates";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { nameParts } from "@/lib/enterprise/person-name";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type Lead = { company?: Record<string, string>; id: string; projectId: string; name: string; title: string; email: string; phone: string; linkedin: string; photo?: string; accountName: string; accountDomain: string; location: string; owner: string; inTal: boolean; employees?: string; extra?: Record<string, string>; industry?: string; source?: string; addedAt?: string | null; status?: string; statusAt?: string | null };
type Opt = { value: string; label?: string; count: number };
type Resp = Base & { latest?: { id: string; name: string; at: string | null } | null; builds?: Array<{ value: string; label: string; count: number }>; stats: { all: number; netNew: number }; extraColumns?: Array<{ key: string; label: string }>; facets?: FacetCounts; options?: { seniority: Opt[]; countries: Opt[]; industries: Opt[]; statuses: Opt[]; more?: Record<string, Opt[]> }; total: number; page: number; pages: number; per: number; locked?: boolean; items: Lead[] };
const dash = <span className="text-[12.5px] text-slate-400">Not available</span>;


export function useSideOpen() {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => { if (window.matchMedia("(max-width: 1023px)").matches) setOpen(false); }, 0);
    return () => window.clearTimeout(t);
  }, []);
  return [open, setOpen] as const;
}

export const personOf = (l: Lead): WatchPerson => ({ name: l.name, title: l.title, company: l.accountName, companyDomain: l.accountDomain, location: l.location, linkedin: l.linkedin, email: l.email, phone: l.phone, photo: l.photo });

export const peopleQuery = (extra: Record<string, string | number>): Record<string, string | number> => ({ view: "dbleads", segment: "all", q: "", contact: "", sort: "", page: 1, per: 25, build: "", ...extra });

export default function DbLeads({ title, lists = "", side, ctx, onOpenPerson, onOpenCompany, selected }: { title?: string; lists?: string; side?: ReactNode; ctx: Ctx; onOpenPerson?: (l: Lead) => void; onOpenCompany?: (c: { domain: string; name: string }) => void; selected?: string }) {
  const cw = useColumnWidths("discover-people");
  const [segment, setSegment] = useState<"all" | "new">("all");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [lf, setLf] = useState<LeadFilters>({});
  const [af, setAf] = useState<AccountFilters>({});
  const fcols = companyFilterCols(af);
  const fParam = serializeFilters(af);
  const [sideOpen, setSideOpen] = useSideOpen();
  const [contact, setContact] = useState("");
  const [sort, setSort] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [picked, setPicked] = useState<Map<string, Lead>>(new Map());
  const [build, setBuild] = useState("");
  const [seenLists, setSeenLists] = useState(lists);
  if (seenLists !== lists) { setSeenLists(lists); setPage(1); setPicked(new Map()); }
  const [allBusy, setAllBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const query: Record<string, string | number> = peopleQuery({ segment, q: debQ, contact, sort, page, per, build, ...(lists ? { lists } : {}), ...lf, ...(fParam ? { f: fParam } : {}) });
  const Toggle = sideOpen ? PanelLeftClose : PanelLeftOpen;
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const extraCols = data?.extraColumns || [];
  const extraShown = extraCols;
  const urlFor = (extra: Record<string, string>) => {
    const sp = new URLSearchParams({ actor: ctx.actor, ...extra });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    return `/api/data-building?${sp.toString()}`;
  };
  async function selectAll() {
    setAllBusy(true);
    const j = await fetch(urlFor({ all: "1" }), { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Lead[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Couldn't select all leads. Try again."); return; }
    setPicked(new Map(j.items.map((l) => [rk(l), l])));
  }
  async function exportCsv(onlySelected: boolean) {
    setExportOpen(false);
    if (onlySelected) {
      const ids = Array.from(picked.keys());
      if (ids.length === 0) { ctx.say(false, "Select leads to export."); return; }
      await creditExport.run((partial) => fetch("/api/data-building", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: ctx.actor, action: "exportLeads", ids, partial }),
      }), "leads-selected.csv");
      return;
    }
    await creditExport.run((partial) => fetch(urlFor({ format: "csv", ...(partial ? { partial: "1" } : {}) }), { cache: "no-store" }), "leads.csv");
  }
  const rows = data?.items || [];
  const st = data?.stats;
  const any = !!(debQ || contact || build || Object.keys(lf).length || fParam);
  const lfCount = Object.values(lf).reduce((n, v) => n + String(v).split("|").filter(Boolean).length, 0) + countActive(af);
  const rk = (l: Lead) => `${l.projectId}:${l.id}`;
  const allOn = rows.length > 0 && rows.every((l) => picked.has(rk(l)));
  const toEnrich: EnrichLead[] = Array.from(picked.values()).map((l) => ({ id: rk(l), name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees, projectId: l.projectId, email: l.email, phone: l.phone }));
  const sortBy = (next: string) => { setSort(next); setPage(1); };
  const head = (label: string, key: string) => <SortLabel label={label} sortKey={key} sort={sort} onSort={sortBy} />;
  const colCount = 10 + extraShown.length + fcols.length + (onOpenPerson ? 1 : 0);

  return (
    <div>
      {creditExport.modal}
      {error && <p className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <div className={side ? cx("grid grid-cols-1 items-start", sideOpen && "@min-[1000px]:grid-cols-[340px_minmax(0,1fr)]") : "flex flex-col lg:flex-row lg:items-start gap-4"}>
        {sideOpen && (
          <div className={side ? cx("bg-white border-b @min-[1000px]:border-b-0 @min-[1000px]:border-r border-slate-200 overflow-y-auto overscroll-contain", PANE_HEIGHT) : "contents"}>
          {side && <div className="sticky top-0 z-30 px-4 pt-3 pb-4 border-b border-slate-200 bg-white">{side}</div>}
          <LeadFilterSidebar className={side ? "!w-full !static !max-h-none !border-0 !rounded-none" : undefined} value={lf} onChange={(next) => { setLf(next); setPage(1); }} account={af} onAccountChange={(next) => { setAf(next); setPage(1); }} facets={data?.facets} options={data?.options} loading={loading} onClose={() => setSideOpen(false)} titleSource={(t) => `/api/data-building?${new URLSearchParams({ actor: ctx.actor, view: "titles", q: t }).toString()}`}
            owners={data?.head ? (data.projects || []).map((p) => ({ value: p.id, label: p.clientName })) : undefined} />
          </div>
        )}
        <section className={side ? cx("min-w-0 flex flex-col bg-white", PANE_HEIGHT) : "flex-1 min-w-0 bg-white rounded-lg border border-slate-200"}>
          {side && (
            <div className="flex items-center gap-4 px-4 pt-3">
              <button type="button" onClick={() => setSideOpen((o) => !o)} aria-label={sideOpen ? "Hide filters" : "Show filters"} title={sideOpen ? "Hide filters" : "Show filters"} className="grid place-items-center w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-900"><Toggle size={16} /></button>
              <div className="min-w-0"><h2 className="text-[16px] leading-tight text-slate-900 truncate">{title}</h2><p className="mt-0.5 text-[12.5px] text-slate-500">{lists ? `People found at the companies in ${lists.includes(",") ? "these lists" : "this list"}` : "Everyone your team has found or uploaded"}</p></div>
            </div>
          )}
          <ViewTabs value={segment} onChange={(k) => { setSegment(k); setPage(1); }}
            tabs={[{ key: "all", label: "All people", count: st?.all }, { key: "new", label: "Net new", count: st?.netNew }]} />
          {picked.size > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 bg-slate-50 min-h-[53px]">
              <span className="text-[13px] font-semibold text-slate-900 mr-2 tabular-nums">{picked.size.toLocaleString()} selected</span>
              <EnrichButton leads={toEnrich} />
              <WatchAdd actor={ctx.actor} people={Array.from(picked.values()).map(personOf)} onDone={(text) => { setPicked(new Map()); ctx.say(true, text); }} />
              <Btn onClick={() => void exportCsv(true)} icon={<Download size={14} />} size="sm">Export selected</Btn>
              <button type="button" onClick={() => setPicked(new Map())} className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800"><X size={14} />Clear selection</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 min-h-[53px]">
              {!side && <FilterToggleButton count={lfCount} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />}
              <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-white w-[280px] max-w-full focus-within:border-slate-400">
                <Search size={15} className="text-slate-400 shrink-0" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, title, email or company" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
                {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
              </label>
              {!side && <FilterSelect label="List" value={build} onChange={(v) => { setBuild(v); setPage(1); }} allLabel="All lists" options={data?.builds || []} width={180} />}
              <FilterSelect label="Contact" value={contact} onChange={(v) => { setContact(v); setPage(1); }} allLabel="Any" width={160}
                options={[{ value: "email", label: "Has email" }, { value: "phone", label: "Has phone" }, { value: "linkedin", label: "Has LinkedIn" }, { value: "none", label: "No email or phone" }]} />
              {any && <button type="button" onClick={() => { setQ(""); setDebQ(""); setLf({}); setAf({}); setContact(""); setBuild(""); setPage(1); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
              <div className="ml-auto flex items-center gap-2">
                <div className="relative">
                  <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={14} />} size="sm" title="Exports leads with a revealed email or phone">Export<ChevronDown size={14} /></Btn>
                  {exportOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setExportOpen(false)} />
                      <div className="absolute right-0 mt-1.5 z-30 w-60 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                        <p className="px-3.5 pt-1 pb-2 mb-1 border-b border-slate-100 text-[11.5px] font-semibold text-slate-500">1 credit per lead without an email or phone</p>
                        <button type="button" onClick={() => void exportCsv(false)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">All matching filters ({(data?.total || 0).toLocaleString()})</button>
                        <button type="button" onClick={() => void exportCsv(true)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Selected leads ({picked.size})</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
          <SelectAllBar noun="people" pageCount={rows.length} total={data?.total || 0} allPicked={picked.size >= (data?.total || 0)} selectedCount={allOn ? picked.size : 0}
            busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setPicked(new Map())} />
          <TableShell loading={loading} fill={!!side}>
            <table className="w-full min-w-[1200px]">
              <thead>
                <tr>
                  <th className={stickyTh(0)}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((l) => picked.has(rk(l)))}
                    onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) rows.forEach((l) => n.delete(rk(l))); else rows.forEach((l) => n.set(rk(l), l)); return n; })} /></th>
                  <th className={stickyTh(1)} style={cw.colStyle("person")}>{head("Full name", "name")}<ColResizer {...cw.handle("person")} /></th>
                  <th className={thCls} style={cw.colStyle("first")}>First name<ColResizer {...cw.handle("first")} /></th>
                  <th className={thCls} style={cw.colStyle("last")}>Last name<ColResizer {...cw.handle("last")} /></th>
                  <th className={thCls} style={cw.colStyle("company")}>{head("Company", "company")}<ColResizer {...cw.handle("company")} /></th>
                  {fcols.map((c) => <th key={`fc:${c.key}`} className={thCls}>{c.label}</th>)}
                  <th className={thCls} style={cw.colStyle("title")}>{head("Title", "title")}<ColResizer {...cw.handle("title")} /></th>
                  <th className={thCls} style={cw.colStyle("email")}>{head("Email", "email")}<ColResizer {...cw.handle("email")} /></th>
                  <th className={thCls} style={cw.colStyle("phone")}>{head("Phone", "phone")}<ColResizer {...cw.handle("phone")} /></th>
                  <th className={thCls} style={cw.colStyle("location")}>{head("Location", "location")}<ColResizer {...cw.handle("location")} /></th>
                  {extraShown.map((c) => <th key={c.key} className={thCls} style={cw.colStyle(`x:${c.key}`)}>{c.label}<ColResizer {...cw.handle(`x:${c.key}`)} /></th>)}
                  <th className={thCls}>{head("Owner", "owner")}</th>
                  {onOpenPerson && <th className={thCls}>Added</th>}
                </tr>
              </thead>
              <tbody>
                {data && rows.length === 0 && <tr><td colSpan={colCount} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{any ? "No leads match these filters." : side ? lists ? "No people at these companies yet. Switch to Companies, select the ones you want and choose Find people." : "No people yet. Switch to Companies, select the ones you want and choose Find people." : "No leads yet. Create a list to find leads at your accounts."}</td></tr>}
                {rows.map((l) => {
                  const contactInfo = { name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees };
                  const on = picked.has(rk(l));
                  const np = nameParts(l.name);
                  return (
                    <tr key={rk(l)} className={cx("group", on || selected === rk(l) ? "bg-[#FCF6F7]" : "hover:bg-slate-50")}>
                      <td className={stickyTd(0, on)}><Checkbox label={`Select ${l.name}`} checked={on} onChange={() => setPicked((m) => { const n = new Map(m); if (n.has(rk(l))) n.delete(rk(l)); else n.set(rk(l), l); return n; })} /></td>
                      <td className={stickyTd(1, on)} style={cw.colStyle("person")}><span className="flex items-center gap-2.5 min-w-0"><PersonAvatar photo={l.photo} name={l.name} size={28} />{onOpenPerson ? <button type="button" onClick={() => onOpenPerson(l)} className="font-semibold text-slate-900 truncate max-w-[200px] text-left hover:underline">{l.name || "Not available"}</button> : <span className="font-semibold text-slate-900 truncate max-w-[200px]">{l.name || "Not available"}</span>}<LinkedInLink url={l.linkedin} label={`${l.name} on LinkedIn`} /></span></td>
                      <td className={cx(tdCls, "max-w-[160px]")} style={cw.colStyle("first")}><span className="block truncate">{np.first || dash}</span></td>
                      <td className={cx(tdCls, "max-w-[160px]")} style={cw.colStyle("last")}><span className="block truncate">{np.last || dash}</span></td>
                      <td className={tdCls} style={cw.colStyle("company")}>
                        <button type="button" onClick={() => (onOpenCompany ? onOpenCompany({ domain: l.accountDomain, name: l.accountName }) : ctx.openAccount({ projectId: l.projectId, domain: l.accountDomain }))} className="flex items-center gap-2.5 min-w-0 text-left group/acct">
                          <Logo domain={l.accountDomain} name={l.accountName} size={26} rounded="rounded-md" />
                          <span className="min-w-0"><span className="flex items-center gap-1.5"><span className="block font-medium text-slate-800 truncate max-w-[190px] group-hover/acct:underline">{l.accountName || l.accountDomain}</span>{l.inTal && <span className="shrink-0 h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold uppercase tracking-wide inline-flex items-center">Target</span>}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[190px]">{l.accountDomain}</span></span>
                        </button>
                      </td>
                      {fcols.map((c) => <td key={`fc:${c.key}`} className={tdCls}><span className="block truncate max-w-[200px]" title={l.company?.[c.key] || ""}>{l.company?.[c.key] || <span className="text-slate-300">Not found</span>}</span></td>)}
                      <td className={cx(tdCls, "max-w-[220px]")} style={cw.colStyle("title")}><span className="block truncate" title={l.title}>{l.title || dash}</span></td>
                      <td className={tdCls} style={cw.colStyle("email")}>{l.email ? <span className="text-slate-800">{l.email}</span> : <RevealContact kind="email" projectId={l.projectId} contact={contactInfo} />}</td>
                      <td className={tdCls} style={cw.colStyle("phone")}>{l.phone ? <span className="text-slate-800 tabular-nums">{l.phone}</span> : <RevealContact kind="phone" projectId={l.projectId} contact={contactInfo} />}</td>
                      <td className={cx(tdCls, "max-w-[180px]")} style={cw.colStyle("location")}><span className="block truncate">{l.location || dash}</span></td>
                      {extraShown.map((c) => { const v = l.extra?.[c.key] || ""; return <td key={c.key} className={cx(tdCls, "max-w-[260px]")} style={cw.colStyle(`x:${c.key}`)}>{v ? <span className="block truncate" title={v}>{v}</span> : dash}</td>; })}
                      <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")}>{l.owner || dash}</td>
                      {onOpenPerson && <td className={cx(tdCls, "whitespace-nowrap")}><span className="block text-slate-700">{l.addedAt ? new Date(l.addedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : dash}</span>{l.source && <span className="block text-[11.5px] text-slate-400 truncate max-w-[160px]">{l.source}</span>}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
          {data && data.total > 0 && (
            <div className={side ? "shrink-0 pr-12" : undefined}><Pager page={data.page} pages={data.pages} locked={data.locked} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
              summary={data.locked ? `Showing ${data.items.length.toLocaleString()} of ${data.total.toLocaleString()} people` : `Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} people`} /></div>
          )}
        </section>
      </div>
    </div>
  );
}
