"use client";

import { useEffect, useState } from "react";
import { ChevronRight, FileSpreadsheet, Pencil, Plus, Star, Trash2, Wand2 } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Modal, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState } from "@/components/enterprise/data-building/shared";
import { ExpandSearch } from "@/components/ui/motion";
import { TableLoading } from "@/components/enterprise/table-loading";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { FilterSelect, ViewTabs } from "@/components/enterprise/data-building/candidates";
import type { Run } from "@/components/enterprise/data-building/build-view";
import { stagesOf } from "@/components/enterprise/data-building/build-stages";
import { fmtCompact, splitLocations } from "@/lib/enterprise/data-building-rules";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { Logo } from "@/components/enterprise/head/accounts/data";

const STATUS: Record<string, { label: string }> = {
  queued: { label: "Starting" },
  running: { label: "Running" },
  done: { label: "Ready to review" },
  partial: { label: "Ready with errors" },
  error: { label: "Draft" },
  cancelled: { label: "Draft" },
  draft: { label: "Draft" },
};

const keyOpen = (onOpen: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };

const RUNS_CACHE = new Map<string, Run[]>();
const RUNS_INFLIGHT = new Map<string, Promise<Run[] | null>>();
const RUNS_STORE_KEY = "runs-cache-v1";

function restoreRuns() {
  if (typeof window === "undefined" || RUNS_CACHE.size) return;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(RUNS_STORE_KEY) || "[]") as Array<[string, Run[]]>;
    for (const [k, list] of saved) if (!RUNS_CACHE.has(k)) RUNS_CACHE.set(k, list);
  } catch {}
}

function rememberRuns(key: string, list: Run[]) {
  RUNS_CACHE.set(key, list);
  try { window.sessionStorage.setItem(RUNS_STORE_KEY, JSON.stringify(Array.from(RUNS_CACHE.entries()).slice(-4))); } catch {}
}

function cachedRuns(actor: string, limit: number) {
  return RUNS_CACHE.get(`${actor}|${limit}`) || (limit < 50 ? RUNS_CACHE.get(`${actor}|50`)?.slice(0, limit) : undefined) || null;
}

