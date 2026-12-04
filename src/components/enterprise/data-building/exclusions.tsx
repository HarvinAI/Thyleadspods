"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useRef, useState } from "react";
import { Ban, FileUp, Loader2, Plus, Search, UploadCloud, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, Modal, Pager, PrimaryBtn, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState, TableShell, dbPost, tdCls, thCls, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Item = { id: string; domain: string; name: string; source: string; note: string; at: string | null; removable: boolean; logoDomain?: string };
type Resp = Base & { counts: Record<string, number>; total?: number; page?: number; pages?: number; per?: number; items?: Item[] };

const TABS = [
  { key: "dnc", noun: "DNC companies", label: "DNC", kind: "dnc", empty: "Do Not Contact companies are never recommended or emailed." },
  { key: "existing", noun: "existing domains", label: "Existing domains", kind: "existing", empty: "Upload domains you already work with, from your CRM, client lists or past campaigns. Harvin skips them when finding new accounts." },
  { key: "opportunities", noun: "active opportunities", label: "Active opportunities", kind: "opportunity", empty: "Companies with an open opportunity are kept out of new lists and appear here automatically." },
  { key: "competitors", noun: "competitors", label: "Competitors", kind: "competitor", empty: "Competitors are kept out of every list Harvin builds." },
] as const;

async function readEntries(file: File): Promise<string[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const headers = Object.keys(rows[0] || {});
  const pick = (rx: RegExp) => headers.find((h) => rx.test(h));
  const dom = pick(/domain|website|url|site/i), name = pick(/company|account|name|organi[sz]ation/i);
  if (!dom && !name) return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 }).map((r) => String(r?.[0] ?? "")).filter(Boolean);
  return rows.map((r) => [String(r[dom || ""] ?? "").trim(), String(r[name || ""] ?? "").trim()].filter(Boolean).join(", ")).filter(Boolean);
}

const DOMAIN_RX = /(^|[\s,;@/])(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?=$|[\s,;/:?#])/i;

function AddModal({ ctx, kind, label, onClose, onDone }: { ctx: Ctx; kind: string; label: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const all = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const lines = all.filter((x) => DOMAIN_RX.test(x));
  const bad = all.length - lines.length;
  async function take(f: File | undefined) {
    if (!f) return;
    try { const list = await readEntries(f); setText((t) => [t.trim(), ...list].filter(Boolean).join("\n")); setFile(f.name); }
    catch { ctx.say(false, `Couldn't read ${f.name}. Save it as CSV or Excel and try again.`); }
    if (ref.current) ref.current.value = "";
  }
  async function save() {
    if (lines.length === 0) { ctx.say(false, "Enter company domains, such as acme.com. Company names aren't accepted."); return; }
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "addExclusions", kind, entries: lines });
    setBusy(false);
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) onDone();
  }
  return (
    <Modal title={`Add to ${label}`} subtitle="Paste one domain per line, such as acme.com, or upload a CSV or Excel file. Company names aren't accepted because many companies share one." onClose={onClose} width={620}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => void save()} disabled={busy || lines.length === 0}>{busy ? "Adding…" : `Add ${lines.length ? lines.length.toLocaleString() : ""} ${lines.length === 1 ? "account" : "accounts"}`}</PrimaryBtn></>}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder={"acme.com\nglobex.com\ninitech.io"}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-[13.5px] font-mono focus:outline-none focus:border-[#C94C1E]" />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
        <button type="button" onClick={() => ref.current?.click()} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><FileUp size={15} />Upload a file</button>
        <span className="text-[12.5px] text-slate-500">{file ? `Read ${file}. ` : ""}{lines.length.toLocaleString()} {lines.length === 1 ? "domain" : "domains"}.{bad > 0 && <span className="text-amber-700"> {bad.toLocaleString()} {bad === 1 ? "line has" : "lines have"} no domain and will be skipped.</span>}</span>
      </div>
    </Modal>
  );
}

function DomainDrop({ ctx, compact, onDone }: { ctx: Ctx; compact: boolean; onDone: () => void }) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  async function take(f: File | undefined) {
    if (ref.current) ref.current.value = "";
    if (!f) return;
    let list: string[] = [];
    try { list = await readEntries(f); } catch { ctx.say(false, `Couldn't read ${f.name}. Save it as CSV or Excel and try again.`); return; }
    if (list.length === 0) { ctx.say(false, `No domains found in ${f.name}.`); return; }
    let added = 0;
    for (let i = 0; i < list.length; i += 5000) {
      setBusy(`Adding ${Math.min(i + 5000, list.length).toLocaleString()} of ${list.length.toLocaleString()} from ${f.name}`);
      const r = await dbPost(ctx.actor, { action: "addExclusions", kind: "existing", entries: list.slice(i, i + 5000) });
      if (!r.ok) { setBusy(""); ctx.say(false, String(r.json.error || "Couldn't upload these domains. Try again.")); onDone(); return; }
      added += Number(r.json.added) || 0;
    }
    setBusy("");
    ctx.say(true, `${added.toLocaleString()} new domain${added === 1 ? "" : "s"} added from ${f.name}.${list.length - added > 0 ? ` ${(list.length - added).toLocaleString()} were already on the list.` : ""}`);
    onDone();
  }
  return (
    <div className={cx("p-4", !compact && "pb-2")}>
      <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
      <button type="button" disabled={!!busy} onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files?.[0]); }}
        className={cx("w-full flex items-center gap-4 rounded-xl border border-dashed text-left transition-colors disabled:cursor-wait",
          compact ? "px-4 py-3" : "flex-col sm:flex-row px-6 py-7",
          over ? "border-[#C94C1E] bg-[#FEF3EE]" : "border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50")}>
        <span className={cx("grid place-items-center shrink-0 rounded-xl bg-white border border-slate-200 text-[#C94C1E]", compact ? "w-10 h-10" : "w-14 h-14")}>
          {busy ? <Loader2 size={compact ? 18 : 24} className="animate-spin" /> : <UploadCloud size={compact ? 18 : 24} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("block font-semibold text-slate-900", compact ? "text-[13.5px]" : "text-[15px]")}>{busy || (compact ? "Upload more domains" : "Upload the domains you already have")}</span>
          <span className="block text-[12.5px] text-slate-500 mt-0.5">{busy ? "Keep this page open until the upload finishes." : "Drop a CSV or Excel file here, or click to browse. Harvin reads the domain or website column and excludes these companies from every new list."}</span>
        </span>
        {!busy && <span className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-slate-700"><FileUp size={15} />Choose file</span>}
      </button>
    </div>
  );
}

