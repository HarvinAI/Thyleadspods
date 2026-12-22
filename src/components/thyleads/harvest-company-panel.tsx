"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ExternalLink, GripVertical, Loader2, Plus, Trash2, UserSearch, X } from "lucide-react";
import type { CompanyDetail, CompanyPerson, GroupResult, SavedTitle } from "@/lib/enterprise/company-people";

const API = "/api/admin/harvest-search/company";
const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-IN") : "—");
const btn = "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12.5px] font-semibold disabled:opacity-50";
const light = `${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const primary = `${btn} border-transparent bg-[#8B2E3A] hover:bg-[#70232E] text-white`;
const iconBtn = "w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent";

type Detail = { company: CompanyDetail; people: CompanyPerson[]; titles: SavedTitle[]; liveConfigured: boolean };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <div className="text-[13px] text-slate-800 break-words">{children}</div>
    </div>
  );
}

function Chips({ items, max = 24 }: { items: string[]; max?: number }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <p className="text-[12.5px] text-slate-400">—</p>;
  const shown = all ? items : items.slice(0, max);
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[12px]">{t}</span>)}
      {items.length > max && (
        <button type="button" className="px-2 py-0.5 text-[12px] font-semibold text-[#8B2E3A] hover:underline" onClick={() => setAll(!all)}>
          {all ? "Show less" : `+${items.length - max} more`}
        </button>
      )}
    </div>
  );
}

