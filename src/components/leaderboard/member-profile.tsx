"use client";

import { useCallback, useEffect, useState } from "react";
import { X, Phone, CalendarCheck, Building2, Activity, Loader2, Snowflake } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";

/**
 * Everything we hold on one member, opened from their row.
 *
 * The board answers "who is ahead". This answers "at what, for whom, and how" — the same
 * records the ranking was built from, opened up, so a number somebody disputes can be
 * traced to the meetings behind it rather than argued about.
 *
 * A drawer rather than a page: you are comparing people, and losing the board to look at
 * one of them means losing your place in the thing you were reading.
 */

type Profile = {
  member: { email: string; name: string; avatarUrl?: string; role: string; pod: string; status: string;
    verified: boolean; joinedAt: string | null; squad: string; squadLabel: string };
  stats: Record<string, number>;
  work: Record<string, number>;
  calls: { total: number; answered: number; unanswered: number; minutes: number; lastCallAt?: string } | null;
  byClient: Array<{ client: string; assigned: number; happened: number }>;
  logClients: Array<{ client: string; n: number }>;
  meetings: Array<{ company: string; contact: string; title: string; status: string; date: string;
    time: string; outreach: string; client: string; followup: string }>;
  activity: Array<{ message: string; category: string; ts: string }>;
};

const STATUS_TONE: Record<string, string> = {
  done: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/25",
  signupCompleted: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/25",
  dealWon: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/25",
  noShow: "bg-amber-400/15 text-amber-300 ring-amber-400/25",
  notInterested: "bg-rose-400/15 text-rose-300 ring-rose-400/25",
  dealLost: "bg-rose-400/15 text-rose-300 ring-rose-400/25",
};

/** "demoLinkShared" reads as a field name; people say "Demo link shared". */
function label(status: string): string {
  return status.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim();
}

function when(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

function Stat({ label: l, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.04] ring-1 ring-white/[0.07] px-3.5 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">{l}</p>
      <p className={`text-[22px] font-black tabular-nums leading-none mt-1.5 ${tone || "text-white"}`}>{value}</p>
      {hint && <p className="text-[10.5px] text-white/35 mt-1">{hint}</p>}
    </div>
  );
}

