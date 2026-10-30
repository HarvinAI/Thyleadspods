"use client";

import { useEffect, useState } from "react";
import { Briefcase, Building2, Columns3, Download, Search, SlidersHorizontal, Users, X, Contact as ContactIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, Modal, Pager, PrimaryBtn, downloadCsvOrError, inputCls } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, ColResizer, LinkedInLink, PersonAvatar, SelectAllBar, TableShell, TagInput, stickyTd, stickyTh, tdCls, thCls, useColumnWidths, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { Field2, Range, Toggle } from "@/components/enterprise/data-building/active-tal";
import { EnrichButton, type EnrichLead } from "@/components/enterprise/enrich-leads";
import { DbStat, FilterSelect } from "@/components/enterprise/data-building/candidates";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Lead = { id: string; projectId: string; name: string; title: string; email: string; phone: string; linkedin: string; photo?: string; accountName: string; accountDomain: string; location: string; owner: string; inTal: boolean; employees?: string; extra?: Record<string, string> };
type Opt = { value: string; label?: string; count: number };
type Resp = Base & { latest?: { id: string; name: string; at: string | null } | null; builds?: Array<{ value: string; label: string; count: number }>; stats: { all: number; netNew: number }; extraColumns?: Array<{ key: string; label: string }>; options?: { seniority: Opt[]; countries: Opt[]; industries: Opt[]; statuses: Opt[] }; total: number; page: number; pages: number; per: number; items: Lead[] };
type LF = Record<string, string>;
const LF_KEYS = ["title", "seniority", "country", "leadStatus", "has", "acctIndustry", "sizeMin", "sizeMax", "fitMin", "owner"];
const split = (v?: string) => String(v || "").split("|").filter(Boolean);
const join = (v: string[]) => v.join("|");

