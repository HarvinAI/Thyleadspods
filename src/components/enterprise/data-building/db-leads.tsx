"use client";

import { useEffect, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { LinkedInGlyph, Pager } from "@/components/enterprise/sdr/accounts/ui";
import { Checkbox, TableShell, tdCls, thCls, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { EnrichButton, type EnrichLead } from "@/components/enterprise/enrich-leads";
import { DbStat, FilterSelect } from "@/components/enterprise/data-building/candidates";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Lead = { id: string; projectId: string; name: string; title: string; email: string; phone: string; linkedin: string; accountName: string; accountDomain: string; location: string; owner: string; inTal: boolean; employees?: string };
type Resp = Base & { stats: { all: number; netNew: number }; total: number; page: number; pages: number; per: number; items: Lead[] };

const dash = <span className="text-slate-300">—</span>;
const linkOf = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);

export default function DbLeads({ ctx }: { ctx: Ctx }) {
  const [segment, setSegment] = useState<"all" | "new">("all");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [owner, setOwner] = useState("");
  const [contact, setContact] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [picked, setPicked] = useState<Map<string, Lead>>(new Map());
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "dbleads", segment, q: debQ, owner, contact, page, per }, ctx.version);
  const rows = data?.items || [];
  const st = data?.stats;
  const any = !!(debQ || owner || contact);
  const rk = (l: Lead) => `${l.projectId}:${l.id}`;
  const allOn = rows.length > 0 && rows.every((l) => picked.has(rk(l)));
  const toEnrich: EnrichLead[] = Array.from(picked.values()).map((l) => ({ id: rk(l), name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees, projectId: l.projectId, email: l.email, phone: l.phone }));

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-stretch gap-3 mb-4">
        <DbStat label="Total leads discovered" sub="Every lead across your accounts" value={st?.all} active={segment === "all"} onClick={() => { setSegment("all"); setPage(1); }} />
        <DbStat label="Net New" sub="Leads at accounts not in your Active TAL yet" value={st?.netNew} active={segment === "new"} onClick={() => { setSegment("new"); setPage(1); }} tone="text-[#C94C1E]" />
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-white w-[300px] max-w-full focus-within:border-[#C94C1E]">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, title, email or account" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="Contact" value={contact} onChange={(v) => { setContact(v); setPage(1); }} allLabel="Any"
            options={[{ value: "email", label: "Has email" }, { value: "phone", label: "Has phone" }, { value: "linkedin", label: "Has LinkedIn" }, { value: "none", label: "No email or phone" }]} />
          {data?.head && <FilterSelect label="SDR" value={owner} onChange={(v) => { setOwner(v); setPage(1); }} allLabel="All" options={(data?.projects || []).map((p) => ({ value: p.id, label: p.clientName }))} />}
          {any && <button type="button" onClick={() => { setQ(""); setDebQ(""); setOwner(""); setContact(""); setPage(1); }} className="ml-auto h-10 px-2.5 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
        </div>
        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{picked.size.toLocaleString()} selected</span>
            <EnrichButton leads={toEnrich} />
            <button type="button" onClick={() => setPicked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}
        <TableShell>
          <table className="w-full min-w-[1200px]">
            <thead>
              <tr>
                <th className={cx(thCls, "w-12")}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((l) => picked.has(rk(l)))}
                  onChange={() => setPicked((m) => { const n = new Map(m); if (allOn) rows.forEach((l) => n.delete(rk(l))); else rows.forEach((l) => n.set(rk(l), l)); return n; })} /></th>
                <th className={thCls}>Lead</th><th className={thCls}>Account</th><th className={thCls}>Title</th><th className={thCls}>Email</th><th className={thCls}>Phone</th><th className={thCls}>LinkedIn</th><th className={thCls}>Location</th><th className={thCls}>{data?.head ? "SDR" : "Owner"}</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={9} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
              {data && rows.length === 0 && <tr><td colSpan={9} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{any ? "No leads match these filters." : "No leads yet. Build a new list to find leads at your accounts."}</td></tr>}
              {rows.map((l) => {
                const contactInfo = { name: l.name, title: l.title, linkedin: l.linkedin, company: l.accountName, domain: l.accountDomain, employeeCount: l.employees };
                const on = picked.has(rk(l));
                return (
                  <tr key={rk(l)} className={on ? "bg-[#FFFAF7]" : "hover:bg-slate-50/70"}>
                    <td className={tdCls}><Checkbox label={`Select ${l.name}`} checked={on} onChange={() => setPicked((m) => { const n = new Map(m); if (n.has(rk(l))) n.delete(rk(l)); else n.set(rk(l), l); return n; })} /></td>
                    <td className={tdCls}><span className="flex items-center gap-2.5 min-w-0"><span className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-500 grid place-items-center shrink-0" aria-hidden><UserRound size={16} strokeWidth={1.75} /></span><span className="font-semibold text-slate-900 truncate max-w-[200px]">{l.name || "—"}</span></span></td>
                    <td className={tdCls}>
                      <button type="button" onClick={() => ctx.openAccount({ projectId: l.projectId, domain: l.accountDomain })} className="flex items-center gap-2.5 min-w-0 text-left group">
                        <Logo domain={l.accountDomain} name={l.accountName} size={26} rounded="rounded-md" />
                        <span className="min-w-0"><span className="flex items-center gap-1.5"><span className="block font-medium text-slate-800 truncate max-w-[190px] group-hover:underline">{l.accountName || l.accountDomain}</span>{l.inTal && <span className="shrink-0 h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold uppercase tracking-wide inline-flex items-center">TAL</span>}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[190px]">{l.accountDomain}</span></span>
                      </button>
                    </td>
                    <td className={cx(tdCls, "max-w-[220px]")}><span className="block truncate" title={l.title}>{l.title || dash}</span></td>
                    <td className={tdCls}>{l.email ? <span className="text-slate-800">{l.email}</span> : <RevealContact kind="email" projectId={l.projectId} contact={contactInfo} />}</td>
                    <td className={tdCls}>{l.phone ? <span className="text-slate-800 tabular-nums">{l.phone}</span> : <RevealContact kind="phone" projectId={l.projectId} contact={contactInfo} />}</td>
                    <td className={tdCls}>{l.linkedin ? <a href={linkOf(l.linkedin)} target="_blank" rel="noreferrer" title={l.linkedin} className="inline-flex items-center gap-1.5 h-7 px-2 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50"><LinkedInGlyph size={13} />Profile</a> : dash}</td>
                    <td className={cx(tdCls, "max-w-[180px]")}><span className="block truncate">{l.location || dash}</span></td>
                    <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")}>{l.owner || dash}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableShell>
        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} leads`} />
        )}
      </section>
    </div>
  );
}
