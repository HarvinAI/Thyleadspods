"use client";

import SelectBox from "@/components/enterprise/select-box";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Briefcase, CalendarDays, Check, ChevronDown, ExternalLink, Filter, Coins, MoreHorizontal, Plus, Search, Trophy, X } from "lucide-react";
import { Delta, Pagination, cx } from "@/components/enterprise/head/kit";
import { CompanyLogo, Empty, StageBadge, STAGE_TEXT, ago, aeSend, fmtDate, inr, inrFull, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import { Btn, CreateOpportunityModal, PlatformMark, Toast, useToast } from "./parts";
import { CreateDealRoomFlow } from "./deal-room";
import type { Opp, OppListResponse } from "./types";
import FloatingMenu from "@/components/floating-menu";

const PER = 8;
const DAY = 86_400_000;
const isOpen = (o: Opp) => o.stage !== "closed_won" && o.stage !== "closed_lost";

export const QUICK_FILTERS: Record<string, { label: string; test: (o: Opp) => boolean }> = {
  slipped: { label: "Slipped close dates", test: (o) => isOpen(o) && !!o.closeDate && Date.parse(o.closeDate) < Date.now() - DAY },
  stalled: { label: "Stalled, no activity in 30+ days", test: (o) => isOpen(o) && Date.now() - o.lastActivityAt > 30 * DAY },
  quiet: { label: "No activity in 14 days", test: (o) => isOpen(o) && Date.now() - o.lastActivityAt > 14 * DAY },
  risk: { label: "Deals at risk", test: (o) => isOpen(o) && (Date.now() - o.lastActivityAt > 14 * DAY || !o.contacts.some((c) => c.role === "Champion")) },
  open: { label: "Open pipeline", test: (o) => isOpen(o) },
  won: { label: "Closed won", test: (o) => o.stage === "closed_won" },
};

const SORTS = [{ k: "activity", t: "Last activity" }, { k: "amount", t: "Amount" }, { k: "close", t: "Close date" }, { k: "name", t: "Account name" }];

function Stat({ icon: Icon, tone, label, value, delta }: { icon: typeof Briefcase; tone: string; label: string; value: string; delta: number }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-start gap-4 min-w-0">
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", tone)}><Icon size={22} strokeWidth={1.8} /></span>
      <div className="min-w-0">
        <p className="text-[13px] text-slate-600">{label}</p>
        <p className="text-[24px] font-bold text-slate-900 leading-tight tracking-tight">{value}</p>
        <Delta value={delta} suffix="%" plain="vs last quarter" />
      </div>
    </div>
  );
}

