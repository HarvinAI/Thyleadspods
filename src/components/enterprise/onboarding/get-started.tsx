"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Building2, Check, FileUp, ListPlus, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import type { Run } from "@/components/enterprise/data-building/build-view";

export type GetStartedStep = { key: string; icon: LucideIcon; title: string; body: string; time: string; action: string; done: boolean; run: () => void };

const hiddenKey = (email: string) => `harvin_get_started_hidden:${email.toLowerCase()}`;
const welcomeKey = (email: string) => `harvin_welcome_seen:${email.toLowerCase()}`;

const read = (k: string) => { try { return !!localStorage.getItem(k); } catch { return false; } };
const write = (k: string, on: boolean) => { try { if (on) localStorage.setItem(k, new Date().toISOString()); else localStorage.removeItem(k); } catch {} };

export const welcomeSeen = (email: string) => read(welcomeKey(email));
export const markWelcomeSeen = (email: string) => write(welcomeKey(email), true);

const peopleIn = (r: Run) => Math.max(r.counts?.resultLeads || 0, r.counts?.leadsFound || 0);

export function getStartedSteps({ head, filled, runs, go }: { head: boolean; filled: boolean; runs: Run[]; go: { profile: () => void; create: () => void; lists: () => void; enrich: () => void } }): GetStartedStep[] {
  const built = runs.some((r) => r.journey === "generate" && r.status === "done");
  const people = runs.some((r) => peopleIn(r) > 0);
  const enriched = runs.some((r) => r.journey === "enrich");
  const steps: GetStartedStep[] = [
    {
      key: "profile", icon: Building2, title: "Tell Harvin about your company", time: "2 min",
      body: "Add your website and Harvin fills in what you sell, your business model and who you sell to. Every list you build is then matched to companies that fit you.",
      action: filled ? "Review profile" : "Set up profile", done: filled, run: go.profile,
    },
    {
      key: "build", icon: ListPlus, title: "Build your first list", time: "3 min",
      body: "Pick an industry and location, or a company you'd like more of. Harvin finds the companies that match, and you name the list to save it.",
      action: "Create a list", done: built, run: go.create,
    },
    {
      key: "people", icon: Users, title: "Find the right people", time: "1 min",
      body: "Open a saved list, select the companies you want and choose Find people. Harvin finds the decision makers at each one, with emails and phone numbers you can reveal.",
      action: "Open your lists", done: people, run: go.lists,
    },
    {
      key: "enrich", icon: FileUp, title: "Enrich a list you already have", time: "2 min",
      body: "Upload a sheet of companies or contacts. Harvin fills in the missing details and finds the people you're missing.",
      action: "Upload a file", done: enriched, run: go.enrich,
    },
  ];
  return head ? steps : steps.filter((s) => s.key !== "profile");
}

export default function GetStarted({ email, steps, ready }: { email: string; steps: GetStartedStep[]; ready: boolean }) {
  const [, setTick] = useState(0);
  const reopen = useSearchParams().get("getstarted") === "1";
  const firstOpen = useMemo(() => steps.find((s) => !s.done)?.key || steps[steps.length - 1]?.key || "", [steps]);
  const [picked, setPicked] = useState("");
  const [shownAll, setShownAll] = useState(false);
  if (reopen && !shownAll) setShownAll(true);

  useEffect(() => {
    if (!email || !reopen) return;
    write(hiddenKey(email), false);
    const u = new URL(window.location.href);
    u.searchParams.delete("getstarted");
    window.history.replaceState(null, "", u);
  }, [email, reopen]);

  const hidden = !reopen && !!email && read(hiddenKey(email));
  const done = steps.filter((s) => s.done).length;
  const all = done === steps.length;
  if (!ready || hidden || !steps.length || (all && !reopen && !shownAll)) return null;
  const current = steps.find((s) => s.key === (picked || firstOpen)) || steps[0];
  const hide = () => { write(hiddenKey(email), true); setTick((t) => t + 1); };

  return (
    <section aria-label="Get started with Harvin" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-slate-900">{all ? "You're all set up" : "Get started with Harvin"}</h2>
          <p className="mt-0.5 text-[13px] text-slate-500">{all ? "You've tried everything Harvin does. You can reopen this guide from your profile menu." : "A few steps to your first list of companies and the people to contact."}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[13px] text-slate-600 tabular-nums">{done} of {steps.length} done</span>
          <button type="button" onClick={hide} aria-label="Hide the getting started guide" title="Hide. Reopen it from your profile menu." className="grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"><X size={16} /></button>
        </div>
      </div>
      <div className="px-6 pt-4">
        <div className="flex gap-1.5" aria-hidden="true">
          {steps.map((s) => <span key={s.key} className={cx("h-1.5 flex-1 rounded-full", s.done ? "bg-[#8B2E3A]" : "bg-slate-200")} />)}
        </div>
      </div>
      <div className="grid grid-cols-1 @min-[900px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)] gap-4 p-4 pt-4">
        <ol className="space-y-1">
          {steps.map((s, i) => {
            const on = s.key === current.key;
            return (
              <li key={s.key}>
                <button type="button" onClick={() => setPicked(s.key)} aria-current={on ? "step" : undefined}
                  className={cx("w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors", on ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")}>
                  <span className={cx("grid place-items-center w-6 h-6 rounded-full shrink-0 text-[12px] font-semibold tabular-nums", s.done ? "bg-[#8B2E3A] text-white" : on ? "border-2 border-[var(--select-border)] text-slate-900" : "border border-slate-300 text-slate-500")}>
                    {s.done ? <Check size={13} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cx("flex-1 min-w-0 truncate text-[13.5px]", s.done ? "text-slate-500 line-through decoration-slate-300" : "text-slate-900")}>{s.title}</span>
                  <span className="text-[12px] text-slate-400 shrink-0">{s.time}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="rounded-lg border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 shrink-0"><current.icon size={19} /></span>
            <div className="min-w-0">
              <p className="text-[12px] text-slate-500">Step {steps.indexOf(current) + 1} of {steps.length}{current.done ? " · Done" : ` · About ${current.time}`}</p>
              <h3 className="text-[15px] font-semibold text-slate-900 truncate">{current.title}</h3>
            </div>
          </div>
          <p className="mt-3 text-[13.5px] leading-relaxed text-slate-600 max-w-[640px]">{current.body}</p>
          <div className="mt-auto pt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={current.run} className={cx("inline-flex items-center gap-2 h-9 px-4 rounded-lg text-[13px] font-semibold", current.done ? "border border-slate-200 text-slate-700 hover:bg-slate-50" : "bg-[#8B2E3A] text-white hover:bg-[#7A2833]")}>
              {current.action}<ArrowRight size={14} />
            </button>
            {current.key === "profile" && !current.done && <span className="text-[12.5px] text-slate-500">Just trying Harvin out? You can build a list without it.</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
