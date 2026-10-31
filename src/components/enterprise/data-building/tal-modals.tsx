"use client";

import { useState } from "react";
import { FileSpreadsheet, Plus, Search } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { GhostBtn, Modal, PrimaryBtn } from "@/components/enterprise/sdr/accounts/ui";
import { SingleModal } from "@/components/enterprise/sdr/accounts/sdr-accounts";
import { Btn, Checkbox, ScorePill, dbPost, scoreCls, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { itemOf } from "@/components/enterprise/data-building/candidates";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type SearchResp = Base & { profileId: string; total: number; items: Array<{ projectId: string; domain: string; name: string; industry: string; employees: string; owner: string; score: number | null }> };

export function AddAccountsModal({ ctx, base, onClose }: { ctx: Ctx; base: Base | null; onClose: () => void }) {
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
    <Modal title="Add Companies to Target List" onClose={onClose} width={760}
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
                <th className="px-3 py-2.5 text-center">Fit Score</th><th className="px-3 py-2.5 text-center">Actions</th>
              </tr></thead>
              <tbody>
                {res.loading && !res.data && <tr><td colSpan={7} className="px-3 py-6 text-center text-[13px] text-slate-400">Searching…</td></tr>}
                {res.data && items.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-[13px] text-slate-500">{term ? `No accounts outside your Target List match “${term}”.` : "Every account in your database is already in your Target List."} Use Upload Sheet or Add Manually to add new ones.</td></tr>}
                {items.map((i) => (
                  <tr key={k(i)} className="border-t border-slate-100 text-[13.5px]">
                    <td className="px-3 py-2.5"><Checkbox label={`Select ${i.name}`} checked={checked.has(k(i))} onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(k(i))) n.delete(k(i)); else n.add(k(i)); return n; })} /></td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 truncate max-w-[180px]">{i.name}</td>
                    <td className="px-3 py-2.5 text-slate-500 truncate max-w-[160px]">{i.domain}</td>
                    <td className="px-3 py-2.5 text-slate-600 truncate max-w-[140px]">{i.industry || "Not available"}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{i.employees || "Not available"}</td>
                    <td className="px-3 py-2.5 text-center"><span className={cx("inline-flex min-w-[40px] justify-center h-7 items-center rounded-lg text-[12.5px] font-bold", scoreCls(i.score))}>{i.score ? i.score : "Not scored"}</span></td>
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
          <p className="mt-3 text-[15px] font-bold text-slate-900">Upload a sheet of companies</p>
          <p className="mt-1 text-[13.5px] text-slate-500 max-w-md mx-auto">CSV or Excel. You&apos;ll map your columns to the required fields (marked REQ) before anything is imported. New accounts are scored against your active Target Profiles and appear in Accounts.</p>
          <div className="mt-5"><Btn variant="primary" onClick={() => { onClose(); ctx.openUpload(); }} icon={<FileSpreadsheet size={16} />}>Choose file</Btn></div>
        </div>
      )}

      {tab === "manual" && (
        <div className="text-center py-6">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Plus size={26} /></span>
          <p className="mt-3 text-[15px] font-bold text-slate-900">Add one company by hand</p>
          <p className="mt-1 text-[13.5px] text-slate-500 max-w-md mx-auto">Enter the company and its website. It&apos;s saved to your database, scored and added straight to your Target List.</p>
          <div className="mt-5"><Btn variant="primary" onClick={() => setManual(true)} icon={<Plus size={16} />}>Enter company details</Btn></div>
        </div>
      )}
    </Modal>
  );
}

export function ReplaceModal({ ctx, rows, onClose, onDone }: { ctx: Ctx; rows: Array<{ projectId: string; domain: string; name: string; score: number | null }>; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Replace companies" subtitle={`Archive ${rows.length === 1 ? rows[0].name : `${rows.length} accounts`} and fill the slots with your highest-scoring relevant accounts.`} onClose={onClose}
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

