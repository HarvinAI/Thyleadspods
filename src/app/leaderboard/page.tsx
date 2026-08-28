"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Trophy, RefreshCw, Search, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { UserAvatar } from "@/components/user-avatar";
import { MemberProfile } from "@/components/leaderboard/member-profile";

/**
 * The leaderboard.
 *
 * Two squads with different jobs, so two boards rather than one ranking that would have to
 * pretend a data updater and a closer are doing the same work. Each is counted from records
 * people leave behind doing the job — a meeting marked done, an edit written to the work
 * log — never from a field filled in to be scored.
 *
 * The only dark page in the product, and deliberately so. Everything else here is a tool
 * you work in; this is the one screen meant to be looked at, sent to somebody and enjoyed
 * for a second. The podium carries that and the table underneath stays plain, because the
 * first is for whoever won and the second is for everyone working out what to do about it.
 */

type Row = {
  email: string; name: string; avatarUrl?: string; rank: number; score: number;
  stats: Record<string, number>; clients: number;
};
type Board = { key: string; label: string; blurb: string; metric: string; metricLabel: string; rows: Row[] };

/** Columns each board shows, in order. `undated` is a caveat, not an achievement — see the footnote. */
const COLUMNS: Record<string, Array<{ key: string; label: string; hint?: string }>> = {
  meetings: [
    { key: "assigned", label: "Handed over", hint: "Positive replies passed to them" },
    { key: "happened", label: "Happened", hint: "Meetings that actually took place" },
    { key: "cold", label: "Cold calls", hint: "Of those, sourced by phone" },
    { key: "noShow", label: "No-show" },
    { key: "lost", label: "Lost" },
    { key: "open", label: "Open" },
  ],
  pipeline: [
    { key: "changes", label: "Records touched", hint: "Everything logged in the range" },
    { key: "updates", label: "Updated" },
    { key: "additions", label: "Added" },
    { key: "targets", label: "Targets set" },
    { key: "activeDays", label: "Active days" },
  ],
};

const RANGES = [
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
  { key: "365", label: "This year" },
  { key: "all", label: "All time" },
] as const;

function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }

/**
 * The wreath around a podium rank. Drawn rather than imported so it takes the medal's colour.
 *
 * Laid out as a row — arm, numeral, arm — rather than absolutely positioned around a centre.
 * Positioned absolutely, the leaves reached inward over the digits at every size I tried;
 * as a row the number simply has its own space and nothing can grow into it.
 */
/** One arm of the wreath. Hoisted out of Laurel so it is not redefined — and so every
 *  card is not remounted — on each render. */
function LaurelArm({ tone, scale, flip }: { tone: string; scale: number; flip?: boolean }) {
  const leaves = [0, 1, 2, 3, 4, 5];
  return (
    <svg width={26 * scale} height={52 * scale} viewBox="0 0 30 52" aria-hidden
      style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M23 4 C10 14, 7 34, 19 49" fill="none" stroke={tone} strokeWidth="2.1" strokeLinecap="round" opacity="0.95" />
      {leaves.map((i) => (
        <ellipse key={i} cx={20 - i * 2.5} cy={8 + i * 7} rx="5.6" ry="3" fill={tone}
          opacity={0.92} transform={`rotate(${-36 + i * 5} ${20 - i * 2.5} ${8 + i * 7})`} />
      ))}
    </svg>
  );
}

/**
 * The wreath around a podium rank. Drawn rather than imported so it takes the medal's colour.
 *
 * Laid out as a row — arm, numeral, arm — rather than absolutely positioned around a centre.
 * Positioned absolutely, the leaves reached inward over the digits at every size I tried;
 * as a row the number simply has its own space and nothing can grow into it.
 */
function Laurel({ children, tone, scale = 1 }: { children: React.ReactNode; tone: string; scale?: number }) {
  return (
    <span className="inline-flex items-center justify-center" style={{ gap: 2 * scale }}>
      <LaurelArm tone={tone} scale={scale} />
      <span className="px-0.5">{children}</span>
      <LaurelArm tone={tone} scale={scale} flip />
    </span>
  );
}

