"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useData } from "@/lib/data-context";
import { type ClientDetail } from "@/lib/client-data";
import { Users, Target, TrendingUp, Inbox, ArrowRight } from "lucide-react";

/**
 * What an SDR opens the product to see.
 *
 * The dashboard handed everyone the same Team Overview — a roster of SDRs — which for the
 * head of sales is exactly right and for an SDR is a table containing one row: themselves.
 * An SDR does not manage SDRs. They book meetings and hand them to the account executives
 * who close them, so the question their dashboard has to answer is how those AEs are doing
 * with what they were given.
 *
 * Everything here is derived from the meetings already loaded for the workspace, so the
 * numbers cannot disagree with Meeting Details — there is no second source to drift from.
 */

/** A meeting that got as far as actually happening, whatever it turned into afterwards. */
const HAPPENED = new Set([
  "done", "postMeetingFollowups", "opportunity", "meetingNurture", "interested",
  "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone",
  "contractSent", "dealWon",
]);
/** Still ahead of the AE. */
const UPCOMING = new Set(["scheduled", "pipeline"]);
/** Went nowhere — tracked separately so a low completion rate can be explained. */
const DROPPED = new Set(["noShow", "notInterested", "dealLost"]);

type Ae = { email: string; name: string; region: string };

type Row = Ae & {
  assigned: number;
  upcoming: number;
  happened: number;
  won: number;
  dropped: number;
  completion: number;
  lastMeeting: string;
};

