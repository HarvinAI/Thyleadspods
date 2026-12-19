"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, MoreHorizontal, Search, Users } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { LinkedInLink, PersonAvatar, TableShell, thCls } from "@/components/enterprise/data-building/shared";
import { Underline } from "@/components/enterprise/credits/credit-usage";

type Tab = "email" | "phone" | "enrich";
type Origin = "app" | "extension" | "list";
type RevealRow = { index: number; name: string; contacts: number; credits: number; verified: number; unverified: number; unavailable: number; pending: number; refunded: number; date: string; by: string };
type EnrichRow = { id: string; name: string; companies: number; people: number; filled: number; credits: number; status: string; date: string; by: string };
type Resp = { total: number; page: number; perPage: number; counts?: Record<Origin, number>; rows: Array<RevealRow | EnrichRow> };
type Contact = { name: string; title: string; company: string; domain: string; linkedin: string; value: string; state: string; credits: number; at: string };

const TABS = [["email", "Email"], ["phone", "Phone"], ["enrich", "Enrichment requests"]] as const;
const ORIGINS = [["app", "Manual"], ["extension", "Chrome extension"], ["list", "Automated"]] as const;
const when = (s: string) => new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const shortDate = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const n = (v: number) => v.toLocaleString("en-US");

function Stat({ value, label, tone }: { value: number | string; label: string; tone?: string }) {
  return (
    <div className="min-w-[72px]">
      <p className={cx("text-[14px] tabular-nums", tone || "text-slate-900")}>{typeof value === "number" ? n(value) : value}</p>
      <p className={cx("text-[13px]", tone || "text-slate-500")}>{label}</p>
    </div>
  );
}

type MenuItem = { label: string; icon: ReactNode; onClick?: () => void; href?: string };

