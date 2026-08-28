"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Trophy, RefreshCw, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";

/**
 * The leaderboard.
 *
 * Two squads with different jobs, so two boards rather than one ranking that would have to
 * pretend a data updater and a closer are doing the same work. Each is counted from records
 * people leave behind doing the job — a meeting marked done, an edit written to the work
 * log — never from a field filled in to be scored.
 *
 * The podium is deliberately the loudest thing on the page and the table underneath is
 * deliberately plain: the first is for the person who won this month, the second is for
 * everyone working out what to do about it.
 */

type Row = {
  email: string; name: string; rank: number; score: number;
  stats: Record<string, number>; clients: number;
};
type Board = { key: string; label: string; blurb: string; metric: string; metricLabel: string; rows: Row[] };

/** Columns each board shows after the headline number, in order. */
const COLUMNS: Record<string, Array<{ key: string; label: string; hint?: string }>> = {
  meetings: [
    { key: "assigned", label: "Handed over", hint: "Positive replies passed to them" },
    { key: "happened", label: "Happened", hint: "Meetings that actually took place" },
    { key: "cold", label: "From cold calls", hint: "Of those, sourced by phone" },
    { key: "noShow", label: "No-show" },
    { key: "lost", label: "Lost" },
    { key: "open", label: "Still open" },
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

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

/** A settled colour per person, so the same face is the same colour every visit. */
const AVATAR_TONES = [
  "from-violet-500 to-indigo-500", "from-amber-500 to-orange-500", "from-emerald-500 to-teal-500",
  "from-rose-500 to-pink-500", "from-sky-500 to-blue-500", "from-fuchsia-500 to-purple-500",
];
function toneFor(email: string): string {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) % 997;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function Avatar({ name, email, size = 40 }: { name: string; email: string; size?: number }) {
  return (
    <span
      className={`inline-grid place-items-center rounded-full bg-gradient-to-br ${toneFor(email)} text-white font-bold shrink-0`}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
}

/** The wreath around a podium rank. Drawn rather than imported so it takes the medal's colour. */
function Laurel({ children, tone }: { children: React.ReactNode; tone: string }) {
  const leaves = [0, 1, 2, 3, 4];
  return (
    <span className="relative inline-grid place-items-center w-[86px] h-[52px]">
      {[-1, 1].map((side) => (
        <svg key={side} width="26" height="46" viewBox="0 0 26 46" aria-hidden
          className="absolute top-1/2 -translate-y-1/2" style={{ [side === -1 ? "left" : "right"]: 0, transform: `translateY(-50%) scaleX(${side})` } as React.CSSProperties}>
          <path d="M20 3 C8 12, 6 30, 17 43" fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" opacity="0.9" />
          {leaves.map((i) => (
            <ellipse key={i} cx={17 - i * 2.6} cy={9 + i * 7} rx="5.2" ry="2.9" fill={tone}
              opacity={0.85} transform={`rotate(${-34 + i * 5} ${17 - i * 2.6} ${9 + i * 7})`} />
          ))}
        </svg>
      ))}
      <span className="relative z-10">{children}</span>
    </span>
  );
}

const MEDALS = [
  { grad: "from-[#F5C24A] via-[#E8A93B] to-[#C98A22]", laurel: "#F7D67A", ring: "ring-amber-300/50", glow: "shadow-[0_0_60px_-12px_rgba(245,194,74,0.65)]", height: "h-[236px]" },
  { grad: "from-[#C9D2E3] via-[#A9B4C8] to-[#8894AC]", laurel: "#E4EAF4", ring: "ring-slate-300/40", glow: "shadow-[0_0_46px_-16px_rgba(200,210,227,0.5)]", height: "h-[200px]" },
  { grad: "from-[#B07CE8] via-[#9A5FD8] to-[#7A3FBE]", laurel: "#D9BAF7", ring: "ring-purple-300/40", glow: "shadow-[0_0_46px_-16px_rgba(154,95,216,0.55)]", height: "h-[188px]" },
];
const ORDINAL = ["st", "nd", "rd"];

function Podium({ row, place, metricLabel }: { row: Row; place: number; metricLabel: string }) {
  // The medal follows the rank, not the position on screen: two people on the same score
  // get the same medal and the same numeral, because they did the same work.
  const m = MEDALS[Math.min(row.rank, 3) - 1] || MEDALS[2];
  return (
    <div className={`relative flex flex-col items-center justify-end ${place === 1 ? "order-2" : place === 2 ? "order-1" : "order-3"}`}>
      <Laurel tone={m.laurel}>
        <span className="text-white font-black leading-none" style={{ fontSize: place === 1 ? 30 : 25 }}>
          {row.rank}<sup className="text-[0.5em] font-bold">{ORDINAL[Math.min(row.rank, 3) - 1]}</sup>
        </span>
      </Laurel>
      <div className={`mt-1 w-[132px] sm:w-[152px] ${m.height} rounded-2xl bg-gradient-to-b ${m.grad} ${m.glow} ring-1 ${m.ring} flex flex-col items-center justify-end px-3 pb-4 pt-5`}>
        <Avatar name={row.name} email={row.email} size={place === 1 ? 66 : 56} />
        <p className="mt-2.5 text-[13.5px] font-bold text-white/95 text-center leading-tight drop-shadow">{row.name}</p>
        <p className="mt-1.5 text-[26px] font-black text-white leading-none tabular-nums drop-shadow">{row.score.toLocaleString()}</p>
        <p className="text-[9.5px] font-bold uppercase tracking-wider text-white/70 text-center mt-1 leading-tight">{metricLabel}</p>
      </div>
    </div>
  );
}

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [boards, setBoards] = useState<Board[]>([]);
  const [active, setActive] = useState("meetings");
  const [range, setRange] = useState<string>("90");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true); setError("");
    const qs = new URLSearchParams({ actor: user.email });
    if (range !== "all") {
      const days = Number(range);
      qs.set("from", isoDay(new Date(Date.now() - days * 86_400_000)));
      qs.set("to", isoDay(new Date(Date.now() + 86_400_000)));
    }
    try {
      const r = await fetch(`/api/leaderboard?${qs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load the leaderboard"); setBoards([]); }
      else setBoards(j.boards || []);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [user?.email, range]);
  useEffect(() => { void load(); }, [load]);

  const board = useMemo(() => boards.find((b) => b.key === active) || boards[0], [boards, active]);
  const columns = board ? COLUMNS[board.key] || [] : [];
  // Only people who did something stand on a podium — an empty plinth is not an honour.
  const podium = useMemo(() => (board?.rows || []).filter((r) => r.score > 0).slice(0, 3), [board]);
  const undated = useMemo(() => (board?.rows || []).reduce((n, r) => n + (r.stats.undated || 0), 0), [board]);

  if (loading && !boards.length) return <PageLoader />;

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="w-9 h-9 rounded-xl grid place-items-center bg-[var(--primary)]/10 text-[var(--primary)]">
          <Trophy size={17} />
        </span>
        <div>
          <h1 className="text-[22px] font-bold text-slate-900 leading-tight">Leaderboard</h1>
          <p className="text-[12.5px] text-slate-500">{board?.blurb || "Where everyone stands."}</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {RANGES.map((r) => (
            <button key={r.key} onClick={() => setRange(r.key)}
              className={`px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${
                range === r.key
                  ? "text-[var(--primary)] border-[var(--primary)]/40 bg-[var(--primary)]/10"
                  : "text-slate-600 border-slate-200 bg-white hover:bg-slate-50"
              }`}>{r.label}</button>
          ))}
          <button onClick={() => void load()} title="Refresh"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Squad switcher. Two jobs, two boards — never one ranking across both. */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {boards.map((b) => (
          <button key={b.key} onClick={() => setActive(b.key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold rounded-lg border transition-colors ${
              board?.key === b.key
                ? "text-white bg-[var(--primary)] border-[var(--primary)]"
                : "text-slate-600 border-slate-200 bg-white hover:bg-slate-50"
            }`}>
            <Users size={12} /> {b.label}
            <span className={`text-[10.5px] font-bold ${board?.key === b.key ? "text-white/70" : "text-slate-400"}`}>{b.rows.length}</span>
          </button>
        ))}
      </div>

      {error && <p className="text-[12.5px] text-rose-600">{error}</p>}

      {/* The podium. Dark on purpose — it is the one part of the product meant to be looked
          at rather than read, and it has to survive being screenshotted into a group chat. */}
      <div className="relative overflow-hidden rounded-3xl bg-[#0E0B1A] ring-1 ring-white/10 px-6 py-8">
        <div aria-hidden className="absolute inset-0 opacity-70"
          style={{ background: "radial-gradient(120% 80% at 50% 120%, rgba(124,58,237,0.35) 0%, rgba(14,11,26,0) 60%), radial-gradient(60% 50% at 80% 0%, rgba(56,189,248,0.10) 0%, rgba(14,11,26,0) 70%)" }} />
        <div aria-hidden className="absolute inset-0">
          {[[12, 22], [28, 68], [46, 14], [72, 42], [88, 76], [61, 86], [37, 38], [93, 26]].map(([l, t], i) => (
            <span key={i} className="absolute rounded-full bg-white/50"
              style={{ left: `${l}%`, top: `${t}%`, width: i % 3 === 0 ? 2.5 : 1.5, height: i % 3 === 0 ? 2.5 : 1.5 }} />
          ))}
        </div>
        <div className="relative flex items-end justify-center gap-3 sm:gap-6 min-h-[268px]">
          {podium.length === 0
            ? <p className="text-[13px] text-white/50 self-center">Nothing counted in this range yet.</p>
            : podium.map((r, i) => <Podium key={r.email} row={r} place={i + 1} metricLabel={board?.metricLabel || ""} />)}
        </div>
      </div>

      {/* Everyone, with the numbers the podium is standing on. */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg grid place-items-center bg-[var(--primary)]/10 text-[var(--primary)]"><Trophy size={13} /></span>
          <p className="text-[13.5px] font-bold text-slate-900">{board?.label}</p>
          <p className="text-[11.5px] text-slate-400">· ranked by {board?.metricLabel.toLowerCase()}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-[10.5px] font-bold uppercase tracking-wider">
                <th className="text-left px-5 py-2.5 w-20">Rank</th>
                <th className="text-left px-3 py-2.5">Member</th>
                {columns.map((c) => (
                  <th key={c.key} className="text-right px-3 py-2.5 whitespace-nowrap" title={c.hint}>{c.label}</th>
                ))}
                <th className="text-right px-3 py-2.5">Clients</th>
                {board?.key === "meetings" && <th className="text-right px-5 py-2.5">Conversion</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(board?.rows || []).map((r) => {
                const assigned = r.stats.assigned || 0;
                const pct = assigned ? Math.round(((r.stats.happened || 0) / assigned) * 100) : null;
                return (
                  <tr key={r.email} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3">
                      <span className={`inline-grid place-items-center w-7 h-7 rounded-lg text-[11.5px] font-black tabular-nums ${
                        r.score === 0 ? "bg-slate-100 text-slate-400"
                          : r.rank === 1 ? "bg-amber-100 text-amber-700"
                          : r.rank === 2 ? "bg-slate-200 text-slate-600"
                          : r.rank === 3 ? "bg-purple-100 text-purple-700"
                          : "bg-slate-100 text-slate-500"
                      }`}>{String(r.rank).padStart(2, "0")}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Avatar name={r.name} email={r.email} size={30} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-800 truncate">{r.name}</span>
                          <span className="block text-[10.5px] text-slate-400 truncate">{r.email}</span>
                        </span>
                      </span>
                    </td>
                    {columns.map((c) => (
                      <td key={c.key} className={`px-3 py-3 text-right tabular-nums ${
                        c.key === board?.metric ? "font-bold text-slate-900" : "text-slate-600"
                      }`}>
                        {(r.stats[c.key] || 0).toLocaleString()}
                      </td>
                    ))}
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{r.clients}</td>
                    {board?.key === "meetings" && (
                      <td className="px-5 py-3 text-right">
                        {pct === null ? <span className="text-slate-300">—</span> : (
                          <span className="inline-flex items-center gap-2 justify-end">
                            <span className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <span className="block h-full rounded-full bg-[var(--primary)]" style={{ width: `${pct}%` }} />
                            </span>
                            <span className="font-semibold text-slate-700 tabular-nums w-9 text-right">{pct}%</span>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {board?.key === "meetings" && (
          <p className="px-5 py-3 text-[11px] text-slate-400 border-t border-slate-100">
            Counted from meeting records: everything handed over, and what became a meeting that took place.
            Cold-call meetings are shown for the whole squad rather than for one person, so the column keeps
            working when somebody else picks up the phone.
            {undated > 0 && range !== "all" && (
              <> <span className="font-semibold text-slate-500">{undated.toLocaleString()} meetings carry no date</span>, so
              they count only under All time.</>
            )}
          </p>
        )}
        {board?.key === "pipeline" && (
          <p className="px-5 py-3 text-[11px] text-slate-400 border-t border-slate-100">
            Counted from the work log — one entry per record added or edited against a client, written as the
            work happens rather than claimed afterwards.
          </p>
        )}
      </div>
    </div>
  );
}