function Dropdown({ label, value, options, onChange }: { label: string; value: string; options: Array<{ k: string; t: string }>; onChange: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.k === value)?.t || label;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 hover:border-slate-300 whitespace-nowrap">
        {label && value ? `${label}: ${shown}` : shown}<ChevronDown size={14} className="text-slate-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 min-w-[190px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
            {options.map((o) => (
              <button key={o.k} type="button" onClick={() => { onChange(o.k); setOpen(false); }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
                {o.t}{o.k === value && <Check size={14} className="text-[#8B2E3A]" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function RowMenu({ opp, onStage, onDelete, onOpen }: { opp: Opp; onStage: (s: string) => void; onDelete: () => void; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [stages, setStages] = useState(false);
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => { setOpen((o) => !o); setStages(false); }} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <FloatingMenu onClose={() => setOpen(false)} className="z-40 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            {!stages ? (
              <>
                <button type="button" onClick={() => { setOpen(false); onOpen(); }} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Open</button>
                <button type="button" onClick={() => setStages(true)} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Change stage…</button>
                <button type="button" onClick={() => { setOpen(false); onDelete(); }} className="w-full text-left px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50">Delete</button>
              </>
            ) : Object.entries(STAGE_TEXT).map(([k, t]) => (
              <button key={k} type="button" onClick={() => { setOpen(false); onStage(k); }}
                className="w-full flex items-center justify-between px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">{t}{k === opp.stage && <Check size={14} className="text-[#8B2E3A]" />}</button>
            ))}
          </FloatingMenu>
        </>
      )}
    </div>
  );
}

export default function OpportunitiesList() {
  const actor = useAeActor();
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, loading, setData, reload } = useAeData<OppListResponse>("/api/ae/opportunities");
  const [tab, setTab] = useState<"all" | "closed">("all");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [sort, setSort] = useState("activity");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [roomFor, setRoomFor] = useState<Opp | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [room, setRoom] = useState("");
  const [closeWin, setCloseWin] = useState("");
  const [toast, flash] = useToast();
  const quick = params?.get("filter") || "";
  const [now] = useState(() => Date.now());

  const opps = useMemo(() => data?.opportunities || [], [data]);
  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const list = opps.filter((o) => {
      if (tab === "closed" ? isOpen(o) : false) return false;
      if (quick && QUICK_FILTERS[quick] && !QUICK_FILTERS[quick].test(o)) return false;
      if (stage && o.stage !== stage) return false;
      if (room === "yes" && !o.dealRoom) return false;
      if (room === "no" && o.dealRoom) return false;
      if (closeWin) {
        const c = o.closeDate ? Date.parse(o.closeDate) : 0;
        if (!c) return false;
        if (closeWin === "overdue" && !(c < now - DAY && isOpen(o))) return false;
        if (closeWin === "30" && !(c >= now - DAY && c <= now + 30 * DAY)) return false;
        if (closeWin === "90" && !(c >= now - DAY && c <= now + 90 * DAY)) return false;
      }
      return !qq || [o.company, o.name, o.domain, ...o.contacts.map((c) => c.name)].some((v) => v.toLowerCase().includes(qq));
    });
    const by: Record<string, (a: Opp, b: Opp) => number> = {
      activity: (a, b) => b.lastActivityAt - a.lastActivityAt,
      amount: (a, b) => b.amount - a.amount,
      close: (a, b) => (a.closeDate || "9999").localeCompare(b.closeDate || "9999"),
      name: (a, b) => a.company.localeCompare(b.company),
    };
    return list.sort(by[sort] || by.activity);
  }, [opps, tab, quick, stage, room, closeWin, q, sort, now]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER));
  const cur = Math.min(page, pages);
  const shown = filtered.slice((cur - 1) * PER, cur * PER);
  const closedCount = opps.filter((o) => !isOpen(o)).length;
  const s = data?.stats;

  const replace = (o: Opp) => setData((d) => (d ? { ...d, opportunities: d.opportunities.map((x) => (x.id === o.id ? { ...x, ...o } : x)) } : d));

  async function changeStage(ids: string[], st: string) {
    let failed = "";
    for (const id of ids) {
      const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, { id, action: "update", stage: st });
      if (r.ok && r.data.opportunity) replace(r.data.opportunity); else failed = r.error;
    }
    flash(failed || `Moved ${ids.length === 1 ? "opportunity" : `${ids.length} opportunities`} to ${STAGE_TEXT[st]}`);
    reload();
  }

  async function remove(ids: string[]) {
    let failed = "";
    for (const id of ids) {
      const r = await aeSend("/api/ae/opportunities", "PATCH", actor, { id, action: "delete" });
      if (!r.ok) failed = r.error;
    }
    setConfirmDelete(null);
    setSelected(new Set());
    flash(failed || `Deleted ${ids.length === 1 ? "opportunity" : `${ids.length} opportunities`}`);
    reload();
  }

  return (
    <div className="px-8 pt-4 pb-10">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div>
          <h1 className="text-[30px] font-bold text-slate-900 tracking-tight leading-tight">Opportunities</h1>
          <p className="text-[14.5px] text-slate-500 mt-1">Manage your pipeline, track deal progress and collaborate in deal rooms.</p>
        </div>
        <Btn primary onClick={() => setCreating(true)} className="h-11 px-5 text-[14.5px]"><Plus size={17} /> Create opportunity</Btn>
      </div>

      <div className="grid grid-cols-2 @min-[1080px]:grid-cols-4 gap-4 mb-5">
        <Stat icon={Briefcase} tone="bg-blue-50 text-blue-600" label="Total opportunities" value={String(s?.total ?? 0)} delta={s?.totalDelta ?? 0} />
        <Stat icon={Coins} tone="bg-amber-50 text-amber-600" label="Pipeline value" value={inr(s?.pipeline ?? 0)} delta={s?.pipelineDelta ?? 0} />
        <Stat icon={Filter} tone="bg-sky-50 text-sky-600" label="Active opportunities" value={String(s?.active ?? 0)} delta={s?.activeDelta ?? 0} />
        <Stat icon={Trophy} tone="bg-orange-50 text-orange-500" label="Won this quarter" value={String(s?.wonQuarter ?? 0)} delta={s?.wonDelta ?? 0} />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80">
        <div className="px-5 pt-3 flex items-end justify-between gap-4 flex-wrap border-b border-slate-100">
          <div className="flex items-center gap-10">
            {([["all", `All opportunities (${opps.length})`], ["closed", `Closed (${closedCount})`]] as const).map(([k, t]) => (
              <button key={k} type="button" onClick={() => { setTab(k); setPage(1); }} className={cx("relative pb-3 pt-2 text-[14.5px] font-semibold", tab === k ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
                {t}{tab === k && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pb-3 flex-wrap">
            <div className="flex items-center gap-2 h-10 w-56 px-3 rounded-xl border border-slate-200">
              <Search size={15} className="text-slate-400" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search opportunities" className="flex-1 min-w-0 text-[13px] focus:outline-none bg-transparent" />
            </div>
            <div className="relative">
              <button type="button" onClick={() => setFilterOpen((o) => !o)} className={cx("inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border text-[13px]", room || closeWin ? "border-[#8B2E3A]/40 text-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-200 text-slate-700 bg-white hover:border-slate-300")}>
                <Filter size={14} /> Filter{room || closeWin ? ` (${[room, closeWin].filter(Boolean).length})` : ""}
              </button>
              {filterOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setFilterOpen(false)} />
                  <div className="absolute right-0 z-40 mt-1 w-64 bg-white border border-slate-200 rounded-xl shadow-lg p-4 space-y-3">
                    <label className="block text-[12px] font-semibold text-slate-600">Deal room
                      <select value={room} onChange={(e) => { setRoom(e.target.value); setPage(1); }} className="mt-1 w-full h-9 px-2 rounded-lg border border-slate-200 text-[13px]">
                        <option value="">Any</option><option value="yes">Connected</option><option value="no">Not connected</option>
                      </select>
                    </label>
                    <label className="block text-[12px] font-semibold text-slate-600">Close date
                      <select value={closeWin} onChange={(e) => { setCloseWin(e.target.value); setPage(1); }} className="mt-1 w-full h-9 px-2 rounded-lg border border-slate-200 text-[13px]">
                        <option value="">Any</option><option value="30">Next 30 days</option><option value="90">Next 90 days</option><option value="overdue">Overdue</option>
                      </select>
                    </label>
                    <button type="button" onClick={() => { setRoom(""); setCloseWin(""); }} className="text-[12.5px] font-semibold text-blue-600">Clear filters</button>
                  </div>
                </>
              )}
            </div>
            <Dropdown label="" value={stage} options={[{ k: "", t: "Stage: All" }, ...Object.entries(STAGE_TEXT).map(([k, t]) => ({ k, t }))]} onChange={(k) => { setStage(k); setPage(1); }} />
            <Dropdown label="Owner" value="me" options={[{ k: "me", t: "Me" }]} onChange={() => undefined} />
            <Dropdown label="Sort by" value={sort} options={SORTS.map((x) => ({ k: x.k, t: x.t }))} onChange={setSort} />
          </div>
        </div>

        {quick && QUICK_FILTERS[quick] && (
          <div className="px-5 pt-3">
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FAEFF1] text-[#8B2E3A] text-[12.5px] font-semibold">
              Showing: {QUICK_FILTERS[quick].label}
              <button type="button" onClick={() => router.replace("/ae/opportunities")} className="hover:text-[#70232E]"><X size={13} /></button>
            </span>
          </div>
        )}

        {selected.size > 0 && (
          <div className="mx-5 mt-3 px-4 py-2.5 rounded-xl bg-slate-900 text-white flex items-center gap-3 flex-wrap text-[13px]">
            <span className="font-semibold">{selected.size} selected</span>
            <select defaultValue="" onChange={(e) => { if (e.target.value) { void changeStage([...selected], e.target.value); e.target.value = ""; } }} className="h-8 px-2 rounded-lg bg-white/10 border border-white/20 text-white text-[12.5px]">
              <option value="" className="text-slate-900">Change stage…</option>
              {Object.entries(STAGE_TEXT).map(([k, t]) => <option key={k} value={k} className="text-slate-900">{t}</option>)}
            </select>
            <button type="button" onClick={() => setConfirmDelete([...selected])} className="px-3 h-8 rounded-lg bg-rose-500/90 hover:bg-rose-500 font-semibold">Delete</button>
            <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-white/70 hover:text-white">Clear</button>
          </div>
        )}

        {confirmDelete && (
          <div className="mx-5 mt-3 p-3.5 rounded-xl border border-rose-200 bg-rose-50 flex items-center gap-3 flex-wrap">
            <span className="flex-1 text-[13px] text-rose-800">Delete {confirmDelete.length === 1 ? "this opportunity" : `${confirmDelete.length} opportunities`}? Its notes, activity and deal room record will also be deleted. This can&apos;t be undone.</span>
            <Btn onClick={() => setConfirmDelete(null)}>Cancel</Btn>
            <Btn danger onClick={() => void remove(confirmDelete)}>Delete</Btn>
          </div>
        )}

        {loading ? <p className="py-16 text-center text-[13px] text-slate-400">Loading opportunities…</p>
          : error ? <p className="py-16 text-center text-[13px] text-rose-600">{error}</p>
          : filtered.length === 0 ? (
            <Empty title={opps.length ? "No opportunities match these filters" : "No opportunities yet"}
              text={opps.length ? "Clear your search or filters to see all opportunities." : "Create one here or from the Opportunity tab of a qualified meeting."}
              action={!opps.length ? <Btn primary onClick={() => setCreating(true)}><Plus size={15} /> Create opportunity</Btn> : undefined} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12.5px] text-slate-600 border-b border-slate-100">
                    <th className="pl-5 pr-2 py-3 w-8"><SelectBox noun="opportunities" rows={shown} total={filtered.length} all={filtered} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                    <th className="px-3 py-3 font-semibold">Opportunity</th>
                    <th className="px-3 py-3 font-semibold">Stage</th>
                    <th className="px-3 py-3 font-semibold">Amount</th>
                    <th className="px-3 py-3 font-semibold">Close date</th>
                    <th className="px-3 py-3 font-semibold">Next meeting</th>
                    <th className="px-3 py-3 font-semibold">Deal room</th>
                    <th className="px-3 py-3 font-semibold">Last activity</th>
                    <th className="px-3 py-3 font-semibold text-right pr-5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((o) => (
                    <tr key={o.id} onClick={() => router.push(`/ae/opportunities/${o.id}`)} className="hover:bg-slate-50/70 cursor-pointer">
                      <td className="pl-5 pr-2 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(o.id)} onChange={() => setSelected((sel) => { const n = new Set(sel); if (n.has(o.id)) n.delete(o.id); else n.add(o.id); return n; })} className="w-4 h-4 accent-[var(--select)]" />
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="flex items-center gap-3 min-w-[200px]">
                          <CompanyLogo name={o.company} domain={o.domain} size={40} />
                          <span className="min-w-0">
                            <Link href={`/ae/opportunities/${o.id}`} onClick={(e) => e.stopPropagation()} className="block font-semibold text-slate-900 hover:text-[#8B2E3A] truncate">{o.company}</Link>
                            <span className="block text-[12px] text-slate-500 truncate">{o.name}</span>
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-3.5"><StageBadge stage={o.stage} /></td>
                      <td className="px-3 py-3.5 font-medium text-slate-800 tabular-nums whitespace-nowrap">{inrFull(o.amount)}</td>
                      <td className="px-3 py-3.5 text-slate-700 whitespace-nowrap">{o.closeDate ? fmtDate(Date.parse(o.closeDate)) : "—"}</td>
                      <td className="px-3 py-3.5">
                        {o.nextMeeting ? (
                          <Link href={`/ae/meetings/${encodeURIComponent(o.nextMeeting.key)}`} onClick={(e) => e.stopPropagation()} className="flex items-start gap-2 hover:text-[#8B2E3A]">
                            <CalendarDays size={15} className="text-slate-400 mt-0.5 shrink-0" />
                            <span><span className="block text-slate-800 whitespace-nowrap">{fmtDate(o.nextMeeting.at)}</span><span className="block text-[12px] text-slate-500 max-w-[150px] truncate">{o.nextMeeting.title}</span></span>
                          </Link>
                        ) : <span className="text-slate-400 whitespace-nowrap">No meeting scheduled</span>}
                      </td>
                      <td className="px-3 py-3.5" onClick={(e) => e.stopPropagation()}>
                        {o.dealRoom ? (
                          <span className="flex items-center gap-2">
                            <PlatformMark platform={o.dealRoom.platform} size={34} />
                            <span>
                              {o.dealRoom.url
                                ? <a href={o.dealRoom.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[12px] font-semibold"><Check size={12} /> Connected <ExternalLink size={11} /></a>
                                : <Link href={`/ae/opportunities/${o.id}?tab=dealroom`} className="inline-flex items-center gap-1 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[12px] font-semibold"><Check size={12} /> Connected</Link>}
                              <span className="block text-[12px] text-slate-500">{o.dealRoom.platform}</span>
                            </span>
                          </span>
                        ) : (
                          <span>
                            <span className="block text-[12px] text-slate-500 mb-1">Not connected</span>
                            <button type="button" onClick={() => setRoomFor(o)} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-[#8B2E3A]/50 text-[12px] font-semibold text-[#8B2E3A] hover:bg-[#FAEFF1] whitespace-nowrap"><Plus size={12} /> Create deal room</button>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="block text-slate-800 whitespace-nowrap">{ago(o.lastActivityAt)}</span>
                        <span className="block text-[12px] text-slate-500 max-w-[170px] truncate">{o.lastActivityText}</span>
                      </td>
                      <td className="px-3 py-3.5 pr-5 text-right">
                        <span className="inline-flex justify-end">
                          <RowMenu opp={o} onOpen={() => router.push(`/ae/opportunities/${o.id}`)} onStage={(st) => void changeStage([o.id], st)} onDelete={() => setConfirmDelete([o.id])} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {filtered.length > 0 && (
          <div className="px-5 pb-4">
            <Pagination page={cur} pages={pages} onChange={setPage}
              summary={`Showing ${(cur - 1) * PER + 1}–${Math.min(cur * PER, filtered.length)} of ${filtered.length} opportunities`} />
          </div>
        )}
      </div>

      {creating && data && (
        <CreateOpportunityModal actor={actor} stages={data.stages} onClose={() => setCreating(false)}
          onCreated={(o) => { setCreating(false); router.push(`/ae/opportunities/${o.id}`); }} />
      )}
      {roomFor && (
        <CreateDealRoomFlow opp={roomFor} meetings={[]} actor={actor} onClose={() => setRoomFor(null)}
          onDone={(o) => { replace(o); flash("Deal room created"); }} />
      )}
      <Toast msg={toast} />
    </div>
  );
}
