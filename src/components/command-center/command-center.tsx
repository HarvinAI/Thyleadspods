"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageLoader } from "@/components/page-loader";
import CommandCenterTopBar, { RangePicker } from "@/components/command-center/command-center-topbar";
import {
  AttentionPanel,
  KpiRow,
  SchedulePanel,
  SignalsPanel,
  TeamFunnel,
} from "@/components/command-center/command-center-panels";
import { useAuth } from "@/lib/auth-context";
import {
  DEFAULT_PRESET,
  greetingFor,
  quoteForDay,
  resolveRange,
  type CommandCenterPayload,
  type DateRange,
  type RangePreset,
} from "@/lib/command-center";

/**
 * The head of sales' home screen.
 *
 * What they had before was the same table their SDRs see, with four totals on top of it —
 * a list of rows to read down rather than a read on the team. This answers the three
 * questions the job actually starts with: what needs me today, where is the funnel losing
 * people, and what is on my calendar — then, beneath, which campaign is failing and what
 * the AEs sent back. The roster table is deliberately NOT here: it is the SDR's own view
 * of their book and it lives one click away under Team.
 *
 * Every number comes from /api/command-center in one pass, so the cards, the funnel and
 * the alerts cannot contradict each other — and the range picker in the header is the one
 * control that moves all of them.
 */

export default function CommandCenter() {
  const { user } = useAuth();
  const router = useRouter();
  const [preset, setPreset] = useState<RangePreset>(DEFAULT_PRESET);
  const [range, setRange] = useState<DateRange>(() => resolveRange(DEFAULT_PRESET));
  const [data, setData] = useState<CommandCenterPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.email) return;
    setBusy(true);
    try {
      const qs = new URLSearchParams({ actor: user.email });
      if (preset === "custom") { qs.set("from", range.from); qs.set("to", range.to); }
      else qs.set("preset", preset);
      const res = await fetch(`/api/command-center?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load the command center");
      setData(json as CommandCenterPayload);
      // The server is allowed to correct the range — a hand-typed custom span longer than
      // a year is clamped there. Only adopt it when it actually differs, or the state
      // write feeds straight back into the fetch that produced it.
      if (json.range.from !== range.from || json.range.to !== range.to) {
        setRange({ from: json.range.from, to: json.range.to });
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the command center");
    } finally {
      setBusy(false);
    }
  }, [user?.email, preset, range.from, range.to]);

  // `load` changes identity only when the signed-in user or the range does, so this is
  // "fetch whenever the question changes" and nothing more — a custom range re-runs it
  // once, when it is applied, not on every keystroke in the two date inputs.
  useEffect(() => { void load(); }, [load]);

  // Meetings get booked and statuses change while this screen sits open on a wall.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void load(); }, 180_000);
    return () => clearInterval(t);
  }, [load]);

  const onAction = useCallback((href: string) => router.push(href), [router]);

  const greeting = greetingFor();
  const quote = quoteForDay();
  const firstName = data?.person.firstName || (user?.name || "").split(/\s+/)[0] || "there";

  function changeRange(next: { preset: RangePreset; range?: DateRange }) {
    setPreset(next.preset);
    setRange(next.range ?? resolveRange(next.preset === "custom" ? DEFAULT_PRESET : next.preset));
  }

  return (
    <div className="min-h-full">
      <CommandCenterTopBar
        preset={preset}
        range={range}
        onRangeChange={changeRange}
        onRefresh={() => void load()}
        refreshing={busy}
      />

      <div className="px-8 pt-7 pb-10 space-y-5">
        <div className="flex items-start justify-between gap-8 flex-wrap">
          <div>
            {data?.company && (
              <p className="text-[11px] font-semibold text-[#C94C1E] tracking-[0.12em] uppercase mb-1.5">
                {data.company}
              </p>
            )}
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">
              {greeting}, {firstName}! <span aria-hidden>👋</span>
            </h1>
            <p className="text-sm text-slate-500 mt-1.5">
              Here&apos;s what&apos;s happening with your SDR team{" "}
              {preset === "this-week" ? "this week" : `from ${data?.range.label || ""}`}.
            </p>
          </div>
          <p className="max-w-sm text-right text-sm italic text-slate-400 leading-relaxed pt-1">“{quote}”</p>
        </div>

        {error && (
          <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-rose-50 border border-rose-100">
            <p className="text-sm text-rose-700">{error}</p>
            <button
              onClick={() => void load()}
              className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50"
            >
              Try again
            </button>
          </div>
        )}

        {!data && !error && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-[104px] rounded-xl border border-slate-200/80 bg-white p-4">
                  <div className="skln w-10 h-10 rounded-xl" />
                  <div className="skln h-3 w-2/3 rounded mt-3" />
                </div>
              ))}
            </div>
            <PageLoader label="Building your command center" size="sm" />
          </div>
        )}

        {data && (
          <>
            <KpiRow kpis={data.kpis} comparison={data.range.comparison} />

            {/* Four panels, laid out as a working column and a rail rather than three
                equal thirds: what needs deciding and where the funnel leaks are the
                work, and they need the width. Today and the signals are reference —
                they read fine in a narrower column beside it. */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-8 space-y-5">
                <AttentionPanel items={data.attention} onAction={onAction} />
                <TeamFunnel
                  stages={data.funnel}
                  comparison={data.range.comparison}
                  insight={data.insight}
                  control={<RangePicker preset={preset} range={range} onChange={changeRange} compact />}
                />
              </div>
              {/* The rail sticks: today's calls and the buying signals are what you keep
                  glancing at while you work down the alerts and the funnel, and they are
                  shorter than the column beside them — so they follow rather than scroll
                  away and leave the page lopsided. */}
              <div className="xl:col-span-4 space-y-5 xl:sticky xl:top-[76px]">
                <SchedulePanel items={data.schedule} note={data.scheduleNote} />
                <SignalsPanel highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} />
              </div>
            </div>
          </>
        )}


      </div>
    </div>
  );
}