function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button type="button" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={cx("grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors", open && "bg-slate-100 text-slate-900")}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-30 min-w-[180px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {items.map((it) => it.href ? (
            <Link key={it.label} role="menuitem" href={it.href} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-3 h-9 text-[13px] text-slate-700 hover:bg-slate-50">{it.icon}{it.label}</Link>
          ) : (
            <button key={it.label} type="button" role="menuitem" onClick={() => { setOpen(false); it.onClick?.(); }} className="w-full flex items-center gap-2.5 px-3 h-9 text-[13px] text-slate-700 hover:bg-slate-50 text-left">{it.icon}{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const csvCell = (v: string | number) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

export default function DataRequests({ actor }: { actor: string }) {
  const [tab, setTab] = useState<Tab>("email");
  const [origin, setOrigin] = useState<Origin>("app");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<RevealRow | null>(null);
  const [contacts, setContacts] = useState<Contact[] | null>(null);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ actor, tab, origin, page: String(page) });
    fetch(`/api/enterprise/data-requests?${q}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!live) return; if (r.ok) { setData(j as Resp); setError(""); } else setError(j.error || "Couldn't load data requests."); })
      .catch(() => { if (live) setError("Couldn't connect. Try again."); });
    return () => { live = false; };
  }, [actor, tab, origin, page]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const q = new URLSearchParams({ actor, tab, origin, view: "contacts", index: String(open.index) });
    fetch(`/api/enterprise/data-requests?${q}`, { cache: "no-store" })
      .then((r) => r.json()).then((j: { contacts?: Contact[] }) => { if (live) setContacts(j.contacts || []); })
      .catch(() => { if (live) setContacts([]); });
    return () => { live = false; };
  }, [open, actor, tab, origin]);

  const pick = (t: Tab) => { setTab(t); setPage(1); setData(null); };
  const pickOrigin = (o: Origin) => { setOrigin(o); setPage(1); setData(null); };
  const from = data ? (data.page - 1) * data.perPage + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.perPage) : 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const unit = tab === "phone" ? "Found" : "Verified";
  const [exporting, setExporting] = useState<number | null>(null);

  async function exportRow(r: RevealRow) {
    setExporting(r.index);
    const q = new URLSearchParams({ actor, tab, origin, view: "contacts", index: String(r.index) });
    const j = await fetch(`/api/enterprise/data-requests?${q}`, { cache: "no-store" }).then((x) => x.json()).catch(() => ({})) as { contacts?: Contact[] };
    setExporting(null);
    const list = j.contacts || [];
    const head = ["Name", "Title", "Company", "LinkedIn", tab === "phone" ? "Phone" : "Email", "Result", "Credits", "Revealed at"];
    const lines = [head, ...list.map((c) => [c.name, c.title, c.company, c.linkedin, c.value, c.state, c.credits, new Date(c.at).toISOString()])].map((row) => row.map(csvCell).join(","));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `${r.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  const back = useCallback(() => setOpen(null), []);
  if (open) return <ContactsView row={open} tab={tab} contacts={contacts} exporting={exporting === open.index} onExport={() => void exportRow(open)} onBack={back} />;

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Data requests</h1>
          <HeadCorner />
        </div>
        <Underline items={TABS} value={tab} onChange={pick} />
        <section className="rounded-xl border border-slate-200 bg-white">
          {tab !== "enrich" && (
            <div className="px-6 pt-4 border-b border-slate-200">
              <Underline items={ORIGINS.map(([k, l]) => [k, data?.counts ? `${l} (${n(data.counts[k] || 0)})` : l] as const)} value={origin} onChange={pickOrigin} size="sm" />
            </div>
          )}
          {error && <p className="px-6 py-10 text-center text-[13.5px] text-rose-600">{error}</p>}
          {!error && !data && <div className="p-6 space-y-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-14 rounded-lg skln" />)}</div>}
          {!error && data && data.rows.length === 0 && (
            <div className="px-6 py-16 text-center">
              <p className="text-[14px] text-slate-800">No {tab === "enrich" ? "enrichment requests" : `${tab} requests`} yet</p>
              <p className="mt-1 text-[13px] text-slate-500">{tab === "enrich" ? "Files you upload to enrich appear here." : origin === "extension" ? "Contacts you reveal with the Chrome extension appear here." : origin === "list" ? "Contacts revealed while a list is built appear here." : "Contacts you reveal in the app appear here."}</p>
            </div>
          )}
          {!error && data && data.rows.length > 0 && (
            <ul className="divide-y divide-slate-200">
              {tab === "enrich" ? (data.rows as EnrichRow[]).map((r) => (
                <li key={r.id} className="flex items-center gap-6 px-6 py-4">
                  <p className="flex-1 min-w-0 truncate text-[14px] text-slate-900" title={r.name}>{r.name}</p>
                  <div className="flex items-center gap-4 shrink-0">
                    <Stat value={r.companies} label="Companies" />
                    <Stat value={r.people} label="People" />
                    <span className="w-px h-9 bg-slate-200" />
                    <Stat value={r.filled} label="Fields filled" />
                    <Stat value={r.credits} label="Credits" />
                    <Stat value={r.status} label="Status" tone={r.status === "Enriched" ? "text-slate-900" : "text-slate-500"} />
                    <span className="w-px h-9 bg-slate-200" />
                    <span className="w-14 text-[13px] text-slate-600">{shortDate(r.date)}</span>
                    <span title={r.by}><Avatar name={r.by} size={30} /></span>
                    <RowMenu label={r.name} items={[{ label: "Open list", icon: <ExternalLink size={14} />, href: `/data-building/lists?build=${encodeURIComponent(r.id)}` }]} />
                  </div>
                </li>
              )) : (data.rows as RevealRow[]).map((r) => (
                <li key={r.index}>
                  <div role="button" tabIndex={0} onClick={() => { setContacts(null); setOpen(r); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setContacts(null); setOpen(r); } }}
                    className="w-full flex items-center gap-6 px-6 py-4 text-left cursor-pointer hover:bg-slate-50 transition-colors focus:outline-none focus-visible:bg-slate-50">
                    <p className="flex-1 min-w-0 truncate text-[14px] text-slate-900" title={r.name}>{r.name}</p>
                    <div className="flex items-center gap-4 shrink-0">
                      <Stat value={r.contacts} label="Contacts" />
                      <Stat value={r.credits} label="Credits" />
                      <span className="w-px h-9 bg-slate-200" />
                      <Stat value={r.verified} label={unit} />
                      {tab === "email" && <Stat value={r.unverified} label="Unverified" />}
                      <Stat value={r.unavailable + r.pending} label={r.pending ? "Not found yet" : "Unavailable"} tone={r.unavailable + r.pending ? undefined : "text-slate-500"} />
                      <Stat value={r.refunded} label="Refunded" tone="text-[#B5707C]" />
                      <span className="w-px h-9 bg-slate-200" />
                      <span className="w-14 text-[13px] text-slate-600">{shortDate(r.date)}</span>
                      <span title={r.by}><Avatar name={r.by} size={30} /></span>
                      <RowMenu label={r.name} items={[
                        { label: "View contacts", icon: <Users size={14} />, onClick: () => { setContacts(null); setOpen(r); } },
                        { label: exporting === r.index ? "Exporting…" : "Export", icon: <Download size={14} />, onClick: () => void exportRow(r) },
                      ]} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {data && data.total > 0 && (
            <div className="flex items-center justify-end gap-3 px-6 py-3 border-t border-slate-200 text-[13px] text-slate-600">
              <span className="tabular-nums">{n(from)}–{n(to)} of {n(data.total)}</span>
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="grid place-items-center w-8 h-8 rounded-md border border-slate-200 disabled:opacity-40 hover:bg-slate-50"><ChevronLeft size={15} /></button>
              <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="grid place-items-center w-8 h-8 rounded-md border border-slate-200 disabled:opacity-40 hover:bg-slate-50"><ChevronRight size={15} /></button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ContactsView({ row, tab, contacts, exporting, onExport, onBack }: { row: RevealRow; tab: Tab; contacts: Contact[] | null; exporting: boolean; onExport: () => void; onBack: () => void }) {
  const [q, setQ] = useState("");
  useEffect(() => {
    window.history.pushState({ dataRequest: row.index }, "");
    const pop = () => onBack();
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [row.index, onBack]);
  const needle = q.trim().toLowerCase();
  const shown = (contacts || []).filter((c) => !needle || [c.name, c.title, c.company, c.value].some((v) => v.toLowerCase().includes(needle)));
  const kind = tab === "phone" ? "Phone" : "Email";
  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-900"><ArrowLeft size={14} />Data requests</button>
            <h1 className="mt-1.5 text-[22px] leading-tight font-semibold tracking-tight text-slate-900 truncate">{row.name}</h1>
          </div>
          <HeadCorner />
        </div>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <Stat value={row.contacts} label="Contacts" />
          <Stat value={row.credits} label="Credits" />
          <Stat value={row.verified} label={tab === "phone" ? "Found" : "Verified"} />
          {tab === "email" && <Stat value={row.unverified} label="Unverified" />}
          <Stat value={row.unavailable + row.pending} label={row.pending ? "Not found yet" : "Unavailable"} />
          <Stat value={row.refunded} label="Refunded" tone="text-[#B5707C]" />
        </div>
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
            <label className="flex items-center gap-2 h-9 w-[320px] max-w-full px-3 rounded-lg border border-slate-200 text-slate-500 focus-within:border-[var(--select-border)]">
              <Search size={14} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company or email" aria-label="Search contacts" className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-900 outline-none placeholder:text-slate-400" />
            </label>
            <button type="button" onClick={onExport} disabled={exporting || !contacts?.length} className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 text-[13px] text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={14} />{exporting ? "Exporting…" : "Export"}</button>
          </div>
          <TableShell loading={!contacts} maxH="max-h-[calc(100vh-300px)]">
            <table className="w-full min-w-[1000px]">
              <thead><tr>
                <th className={thCls}>Full name</th><th className={thCls}>Company</th><th className={thCls}>Title</th><th className={thCls}>{kind}</th><th className={cx(thCls, "text-right")}>Credits</th><th className={thCls}>Revealed</th>
              </tr></thead>
              <tbody>
                {contacts && shown.length === 0 && <tr><td colSpan={6} className="px-4 py-12 text-center text-[13.5px] text-slate-500">{needle ? "No contacts match your search." : "No contacts found for this request."}</td></tr>}
                {shown.map((c, i) => (
                  <tr key={i} className="border-b border-slate-100 text-[13px] hover:bg-slate-50">
                    <td className="px-4 py-2.5"><span className="flex items-center gap-2.5 min-w-0"><PersonAvatar name={c.name || "Unknown"} size={28} /><span className="truncate max-w-[220px] font-medium text-slate-900">{c.name || "Unknown"}</span><LinkedInLink url={c.linkedin} label={`${c.name} on LinkedIn`} size={15} /></span></td>
                    <td className="px-4 py-2.5"><span className="flex items-center gap-2.5 min-w-0">{c.domain && <Logo domain={c.domain} name={c.company} size={24} rounded="rounded-md" />}<span className="min-w-0"><span className="block truncate max-w-[200px] text-slate-800">{c.company || "—"}</span>{c.domain && c.domain !== c.company && <span className="block truncate max-w-[200px] text-[12px] text-slate-500">{c.domain}</span>}</span></span></td>
                    <td className="px-4 py-2.5"><span className="block truncate max-w-[240px] text-slate-700" title={c.title}>{c.title || "—"}</span></td>
                    <td className="px-4 py-2.5"><span className="block truncate max-w-[260px] text-slate-800">{c.value || <span className="text-slate-400">—</span>}</span></td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{n(c.credits)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{when(c.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
          {contacts && <div className="px-4 py-3 border-t border-slate-200 text-[13px] text-slate-600">{needle ? `${n(shown.length)} of ${n(contacts.length)} contacts` : `${n(contacts.length)} ${contacts.length === 1 ? "contact" : "contacts"}`}</div>}
        </section>
      </div>
    </div>
  );
}