export default function Exclusions({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("dnc");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState(0);
  const [cprofile, setCprofile] = useState("own");
  const companyProfiles = useCompanyContext(ctx.actor);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "exclusions", tab, q: debQ, page, per, cprofile }, ctx.version + v);
  const meta = TABS.find((t) => t.key === tab)!;
  const rows = data?.items || [];
  async function remove(r: Item) {
    const res = await dbPost(ctx.actor, { action: "removeExclusion", id: r.id });
    ctx.say(res.ok, String(res.json.message || res.json.error || ""));
    setV((x) => x + 1);
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => { setTab(t.key); setPage(1); }}
            className={cx("h-10 px-4 rounded-xl border text-[13.5px] font-semibold", tab === t.key ? "border-[#E9B8A3] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
            {t.label} <sup className="tabular-nums opacity-70">{(data?.counts[t.key] || 0).toLocaleString()}</sup>
          </button>
        ))}
        {companyProfiles.profiles.length > 1 && (
          <Dropdown value={cprofile} onChange={(val) => { setCprofile(val); setPage(1); }} ariaLabel="Company profile" menuWidth={240} variant="field"
            className="ml-auto !w-auto min-w-[220px]" prefix={<span className="text-slate-500 mr-1.5 shrink-0">Company profile</span>}
            options={[{ value: "all", label: "All profiles" }, ...companyProfiles.profiles.map((p) => ({ value: p.id, label: p.own ? `${p.name} (you)` : p.name }))]} />
        )}
        {meta.kind && <Btn variant="primary" onClick={() => setAdding(true)} icon={<Plus size={16} />} className={cx("h-10", companyProfiles.profiles.length > 1 ? "" : "ml-auto")}>{tab === "existing" ? "Paste domains" : "Add companies"}</Btn>}
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <>
            {tab === "existing" && data && <DomainDrop ctx={ctx} compact={(data.counts.existing || 0) > 0} onDone={() => setV((x) => x + 1)} />}
            {!(tab === "existing" && data && !(data.counts.existing || 0)) && <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
              <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[400px] focus-within:border-[#C94C1E]">
                <Search size={16} className="text-slate-400 shrink-0" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${meta.noun}…`} className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
                {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
              </label>
            </div>}
            {data && (data.counts[tab] || 0) === 0 && tab === "existing" ? null : data && (data.counts[tab] || 0) === 0 ? (
              <EmptyState icon={<Ban size={26} />} title={`No ${meta.noun} yet`} body={meta.empty}
                action={meta.kind ? <Btn variant="primary" onClick={() => setAdding(true)} icon={<Plus size={16} />}>Add companies</Btn> : undefined} />
            ) : (
              <TableShell>
                <table className="w-full min-w-[820px]">
                  <thead><tr>
                    <th className={thCls}>Company</th><th className={thCls}>Source</th><th className={thCls}>Added</th><th className={cx(thCls, "text-right")}>Action</th>
                  </tr></thead>
                  <tbody>
                    {loading && !data && Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={4} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                    {data && rows.length === 0 && <tr><td colSpan={4} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No results match your search.</td></tr>}
                    {rows.map((r) => {
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className={tdCls}><span className="flex items-center gap-3 min-w-0"><Logo domain={r.domain || r.logoDomain || ""} name={r.name} size={30} rounded="rounded-lg" /><span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[260px]">{r.name}</span>{r.domain && r.domain !== r.name && <span className="block text-[11.5px] text-slate-400">{r.domain}</span>}</span></span></td>
                          <td className={cx(tdCls, "text-slate-600")}><span className="block">{r.source}</span>{r.note && <span className="block text-[11.5px] text-slate-400">{r.note}</span>}</td>
                          <td className={cx(tdCls, "text-slate-500 whitespace-nowrap")}>{r.at ? fmtAgo(r.at) : "Not available"}</td>
                          <td className={cx(tdCls, "text-right")}>
                            {r.removable ? <button type="button" onClick={() => void remove(r)} className="h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-600">Remove</button>
                                : <span className="text-[12px] text-slate-400">Managed elsewhere</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableShell>
            )}
            {data && (data.total || 0) > 0 && <Pager page={data.page || 1} pages={data.pages || 1} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`${(data.total || 0).toLocaleString()} ${meta.noun}`} />}
        </>
      </section>
      {adding && meta.kind && <AddModal ctx={ctx} kind={meta.kind} label={meta.label} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setV((x) => x + 1); }} />}
    </div>
  );
}