function loadRuns(actor: string, limit: number): Promise<Run[] | null> {
  const key = `${actor}|${limit}`;
  const running = RUNS_INFLIGHT.get(key);
  if (running) return running;
  const p = fetch(`/api/data-building/builds?view=list&limit=${limit}&actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { runs?: Run[] } | null) => { if (!j) return null; const list = j.runs || []; rememberRuns(key, list); return list; })
    .catch(() => null)
    .finally(() => { RUNS_INFLIGHT.delete(key); });
  RUNS_INFLIGHT.set(key, p);
  return p;
}

export function prefetchRuns(actor: string) {
  if (!actor) return;
  restoreRuns();
  void loadRuns(actor, 50);
}

export function useRuns(actor: string, version: number, limit = 20) {
  const [runs, setRuns] = useState<Run[] | null>(() => cachedRuns(actor, limit));
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    restoreRuns();
    const hit = cachedRuns(actor, limit);
    if (hit) void Promise.resolve().then(() => { if (!off) setRuns((r) => r || hit); });
    loadRuns(actor, limit).then((list) => { if (off) return; setRuns((r) => list || r || []); });
    return () => { off = true; };
  }, [actor, version, limit, tick]);
  useEffect(() => {
    if (!runs?.some((r) => r.status === "queued" || r.status === "running")) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 6000);
    return () => window.clearTimeout(t);
  }, [runs]);
  return runs;
}

export function forgetRun(id: string) {
  for (const [k, list] of RUNS_CACHE) rememberRuns(k, list.filter((r) => r.id !== id));
}

const arr = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
function sizeText(min: number | null, max: number | null) {
  if (min == null && max == null) return "";
  if (min != null && max != null) return `${fmtCompact(min)}–${fmtCompact(max)} employees`;
  return min != null ? `${fmtCompact(min)}+ employees` : `Up to ${fmtCompact(max!)} employees`;
}
function revenueText(min: number | null, max: number | null) {
  if (min == null && max == null) return "";
  if (min != null && max != null) return `${fmtCompact(min, true)}–${fmtCompact(max, true)} revenue`;
  return min != null ? `${fmtCompact(min, true)}+ revenue` : `Up to ${fmtCompact(max!, true)} revenue`;
}

export function summary(run: Run) {
  const st = STATUS[run.status] || STATUS.queued;
  const icp = run.icp || {};
  const titles = arr(icp.titles);
  const loc = splitLocations(icp);
  const criteria = [arr(icp.industries).join(", "), loc.locations.join(", "), loc.excludeLocations.length ? `Excluding ${loc.excludeLocations.join(", ")}` : "", sizeText(num(icp.sizeMin), num(icp.sizeMax)), revenueText(num(icp.revenueMin), num(icp.revenueMax))].filter(Boolean).join(" · ");
  const stages = stagesOf(run);
  const done = stages.filter((x) => x.status === "done" || x.status === "skipped" || x.status === "paused").length;
  return {
    st, titles, criteria: criteria || "Any company",
    live: run.status === "queued" || run.status === "running",
    pct: run.columnJob ? (run.columnJob.finishing ? 100 : run.columnJob.pct) : Math.round((done / Math.max(1, stages.length)) * 100),
    step: run.columnJob ? `Enriching ${run.columnJob.labels.join(", ")}` : run.stages.find((x) => x.status === "running")?.label || "Queued",
    meta: [run.journey === "enrich" ? "Enriched data" : "From scratch", run.workspace, `${fmtAgo(run.createdAt)}${run.actorName ? ` by ${run.actorName}` : ""}`].filter(Boolean).join(" · "),
    stats: [
      { label: "Companies", value: run.counts.resultAccounts || 0, accent: false },
      { label: "People", value: Math.max(run.counts.resultLeads || 0, run.counts.leadsFound || 0, run.counts.uploadedLeads || 0), accent: false },
      { label: "In Target List", value: run.addedToTal || 0, accent: true },
    ],
  };
}

type Kind = "all" | "saved" | "favorites" | "enrich" | "generate";

const STATE_DOT: Record<string, string> = {
  done: "bg-emerald-500", partial: "bg-amber-500", draft: "bg-slate-300", error: "bg-slate-300", cancelled: "bg-slate-300",
};
const STATE_FILTERS = [
  { value: "ready", label: "Ready to review" },
  { value: "live", label: "Building" },
  { value: "draft", label: "Draft" },
];
const isDraft = (r: Run) => ["draft", "error", "cancelled"].includes(r.status);
const stateOf = (r: Run) => (r.status === "queued" || r.status === "running" ? "live" : isDraft(r) ? "draft" : "ready");

function Status({ run }: { run: Run }) {
  const s = summary(run);
  if (s.live) {
    return (
      <div className="min-w-[140px] max-w-[180px]">
        <div className="flex items-center justify-between gap-2 text-[12px] text-slate-600"><span className="truncate">{s.step}</span><span className="tabular-nums text-slate-500">{s.pct}%</span></div>
        <div className="mt-1 h-1 rounded-sm bg-slate-100 overflow-hidden"><div className="h-full bg-[#8B2E3A] transition-all" style={{ width: `${Math.max(4, s.pct)}%` }} /></div>
      </div>
    );
  }
  return <span className="inline-flex items-center gap-2 whitespace-nowrap text-slate-700"><span className={cx("w-1.5 h-1.5 rounded-full", STATE_DOT[run.status] || "bg-slate-300")} />{s.st.label}</span>;
}

export default function BuildsList({ ctx, onStart, initialView = "all" }: { ctx: Ctx; onStart: (j?: "enrich" | "generate") => void; initialView?: "all" | "saved" }) {
  const fetched = useRuns(ctx.actor, ctx.version, 50);
  const [gone, setGone] = useState<string[]>([]);
  const [doomed, setDoomed] = useState<Run | null>(null);
  const [deleting, setDeleting] = useState(false);
  async function remove() {
    if (!doomed) return;
    setDeleting(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "delete", id: doomed.id }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setDeleting(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't delete this list. Try again.");
    if (r?.ok) { forgetRun(doomed.id); setGone((g) => [...g, doomed.id]); setDoomed(null); ctx.refresh(true); }
  }
  const [names, setNames] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Run | null>(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  function startEdit(r: Run) { setEditing(r); setDraftName(names[r.id] || r.name); }
  async function rename() {
    if (!editing) return;
    const name = draftName.trim();
    if (!name) return;
    if (name === (names[editing.id] || editing.name)) { setEditing(null); return; }
    setSaving(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "rename", id: editing.id, name }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setSaving(false);
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't rename this list. Try again.");
    if (r?.ok) { setNames((n) => ({ ...n, [editing.id]: name })); setEditing(null); ctx.refresh(true); }
  }
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  async function toggleFav(r: Run) {
    const on = !(favs[r.id] ?? r.favorite);
    setFavs((f) => ({ ...f, [r.id]: on }));
    const res = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "favorite", id: r.id, on }) }).catch(() => null);
    if (!res?.ok) { setFavs((f) => ({ ...f, [r.id]: !on })); ctx.say(false, "Couldn't update favourites. Try again."); }
  }
  const runs = fetched ? fetched.filter((r) => !gone.includes(r.id)).map((r) => ({ ...r, ...(names[r.id] ? { name: names[r.id] } : {}), favorite: favs[r.id] ?? r.favorite })) : null;
  const [kind, setKind] = useState<Kind>(initialView);
  const [state, setState] = useState("");
  const [owner, setOwner] = useState("");
  const [forCo, setForCo] = useState("");
  const [q, setQ] = useState("");
  const company = useCompanyContext(ctx.actor);
  const open = (id: string) => ctx.go("builds", { build: id });
  const all = runs || [];
  const counts = { all: all.length, saved: all.filter((r) => r.saved !== false).length, favorites: all.filter((r) => r.favorite).length, enrich: all.filter((r) => r.journey === "enrich").length, generate: all.filter((r) => r.journey !== "enrich").length };
  const needle = q.trim().toLowerCase();
  const ownerOf = (r: Run) => r.actorName || "Unknown";
  const owners = Array.from(new Set(all.map(ownerOf))).sort((a, b) => a.localeCompare(b));
  const forOf = (r: Run) => r.forCompanyId || "own";
  const coName = new Map<string, string>(company.profiles.map((p) => [p.id, p.own ? `${p.name || "Your company"} (you)` : p.name]));
  if (!coName.has("own")) coName.set("own", "Your company");
  for (const r of all) if (!coName.has(forOf(r))) coName.set(forOf(r), r.forCompany || "Deleted profile");
  const coOf = (r: Run) => {
    const id = forOf(r);
    const prof = company.profiles.find((p) => p.id === id) || (id === "own" ? company.profiles.find((p) => p.own) : undefined);
    if (prof) return { name: prof.name || r.forCompany || "Your company", domain: prof.domain };
    if (id === "own" && company.data?.company) return { name: company.data.company.name, domain: company.data.company.domain };
    return { name: r.forCompany || "Deleted profile", domain: "" };
  };
  const coOptions = Array.from(coName.entries()).map(([value, label]) => ({ value, label, count: all.filter((r) => forOf(r) === value).length }));
  const rows = all.filter((r) => (kind === "all" || (kind === "saved" ? r.saved !== false : kind === "favorites" ? !!r.favorite : kind === "enrich" ? r.journey === "enrich" : r.journey !== "enrich"))
    && (!state || stateOf(r) === state)
    && (!owner || ownerOf(r) === owner)
    && (!forCo || forOf(r) === forCo)
    && (!needle || `${r.name} ${r.actorName || ""} ${summary(r).criteria}`.toLowerCase().includes(needle)))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));

  if (runs && runs.length === 0) {
    return (
      <div className="bg-white rounded-lg border border-slate-200">
        <EmptyState icon={<Wand2 size={24} />} title="No lists yet" body="Enrich a file you already have, or create a new list from your Target Profile."
          action={<><Btn variant="primary" size="sm" onClick={() => onStart("generate")}>Create list</Btn><Btn size="sm" onClick={() => onStart("enrich")}>Enrich data</Btn></>} />
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <section className="bg-white rounded-lg border border-slate-200 min-w-0 mb-5">
        <ViewTabs value={kind} onChange={setKind} tabs={[
          { key: "all", label: "All lists", count: runs ? counts.all : undefined },
          { key: "saved", label: "Saved lists", count: runs ? counts.saved : undefined },
          { key: "favorites", label: "Favourites", count: runs ? counts.favorites : undefined },
          { key: "generate", label: "New lists", count: runs ? counts.generate : undefined },
          { key: "enrich", label: "Enrichments", count: runs ? counts.enrich : undefined },
        ]} />
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 min-h-[53px]">
          <ExpandSearch value={q} onChange={setQ} placeholder="Search lists" />
          <FilterSelect label="Status" value={state} onChange={setState} allLabel="Any" width={170}
            options={STATE_FILTERS.map((o) => ({ ...o, count: all.filter((r) => stateOf(r) === o.value).length }))} />
          {owners.length > 1 && <FilterSelect label="Owner" value={owner} onChange={setOwner} allLabel="Anyone" width={190}
            options={owners.map((o) => ({ value: o, label: o, count: all.filter((r) => ownerOf(r) === o).length }))} />}
          {company.ready && <FilterSelect label="Company profile" value={forCo} onChange={setForCo} allLabel="All companies" width={220} options={coOptions} />}
          {(q || state || owner || forCo) && <button type="button" onClick={() => { setQ(""); setState(""); setOwner(""); setForCo(""); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
          <div className="ml-auto flex items-center gap-1.5">
            <Btn size="sm" onClick={() => onStart("enrich")} icon={<FileSpreadsheet size={14} />}>Enrich data</Btn>
            <Btn variant="primary" size="sm" onClick={() => onStart("generate")} icon={<Plus size={14} />}>New list</Btn>
          </div>
        </div>
        <div className="border-t border-slate-200 overflow-x-auto">
          <table className="w-full min-w-[1120px] text-[13px] table-fixed">
            <thead>
              <tr className="h-10 text-left text-[11.5px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="w-11 pl-4" aria-label="Favourite" />
                <th className="px-3 font-medium w-[30%]">List</th>
                <th className="px-3 font-medium">Targeting</th>
                <th className="px-3 font-medium text-right w-[104px]">Companies</th>
                <th className="px-3 font-medium text-right w-[88px]">People</th>
                <th className="px-3 font-medium w-[180px]">Owner</th>
                <th className="pl-3 pr-4 font-medium w-[220px]">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs === null && <tr><td colSpan={7} className="p-0"><TableLoading rows={8} label="Loading lists" /></td></tr>}
              {runs && rows.length === 0 && (
                <tr><td colSpan={7} className="px-6 py-14 text-center">
                  <p className="text-[14px] text-slate-800">No lists match these filters</p>
                  <button type="button" onClick={() => { setQ(""); setState(""); setOwner(""); setForCo(""); setKind("all"); }} className="mt-2 text-[13px] font-medium text-[#8B2E3A] hover:underline">Show all lists</button>
                </td></tr>
              )}
              {rows.map((r) => <ListRow key={r.id} run={r} co={coOf(r)} onFavorite={r.saved === false ? undefined : () => void toggleFav(r)} onOpen={() => open(r.id)} onEdit={() => startEdit(r)} onDelete={r.status === "queued" || r.status === "running" ? undefined : () => setDoomed(r)} />)}
            </tbody>
          </table>
        </div>
      </section>
      {runs && runs.length >= 50 && <p className="mt-4 text-[12px] text-slate-500">Showing your 50 most recent lists.</p>}
      {editing && (
        <Modal title="Edit list" subtitle={editing.journey === "enrich" ? "Enrichment" : "New list"} onClose={() => setEditing(null)} width={480}
          footer={<>
            {editing.profileId && <Btn onClick={() => { const pid = editing.profileId!; setEditing(null); ctx.editProfile(pid); }} icon={<Pencil size={14} />}>Edit Target Profile</Btn>}
            <span className="flex-1" />
            <Btn onClick={() => setEditing(null)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => void rename()} busy={saving} disabled={!draftName.trim()}>Save</Btn>
          </>}>
          <form onSubmit={(e) => { e.preventDefault(); void rename(); }}>
            <label className="block text-[12.5px] font-medium text-slate-700" htmlFor="list-name">List name</label>
            <input id="list-name" autoFocus value={draftName} onChange={(e) => setDraftName(e.target.value)} maxLength={120}
              className="mt-1.5 w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-[14px] text-slate-900 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/20" />
          </form>
        </Modal>
      )}
      {doomed && (
        <Modal title="Delete this list?" subtitle={doomed.name} onClose={() => setDoomed(null)} width={480}
          footer={<><Btn onClick={() => setDoomed(null)}>Cancel</Btn><Btn variant="danger" onClick={() => void remove()} busy={deleting} icon={<Trash2 size={14} />}>Delete list</Btn></>}>
          <p className="text-[13.5px] text-slate-700">This removes the list along with its companies and people. Companies already in your Target List aren&apos;t affected. This can&apos;t be undone.</p>
        </Modal>
      )}
    </div>
  );
}

function Tag({ children, title }: { children: React.ReactNode; title?: string }) {
  return <span title={title} className="block max-w-[220px] h-6 leading-6 px-2 rounded-md bg-slate-100 text-[12px] text-slate-700 truncate">{children}</span>;
}

function targeting(run: Run) {
  const icp = run.icp || {};
  const inds = arr(icp.industries).filter((x) => !/^any\b/i.test(x));
  const raw = splitLocations(icp);
  const notAny = (x: string) => !/^any\b/i.test(x.trim());
  const loc = { locations: raw.locations.filter(notAny), excludeLocations: raw.excludeLocations.filter(notAny) };
  const size = sizeText(num(icp.sizeMin), num(icp.sizeMax));
  const titles = arr(icp.titles);
  const tags: Array<{ text: string; title?: string }> = [];
  if (inds.length) tags.push({ text: inds[0] + (inds.length > 1 ? ` +${inds.length - 1}` : ""), title: inds.join(", ") });
  if (loc.locations.length) tags.push({ text: loc.locations[0] + (loc.locations.length > 1 ? ` +${loc.locations.length - 1}` : ""), title: loc.locations.join(", ") });
  if (size) tags.push({ text: size.replace(" employees", " emp.") , title: size });
  if (titles.length) tags.push({ text: `${titles.length} job title${titles.length === 1 ? "" : "s"}`, title: titles.join(", ") });
  if (loc.excludeLocations.length) tags.push({ text: `Not ${loc.excludeLocations[0]}${loc.excludeLocations.length > 1 ? ` +${loc.excludeLocations.length - 1}` : ""}`, title: `Excluding ${loc.excludeLocations.join(", ")}` });
  return tags;
}

function originOf(run: Run) {
  if (run.journey === "enrich") return "Enrichment of your file";
  const seed = (run.icp?.lookalike || null) as { name?: string; domain?: string } | null;
  if (seed?.domain) return `Look-alikes of ${seed.name || seed.domain}`;
  return "Built from filters";
}

function ListRow({ run, co, onOpen, onEdit, onDelete, onFavorite }: { run: Run; co: { name: string; domain: string }; onOpen: () => void; onEdit: () => void; onDelete?: () => void; onFavorite?: () => void }) {
  const s = summary(run);
  const enrich = run.journey === "enrich";
  const Icon = enrich ? FileSpreadsheet : Wand2;
  const draft = isDraft(run);
  const owner = run.actorName || "Unknown";
  const tags = targeting(run);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const when = run.createdAt ? new Date(run.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return (
    <tr role="link" tabIndex={0} onClick={onOpen} onKeyDown={keyOpen(onOpen)} aria-label={`Open ${run.name}`}
      className="group h-[68px] cursor-pointer hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
      <td className="pl-4">
        {onFavorite && (
          <button type="button" onClick={(e) => { stop(e); onFavorite(); }} onKeyDown={stop} aria-pressed={!!run.favorite} title={run.favorite ? "Remove from favourites" : "Add to favourites"} aria-label={run.favorite ? `Remove ${run.name} from favourites` : `Add ${run.name} to favourites`}
            className="grid place-items-center w-7 h-7 rounded-md hover:bg-slate-100 transition-colors"><Star size={14} className={run.favorite ? "fill-[#C9A47E] text-[#C9A47E]" : "text-slate-300 group-hover:text-slate-400"} /></button>
        )}
      </td>
      <td className="px-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="theme-static relative grid place-items-center w-9 h-9 rounded-md border border-slate-200 bg-white shrink-0" title={`For ${co.name}`}>
            <Logo domain={co.domain} name={co.name} size={24} rounded="rounded" />
            <span className={cx("absolute -bottom-1 -right-1 grid place-items-center w-4 h-4 rounded-full ring-2 ring-white", enrich ? "bg-sky-600" : "bg-[#8B2E3A]")}><Icon size={9} className="text-white" strokeWidth={2.2} /></span>
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2 min-w-0">
              <span className="truncate text-[13.5px] font-medium text-slate-900 group-hover:text-[#8B2E3A]" title={run.name}>{run.saved === false ? "Untitled list" : run.name}</span>
              {run.saved === false && <span className="shrink-0 inline-flex items-center h-5 px-1.5 rounded border border-slate-200 text-[11px] text-slate-500">Not saved</span>}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-slate-500" title={`${originOf(run)} · for ${co.name}`}>{originOf(run)}<span aria-hidden className="mx-1.5 text-slate-300">·</span>for {co.name}</p>
          </div>
        </div>
      </td>
      <td className="px-3">
        {tags.length ? <div className="flex flex-wrap gap-1 max-h-[52px] overflow-hidden">{tags.map((t) => <Tag key={t.text} title={t.title}>{t.text}</Tag>)}</div> : <span className="text-[12px] text-slate-400">Any company</span>}
      </td>
      <td className="px-3 text-right tabular-nums text-[14px] text-slate-900">{s.stats[0].value.toLocaleString()}</td>
      <td className="px-3 text-right tabular-nums text-[14px] text-slate-900">{s.stats[1].value ? s.stats[1].value.toLocaleString() : <span className="text-slate-400">0</span>}</td>
      <td className="px-3">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={owner} size={24} />
          <div className="min-w-0">
            <p className="truncate text-slate-800">{owner}</p>
            <p className="truncate text-[12px] text-slate-500" title={when}>{fmtAgo(run.createdAt)}</p>
          </div>
        </div>
      </td>
      <td className="pl-3 pr-4">
        <div className="flex items-center justify-between gap-2 text-[12.5px]">
          {draft ? <span className="inline-flex items-center gap-1 font-medium text-[#8B2E3A]">Resume draft<ChevronRight size={13} /></span> : <Status run={run} />}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <button type="button" onClick={(e) => { stop(e); onEdit(); }} onKeyDown={stop} title="Edit list" aria-label={`Edit ${run.name}`}
              className="grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"><Pencil size={14} /></button>
            {onDelete && (
              <button type="button" onClick={(e) => { stop(e); onDelete(); }} onKeyDown={stop} title="Delete list" aria-label={`Delete ${run.name}`}
                className="grid place-items-center w-8 h-8 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"><Trash2 size={14} /></button>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}