export function MemberProfile({ email, actor, from, to, onClose }: {
  email: string; actor: string; from: string; to: string; onClose: () => void;
}) {
  const [data, setData] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Fetched from a callback rather than straight in the effect body, so the loading flag
  // is not set during render.
  const load = useCallback(async () => {
    setLoading(true); setError("");
    const qs = new URLSearchParams({ email, actor });
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    try {
      const r = await fetch(`/api/leaderboard/member?${qs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load that member"); setData(null); }
      else setData(j);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [email, actor, from, to]);
  useEffect(() => { void load(); }, [load]);

  const m = data?.member;
  const isPipeline = m?.squad === "pipeline";

  return (
    <>
      <div className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <aside className="fixed inset-y-0 right-0 z-[96] w-[min(560px,100vw)] bg-[#0C0A1C] ring-1 ring-white/10 shadow-2xl overflow-y-auto text-white">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[#0C0A1C]/95 backdrop-blur px-5 py-4 border-b border-white/[0.07] flex items-start gap-3.5">
          <UserAvatar src={m?.avatarUrl} name={m?.name} email={email} size={52} ring />
          <div className="min-w-0 flex-1">
            <p className="text-[17px] font-bold leading-tight truncate">{m?.name || email.split("@")[0]}</p>
            <p className="text-[12px] text-white/40 truncate">{email}</p>
            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
              {m?.role && <span className="text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.07] text-white/60">{m.role}</span>}
              {m?.pod && <span className="text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.07] text-white/60">{m.pod}</span>}
              {m?.squadLabel && <span className="text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--primary)]/25 text-white/80">{m.squadLabel}</span>}
              {m?.joinedAt && <span className="text-[10.5px] text-white/30">joined {when(m.joinedAt)}</span>}
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-white/45 hover:bg-white/10" aria-label="Close"><X size={17} /></button>
        </div>

        {loading && <div className="grid place-items-center py-20 text-white/40"><Loader2 size={20} className="animate-spin" /></div>}
        {error && <p className="px-5 py-8 text-[13px] text-rose-400">{error}</p>}

        {data && !loading && (
          <div className="px-5 py-5 space-y-6">
            {/* ── The numbers behind their rank */}
            <section>
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2.5">
                {isPipeline ? "Pipeline & data" : "Meetings"}
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {isPipeline ? (
                  <>
                    <Stat label="Touched" value={data.work.changes} />
                    <Stat label="Updated" value={data.work.updates} />
                    <Stat label="Added" value={data.work.additions} />
                    <Stat label="Targets" value={data.work.targets} />
                    <Stat label="Active days" value={data.work.activeDays} />
                    <Stat label="Clients" value={data.logClients.length} />
                  </>
                ) : (
                  <>
                    <Stat label="Handed over" value={data.stats.assigned} />
                    <Stat label="Happened" value={data.stats.happened} tone="text-emerald-300" />
                    <Stat label="Conversion"
                      value={data.stats.assigned ? `${Math.round((data.stats.happened / data.stats.assigned) * 100)}%` : "—"} />
                    <Stat label="No-show" value={data.stats.noShow} tone="text-amber-300" />
                    <Stat label="Lost" value={data.stats.lost} tone="text-rose-300" />
                    <Stat label="Still open" value={data.stats.open} />
                  </>
                )}
              </div>
              {!isPipeline && data.stats.cold > 0 && (
                <p className="mt-2 text-[11.5px] text-white/45 inline-flex items-center gap-1.5">
                  <Snowflake size={12} /> {data.stats.cold} of those came from cold calls.
                </p>
              )}
              {!isPipeline && data.stats.undated > 0 && (
                <p className="mt-1.5 text-[11px] text-white/30">
                  {data.stats.undated} of their meetings carry no date, so they only appear under All time.
                </p>
              )}
            </section>

            {/* ── Calling. Absent rather than zeroed when the platform did not answer. */}
            {data.calls && (
              <section>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2.5 inline-flex items-center gap-1.5">
                  <Phone size={12} /> Calling
                </p>
                <div className="grid grid-cols-4 gap-2.5">
                  <Stat label="Calls" value={data.calls.total} />
                  <Stat label="Answered" value={data.calls.answered} tone="text-emerald-300" />
                  <Stat label="No answer" value={data.calls.unanswered} tone="text-white/70" />
                  <Stat label="Talk time" value={`${data.calls.minutes}m`} />
                </div>
              </section>
            )}

            {/* ── Which clients they actually work */}
            {(isPipeline ? data.logClients.length > 0 : data.byClient.length > 0) && (
              <section>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2.5 inline-flex items-center gap-1.5">
                  <Building2 size={12} /> Clients
                </p>
                <div className="rounded-xl ring-1 ring-white/[0.07] overflow-hidden divide-y divide-white/[0.05]">
                  {isPipeline
                    ? data.logClients.map((c) => (
                        <div key={c.client} className="flex items-center gap-3 px-3.5 py-2.5">
                          <span className="text-[12.5px] text-white/80 truncate flex-1">{c.client}</span>
                          <span className="text-[12px] font-semibold tabular-nums text-white/60">{c.n}</span>
                        </div>
                      ))
                    : data.byClient.map((c) => (
                        <div key={c.client} className="flex items-center gap-3 px-3.5 py-2.5">
                          <span className="text-[12.5px] text-white/80 truncate flex-1">{c.client}</span>
                          <span className="text-[11px] text-white/35 tabular-nums">{c.happened}/{c.assigned}</span>
                          <span className="w-14 h-1.5 rounded-full bg-white/10 overflow-hidden shrink-0">
                            <span className="block h-full rounded-full bg-[var(--primary)]"
                              style={{ width: `${c.assigned ? Math.round((c.happened / c.assigned) * 100) : 0}%` }} />
                          </span>
                        </div>
                      ))}
                </div>
              </section>
            )}

            {/* ── The meetings themselves, so a disputed number can be traced */}
            {data.meetings.length > 0 && (
              <section>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2.5 inline-flex items-center gap-1.5">
                  <CalendarCheck size={12} /> Recent meetings
                </p>
                <div className="rounded-xl ring-1 ring-white/[0.07] overflow-hidden divide-y divide-white/[0.05]">
                  {data.meetings.map((mt, i) => (
                    <div key={i} className="px-3.5 py-2.5">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold text-white/90 truncate">{mt.company || mt.contact || "—"}</p>
                          <p className="text-[10.5px] text-white/35 truncate">
                            {[mt.contact, mt.title].filter(Boolean).join(" · ")}
                            {mt.client ? ` — ${mt.client}` : ""}
                          </p>
                        </div>
                        <span className={`shrink-0 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ring-1 ${
                          STATUS_TONE[mt.status] || "bg-white/[0.06] text-white/50 ring-white/10"
                        }`}>{label(mt.status)}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10.5px] text-white/30">{mt.date || "no date"}{mt.time ? ` · ${mt.time}` : ""}</span>
                        {mt.outreach === "coldCall" && <span className="text-[9.5px] font-bold uppercase tracking-wider text-sky-300/70">cold call</span>}
                      </div>
                      {mt.followup && <p className="text-[11px] text-white/45 mt-1 line-clamp-2">{mt.followup}</p>}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ── What they logged */}
            {data.activity.length > 0 && (
              <section>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2.5 inline-flex items-center gap-1.5">
                  <Activity size={12} /> Recent work log
                </p>
                <div className="rounded-xl ring-1 ring-white/[0.07] overflow-hidden divide-y divide-white/[0.05]">
                  {data.activity.map((a, i) => (
                    <div key={i} className="px-3.5 py-2.5 flex items-start gap-3">
                      <span className="text-[12px] text-white/75 flex-1 leading-snug">{a.message}</span>
                      <span className="text-[10.5px] text-white/30 shrink-0 tabular-nums">{when(a.ts)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {data.meetings.length === 0 && data.activity.length === 0 && (
              <p className="text-[12.5px] text-white/35 py-6 text-center">Nothing recorded for this range.</p>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
