"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExternalLink, Mail, Phone, Search, Users, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { LabeledSelect, LinkedInGlyph, Pager, type Option } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState, TableShell, tdCls, thCls, useDb, type Base } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Lead = { id: string; projectId: string; name: string; title: string; email: string; phone: string; linkedin: string; accountName: string; accountDomain: string; status: string; owner: string; profileName: string };
type Resp = Base & {
  stats: { leads: number; accounts: number; accountsWithLeads: number; withEmail: number; withPhone: number };
  statuses: Option[];
  total: number; page: number; pages: number; per: number; items: Lead[];
};

const STATUS_CLS: Record<string, string> = {
  New: "bg-slate-100 text-slate-600", Contacted: "bg-blue-50 text-blue-600", Engaged: "bg-emerald-50 text-emerald-700",
  Interested: "bg-emerald-50 text-emerald-700", "Not Interested": "bg-rose-50 text-rose-600", "Meeting Booked": "bg-violet-50 text-violet-600",
};

function linkOf(raw: string) { return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`; }

export default function TalLeads({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "leads", q: debQ, status, page, per }, ctx.version);
  const s = data?.stats;
  const gap = s ? s.accounts - s.accountsWithLeads : 0;

  const card = (label: string, value: number | undefined, sub: string) => (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-5 py-4 min-w-0">
      <p className="text-[24px] font-bold text-slate-900 leading-none tabular-nums">{loading && !data ? "…" : (value || 0).toLocaleString()}</p>
      <p className="text-[13px] text-slate-600 mt-2">{label}</p>
      <p className="text-[12px] text-slate-400 mt-0.5">{sub}</p>
    </div>
  );

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="grid grid-cols-2 @min-[1000px]:grid-cols-4 gap-4 mb-5">
        {card("Stakeholders", s?.leads, "At Active TAL accounts")}
        {card("Accounts covered", s?.accountsWithLeads, `of ${(s?.accounts || 0).toLocaleString()} in your TAL`)}
        {card("With email", s?.withEmail, s?.leads ? `${Math.round(((s.withEmail || 0) / s.leads) * 100)}% reachable by email` : "—")}
        {card("With phone", s?.withPhone, s?.leads ? `${Math.round(((s.withPhone || 0) / s.leads) * 100)}% reachable by phone` : "—")}
      </div>

      {gap > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">
          <Users size={15} className="shrink-0" />
          <span className="flex-1 min-w-[200px]">{gap.toLocaleString()} account{gap === 1 ? "" : "s"} in your Active TAL have no stakeholders yet.</span>
          <button type="button" onClick={() => ctx.go("tal")} className="font-semibold underline underline-offset-2">See which</button>
        </div>
      )}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-[52px] px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[420px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, title, email or company…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
          </label>
          <LabeledSelect label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} allLabel="All Status" options={data?.statuses || []} width={180} />
          <Link href="/leads" className="ml-auto inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Open all leads<ExternalLink size={14} /></Link>
        </div>

        {data && data.stats.accounts === 0 ? (
          <EmptyState icon={<Users size={26} />} title="No Active TAL yet" body="Leads here are the stakeholders at the accounts you're actively targeting. Add accounts to your Active TAL first."
            action={<Btn variant="primary" onClick={() => ctx.go("candidates", { status: "relevant" })}>Review candidates</Btn>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[980px]">
              <thead><tr>
                <th className={thCls}>Name</th><th className={thCls}>Title</th><th className={thCls}>Account</th><th className={thCls}>ICP Profile</th>
                <th className={thCls}>Status</th>{data?.head && <th className={thCls}>Owner</th>}<th className={cx(thCls, "text-center")}>Contact</th>
              </tr></thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={7} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && data.items.length === 0 && <tr><td colSpan={7} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{debQ || status ? "No leads match these filters." : "None of your TAL accounts have leads yet. Upload leads with these companies' domains."}</td></tr>}
                {(data?.items || []).map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <td className={tdCls}><span className="flex items-center gap-2.5 min-w-0"><Avatar name={l.name} size={30} /><span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[200px]">{l.name}</span>{l.email && <span className="block text-[11.5px] text-slate-400 truncate max-w-[200px]">{l.email}</span>}</span></span></td>
                    <td className={cx(tdCls, "text-slate-600 truncate max-w-[200px]")}>{l.title || "—"}</td>
                    <td className={tdCls}><button type="button" onClick={() => ctx.openAccount({ projectId: l.projectId, domain: l.accountDomain })} className="text-left min-w-0"><span className="block font-medium text-slate-800 truncate max-w-[180px] hover:text-[#C94C1E]">{l.accountName}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[180px]">{l.accountDomain}</span></button></td>
                    <td className={cx(tdCls, "text-slate-600 truncate max-w-[160px]")}>{l.profileName || "—"}</td>
                    <td className={tdCls}><span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap", STATUS_CLS[l.status] || "bg-slate-100 text-slate-600")}>{l.status}</span></td>
                    {data?.head && <td className={cx(tdCls, "text-slate-600 truncate max-w-[140px]")}>{l.owner}</td>}
                    <td className={cx(tdCls, "text-center")}>
                      <span className="inline-flex items-center gap-1">
                        {l.linkedin && <a href={linkOf(l.linkedin)} target="_blank" rel="noreferrer" title="LinkedIn" className="p-1.5 rounded-lg hover:bg-slate-100"><LinkedInGlyph size={16} /></a>}
                        {l.email && <span title={l.email} className="p-1.5 text-slate-500"><Mail size={16} /></span>}
                        {l.phone && <span title={l.phone} className="p-1.5 text-slate-500"><Phone size={16} /></span>}
                        {!l.linkedin && !l.email && !l.phone && <span className="text-slate-400">—</span>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        )}
        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} leads`} />
        )}
      </section>
    </div>
  );
}