export default function EnterpriseAeOverview({
  selectedMonths,
  selectedYear,
}: {
  selectedMonths: string[];
  selectedYear: number;
}) {
  const { user } = useAuth();
  const { details, projects } = useData();
  const router = useRouter();
  const [aes, setAes] = useState<Ae[]>([]);
  const [loaded, setLoaded] = useState(false);

  // An AE looking at this sees only themselves — the same page answering "how am I doing"
  // rather than "how is my team doing".
  const isAe = user?.entRole === "ae";

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/enterprise/aes?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && Array.isArray(json.aes)) setAes(json.aes);
      } catch { /* an empty roster is a legitimate state, not an error to shout about */ }
      finally { if (!cancelled) setLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [user?.email]);

  // The SDR's own workspace — the page with the meeting table, the add form and the AE
  // picker on each row. It used to be reachable by clicking their row in Team Projects,
  // and that table is no longer what an SDR is shown, so the way in comes with them.
  const myProjectId = useMemo(() => {
    if (isAe || !user?.email) return "";
    const local = user.email.split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const deterministic = `${user.companyId || ""}__${local}`;
    if (projects.some((p) => p.id === deterministic)) return deterministic;
    const byName = projects.find((p) => (p.clientName || "").toLowerCase() === (user.name || "").toLowerCase());
    return byName?.id || "";
  }, [projects, user?.email, user?.companyId, user?.name, isAe]);

  const months = useMemo(() => new Set(selectedMonths.map((m) => m.toLowerCase().slice(0, 3))), [selectedMonths]);

  const meetings = useMemo(() => {
    const all: ClientDetail[] = [];
    for (const list of Object.values(details)) all.push(...list);
    return all.filter((d) => {
      if (Number(d.year) !== Number(selectedYear)) return false;
      return months.size === 0 || months.has(String(d.month || "").toLowerCase().slice(0, 3));
    });
  }, [details, months, selectedYear]);

  const rows: Row[] = useMemo(() => {
    const roster = isAe ? aes.filter((a) => a.email.toLowerCase() === (user?.email || "").toLowerCase()) : aes;
    return roster.map((ae) => {
      const mine = meetings.filter((m) => String((m as { assignedAe?: string }).assignedAe || "").toLowerCase() === ae.email.toLowerCase());
      const happened = mine.filter((m) => HAPPENED.has(String(m.meetingStatus))).length;
      const upcoming = mine.filter((m) => UPCOMING.has(String(m.meetingStatus))).length;
      const dropped = mine.filter((m) => DROPPED.has(String(m.meetingStatus))).length;
      const won = mine.filter((m) => String(m.meetingStatus) === "dealWon").length;
      const dates = mine.map((m) => String(m.meetingDate || "")).filter(Boolean).sort();
      return {
        ...ae,
        assigned: mine.length,
        upcoming,
        happened,
        won,
        dropped,
        completion: mine.length > 0 ? Math.round((happened / mine.length) * 100) : 0,
        lastMeeting: dates.length > 0 ? dates[dates.length - 1] : "",
      };
    }).sort((a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name));
  }, [aes, meetings, isAe, user?.email]);

  // Meetings nobody has been given yet. This is the number an SDR can actually act on, so
  // it earns a card of its own rather than being implied by the difference of two others.
  const unassigned = useMemo(
    () => (isAe ? 0 : meetings.filter((m) => !String((m as { assignedAe?: string }).assignedAe || "").trim()).length),
    [meetings, isAe],
  );

  const totalAssigned = rows.reduce((s, r) => s + r.assigned, 0);
  const totalHappened = rows.reduce((s, r) => s + r.happened, 0);
  const avgCompletion = totalAssigned > 0 ? Math.round((totalHappened / totalAssigned) * 100) : 0;

  const cards = [
    {
      label: isAe ? "My Meetings" : "Account Executives",
      value: isAe ? totalAssigned : rows.length,
      sub: isAe ? `${totalHappened} completed` : `${totalAssigned} meetings assigned`,
      icon: Users, accent: "text-[#C94C1E]", bg: "bg-[#FEF3EE]", border: "border-[#FDDECB]",
    },
    {
      label: "Completed", value: totalHappened,
      sub: `of ${totalAssigned} assigned`,
      icon: Target, accent: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-100",
    },
    {
      label: "Completion Rate", value: `${avgCompletion}%`,
      sub: isAe ? "of what you were given" : "across the AE team",
      icon: TrendingUp, accent: "text-sky-600", bg: "bg-sky-50", border: "border-sky-100",
    },
    {
      label: isAe ? "Upcoming" : "Unassigned",
      value: isAe ? rows.reduce((s, r) => s + r.upcoming, 0) : unassigned,
      sub: isAe ? "still ahead of you" : "waiting to be handed out",
      icon: Inbox, accent: "text-amber-600", bg: "bg-amber-50", border: "border-amber-100",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{card.label}</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums tracking-tight">{card.value}</p>
                  <p className="text-xs text-slate-400 mt-1">{card.sub}</p>
                </div>
                <div className={`p-2.5 rounded-xl ${card.bg} border ${card.border}`}>
                  <Icon size={18} className={card.accent} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">{isAe ? "My Performance" : "Account Executives"}</h2>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              {isAe
                ? "The meetings handed to you, and what became of them."
                : `${rows.length} AE${rows.length === 1 ? "" : "s"} · progress on the meetings you assigned them`}
            </p>
          </div>
          {!isAe && (
            <div className="flex items-center gap-2">
              {myProjectId && (
                <button
                  type="button"
                  onClick={() => router.push(`/client/${myProjectId}?tab=meetings`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors"
                >
                  My Meetings <ArrowRight size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={() => router.push("/members")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Manage AEs <ArrowRight size={12} />
              </button>
            </div>
          )}
        </div>

        {!loaded ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-slate-700">No account executives yet</p>
            <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm mx-auto">
              Add an AE from the Team page, then hand them a meeting from Meeting Details — their progress shows up here.
            </p>
            <button
              type="button"
              onClick={() => router.push("/members")}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors"
            >
              Add an AE <ArrowRight size={12} />
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200">
                  {["AE Name", "Region", "Assigned", "Upcoming", "Completed", "Dropped", "Won", "Completion %"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.email} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-[#FEF3EE] border border-[#FDDECB] text-[#C94C1E] text-[11px] font-bold flex items-center justify-center shrink-0">
                          {r.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{r.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">{r.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{r.region || <span className="text-slate-300">—</span>}</td>
                    <td className="px-4 py-3 tabular-nums font-semibold text-slate-800">{r.assigned}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{r.upcoming}</td>
                    <td className="px-4 py-3 tabular-nums text-emerald-700 font-semibold">{r.happened}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-500">{r.dropped}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-800 font-semibold">{r.won}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 min-w-[120px]">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${r.completion >= 60 ? "bg-emerald-500" : r.completion >= 30 ? "bg-amber-500" : "bg-slate-300"}`}
                            style={{ width: `${Math.min(100, r.completion)}%` }}
                          />
                        </div>
                        <span className="text-[12px] font-semibold tabular-nums text-slate-700 w-9 text-right">{r.completion}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!isAe && unassigned > 0 && (
        <div className="flex items-center justify-between gap-4 flex-wrap px-4 py-3 rounded-xl bg-amber-50/70 border border-amber-100">
          <p className="text-[12.5px] text-amber-900">
            <span className="font-semibold">{unassigned}</span> meeting{unassigned === 1 ? " has" : "s have"} no AE yet — assign them from the Meeting Details table.
          </p>
          <button
            type="button"
            onClick={() => router.push("/master-meetings")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors"
          >
            Open Meeting Details <ArrowRight size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