function PersonRow({ p, fresh }: { p: CompanyPerson; fresh: boolean }) {
  return (
    <li className={`flex gap-3 px-3 py-2.5 rounded-lg border ${fresh ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"}`}>
      {p.photo
        ? <img src={p.photo} alt="" className="w-9 h-9 rounded-full object-cover bg-slate-100 shrink-0" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
        : <span className="w-9 h-9 rounded-full bg-slate-100 text-slate-500 text-[13px] font-semibold flex items-center justify-center shrink-0">{(p.name || "?").slice(0, 1).toUpperCase()}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="text-[13px] font-semibold text-slate-900 truncate">{p.name || "Unknown"}</p>
          <a href={p.linkedinUrl} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-[#8B2E3A] shrink-0" title="LinkedIn profile"><ExternalLink size={12} /></a>
          {fresh && <span className="ml-auto text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700">New</span>}
        </div>
        <p className="text-[12.5px] text-slate-700 truncate" title={p.title}>{p.title || p.headline || "—"}</p>
        {p.location && <p className="text-[11.5px] text-slate-400 truncate">{p.location}</p>}
      </div>
    </li>
  );
}

export default function HarvestCompanyPanel({ id, actor, onClose }: { id: string; actor: string; onClose: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [aboutOpen, setAboutOpen] = useState(false);

  const load = useCallback(async (keepFresh?: Set<string>) => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`${API}?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || `Couldn't load the company (HTTP ${r.status}).`); setData(null); }
      else { setData(j as Detail); setFresh(keepFresh || new Set()); }
    } catch { setErr("Couldn't load the company."); } finally { setLoading(false); }
  }, [actor, id]);
  useEffect(() => { setAboutOpen(false); void load(); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !picking) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, picking]);

  const c = data?.company;
  const hq = c ? [c.hq.city, c.hq.state, c.hq.country].filter(Boolean).join(", ") : "";
  const about = c ? c.about || c.siteDescription : "";

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/10" onClick={onClose} aria-hidden />
      <aside className="fixed right-0 top-0 z-50 h-full w-full max-w-[480px] bg-white border-l border-slate-200 shadow-2xl flex flex-col" role="dialog" aria-label="Company details">
        <header className="flex items-start gap-3 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-bold text-slate-900 leading-tight truncate" title={c?.name}>{c?.name || (loading ? "Loading…" : "Company")}</p>
            {c && (
              <p className="text-[12.5px] text-slate-500 truncate">
                {c.domain ? <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{c.domain}</a> : "no website"}
                {c.linkedinUrl && <> · <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="hover:underline">LinkedIn</a></>}
              </p>
            )}
          </div>
          <button type="button" className={iconBtn} onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {err && <p className="text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 break-words">{err}</p>}
          {loading && !data && <div className="flex justify-center py-16"><Loader2 size={20} className="animate-spin text-slate-400" /></div>}
          {c && data && (
            <>
              <section className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Fact label="Industry">{c.industry || "—"}</Fact>
                <Fact label="Employees (LinkedIn)">{n(c.employees)}{c.size && <span className="text-slate-400"> · {c.size}</span>}</Fact>
                <Fact label="Revenue">{c.revenue || "—"}</Fact>
                <Fact label="HQ">{hq || "—"}</Fact>
                <Fact label="Founded">{c.foundedYear ?? "—"}</Fact>
                <Fact label="Type">{c.type || "—"}</Fact>
                <Fact label="Followers">{n(c.followers)}</Fact>
                <Fact label="Region">{c.hq.region || "—"}</Fact>
                {c.parent && <Fact label="Parent company">{c.parent.name || c.parent.domain}{c.parent.domain && c.parent.name ? <span className="text-slate-400"> · {c.parent.domain}</span> : null}</Fact>}
                {c.ultimate && c.ultimate.name !== c.parent?.name && <Fact label="Ultimate parent">{c.ultimate.name || c.ultimate.domain}</Fact>}
              </section>

              {about && (
                <section>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-1">About</p>
                  <p className={`text-[13px] leading-relaxed text-slate-700 whitespace-pre-line ${aboutOpen ? "" : "line-clamp-5"}`}>{about}</p>
                  {about.length > 320 && <button type="button" className="mt-1 text-[12px] font-semibold text-[#8B2E3A] hover:underline" onClick={() => setAboutOpen(!aboutOpen)}>{aboutOpen ? "Show less" : "Read more"}</button>}
                </section>
              )}

              {c.specialties.length > 0 && <section><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-1.5">Specialties</p><Chips items={c.specialties} /></section>}
              <section><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-1.5">Technologies</p><Chips items={c.tech} /></section>
              <section><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-1.5">Keywords</p><Chips items={c.keywords} /></section>

              <section className="pt-4 border-t border-slate-200">
                <div className="flex items-center gap-2 mb-3">
                  <p className="flex-1 text-[14px] font-bold text-slate-900">People <span className="text-slate-400 font-semibold">{data.people.length}</span></p>
                  <button type="button" className={primary} onClick={() => setPicking(true)}><UserSearch size={13} />Find people</button>
                </div>
                {data.people.length === 0 ? (
                  <p className="text-[12.5px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-3">Nobody stored for this company yet. Click Find people to search by job title.</p>
                ) : (
                  <ul className="space-y-2">
                    {[...data.people].sort((a, b) => Number(fresh.has(b.id)) - Number(fresh.has(a.id))).map((p) => <PersonRow key={p.id} p={p} fresh={fresh.has(p.id)} />)}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
      {picking && data && (
        <PeoplePriorityModal
          id={id} actor={actor} companyName={data.company.name} titles={data.titles} liveConfigured={data.liveConfigured} known={new Set(data.people.map((p) => p.id))}
          onClose={(found) => { setPicking(false); if (found) void load(found); }}
        />
      )}
    </>
  );
}

type Group = { key: string; titles: string[] };
type StepState = { status: "pending" | "running" | "done" | "skipped"; result?: GroupResult; error?: string };

let groupSeq = 0;
const newKey = () => `g${++groupSeq}`;

function initialGroups(titles: SavedTitle[]): Group[] {
  const by = new Map<string, string[]>();
  for (const t of titles) by.set(t.priority, [...(by.get(t.priority) || []), t.title]);
  return Array.from(by.values()).map((ts) => ({ key: newKey(), titles: ts }));
}

function PeoplePriorityModal({ id, actor, companyName, titles, liveConfigured, known, onClose }: {
  id: string; actor: string; companyName: string; titles: SavedTitle[]; liveConfigured: boolean; known: Set<string>; onClose: (found?: Set<string>) => void;
}) {
  const savedPriority = useMemo(() => new Map(titles.map((t) => [t.title, t.priority])), [titles]);
  const [groups, setGroups] = useState<Group[]>(() => initialGroups(titles));
  const [unused, setUnused] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [live, setLive] = useState(false);
  const [dragOver, setDragOver] = useState<string>("");
  const [steps, setSteps] = useState<StepState[] | null>(null);
  const [running, setRunning] = useState(false);
  const [found, setFound] = useState<Set<string>>(new Set());

  const active = groups.filter((g) => g.titles.length);

  function moveTitles(list: string[], to: string) {
    if (!list.length) return;
    const set = new Set(list);
    let next = groups.map((g) => ({ ...g, titles: g.titles.filter((t) => !set.has(t)) }));
    let rest = unused.filter((t) => !set.has(t));
    if (to === "unused") rest = [...rest, ...list];
    else if (to === "new") next = [...next, { key: newKey(), titles: list }];
    else next = next.map((g) => (g.key === to ? { ...g, titles: [...g.titles, ...list] } : g));
    setGroups(next.filter((g) => g.titles.length));
    setUnused(rest);
    setSelected(new Set());
  }

  function shift(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= groups.length) return;
    const next = [...groups];
    [next[i], next[j]] = [next[j], next[i]];
    setGroups(next);
  }

  const toggle = (t: string) => setSelected((s) => { const x = new Set(s); if (x.has(t)) x.delete(t); else x.add(t); return x; });

  function onDrop(e: React.DragEvent, to: string) {
    e.preventDefault();
    setDragOver("");
    const t = e.dataTransfer.getData("text/plain");
    if (!t) return;
    moveTitles(selected.has(t) ? Array.from(selected) : [t], to);
  }

  const dropProps = (to: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragOver(to); },
    onDragLeave: () => setDragOver((d) => (d === to ? "" : d)),
    onDrop: (e: React.DragEvent) => onDrop(e, to),
  });

  function chip(t: string) {
    const on = selected.has(t);
    return (
      <button key={t} type="button" draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", t); e.dataTransfer.effectAllowed = "move"; }}
        onClick={() => toggle(t)}
        className={`inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-md border text-[12px] cursor-grab active:cursor-grabbing ${on ? "border-[#8B2E3A] bg-[#FAEFF1] text-[#8B2E3A]" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}>
        {on ? <Check size={11} /> : <GripVertical size={11} className="text-slate-300" />}{t}
      </button>
    );
  }

  async function run() {
    const plan = active;
    if (!plan.length) return;
    setRunning(true);
    const st: StepState[] = plan.map(() => ({ status: "pending" }));
    setSteps([...st]);
    const got = new Set<string>();
    for (let i = 0; i < plan.length; i++) {
      st[i] = { status: "running" };
      setSteps([...st]);
      const prios = new Set(plan[i].titles.map((t) => savedPriority.get(t) || ""));
      const priority = prios.size === 1 ? Array.from(prios)[0] : "";
      try {
        const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id, titles: plan[i].titles, live, priority }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { st[i] = { status: "done", error: j.error || `HTTP ${r.status}` }; setSteps([...st]); break; }
        const res = j as GroupResult;
        st[i] = { status: "done", result: res, error: res.error || undefined };
        res.people.forEach((p) => { if (!known.has(p.id)) got.add(p.id); });
        setSteps([...st]);
        if (res.people.length) {
          for (let k = i + 1; k < plan.length; k++) st[k] = { status: "skipped" };
          setSteps([...st]);
          break;
        }
        if (res.error) break;
      } catch {
        st[i] = { status: "done", error: "Network error" };
        setSteps([...st]);
        break;
      }
    }
    setFound(got);
    setRunning(false);
  }

  const finished = steps && !running;
  const anyFound = steps?.some((s) => (s.result?.people.length || 0) > 0);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-center justify-center p-4" onClick={() => { if (!running) onClose(finished ? found : undefined); }}>
      <div className="w-full max-w-[640px] max-h-[88vh] bg-white rounded-2xl shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="People priority order">
        <header className="flex items-start gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-bold text-slate-900">Find people at {companyName || "this company"}</p>
            <p className="text-[12px] text-slate-500">Priorities are searched top to bottom, and the search stops at the first one that finds people. Drag titles between priorities, or click titles to select them and use Move here.</p>
          </div>
          <button type="button" className={iconBtn} disabled={running} onClick={() => onClose(finished ? found : undefined)} aria-label="Close"><X size={16} /></button>
        </header>

        {!steps ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {titles.length === 0 && <p className="text-[13px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">No job titles uploaded yet. Upload a title file on People Harvest first.</p>}
              {groups.map((g, i) => (
                <div key={g.key} {...dropProps(g.key)} className={`rounded-xl border px-3 py-2.5 ${dragOver === g.key ? "border-[#8B2E3A] bg-[#FAEFF1]/50" : "border-slate-200 bg-slate-50/60"}`}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="w-6 h-6 rounded-md bg-[#8B2E3A] text-white text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
                    <p className="flex-1 text-[13px] font-semibold text-slate-800">Priority {i + 1} <span className="font-normal text-slate-400">· {g.titles.length} title{g.titles.length === 1 ? "" : "s"}</span></p>
                    {selected.size > 0 && <button type="button" className="text-[12px] font-semibold text-[#8B2E3A] hover:underline px-1" onClick={() => moveTitles(Array.from(selected), g.key)}>Move here</button>}
                    <button type="button" className={iconBtn} disabled={i === 0} onClick={() => shift(i, -1)} aria-label="Move priority up"><ArrowUp size={14} /></button>
                    <button type="button" className={iconBtn} disabled={i === groups.length - 1} onClick={() => shift(i, 1)} aria-label="Move priority down"><ArrowDown size={14} /></button>
                    <button type="button" className={iconBtn} onClick={() => moveTitles(g.titles, "unused")} aria-label="Don't search this priority"><Trash2 size={13} /></button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">{g.titles.map(chip)}</div>
                </div>
              ))}
              <div {...dropProps("new")} className={`rounded-xl border border-dashed px-3 py-3 flex items-center justify-center gap-2 text-[12.5px] ${dragOver === "new" ? "border-[#8B2E3A] bg-[#FAEFF1]/50 text-[#8B2E3A]" : "border-slate-300 text-slate-500"}`}>
                <Plus size={13} />
                {selected.size > 0
                  ? <button type="button" className="font-semibold text-[#8B2E3A] hover:underline" onClick={() => moveTitles(Array.from(selected), "new")}>New priority from {selected.size} selected title{selected.size === 1 ? "" : "s"}</button>
                  : <span>Drop titles here to make a new priority</span>}
              </div>
              {unused.length > 0 && (
                <div {...dropProps("unused")} className={`rounded-xl border px-3 py-2.5 ${dragOver === "unused" ? "border-slate-400 bg-slate-100" : "border-slate-200"}`}>
                  <div className="flex items-center gap-2 mb-2">
                    <p className="flex-1 text-[12.5px] font-semibold text-slate-500">Not searched <span className="font-normal">· {unused.length}</span></p>
                    {selected.size > 0 && <button type="button" className="text-[12px] font-semibold text-slate-600 hover:underline" onClick={() => moveTitles(Array.from(selected), "unused")}>Move here</button>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 opacity-70">{unused.map(chip)}</div>
                </div>
              )}
            </div>
            <footer className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-slate-200">
              <label className={`flex items-center gap-2 text-[12.5px] ${liveConfigured ? "text-slate-700" : "text-slate-400"}`}>
                <input type="checkbox" checked={live} disabled={!liveConfigured} onChange={(e) => setLive(e.target.checked)} className="accent-[#8B2E3A]" />
                Search live even when people are already stored
              </label>
              <div className="flex-1" />
              {selected.size > 0 && <button type="button" className={light} onClick={() => moveTitles(Array.from(selected), "unused")}>Don&apos;t search selected</button>}
              <button type="button" className={`${primary} h-9 px-4`} disabled={!active.length} onClick={() => void run()}><UserSearch size={14} />Find people</button>
            </footer>
            {!liveConfigured && <p className="px-5 pb-3 -mt-1 text-[11.5px] text-amber-700">BLITZ_API_KEY isn&apos;t set on this server, so only people already stored can be shown.</p>}
          </>
        ) : (
          <>
            <ol className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
              {active.map((g, i) => {
                const s = steps[i];
                const r = s?.result;
                return (
                  <li key={g.key} className="flex items-start gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                    <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 text-[12px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-slate-800">Priority {i + 1} <span className="font-normal text-slate-400">· {g.titles.length} title{g.titles.length === 1 ? "" : "s"}</span></p>
                      <p className="text-[12px] text-slate-500 truncate" title={g.titles.join(", ")}>{g.titles.join(", ")}</p>
                      {s?.status === "running" && <p className="text-[12px] text-indigo-600 flex items-center gap-1.5 mt-0.5"><Loader2 size={12} className="animate-spin" />Searching…</p>}
                      {s?.status === "skipped" && <p className="text-[12px] text-slate-400 mt-0.5">Not needed, people were found at a higher priority.</p>}
                      {s?.status === "done" && r && r.people.length > 0 && (
                        <p className="text-[12px] text-emerald-700 mt-0.5">
                          {r.people.length} {r.people.length === 1 ? "person" : "people"} {r.source === "live" ? `found (${r.fetched} from Blitz, ${r.inserted} new)` : "already stored"}
                          {r.recordsLeft !== null && <span className="text-slate-400"> · {n(r.recordsLeft)} Blitz records left</span>}
                        </p>
                      )}
                      {s?.status === "done" && r && r.people.length === 0 && !s.error && <p className="text-[12px] text-slate-500 mt-0.5">Nobody found{r.queries ? ` (${r.queries} Blitz search${r.queries === 1 ? "" : "es"})` : ""}.</p>}
                      {s?.error && <p className="text-[12px] text-rose-700 mt-0.5 break-words">{s.error}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
            <footer className="flex items-center gap-3 px-5 py-3 border-t border-slate-200">
              <p className="flex-1 text-[12.5px] text-slate-600">
                {running ? "Searching…" : anyFound ? `${found.size} new ${found.size === 1 ? "person" : "people"} added to this company.` : "No one found for these titles."}
              </p>
              {finished && <button type="button" className={light} onClick={() => setSteps(null)}>Change priorities</button>}
              <button type="button" className={`${primary} h-9 px-4`} disabled={running} onClick={() => onClose(found)}>{running ? <Loader2 size={14} className="animate-spin" /> : null}Done</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