function LeadFilters({ data, value, onApply, onClose }: { data: Resp | null; value: LF; onApply: (f: LF) => void; onClose: () => void }) {
  const [f, setF] = useState<LF>(value);
  const [sec, setSec] = useState("lead");
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const multi = (k: string, opts: string[], ph: string) => <TagInput value={split(f[k])} onChange={(v) => set(k, join(v))} options={opts} placeholder={ph} addLabel="Filter by" />;
  const has = split(f.has);
  const toggleHas = (k: string, on: boolean) => set("has", join(on ? [...has.filter((x) => x !== k), k] : has.filter((x) => x !== k)));
  const o = data?.options;
  const SECTIONS = [
    { key: "lead", label: "Person Profile", icon: Briefcase },
    { key: "contact", label: "Contact Details", icon: ContactIcon },
    { key: "account", label: "Company", icon: Building2 },
    ...(data?.head ? [{ key: "owner", label: "Ownership", icon: Users }] : []),
  ];
  const applied = LF_KEYS.filter((k) => f[k]).length;
  return (
    <Modal title="Filters" subtitle={applied ? `${applied} filter${applied === 1 ? "" : "s"} set` : "Find the right leads quickly"} onClose={onClose} width={980}
      footer={<><button type="button" onClick={() => setF({})} className="mr-auto text-[13.5px] font-semibold text-[#C94C1E] hover:underline">Clear All</button>
        <GhostBtn onClick={() => setF(value)}>Reset</GhostBtn><PrimaryBtn onClick={() => onApply(f)}>Apply Filters</PrimaryBtn></>}>
      <div className="grid grid-cols-1 @min-[700px]:grid-cols-[220px_minmax(0,1fr)] gap-6">
        <nav className="flex @min-[700px]:flex-col gap-1 overflow-x-auto">
          {SECTIONS.map((x) => {
            const Icon = x.icon;
            return (
              <button key={x.key} type="button" onClick={() => setSec(x.key)}
                className={cx("flex items-center gap-3 h-11 px-3.5 rounded-xl text-[13.5px] font-semibold whitespace-nowrap text-left", sec === x.key ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-600 hover:bg-slate-50")}>
                <Icon size={17} />{x.label}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 min-h-[320px]">
          <h4 className="text-[17px] font-bold text-slate-900 mb-4">{SECTIONS.find((x) => x.key === sec)?.label}</h4>
          {sec === "lead" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Job title contains"><input value={f.title || ""} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Marketing, Sales, Founder" className={cx(inputCls, "h-[52px]")} /></Field2>
              <Field2 label="Seniority">{multi("seniority", (o?.seniority || []).map((x) => x.value), "Select seniority")}</Field2>
              <Field2 label="Location">{multi("country", (o?.countries || []).map((x) => x.value), "Select locations")}</Field2>
              <Field2 label="Status">{multi("leadStatus", (o?.statuses || []).map((x) => x.value), "Any status")}</Field2>
            </div>
          )}
          {sec === "contact" && (
            <div className="grid grid-cols-1 gap-4">
              <Toggle on={has.includes("email")} onChange={(v) => { toggleHas("email", v); if (v) setF((x) => ({ ...x, has: join([...split(x.has).filter((k) => k !== "noemail")]) })); }} label="Has an email address" />
              <Toggle on={has.includes("noemail")} onChange={(v) => toggleHas("noemail", v)} label="Missing an email address" sub="Good candidates for Enrich" />
              <Toggle on={has.includes("phone")} onChange={(v) => toggleHas("phone", v)} label="Has a phone number" />
              <Toggle on={has.includes("nophone")} onChange={(v) => toggleHas("nophone", v)} label="Missing a phone number" />
              <Toggle on={has.includes("linkedin")} onChange={(v) => toggleHas("linkedin", v)} label="Has a LinkedIn profile" />
            </div>
          )}
          {sec === "account" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Company industry">{multi("acctIndustry", (o?.industries || []).map((x) => x.value), "Select industries")}</Field2>
              <Range label="Company size" min={f.sizeMin || ""} max={f.sizeMax || ""} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={[10, 50, 200, 500, 1000, 2000, 5000, 10000]} fmt={(n) => n.toLocaleString()} />
              <Field2 label="Company ICP fit (at least)">
                <select value={f.fitMin || ""} onChange={(e) => set("fitMin", e.target.value)} className={cx(inputCls, "h-[52px]")}><option value="">Any</option>{[50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>{n}+</option>)}</select>
              </Field2>
            </div>
          )}
          {sec === "owner" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="SDR workspace">
                <select value={f.owner || ""} onChange={(e) => set("owner", e.target.value)} className={cx(inputCls, "h-[52px]")}><option value="">All SDRs</option>{(data?.projects || []).map((p) => <option key={p.id} value={p.id}>{p.clientName}</option>)}</select>
              </Field2>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

const dash = <span className="text-[12.5px] text-slate-400">Not available</span>;

export default function DbLeads({ ctx }: { ctx: Ctx }) {
  const cw = useColumnWidths("discover-people");
  const [colsOpen, setColsOpen] = useState(false);
  const [extraOn, setExtraOn] = useState<string[]>([]);
  const extraKey = `db.people.extra.${ctx.actor}`;
  useEffect(() => {
    const t = window.setTimeout(() => { try { setExtraOn(JSON.parse(localStorage.getItem(extraKey) || "[]")); } catch {} }, 0);
    return () => window.clearTimeout(t);
  }, [extraKey]);
  const persistExtra = (next: string[]) => { setExtraOn(next); try { localStorage.setItem(extraKey, JSON.stringify(next)); } catch {} };
  const [segment, setSegment] = useState<"all" | "new">("all");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [lf, setLf] = useState<LF>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const owner = lf.owner || "";
  const [contact, setContact] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [picked, setPicked] = useState<Map<string, Lead>>(new Map());
  const [build, setBuild] = useState("");
  const [allBusy, setAllBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const query: Record<string, string | number> = { view: "dbleads", segment, q: debQ, contact, page, per, build, ...lf };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const extraCols = data?.extraColumns || [];
  const extraShown = extraCols.filter((c) => extraOn.includes(c.key));
  const urlFor = (extra: Record<string, string>) => {
    const sp = new URLSearchParams({ actor: ctx.actor, ...extra });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    return `/api/data-building?${sp.toString()}`;
  };
  async function selectAll() {
    setAllBusy(true);
    const j = await fetch(urlFor({ all: "1" }), { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Lead[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Could not select every lead."); return; }
    setPicked(new Map(j.items.map((l) => [rk(l), l])));
  }
  async function exportCsv(onlySelected: boolean) {
    setExportOpen(false);
    if (onlySelected) {
      const chosen = Array.from(picked.values());
      if (chosen.length === 0) { ctx.say(false, "Select leads to export."); return; }
      const list = chosen.filter((l) => !!(String(l.email || "").trim() || String(l.phone || "").trim()));
      if (list.length === 0) { ctx.say(false, "No leads to export yet. Reveal a lead's email or phone first, then export it."); return; }
      const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      const csv = [["Name", "Title", "Email", "Phone", "LinkedIn", "Company", "Domain", "Location", "Owner"], ...list.map((l) => [l.name, l.title, l.email, l.phone, l.linkedin, l.accountName, l.accountDomain, l.location, l.owner])].map((r) => r.map((x) => esc(String(x || ""))).join(",")).join("\n");
      const href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a"); a.href = href; a.download = "leads-selected.csv"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      if (list.length < chosen.length) ctx.say(true, `Exported ${list.length.toLocaleString()} of ${chosen.length.toLocaleString()} leads. The rest have no revealed email or phone yet.`);
      return;
    }
    const err = await downloadCsvOrError(urlFor({ format: "csv" }), "leads.csv");
    if (err) ctx.say(false, err);
  }
  const rows = data?.items || [];
  const st = data?.stats;
  const any = !!(debQ || contact || build || Object.keys(lf).length);
  const lfCount = Object.keys(lf).filter((k) => !(k === "owner" && !data?.head)).length;
  const rk = (l: Lead) => `${l.projectId}:${l.id}`;
  const allOn = rows.length > 0 && rows.every((l) => picked.has(rk(l)));
  const toEnrich: EnrichLead[] = Array.from(picked.values()).map((l) => ({ id: rk(l), name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees, projectId: l.projectId, email: l.email, phone: l.phone }));

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-stretch gap-3 mb-4">
        <DbStat label="Total people discovered" value={st?.all} active={segment === "all"} onClick={() => { setSegment("all"); setPage(1); }} />
        <DbStat label="Net New" value={st?.netNew} active={segment === "new"} onClick={() => { setSegment("new"); setPage(1); }} tone="text-[#C94C1E]" />
        <div className="relative ml-auto self-center">
          <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={16} />} className="h-11" title="Only leads with a revealed email or phone">Export</Btn>
          {exportOpen && (
            <div className="absolute right-0 mt-1.5 z-30 w-60 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
              <p className="px-3.5 pt-1 pb-2 mb-1 border-b border-slate-100 text-[11.5px] font-semibold text-slate-500">Free · only leads with a revealed email or phone</p>
              <button type="button" onClick={() => void exportCsv(false)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">All matching filters ({(data?.total || 0).toLocaleString()})</button>
              <button type="button" onClick={() => void exportCsv(true)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Selected only ({picked.size})</button>
            </div>
          )}
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-white w-[300px] max-w-full focus-within:border-[#C94C1E]">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, title, email or company" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="List" value={build} onChange={(v) => { setBuild(v); setPage(1); }} allLabel="All lists" options={data?.builds || []} />
          <FilterSelect label="Contact" value={contact} onChange={(v) => { setContact(v); setPage(1); }} allLabel="Any"
            options={[{ value: "email", label: "Has email" }, { value: "phone", label: "Has phone" }, { value: "linkedin", label: "Has LinkedIn" }, { value: "none", label: "No email or phone" }]} />
          {data?.head && <FilterSelect label="SDR" value={owner} onChange={(v) => { setLf((x) => { const n = { ...x }; if (v) n.owner = v; else delete n.owner; return n; }); setPage(1); }} allLabel="All" options={(data?.projects || []).map((p) => ({ value: p.id, label: p.clientName }))} />}
          <FilterSelect label="Seniority" value={lf.seniority && !lf.seniority.includes("|") ? lf.seniority : ""} onChange={(v) => { setLf((x) => { const n = { ...x }; if (v) n.seniority = v; else delete n.seniority; return n; }); setPage(1); }} allLabel="Any" options={data?.options?.seniority || []} />
          <button type="button" onClick={() => setFiltersOpen(true)}
            className={cx("h-10 px-3 rounded-xl border text-[13px] font-semibold inline-flex items-center gap-1.5", lfCount ? "border-[#E9B8A3] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            <SlidersHorizontal size={14} />More filters{lfCount ? ` (${lfCount})` : ""}
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            {any && <button type="button" onClick={() => { setQ(""); setDebQ(""); setLf({}); setContact(""); setBuild(""); setPage(1); }} className="h-10 px-2.5 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
            <div className="relative">
              <button type="button" onClick={() => setColsOpen((o) => !o)} title="Choose columns" className={cx("h-10 px-3 rounded-xl border text-[13px] font-semibold inline-flex items-center gap-1.5", colsOpen ? "border-slate-300 bg-slate-50 text-slate-900" : extraOn.length ? "border-[#E9B8A3] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
                <Columns3 size={14} />Columns{extraOn.length ? ` (+${extraOn.length})` : ""}
              </button>
              {colsOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setColsOpen(false)} />
                  <div className="absolute right-0 mt-1.5 z-30 w-64 max-h-[70vh] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-2">
                    <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">More columns</p>
                    {extraCols.map((c) => (
                      <label key={c.key} className="flex items-center gap-2.5 px-3.5 py-1.5 text-[13px] text-slate-700 cursor-pointer hover:bg-slate-50">
                        <Checkbox label={c.label} checked={extraOn.includes(c.key)} onChange={() => persistExtra(extraOn.includes(c.key) ? extraOn.filter((x) => x !== c.key) : [...extraOn, c.key])} />{c.label}
                      </label>
                    ))}
                    <button type="button" onClick={() => persistExtra(extraOn.length === extraCols.length ? [] : extraCols.map((c) => c.key))} className="w-full text-left px-3.5 pt-2 mt-1 border-t border-slate-100 text-[12.5px] font-semibold text-[#C94C1E]">{extraOn.length === extraCols.length ? "Hide extra columns" : "Show all columns"}</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{picked.size.toLocaleString()} selected</span>
            <EnrichButton leads={toEnrich} />
            <button type="button" onClick={() => setPicked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}
        <SelectAllBar noun="people" pageCount={rows.length} total={data?.total || 0} allPicked={picked.size >= (data?.total || 0)} selectedCount={allOn ? picked.size : 0}
          busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setPicked(new Map())} />
        <TableShell>
          <table className="w-full min-w-[1200px]">
            <thead>
              <tr>
                <th className={stickyTh(0)}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((l) => picked.has(rk(l)))}
                  onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) rows.forEach((l) => n.delete(rk(l))); else rows.forEach((l) => n.set(rk(l), l)); return n; })} /></th>
                <th className={stickyTh(1)} style={cw.colStyle("person")}>Person<ColResizer {...cw.handle("person")} /></th><th className={thCls} style={cw.colStyle("company")}>Company<ColResizer {...cw.handle("company")} /></th><th className={thCls} style={cw.colStyle("title")}>Title<ColResizer {...cw.handle("title")} /></th><th className={thCls} style={cw.colStyle("email")}>Email<ColResizer {...cw.handle("email")} /></th><th className={thCls} style={cw.colStyle("phone")}>Phone<ColResizer {...cw.handle("phone")} /></th><th className={thCls} style={cw.colStyle("location")}>Location<ColResizer {...cw.handle("location")} /></th>{extraShown.map((c) => <th key={c.key} className={thCls} style={cw.colStyle(`x:${c.key}`)}>{c.label}<ColResizer {...cw.handle(`x:${c.key}`)} /></th>)}<th className={thCls}>{data?.head ? "SDR" : "Owner"}</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={8 + extraShown.length} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
              {data && rows.length === 0 && <tr><td colSpan={8 + extraShown.length} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{any ? "No leads match these filters." : "No leads yet. Build a new list to find leads at your accounts."}</td></tr>}
              {rows.map((l) => {
                const contactInfo = { name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees };
                const on = picked.has(rk(l));
                return (
                  <tr key={rk(l)} className={cx("group", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50")}>
                    <td className={stickyTd(0, on)}><Checkbox label={`Select ${l.name}`} checked={on} onChange={() => setPicked((m) => { const n = new Map(m); if (n.has(rk(l))) n.delete(rk(l)); else n.set(rk(l), l); return n; })} /></td>
                    <td className={stickyTd(1, on)} style={cw.colStyle("person")}><span className="flex items-center gap-2.5 min-w-0"><PersonAvatar photo={l.photo} name={l.name} size={32} /><span className="font-semibold text-slate-900 truncate max-w-[200px]">{l.name || "Not available"}</span><LinkedInLink url={l.linkedin} label={`${l.name} on LinkedIn`} /></span></td>
                    <td className={tdCls} style={cw.colStyle("company")}>
                      <button type="button" onClick={() => ctx.openAccount({ projectId: l.projectId, domain: l.accountDomain })} className="flex items-center gap-2.5 min-w-0 text-left group/acct">
                        <Logo domain={l.accountDomain} name={l.accountName} size={26} rounded="rounded-md" />
                        <span className="min-w-0"><span className="flex items-center gap-1.5"><span className="block font-medium text-slate-800 truncate max-w-[190px] group-hover/acct:underline">{l.accountName || l.accountDomain}</span>{l.inTal && <span className="shrink-0 h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold uppercase tracking-wide inline-flex items-center">Target</span>}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[190px]">{l.accountDomain}</span></span>
                      </button>
                    </td>
                    <td className={cx(tdCls, "max-w-[220px]")} style={cw.colStyle("title")}><span className="block truncate" title={l.title}>{l.title || dash}</span></td>
                    <td className={tdCls} style={cw.colStyle("email")}>{l.email ? <span className="text-slate-800">{l.email}</span> : <RevealContact kind="email" projectId={l.projectId} contact={contactInfo} />}</td>
                    <td className={tdCls} style={cw.colStyle("phone")}>{l.phone ? <span className="text-slate-800 tabular-nums">{l.phone}</span> : <RevealContact kind="phone" projectId={l.projectId} contact={contactInfo} />}</td>
                    <td className={cx(tdCls, "max-w-[180px]")} style={cw.colStyle("location")}><span className="block truncate">{l.location || dash}</span></td>
                    {extraShown.map((c) => { const v = l.extra?.[c.key] || ""; return <td key={c.key} className={cx(tdCls, "max-w-[260px]")} style={cw.colStyle(`x:${c.key}`)}>{v ? <span className="block truncate" title={v}>{v}</span> : dash}</td>; })}
                    <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")}>{l.owner || dash}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableShell>
        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} people`} />
        )}
      </section>
      {filtersOpen && <LeadFilters data={data} value={lf} onClose={() => setFiltersOpen(false)} onApply={(f) => { setLf(Object.fromEntries(Object.entries(f).filter(([, v]) => v))); setPage(1); setFiltersOpen(false); }} />}
    </div>
  );
}
