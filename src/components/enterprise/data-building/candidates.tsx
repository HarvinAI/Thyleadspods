"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Archive, Ban, ChevronDown, Download, Eye, Filter, MoreVertical, Plus, RefreshCw, Search, ShieldBan, Shuffle, Sparkles, Target, X,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Field, GhostBtn, KebabMenu, LabeledSelect, Modal, Pager, PrimaryBtn, downloadCsv, inputCls, type Option } from "@/components/enterprise/sdr/accounts/ui";
import {
  Btn, Checkbox, ConfidencePill, EmptyState, MissingChips, ScorePill, StatusPill, TableShell, dbPost, tdCls, thCls, useDb,
  type AccountRow, type Base, type ProfileOption, type Summary,
} from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Resp = Base & {
  summary: Summary;
  stats: { total: number; relevant: number; review: number; notRelevant: number; rejected: number; archived: number };
  options: { industries: Option[]; countries: Option[]; missing: Option[] };
  total: number; page: number; pages: number; per: number; items: AccountRow[]; unscored: number;
};

type View = { status: string; industry: string; country: string; missing: string; owner: string; state: string };
const NO_VIEW: View = { status: "", industry: "", country: "", missing: "", owner: "", state: "" };

export const itemOf = (r: { projectId: string; domain: string }) => ({ projectId: r.projectId, domain: r.domain });

export function MoveModal({ ctx, profiles, rows, onClose, onDone }: { ctx: Ctx; profiles: ProfileOption[]; rows: Array<{ projectId: string; domain: string }>; onClose: () => void; onDone: () => void }) {
  const [id, setId] = useState(profiles[0]?.id || "");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Move to ICP profile" subtitle={`Re-score ${rows.length === 1 ? "this account" : `${rows.length} accounts`} against another profile.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} disabled={!id} onClick={async () => {
        setBusy(true);
        const r = await dbPost(ctx.actor, { action: "moveProfile", profileId: id, items: rows.map(itemOf) });
        setBusy(false);
        ctx.say(r.ok, String(r.json.message || r.json.error || ""));
        if (r.ok) onDone();
      }}>Move & re-score</PrimaryBtn></>}>
      {profiles.length === 0 ? <p className="text-[13.5px] text-slate-500">Create an ICP profile first.</p> : (
        <Field label="ICP profile">
          <select value={id} onChange={(e) => setId(e.target.value)} className={inputCls}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "paused" ? " (paused)" : ""}</option>)}
          </select>
        </Field>
      )}
    </Modal>
  );
}

export async function changeState(ctx: Ctx, rows: Array<{ projectId: string; domain: string }>, state: "active" | "candidate" | "rejected" | "archived", note?: string) {
  const r = await dbPost(ctx.actor, { action: "setState", state, note, items: rows.map(itemOf) });
  ctx.say(r.ok, String(r.json.message || r.json.error || ""));
  if (r.ok) ctx.refresh();
  return r.ok;
}

export async function addDnc(ctx: Ctx, rows: Array<{ projectId: string; domain: string }>) {
  const r = await dbPost(ctx.actor, { action: "dnc", items: rows.map(itemOf) });
  ctx.say(r.ok, String(r.json.message || r.json.error || ""));
  if (r.ok) ctx.refresh(true);
  return r.ok;
}

