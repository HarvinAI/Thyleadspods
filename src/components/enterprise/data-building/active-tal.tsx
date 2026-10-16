"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download, Eye, FileSpreadsheet, Filter, Flag, MoreVertical, Plus, Repeat, Search, ShieldBan, Shuffle, Sparkles, UserMinus, Users, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, KebabMenu, LabeledSelect, Modal, Pager, PrimaryBtn, downloadCsv, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { SingleModal } from "@/components/enterprise/sdr/accounts/sdr-accounts";
import {
  Btn, Checkbox, EmptyState, PriorityPill, ScorePill, TableShell, UsageBar, dbPost, scoreCls, tdCls, thCls, useDb,
  type AccountRow, type Base, type Summary,
} from "@/components/enterprise/data-building/shared";
import { MoveModal, addDnc, changeState, itemOf } from "@/components/enterprise/data-building/candidates";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { TalPriority } from "@/lib/enterprise/data-building-rules";

type Resp = Base & { summary: Summary; total: number; page: number; pages: number; per: number; items: AccountRow[] };
type SearchResp = Base & { profileId: string; total: number; items: Array<{ projectId: string; domain: string; name: string; industry: string; employees: string; owner: string; score: number | null }> };

function AddAccountsModal({ ctx, base, onClose }: { ctx: Ctx; base: Base | null; onClose: () => void }) {
  const [tab, setTab] = useState<"search" | "upload" | "manual">("search");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [profile, setProfile] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [manual, setManual] = useState(false);
  const res = useDb<SearchResp>(tab === "search" ? ctx.actor : "", { view: "search", q: term, profile }, ctx.version);
  const items = res.data?.items || [];
  const k = (r: { projectId: string; domain: string }) => `${r.projectId}|${r.domain}`;

  async function add(list: Array<{ projectId: string; domain: string }>, source = "search") {
    if (list.length === 0) return;
    setBusy(list.length === 1 ? k(list[0]) : "bulk");
    const r = await dbPost(ctx.actor, { action: "addToTal", source, profileId: profile || res.data?.profileId || "", items: list.map(itemOf), fresh: source === "manual" });
    setBusy("");
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) { setChecked(new Set()); ctx.refresh(); }
  }

  if (manual) {
    return (
      <SingleModal actor={ctx.actor} projects={base?.projects || []} label={base?.head ? "SDR workspace" : "Client"} onClose={() => setManual(false)}
        onDone={async (msg, added) => {
          setManual(false);
          if (added) await add([added], "manual");
          else ctx.say(true, msg);
          ctx.refresh(true);
          setTab("search");
        }} />
    );
  }

  return (
    <Modal title="Add Accounts to TAL" onClose={onClose} width={760}
      footer={tab === "search" ? <><GhostBtn onClick={onClose}>Close</GhostBtn><PrimaryBtn disabled={checked.size === 0} busy={busy === "bulk"} onClick={() => add(items.filter((i) => checked.has(k(i))))}>Add {checked.size || ""} selected</PrimaryBtn></> : undefined}>
      <div className="flex gap-1 border-b border-slate-200 -mt-1 mb-4">
        {([["search", "Search & Add"], ["upload", "Upload Sheet"], ["manual", "Add Manually"]] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)}
            className={cx("relative h-10 px-3 text-[13.5px] font-semibold", tab === key ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800")}>
            {label}{tab === key && <span className="absolute left-1 right-1 -bottom-px h-[3px] rounded-t bg-[#C94C1E]" />}
          </button>
        ))}
      </div>

      {tab === "search" && (
        <div>
          <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} className="flex gap-2.5 mb-3">
            <label className="flex-1 flex items-center gap-2 h-11 px-3 rounded-xl border border-slate-200 focus-within:border-[#C94C1E]">
              <Search size={16} className="text-slate-400" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your database by company, domain or industry" className="flex-1 min-w-0 text-[14px] focus:outline-none" />
            </label>
            <Btn variant="primary" onClick={() => setTerm(q.trim())} className="h-11 px-5">Search</Btn>
          </form>
          {(base?.profileOptions || []).length > 0 && (
            <label className="flex items-center gap-2 text-[12.5px] text-slate-500 mb-3">Score against
              <select value={profile || res.data?.profileId || ""} onChange={(e) => setProfile(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 text-[12.5px] text-slate-700">
                {(base?.profileOptions || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full">
              <thead><tr className="bg-slate-50 text-left text-[12.5px] font-semibold text-slate-500">
                <th className="w-10 px-3 py-2.5"><Checkbox label="Select all" checked={items.length > 0 && items.every((i) => checked.has(k(i)))} onChange={() => setChecked(items.every((i) => checked.has(k(i))) ? new Set() : new Set(items.map(k)))} /></th>
                <th className="px-3 py-2.5">Company</th><th className="px-3 py-2.5">Domain</th><th className="px-3 py-2.5">Industry</th><th className="px-3 py-2.5">Size</th>
                <th className="px-3 py-2.5 text-center">ICP Score</th><th className="px-3 py-2.5 text-center">Actions</th>
              </tr></thead>
              <tbody>
                {res.loading && !res.data && <tr><td colSpan={7} className="px-3 py-6 text-center text-[13px] text-slate-400">Searching…</td></tr>}
                {res.data && items.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-[13px] text-slate-500">{term ? `No accounts outside your TAL match “${term}”.` : "Every account in your database is already in your Active TAL."} Use Upload Sheet or Add Manually to add new ones.</td></tr>}
                {items.map((i) => (
                  <tr key={k(i)} className="border-t border-slate-100 text-[13.5px]">
                    <td className="px-3 py-2.5"><Checkbox label={`Select ${i.name}`} checked={checked.has(k(i))} onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(k(i))) n.delete(k(i)); else n.add(k(i)); return n; })} /></td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 truncate max-w-[180px]">{i.name}</td>
                    <td className="px-3 py-2.5 text-slate-500 truncate max-w-[160px]">{i.domain}</td>
                    <td className="px-3 py-2.5 text-slate-600 truncate max-w-[140px]">{i.industry || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{i.employees || "—"}</td>
                    <td className="px-3 py-2.5 text-center"><span className={cx("inline-flex min-w-[40px] justify-center h-7 items-center rounded-lg text-[12.5px] font-bold", scoreCls(i.score))}>{i.score ?? "—"}</span></td>
                    <td className="px-3 py-2.5 text-center">
                      <button type="button" onClick={() => add([i])} disabled={busy === k(i)} className="h-8 px-3.5 rounded-lg border border-indigo-200 text-[12.5px] font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50">{busy === k(i) ? "Adding…" : "Add"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.data && res.data.total > items.length && <p className="text-[12px] text-slate-400 mt-2">Showing the top {items.length} of {res.data.total.toLocaleString()} matches. Refine your search to narrow it down.</p>}
        </div>
      )}

      {tab === "upload" && (
        <div className="text-center py-6">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-sky-50 text-sky-600 grid place-items-center"><FileSpreadsheet size={26} /></span>
          <p className="mt-3 text-[15px] font-bold text-slate-900">Upload a sheet of accounts</p>
          <p className="mt-1 text-[13.5px] text-slate-500 max-w-md mx-auto">CSV or Excel. You&apos;ll map your columns to the required fields (marked REQ) before anything is imported. New accounts are scored against your active ICP profiles and appear in Candidates.</p>
          <div className="mt-5"><Btn variant="primary" onClick={() => { onClose(); ctx.openUpload(); }} icon={<FileSpreadsheet size={16} />}>Choose file</Btn></div>
        </div>
      )}

      {tab === "manual" && (
        <div className="text-center py-6">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Plus size={26} /></span>
          <p className="mt-3 text-[15px] font-bold text-slate-900">Add one account by hand</p>
          <p className="mt-1 text-[13.5px] text-slate-500 max-w-md mx-auto">Enter the company and its website. It&apos;s saved to your database, scored and added straight to your Active TAL.</p>
          <div className="mt-5"><Btn variant="primary" onClick={() => setManual(true)} icon={<Plus size={16} />}>Enter account details</Btn></div>
        </div>
      )}
    </Modal>
  );
}

function ReplaceModal({ ctx, rows, onClose, onDone }: { ctx: Ctx; rows: AccountRow[]; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Replace accounts" subtitle={`Archive ${rows.length === 1 ? rows[0].name : `${rows.length} accounts`} and fill the slots with your highest-scoring relevant candidates.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={async () => {
        setBusy(true);
        const r = await dbPost(ctx.actor, { action: "replace", items: rows.map(itemOf) });
        setBusy(false);
        ctx.say(r.ok, String(r.json.message || r.json.error || ""));
        if (r.ok) onDone();
      }}>Replace {rows.length}</PrimaryBtn></>}>
      <ul className="max-h-60 overflow-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map((r) => <li key={`${r.projectId}|${r.domain}`} className="flex items-center justify-between px-3 py-2 text-[13px]"><span className="font-semibold text-slate-800 truncate">{r.name}</span><ScorePill n={r.score} /></li>)}
      </ul>
    </Modal>
  );
}

export default function ActiveTal({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [profile, setProfile] = useState("");
  const [priority, setPriority] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [more, setMore] = useState(false);
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [checked, setChecked] = useState<Map<string, AccountRow>>(new Map());
  const [modal, setModal] = useState<"" | "add" | "replace" | "move">("");
  const [target, setTarget] = useState<AccountRow[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const saveKey = `db.tal.view.${ctx.actor}`;

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(saveKey);
      if (!raw) return;
      const v = JSON.parse(raw) as { profile?: string; priority?: string; owner?: string; status?: string; sort?: string; per?: number };
      const t = window.setTimeout(() => { setProfile(v.profile || ""); setPriority(v.priority || ""); setOwner(v.owner || ""); setStatus(v.status || ""); if (v.sort) setSort(v.sort); if (v.per) setPer(v.per); }, 0);
      return () => window.clearTimeout(t);
    } catch {}
  }, [saveKey]);

  const query = { view: "tal", q: debQ, profile, priority, owner, status, sort, page, per };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const rows = data?.items || [];
  const key = (r: AccountRow) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const s = data?.summary;
  const anyFilter = !!(debQ || profile || priority || owner || status);

  async function setPrio(list: AccountRow[], p: TalPriority) {
    const r = await dbPost(ctx.actor, { action: "priority", priority: p, items: list.map(itemOf) });
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) ctx.refresh();
  }

  async function exportCsv() {
    setExportOpen(false);
    const sp = new URLSearchParams({ actor: ctx.actor, format: "csv" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    if (!(await downloadCsv(`/api/data-building?${sp.toString()}`, "active-tal.csv"))) ctx.say(false, "Export failed.");
  }

  const remove = async (list: AccountRow[]) => { if (await changeState(ctx, list, "candidate")) setChecked(new Map()); };

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-4 flex-wrap">
          <UsageBar used={s?.talCompany || 0} limit={s?.limit || 5000} compact />
          {data?.head && s && s.tal !== s.talCompany && <span className="text-[12.5px] text-slate-500">{s.tal.toLocaleString()} in the workspaces you can see</span>}
        </div>
        <div className="flex items-center gap-2.5">
          <Btn variant="primary" onClick={() => setModal("add")} icon={<Plus size={17} />} className="h-11 px-5">Add Accounts</Btn>
          <Btn onClick={() => { if (selected.length === 0) { ctx.say(false, "Select the accounts you want to replace."); return; } setTarget(selected); setModal("replace"); }} icon={<Repeat size={16} />} className="h-11">Replace Accounts</Btn>
          <div className="relative">
            <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={16} />} className="h-11 border-indigo-200 text-indigo-600 hover:bg-indigo-50">Export<ChevronDown size={14} /></Btn>
            {exportOpen && (
              <div className="absolute right-0 mt-1.5 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                <button type="button" onClick={exportCsv} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Export CSV ({(data?.total || 0).toLocaleString()} accounts)</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-[52px] px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[400px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
          </label>
          <LabeledSelect label="ICP Profile" value={profile} onChange={(v) => { setProfile(v); setPage(1); }} allLabel="All ICP Profiles" options={(data?.profileOptions || []).map((p) => ({ value: p.id, label: p.name }))} width={190} />
          <LabeledSelect label="Fit status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} allLabel="All Status" options={[{ value: "relevant", label: "Relevant" }, { value: "review", label: "Needs Review" }, { value: "not_relevant", label: "Not Relevant" }]} width={160} />
          {data?.head && <LabeledSelect label="Owner" value={owner} onChange={(v) => { setOwner(v); setPage(1); }} allLabel="All Owners" options={(data?.projects || []).map((p) => ({ value: p.id, label: p.clientName }))} width={170} />}
          <button type="button" onClick={() => setMore((m) => !m)} className={cx("h-[52px] px-4 rounded-xl border text-[13.5px] font-semibold inline-flex items-center gap-1.5", more || priority ? "border-[#F3C3AE] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            More Filters<ChevronDown size={14} className={cx("transition-transform", more && "rotate-180")} />
          </button>
          <div className="ml-auto flex items-center gap-2">
            {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setProfile(""); setPriority(""); setOwner(""); setStatus(""); setPage(1); }} className="text-[13px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>}
            <Btn onClick={() => { try { localStorage.setItem(saveKey, JSON.stringify({ profile, priority, owner, status, sort, per })); ctx.say(true, "View saved."); } catch { ctx.say(false, "Could not save this view."); } }}
              icon={<Filter size={15} />} className="h-[52px] border-indigo-200 text-indigo-600 hover:bg-indigo-50">Save View</Btn>
          </div>
          {more && (
            <div className="w-full flex flex-wrap gap-2.5 pt-1">
              <LabeledSelect label="Priority" value={priority} onChange={(v) => { setPriority(v); setPage(1); }} allLabel="All Priorities" options={[{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} width={170} />
            </div>
          )}
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            {(["high", "medium", "low"] as TalPriority[]).map((p) => <Btn key={p} onClick={() => setPrio(selected, p)} icon={<Flag size={13} />} className="h-8 px-3 text-[12.5px] capitalize">{p}</Btn>)}
            <Btn onClick={() => { setTarget(selected); setModal("move"); }} icon={<Shuffle size={14} />} className="h-8 px-3 text-[12.5px]">Move to ICP</Btn>
            <Btn onClick={() => { setTarget(selected); setModal("replace"); }} icon={<Repeat size={14} />} className="h-8 px-3 text-[12.5px]">Replace</Btn>
            <Btn variant="danger" onClick={() => remove(selected)} icon={<UserMinus size={14} />} className="h-8 px-3 text-[12.5px]">Remove from TAL</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        {data && data.total === 0 && !anyFilter ? (
          <EmptyState icon={<Sparkles size={26} />} title="Your Active TAL is empty"
            body="Add the accounts you want your team to work. Pick the best matches from Candidates, search your database, or upload a sheet."
            action={<><Btn variant="primary" onClick={() => ctx.go("candidates", { status: "relevant" })}>Review relevant candidates</Btn><Btn onClick={() => setModal("add")} icon={<Plus size={16} />}>Add Accounts</Btn></>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[1100px]">
              <thead>
                <tr>
                  <th className={cx(thCls, "w-12")}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((r) => checked.has(key(r)))}
                    onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) rows.forEach((r) => n.delete(key(r))); else rows.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "name" ? "-name" : "name")} className="hover:text-slate-800">Company</button></th>
                  <th className={thCls}>ICP Profile</th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "-score" ? "score" : "-score")} className="hover:text-slate-800">Fit Score {sort.endsWith("score") ? (sort.startsWith("-") ? "↓" : "↑") : ""}</button></th>
                  <th className={thCls}>Priority</th>
                  <th className={thCls}>Owner</th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "-leads" ? "leads" : "-leads")} className="hover:text-slate-800">Stakeholders</button></th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "-updated" ? "updated" : "-updated")} className="hover:text-slate-800">Last Updated</button></th>
                  <th className={cx(thCls, "w-14 text-center")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={9} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={9} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No TAL accounts match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("cursor-pointer transition-colors", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50/70")}>
                      <td className={tdCls}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      <td className={tdCls}>
                        <span className="flex items-center gap-3 min-w-0">
                          <Logo domain={r.domain} name={r.name} size={32} rounded="rounded-lg" />
                          <span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[220px]">{r.domain}</span></span>
                        </span>
                      </td>
                      <td className={cx(tdCls, "text-slate-600 truncate max-w-[180px]")}>{r.profileName || <span className="text-slate-400">Added manually</span>}</td>
                      <td className={tdCls}><ScorePill n={r.score} /></td>
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu width={150} trigger={<PriorityPill p={r.priority} />} items={(["high", "medium", "low"] as TalPriority[]).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), icon: Flag, onClick: () => setPrio([r], p) }))} />
                      </td>
                      <td className={tdCls}><span className="flex items-center gap-2 min-w-0"><Avatar name={r.owner} size={26} /><span className="truncate max-w-[130px]">{r.owner}</span></span></td>
                      <td className={tdCls}>
                        {r.leads > 0 ? (
                          <button type="button" onClick={(e) => { e.stopPropagation(); ctx.openAccount(r); }} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-indigo-50 text-indigo-700 text-[12.5px] font-semibold hover:bg-indigo-100">
                            <Users size={13} />{r.leads.toLocaleString()}
                          </button>
                        ) : <span className="text-[12.5px] text-amber-700 bg-amber-50 rounded-full px-2.5 py-1 font-semibold">None yet</span>}
                      </td>
                      <td className={cx(tdCls, "text-slate-500 whitespace-nowrap")}>{fmtAgo(r.addedToTalAt || r.updatedAt)}</td>
                      <td className={cx(tdCls, "text-center")} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View details", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Move to ICP", icon: Shuffle, onClick: () => { setTarget([r]); setModal("move"); } },
                          { label: "Replace", icon: Repeat, onClick: () => { setTarget([r]); setModal("replace"); } },
                          { label: "Remove from TAL", icon: UserMinus, onClick: () => remove([r]) },
                          { label: "Add to DNC", icon: ShieldBan, danger: true, onClick: () => addDnc(ctx, [r]) },
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        )}
        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} accounts`} />
        )}
      </section>

      {modal === "add" && <AddAccountsModal ctx={ctx} base={data} onClose={() => setModal("")} />}
      {modal === "replace" && <ReplaceModal ctx={ctx} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
      {modal === "move" && <MoveModal ctx={ctx} profiles={data?.profileOptions || []} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