const MEDALS = [
  { grad: "from-[#FFD976] via-[#EFB13C] to-[#C4841C]", laurel: "#FFE9A8", ring: "ring-amber-200/60",
    glow: "shadow-[0_-4px_90px_-8px_rgba(245,194,74,0.85)]", h: 300, w: 184 },
  { grad: "from-[#DCE3F0] via-[#B4BFD3] to-[#8894AC]", laurel: "#F1F5FC", ring: "ring-slate-200/50",
    glow: "shadow-[0_-6px_58px_-16px_rgba(210,220,238,0.6)]", h: 250, w: 166 },
  { grad: "from-[#C08CF2] via-[#9B5FE0] to-[#6F35B8]", laurel: "#E7CFFB", ring: "ring-purple-200/50",
    glow: "shadow-[0_-6px_58px_-16px_rgba(155,95,224,0.7)]", h: 236, w: 166 },
];
const ORDINAL = ["st", "nd", "rd"];

function Podium({ row, place, metricLabel, onOpen }: { row: Row; place: number; metricLabel: string; onOpen: () => void }) {
  // The medal follows the rank, not the position on screen: two people on the same score
  // get the same medal and the same numeral, because they did the same work.
  const m = MEDALS[Math.min(row.rank, 3) - 1] || MEDALS[2];
  const first = place === 1;
  return (
    <div className={`flex flex-col items-center ${first ? "order-2" : place === 2 ? "order-1" : "order-3"}`}>
      <button
        onClick={onOpen}
        title={`See everything for ${row.name}`}
        className={`relative rounded-t-[26px] rounded-b-[10px] bg-gradient-to-b ${m.grad} ${m.glow} ring-1 ${m.ring} flex flex-col items-center px-3 pt-4 pb-5 cursor-pointer hover:brightness-105 focus:outline-none focus:ring-2 focus:ring-white/60 transition`}
        style={{ height: m.h, width: m.w }}
      >
        {/* The rank sits inside the card, at the top, the way a medal sits on a ribbon. */}
        <Laurel tone={m.laurel} scale={first ? 1 : 0.86}>
          <span className="font-black leading-none text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]" style={{ fontSize: first ? 30 : 25 }}>
            {row.rank}<sup className="text-[0.5em] font-bold">{ORDINAL[Math.min(row.rank, 3) - 1]}</sup>
          </span>
        </Laurel>
        <div className="flex-1 grid place-items-center">
          <UserAvatar src={row.avatarUrl} name={row.name} email={row.email} size={first ? 78 : 64} ring />
        </div>
        <p className="text-[13px] font-bold text-white text-center leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.4)] line-clamp-2">{row.name}</p>
        <p className="mt-1 text-[27px] font-black text-white leading-none tabular-nums drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]">{row.score.toLocaleString()}</p>
        <p className="text-[8.5px] font-bold uppercase tracking-[0.14em] text-white/75 text-center mt-0.5 leading-tight">{metricLabel}</p>
      </button>
    </div>
  );
}

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [boards, setBoards] = useState<Board[]>([]);
  const [active, setActive] = useState("meetings");
  const [range, setRange] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [openMember, setOpenMember] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // The window the board is showing. Held so the profile drawer opens on exactly the
  // same range — a member whose panel disagreed with the row that opened it would be
  // worse than no panel.
  const window_ = useMemo(() => range === "all"
    ? { from: "", to: "" }
    : { from: isoDay(new Date(Date.now() - Number(range) * 86_400_000)), to: isoDay(new Date(Date.now() + 86_400_000)) },
  [range]);

  const load = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true); setError("");
    const qs = new URLSearchParams({ actor: user.email });
    if (window_.from) { qs.set("from", window_.from); qs.set("to", window_.to); }
    try {
      const r = await fetch(`/api/leaderboard?${qs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load the leaderboard"); setBoards([]); }
      else setBoards(j.boards || []);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [user?.email, window_]);
  useEffect(() => { void load(); }, [load]);

  const board = useMemo(() => boards.find((b) => b.key === active) || boards[0], [boards, active]);
  const columns = board ? COLUMNS[board.key] || [] : [];
  // Only people who did something stand on a podium — an empty plinth is not an honour.
  const podium = useMemo(() => (board?.rows || []).filter((r) => r.score > 0).slice(0, 3), [board]);
  const undated = useMemo(() => (board?.rows || []).reduce((n, r) => n + (r.stats.undated || 0), 0), [board]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return board?.rows || [];
    return (board?.rows || []).filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(q));
  }, [board, search]);

  if (loading && !boards.length) return <PageLoader />;

  return (
    <div className="min-h-full bg-[#0A0817] text-white">
      <div className="p-6 space-y-5">
        {/* ── Header */}
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[26px] font-bold tracking-tight">Leaderboard</h1>
          <div className="relative ml-auto">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="pl-9 pr-3 py-2 w-56 text-[12.5px] rounded-full bg-white/[0.04] border border-white/10 text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {RANGES.map((r) => (
              <button key={r.key} onClick={() => setRange(r.key)}
                className={`px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${
                  range === r.key
                    ? "text-white border-white/25 bg-white/[0.10]"
                    : "text-white/55 border-white/10 bg-white/[0.02] hover:bg-white/[0.06]"
                }`}>{r.label}</button>
            ))}
            <button onClick={() => void load()} title="Refresh"
              className="p-2 rounded-lg border border-white/10 bg-white/[0.02] text-white/55 hover:bg-white/[0.06]">
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* ── Squad switcher. Two jobs, two boards — never one ranking across both. */}
        <div className="flex items-center gap-2 flex-wrap">
          {boards.map((b) => (
            <button key={b.key} onClick={() => setActive(b.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-[12.5px] font-semibold rounded-xl border transition-colors ${
                board?.key === b.key
                  ? "text-white bg-[var(--primary)] border-[var(--primary)] shadow-[0_6px_24px_-8px_var(--primary)]"
                  : "text-white/60 border-white/10 bg-white/[0.03] hover:bg-white/[0.07]"
              }`}>
              <Users size={13} /> {b.label}
              <span className={`text-[10.5px] font-bold ${board?.key === b.key ? "text-white/70" : "text-white/35"}`}>{b.rows.length}</span>
            </button>
          ))}
          <p className="text-[12px] text-white/40 ml-1">{board?.blurb}</p>
        </div>

        {error && <p className="text-[12.5px] text-rose-400">{error}</p>}

        {/* ── The podium, standing on the horizon. */}
        <div className="relative overflow-hidden rounded-[28px] ring-1 ring-white/10 bg-gradient-to-b from-[#171033] via-[#100C24] to-[#0B0918] h-[412px]">
          {/* Stars, scattered but fixed — a re-render should not rearrange the sky. */}
          <div aria-hidden className="absolute inset-0">
            {[[6,18],[13,52],[21,28],[29,71],[37,12],[44,44],[52,22],[59,63],[67,16],[74,49],[81,30],[88,66],[94,20],[17,80],[35,86],[70,82],[91,86],[3,40],[47,8],[62,36]]
              .map(([l, t], i) => (
                <span key={i} className="absolute rounded-full bg-white"
                  style={{ left: `${l}%`, top: `${t}%`, width: i % 4 === 0 ? 2.5 : 1.5, height: i % 4 === 0 ? 2.5 : 1.5,
                    opacity: i % 3 === 0 ? 0.75 : 0.35 }} />
              ))}
          </div>
          {/* The planet the cards stand on: a huge circle mostly below the frame, lit along
              its rim so the podium reads as sitting on a horizon rather than floating. */}
          <div aria-hidden className="absolute left-1/2 -translate-x-1/2 w-[190%] aspect-square rounded-full border-t border-violet-200/40"
            style={{ top: "82%", background: "radial-gradient(circle at 50% 6%, rgba(124,58,237,0.40) 0%, rgba(49,26,110,0.30) 28%, rgba(11,9,24,0.9) 62%)", boxShadow: "0 -22px 90px -20px rgba(139,92,246,0.55)" }} />
          <div aria-hidden className="absolute left-1/2 -translate-x-1/2 w-[130%] h-[2px] blur-[2px] bg-gradient-to-r from-transparent via-violet-200/70 to-transparent" style={{ top: "82%" }} />

          <div className="relative h-full flex items-end justify-center gap-4 sm:gap-7 pb-[74px] px-4">
            {podium.length === 0
              ? <p className="text-[13px] text-white/40 mb-24">Nothing counted in this range yet.</p>
              : podium.map((r, i) => <Podium key={r.email} row={r} place={i + 1} metricLabel={board?.metricLabel || ""} onOpen={() => setOpenMember(r.email)} />)}
          </div>
        </div>

        {/* ── Everyone, with the numbers the podium is standing on. */}
        <div className="rounded-[24px] bg-[#0E0B1E] ring-1 ring-white/10 overflow-hidden">
          <div className="px-5 py-4 flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl grid place-items-center bg-[var(--primary)]/25 text-white ring-1 ring-white/10">
              <Trophy size={15} />
            </span>
            <p className="text-[15px] font-bold">{board?.label}</p>
            <p className="text-[11.5px] text-white/35">ranked by {board?.metricLabel.toLowerCase()}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-white/40 text-[10.5px] font-bold uppercase tracking-wider border-y border-white/[0.07]">
                  <th className="text-left px-5 py-3 w-24">Rank</th>
                  <th className="text-left px-3 py-3">Member</th>
                  {columns.map((c) => (
                    <th key={c.key} className="text-right px-3 py-3 whitespace-nowrap" title={c.hint}>{c.label}</th>
                  ))}
                  <th className="text-right px-3 py-3">Clients</th>
                  {board?.key === "meetings" && <th className="text-right px-5 py-3">Conversion</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((r) => {
                  const assigned = r.stats.assigned || 0;
                  const pct = assigned ? Math.round(((r.stats.happened || 0) / assigned) * 100) : null;
                  return (
                    <tr key={r.email} onClick={() => setOpenMember(r.email)} tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenMember(r.email); } }}
                      title={`See everything for ${r.name}`}
                      className="hover:bg-white/[0.05] focus:bg-white/[0.05] focus:outline-none cursor-pointer transition-colors">
                      <td className="px-5 py-3.5">
                        <span className={`inline-grid place-items-center w-[38px] h-7 rounded-lg text-[11.5px] font-black tabular-nums ${
                          r.score === 0 ? "bg-white/[0.05] text-white/30"
                            : r.rank === 1 ? "bg-amber-400/20 text-amber-300 ring-1 ring-amber-300/30"
                            : r.rank === 2 ? "bg-slate-300/15 text-slate-200 ring-1 ring-slate-200/25"
                            : r.rank === 3 ? "bg-purple-400/20 text-purple-200 ring-1 ring-purple-300/30"
                            : "bg-white/[0.05] text-white/50"
                        }`}>#{String(r.rank).padStart(2, "0")}</span>
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar src={r.avatarUrl} name={r.name} email={r.email} size={30} />
                          <span className="min-w-0">
                            <span className="block font-semibold text-white/90 truncate">{r.name}</span>
                            <span className="block text-[10.5px] text-white/35 truncate">{r.email}</span>
                          </span>
                        </span>
                      </td>
                      {columns.map((c) => (
                        <td key={c.key} className={`px-3 py-3.5 text-right tabular-nums ${
                          c.key === board?.metric ? "font-bold text-white" : "text-white/55"
                        }`}>
                          {(r.stats[c.key] || 0).toLocaleString()}
                        </td>
                      ))}
                      <td className="px-3 py-3.5 text-right tabular-nums text-white/55">{r.clients}</td>
                      {board?.key === "meetings" && (
                        <td className="px-5 py-3.5 text-right">
                          {pct === null ? <span className="text-white/20">—</span> : (
                            <span className="inline-flex items-center gap-2 justify-end">
                              <span className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <span className="block h-full rounded-full bg-[var(--primary)]" style={{ width: `${pct}%` }} />
                              </span>
                              <span className="font-semibold text-white/85 tabular-nums w-9 text-right">{pct}%</span>
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={columns.length + 4} className="px-5 py-10 text-center text-white/35 text-[12.5px]">Nobody here by that name.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3.5 text-[11px] text-white/30 border-t border-white/[0.06]">
            {board?.key === "pipeline"
              ? "Counted from the work log — one entry per record added or edited against a client, written as the work happens rather than claimed afterwards."
              : "Counted from meeting records: everything handed over, and what became a meeting that took place. Cold-call meetings are shown for the whole squad rather than for one person, so the column keeps working when somebody else picks up the phone."}
            {board?.key === "meetings" && undated > 0 && range !== "all" && (
              <> <span className="font-semibold text-white/50">{undated.toLocaleString()} meetings carry no date</span>, so they count only under All time.</>
            )}
          </p>
        </div>
      </div>

      {openMember && (
        <MemberProfile
          email={openMember}
          actor={user?.email || ""}
          from={window_.from}
          to={window_.to}
          onClose={() => setOpenMember("")}
        />
      )}
    </div>
  );
}