export default function Candidates({ ctx }: { ctx: Ctx; initialProfile?: string }) {
  const params = useSearchParams();
  const [profile, setProfile] = useState(params.get("profile") || "");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [view, setView] = useState<View>({ ...NO_VIEW, status: params.get("status") || "" });
  const [more, setMore] = useState(false);
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [checked, setChecked] = useState<Map<string, AccountRow>>(new Map());
  const [move, setMove] = useState<AccountRow[] | null>(null);
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const saveKey = `db.candidates.view.${ctx.actor}`;

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const query = { view: "candidates", q: debQ, profile, sort, page, per, ...view };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const rows = data?.items || [];
  const key = (r: AccountRow) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const setV = (k: keyof View, v: string) => { setView((x) => ({ ...x, [k]: v })); setPage(1); };
  const anyFilter = !!(debQ || profile || Object.values(view).some(Boolean));

  function saveView() {
    try { localStorage.setItem(saveKey, JSON.stringify({ profile, view, sort, per })); ctx.say(true, "View saved. It opens like this next time."); }
    catch { ctx.say(false, "Could not save this view in your browser."); }
  }
  useEffect(() => {
    if (params.get("profile") || params.get("status")) return;
    try {
      const raw = localStorage.getItem(saveKey);
      if (!raw) return;
      const v = JSON.parse(raw) as { profile?: string; view?: View; sort?: string; per?: number };
      const t = window.setTimeout(() => {
        if (v.profile) setProfile(v.profile);
        if (v.view) setView({ ...NO_VIEW, ...v.view });
        if (v.sort) setSort(v.sort);
        if (v.per) setPer(v.per);
      }, 0);
      return () => window.clearTimeout(t);
    } catch {}
  }, [saveKey, params]);

  async function bulk(state: "active" | "rejected" | "archived", list: AccountRow[]) {
    if (list.length === 0) { ctx.say(false, "Select accounts first."); return; }
    setBusy(state);
    const ok = await changeState(ctx, list, state);
    setBusy("");
    if (ok) setChecked(new Map());
  }

  async function exportCsv(onlySelected: boolean) {
    setExportOpen(false);
    if (onlySelected && selected.length === 0) { ctx.say(false, "Select accounts to export."); return; }
    if (onlySelected) {
      const head = ["Company", "Domain", "ICP Score", "Confidence", "Status", "Missing Info", "Industry", "Location", "Owner"];
      const esc = (v: string | number | null) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const csv = [head, ...selected.map((r) => [r.name, r.domain, r.score, r.confidence, r.status, r.missing.join("; "), r.industry, r.location, r.owner])].map((l) => l.map(esc).join(",")).join("\n");
      const href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a"); a.href = href; a.download = "candidates-selected.csv"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      return;
    }
    const sp = new URLSearchParams({ actor: ctx.actor, format: "csv" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const ok = await downloadCsv(`/api/data-building?${sp.toString()}`, "candidates.csv");
    if (!ok) ctx.say(false, "Export failed.");
  }

  async function regenerate() {
    if (!profile) { setBusy("rescore"); const r = await dbPost(ctx.actor, { action: "rescore" }); setBusy(""); ctx.say(r.ok, r.ok ? "Re-scored your database against every active profile." : String(r.json.error || "")); ctx.refresh(true); return; }
    setBusy("rescore");
    const r = await dbPost(ctx.actor, { action: "generate", id: profile });
    setBusy("");
    const c = r.json.counts as { analysed: number; relevant: number } | undefined;
    ctx.say(r.ok, r.ok && c ? `${c.analysed.toLocaleString()} accounts re-scored, ${c.relevant.toLocaleString()} relevant.` : String(r.json.error || ""));
    ctx.refresh(true);
  }

  const st = data?.stats;
  const profiles = data?.profileOptions || [];
  const statCard = (label: string, value: number | undefined, pct: string, tone: string, status: string) => (
    <button type="button" onClick={() => setV("status", view.status === status ? "" : status)} aria-pressed={view.status === status}
      className={cx("flex-1 min-w-[140px] text-left px-5 py-3.5 border-r last:border-r-0 border-slate-200 transition-colors", view.status === status ? "bg-[#FFFAF7] shadow-[inset_0_-3px_0_#C94C1E]" : "hover:bg-slate-50")}>
      <span className={cx("block text-[26px] font-bold leading-none tabular-nums", tone)}>{loading && !data ? "…" : (value || 0).toLocaleString()}</span>
      <span className="block text-[13px] text-slate-500 mt-1.5">{label}{pct ? ` (${pct})` : ""}</span>
    </button>
  );
  const pct = (n?: number) => (st?.total ? `${Math.round(((n || 0) / st.total) * 100)}%` : "");

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <div className="flex flex-wrap items-center justify-end gap-3 mb-4 -mt-1">
        <div className="relative">
          <select value={profile} onChange={(e) => { setProfile(e.target.value); setPage(1); }}
            className="appearance-none h-11 min-w-[260px] pl-4 pr-10 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-800 focus:outline-none focus:border-[#C94C1E]">
            <option value="">All ICP profiles</option>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} {p.status === "active" ? "(Active)" : "(Paused)"}</option>)}
          </select>
          <ChevronDown size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        </div>
        <Btn onClick={regenerate} busy={busy === "rescore"} icon={<RefreshCw size={15} />} title="Score your database again with the latest rules and data">Re-score</Btn>
      </div>

      <div className="flex flex-wrap items-stretch gap-3 mb-4">
        <div className="flex flex-wrap flex-1 min-w-[300px] bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {statCard("Total Discovered", st?.total, "", "text-slate-900", "")}
          {statCard("Relevant", st?.relevant, pct(st?.relevant), "text-emerald-600", "relevant")}
          {statCard("Needs Review", st?.review, pct(st?.review), "text-amber-600", "review")}
          {statCard("Not Relevant", st?.notRelevant, pct(st?.notRelevant), "text-rose-600", "not_relevant")}
        </div>
        <div className="flex items-center gap-2.5">
          <Btn variant="primary" busy={busy === "active"} onClick={() => bulk("active", selected.length ? selected : rows.filter((r) => r.status === "relevant" && r.state !== "active"))}
            icon={<Plus size={17} />} className="h-12 px-5" title={selected.length ? "Add the selected accounts" : "Add the relevant accounts on this page"}>
            Add to Active TAL{selected.length ? ` (${selected.length})` : ""}
          </Btn>
          <div className="relative">
            <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={16} />} className="h-12">Export<ChevronDown size={14} /></Btn>
            {exportOpen && (
              <div className="absolute right-0 mt-1.5 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                <button type="button" onClick={() => exportCsv(false)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">All matching filters ({(data?.total || 0).toLocaleString()})</button>
                <button type="button" onClick={() => exportCsv(true)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Selected only ({selected.length})</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-[52px] px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[240px] max-w-[440px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, domains or keywords…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
          </label>
          <LabeledSelect label="Status" value={view.status} onChange={(v) => setV("status", v)} allLabel="All Status" width={160}
            options={[{ value: "relevant", label: "Relevant", count: st?.relevant }, { value: "review", label: "Needs Review", count: st?.review }, { value: "not_relevant", label: "Not Relevant", count: st?.notRelevant }]} />
          <LabeledSelect label="Industry" value={view.industry} onChange={(v) => setV("industry", v)} allLabel="All Industries" options={data?.options.industries || []} width={180} />
          <LabeledSelect label="Location" value={view.country} onChange={(v) => setV("country", v)} allLabel="All Locations" options={data?.options.countries || []} width={170} />
          <button type="button" onClick={() => setMore((m) => !m)}
            className={cx("h-[52px] px-4 rounded-xl border text-[13.5px] font-semibold inline-flex items-center gap-1.5", more || view.missing || view.owner || view.state ? "border-[#F3C3AE] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            More Filters<ChevronDown size={14} className={cx("transition-transform", more && "rotate-180")} />
          </button>
          <div className="ml-auto flex items-center gap-2">
            {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setProfile(""); setView(NO_VIEW); setPage(1); }} className="text-[13px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>}
            <Btn onClick={saveView} icon={<Filter size={15} />} className="h-[52px] border-indigo-200 text-indigo-600 hover:bg-indigo-50">Save View</Btn>
          </div>
          {more && (
            <div className="w-full flex flex-wrap gap-2.5 pt-1">
              <LabeledSelect label="Missing info" value={view.missing} onChange={(v) => setV("missing", v)} allLabel="Any"
                options={[{ value: "any", label: "Has missing info" }, { value: "none", label: "Complete data" }, ...(data?.options.missing || [])]} width={190} />
              {data?.head && <LabeledSelect label="SDR workspace" value={view.owner} onChange={(v) => setV("owner", v)} allLabel="All SDRs" options={(data?.projects || []).map((p) => ({ value: p.id, label: p.clientName }))} width={200} />}
              <LabeledSelect label="Show" value={view.state} onChange={(v) => setV("state", v)} allLabel="Open candidates"
                options={[{ value: "active", label: "Already in Active TAL" }, { value: "rejected", label: "Rejected", count: st?.rejected }, { value: "archived", label: "Archived", count: st?.archived }]} width={200} />
            </div>
          )}
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            <Btn variant="primary" onClick={() => bulk("active", selected)} busy={busy === "active"} icon={<Plus size={14} />} className="h-8 px-3 text-[12.5px]">Add to Active TAL</Btn>
            <Btn onClick={() => bulk("rejected", selected)} busy={busy === "rejected"} icon={<Ban size={14} />} className="h-8 px-3 text-[12.5px]">Reject</Btn>
            <Btn onClick={() => bulk("archived", selected)} busy={busy === "archived"} icon={<Archive size={14} />} className="h-8 px-3 text-[12.5px]">Archive</Btn>
            <Btn onClick={() => setMove(selected)} icon={<Shuffle size={14} />} className="h-8 px-3 text-[12.5px]">Move to ICP</Btn>
            <Btn variant="danger" onClick={async () => { setBusy("dnc"); if (await addDnc(ctx, selected)) setChecked(new Map()); setBusy(""); }} busy={busy === "dnc"} icon={<ShieldBan size={14} />} className="h-8 px-3 text-[12.5px]">Add to DNC</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        {data && data.stats.total === 0 && !anyFilter ? (
          <EmptyState icon={<Sparkles size={26} />} title={data.summary.profiles === 0 ? "Create an ICP profile to find candidates" : data.summary.accounts === 0 ? "Upload accounts to score" : "Generate your ICP profile"}
            body={data.summary.profiles === 0 ? "Candidates are the accounts in your database that Harvin scores against your ICP profiles." : data.summary.accounts === 0 ? "Your database is empty. Upload a sheet with the required fields and it's scored automatically." : `${data.unscored.toLocaleString()} accounts haven't been scored yet.`}
            action={data.summary.profiles === 0 ? <Btn variant="primary" onClick={ctx.createProfile} icon={<Target size={16} />}>Create ICP Profile</Btn>
              : data.summary.accounts === 0 ? <Btn variant="primary" onClick={ctx.openUpload}>Upload Sheet</Btn>
                : <Btn variant="primary" onClick={regenerate} busy={busy === "rescore"} icon={<Sparkles size={16} />}>Score now</Btn>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[1180px]">
              <thead>
                <tr>
                  <th className={cx(thCls, "w-12")}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((r) => checked.has(key(r)))}
                    onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) rows.forEach((r) => n.delete(key(r))); else rows.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "name" ? "-name" : "name")} className="hover:text-slate-800">Company</button></th>
                  <th className={thCls}>Domain</th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "-score" ? "score" : "-score")} className="hover:text-slate-800">ICP Score {sort.endsWith("score") ? (sort.startsWith("-") ? "↓" : "↑") : ""}</button></th>
                  <th className={thCls}>Confidence</th>
                  <th className={thCls}>Status</th>
                  <th className={thCls}>Missing Info</th>
                  <th className={thCls}>{data?.head ? "SDR" : "Outreach"}</th>
                  <th className={cx(thCls, "text-center")}>Action</th>
                  <th className={cx(thCls, "w-12")} />
                </tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={10} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={10} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No accounts match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  const inTal = r.state === "active";
                  const closed = r.state === "rejected" || r.state === "archived";
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("cursor-pointer transition-colors", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50/70")}>
                      <td className={tdCls}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      <td className={tdCls}>
                        <span className="flex items-center gap-3 min-w-0">
                          <Logo domain={r.domain} name={r.name} size={32} rounded="rounded-lg" />
                          <span className="min-w-0">
                            <span className="block font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span>
                            {r.profileName && <span className="block text-[11.5px] text-slate-400 truncate max-w-[220px]">{r.profileName}</span>}
                          </span>
                        </span>
                      </td>
                      <td className={cx(tdCls, "text-slate-500")}>{r.domain}</td>
                      <td className={tdCls}><ScorePill n={r.score} /></td>
                      <td className={tdCls}><ConfidencePill c={r.confidence} /></td>
                      <td className={tdCls}><StatusPill s={r.status} /></td>
                      <td className={tdCls}><MissingChips items={r.missing} /></td>
                      <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")}>{data?.head ? r.owner : r.stage}</td>
                      <td className={cx(tdCls, "text-center")} onClick={(e) => e.stopPropagation()}>
                        {inTal ? <span className="inline-flex items-center h-9 px-3 rounded-lg bg-emerald-50 text-emerald-700 text-[12.5px] font-semibold">In TAL</span>
                          : closed ? <button type="button" onClick={() => changeState(ctx, [r], "candidate")} className="h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50">Restore</button>
                            : r.status === "not_relevant"
                              ? <button type="button" onClick={() => changeState(ctx, [r], "rejected")} className="h-9 min-w-[76px] px-3.5 rounded-lg border border-[#F3C3AE] text-[13px] font-semibold text-[#C94C1E] hover:bg-[#FEF3EE]">Reject</button>
                              : <button type="button" onClick={() => changeState(ctx, [r], "active")} className="h-9 min-w-[76px] px-3.5 rounded-lg border border-[#F3C3AE] text-[13px] font-semibold text-[#C94C1E] hover:bg-[#FEF3EE]">Add</button>}
                      </td>
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View details", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Add to Active TAL", icon: Plus, onClick: () => changeState(ctx, [r], "active"), hidden: inTal },
                          { label: "Reject", icon: Ban, onClick: () => changeState(ctx, [r], "rejected"), hidden: r.state === "rejected" },
                          { label: "Archive", icon: Archive, onClick: () => changeState(ctx, [r], "archived"), hidden: r.state === "archived" },
                          { label: "Move to ICP", icon: Shuffle, onClick: () => setMove([r]) },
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

      {move && <MoveModal ctx={ctx} profiles={profiles} rows={move} onClose={() => setMove(null)} onDone={() => { setMove(null); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
