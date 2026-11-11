"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Building2, Check, Compass, FileUp, LayoutDashboard, ListChecks, ListPlus, Radio, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { HARVIN_LOGO } from "@/lib/base-path";

export type TourRole = "admin" | "member";
type Side = "right" | "bottom";
type Step = { key: string; target?: string[]; side?: Side; icon: LucideIcon; title: string; body: string };
type Box = { top: number; left: number; width: number; height: number };
type Pos = { top: number; left: number; side: "left" | "right" | "top" | "bottom" | "center"; arrow: number };

const TOUR_EVENT = "harvin:start-tour";
const HOME = "/data-building";
const PAD = 6;
const GAP = 14;
const MARGIN = 16;
const DIM = "rgba(8, 10, 14, 0.58)";
const BRAND = "#C94C1E";

export function startTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

const PREVIEW: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: ListPlus, title: "Create a list", text: "Describe who you sell to and get matching companies" },
  { icon: FileUp, title: "Enrich my data", text: "Upload your own list and fill in what is missing" },
  { icon: Compass, title: "Discover", text: "Browse, filter and assign everything Harvin found" },
  { icon: Building2, title: "Company Profile", text: "Tell Harvin what you sell so scores fit your market" },
];

const doneKey = (email: string) => `harvin_tour_done:${email.toLowerCase()}`;

function readDone(email: string): boolean {
  try { return !!localStorage.getItem(doneKey(email)); } catch { return false; }
}

function writeDone(email: string) {
  try { localStorage.setItem(doneKey(email), new Date().toISOString()); } catch {}
}

export function tourSteps(role: TourRole): Step[] {
  const admin = role === "admin";
  return [
    {
      key: "welcome", icon: Compass, title: "Welcome to Harvin AI",
      body: "Harvin finds the companies that fit your business and the people to contact there. This short tour shows you where everything lives.",
    },
    {
      key: "overview", target: ["nav-db-overview"], side: "right", icon: LayoutDashboard, title: "Overview",
      body: "Your home base. See how many companies are in your database, how many are scored and a high fit, your recent lists and anything that needs your attention.",
    },
    {
      key: "create", target: ["tour-create-list"], side: "bottom", icon: ListPlus, title: "Create a list",
      body: "Describe the companies you want to reach. Harvin finds matching companies, you pick the accounts you like, and Harvin finds the people to contact at each one.",
    },
    {
      key: "enrich", target: ["tour-enrich"], side: "bottom", icon: FileUp, title: "Enrich my data",
      body: "Already have a company or people list? Upload it. Harvin fills in missing information, scores every company and finds the right people.",
    },
    {
      key: "discover", target: ["nav-db-candidates"], side: "right", icon: Compass, title: "Discover",
      body: "Browse every company and person Harvin has found for you. Filter them down to the ones that matter and assign them to the right person.",
    },
    {
      key: "lists", target: ["nav-db-builds"], side: "right", icon: ListChecks, title: "Lists",
      body: "Every list you have created or enriched lives here, with its progress while Harvin works and the results once it is ready.",
    },
    {
      key: "company", target: ["nav-db-company"], side: "right", icon: Building2, title: "Company Profile",
      body: admin
        ? "Tell Harvin about your company: what you sell and who you sell to. Harvin uses it to score companies and build lists that match your ideal customers, so set this up first."
        : "See what Harvin knows about your company: what you sell and who you sell to. It decides how companies are scored and which ones land in your lists. Your Admin keeps it up to date.",
    },
    {
      key: "accounts", target: ["nav-intelligence", "nav-watchlists"], side: "right", icon: Radio, title: "Account Intelligence and Watchlists",
      body: "Account Intelligence surfaces news and buying signals from the companies you care about. Watchlists keep groups of accounts in one place and show everyone who works there.",
    },
    {
      key: "done", icon: Check, title: "You're all set",
      body: admin
        ? "Start with your Company Profile, then create your first list. You can replay this tour any time from the menu under your profile picture."
        : "Create your first list or upload one you already have. You can replay this tour any time from the menu under your profile picture.",
    },
  ];
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

function visibleEl(id: string): HTMLElement | null {
  const els = document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`);
  for (const el of Array.from(els)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function measure(ids: string[]): Box | null {
  const rects = ids.map(visibleEl).filter((el): el is HTMLElement => !!el).map((el) => el.getBoundingClientRect());
  if (!rects.length) return null;
  const top = Math.min(...rects.map((r) => r.top));
  const left = Math.min(...rects.map((r) => r.left));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const right = Math.max(...rects.map((r) => r.right));
  if (bottom < 0 || right < 0 || top > window.innerHeight || left > window.innerWidth) return null;
  return { top: Math.round(top), left: Math.round(left), width: Math.round(right - left), height: Math.round(bottom - top) };
}

function reveal(ids: string[], smooth: boolean) {
  const el = ids.map(visibleEl).find(Boolean);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top >= MARGIN && r.bottom <= window.innerHeight - MARGIN) return;
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: smooth ? "smooth" : "auto" });
}

const sameBox = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

function place(box: Box | null, w: number, h: number, vw: number, vh: number, side: Side): Pos {
  if (!box) return { top: Math.max(MARGIN, (vh - h) / 2), left: Math.max(MARGIN, (vw - w) / 2), side: "center", arrow: 0 };
  const t = box.top - PAD;
  const l = box.left - PAD;
  const r = box.left + box.width + PAD;
  const b = box.top + box.height + PAD;
  const midY = (t + b) / 2;
  const midX = (l + r) / 2;
  const clampX = (x: number) => Math.min(Math.max(MARGIN, x), Math.max(MARGIN, vw - w - MARGIN));
  const clampY = (y: number) => Math.min(Math.max(MARGIN, y), Math.max(MARGIN, vh - h - MARGIN));
  const arrowOf = (center: number, start: number, size: number) => Math.min(Math.max(center - start, 20), size - 20);
  const tries: Array<() => Pos | null> = [
    () => (vw - r - GAP - MARGIN >= w ? (() => { const top = clampY(midY - h / 2); return { top, left: r + GAP, side: "right" as const, arrow: arrowOf(midY, top, h) }; })() : null),
    () => (vh - b - GAP - MARGIN >= h ? (() => { const left = clampX(midX - w / 2); return { top: b + GAP, left, side: "bottom" as const, arrow: arrowOf(midX, left, w) }; })() : null),
    () => (t - GAP - MARGIN >= h ? (() => { const left = clampX(midX - w / 2); return { top: t - GAP - h, left, side: "top" as const, arrow: arrowOf(midX, left, w) }; })() : null),
    () => (l - GAP - MARGIN >= w ? (() => { const top = clampY(midY - h / 2); return { top, left: l - GAP - w, side: "left" as const, arrow: arrowOf(midY, top, h) }; })() : null),
  ];
  const order = side === "bottom" ? [tries[1], tries[2], tries[0], tries[3]] : tries;
  for (const tryIt of order) {
    const p = tryIt();
    if (p) return p;
  }
  return { top: clampY(vh - h - MARGIN), left: clampX(midX - w / 2), side: "center", arrow: 0 };
}

const ARROW: Record<Pos["side"], string> = {
  right: "-left-[6.5px] -translate-y-1/2 border-l border-b",
  left: "-right-[6.5px] -translate-y-1/2 border-r border-t",
  bottom: "-top-[6.5px] -translate-x-1/2 border-l border-t",
  top: "-bottom-[6.5px] -translate-x-1/2 border-r border-b",
  center: "hidden",
};

export default function ProductTour({ role, auto }: { role: TourRole; auto: boolean }) {
  const { user, hydrated } = useAuth();
  const email = (user?.email || "").toLowerCase();
  const impersonating = !!user?.impersonating;
  const router = useRouter();
  const pathname = usePathname() || "/";
  const reduced = useReducedMotion();
  const steps = tourSteps(role);
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [ready, setReady] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const asked = useRef("");
  const titleId = useId();
  const bodyId = useId();
  const step = steps[Math.min(i, steps.length - 1)];
  const last = i === steps.length - 1;
  const targetKey = (step.target || []).join("|");

  const begin = () => {
    if (pathname !== HOME || window.location.search) router.push(HOME);
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setI(0);
    setBox(null);
    setPos(null);
    setReady(false);
    setOpen(true);
  };

  const finish = () => {
    setOpen(false);
    if (!email) return;
    writeDone(email);
    if (impersonating) return;
    fetch("/api/enterprise/tour", {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ actor: email }),
    }).catch(() => undefined);
  };

  const goTo = (n: number) => {
    const to = Math.min(Math.max(0, n), steps.length - 1);
    if (to === i) return;
    setReady(false);
    setI(to);
  };
  const next = () => { if (last) finish(); else goTo(i + 1); };
  const back = () => goTo(i - 1);

  const act = useRef({ begin, finish, next, back, open });
  useEffect(() => { act.current = { begin, finish, next, back, open }; });

  useEffect(() => {
    const on = () => act.current.begin();
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);

  useEffect(() => {
    if (!auto || !hydrated || !email || impersonating || asked.current === email) return;
    asked.current = email;
    if (readDone(email)) return;
    let off = false;
    let timer = 0;
    fetch(`/api/enterprise/tour?actor=${encodeURIComponent(email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { done?: boolean } | null) => {
        if (off || !j) return;
        if (j.done) { writeDone(email); return; }
        timer = window.setTimeout(() => { if (!off && !act.current.open) act.current.begin(); }, 700);
      })
      .catch(() => undefined);
    return () => { off = true; window.clearTimeout(timer); if (asked.current === email) asked.current = ""; };
  }, [auto, hydrated, email, impersonating]);

  useEffect(() => {
    if (!open) return;
    let raf = 0;
    if (!targetKey) {
      raf = window.requestAnimationFrame(() => { setBox(null); setReady(true); });
      return () => window.cancelAnimationFrame(raf);
    }
    const ids = targetKey.split("|");
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      const found = ids.some((id) => !!visibleEl(id));
      if (!found && tries < 40) return;
      window.clearInterval(timer);
      if (found) reveal(ids, !reduced);
      raf = window.requestAnimationFrame(() => { setBox(measure(ids)); setReady(true); });
    }, 100);
    return () => { window.clearInterval(timer); window.cancelAnimationFrame(raf); };
  }, [open, i, targetKey, reduced]);

  useEffect(() => {
    if (!open) return;
    const ids = targetKey ? targetKey.split("|") : [];
    let raf = 0;
    const update = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
        if (ids.length) setBox((prev) => { const nb = measure(ids); return sameBox(prev, nb) ? prev : nb; });
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const poll = window.setInterval(update, 400);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.clearInterval(poll);
    };
  }, [open, targetKey]);

  useLayoutEffect(() => {
    if (!open || !ready || !cardRef.current) return;
    const el = cardRef.current;
    const p = place(box, el.offsetWidth, el.offsetHeight, view.w || window.innerWidth, view.h || window.innerHeight, step.side || "right");
    setPos((prev) => (prev && prev.top === p.top && prev.left === p.left && prev.side === p.side && prev.arrow === p.arrow ? prev : p));
  }, [open, ready, box, view, i, step.side]);

  useEffect(() => {
    if (open && ready) nextRef.current?.focus({ preventScroll: true });
  }, [open, ready, i]);

  useEffect(() => {
    if (open) return;
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el && document.contains(el)) el.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); act.current.finish(); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); act.current.next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); act.current.back(); return; }
      if (e.key !== "Tab" || !cardRef.current) return;
      const items = Array.from(cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!items.length) return;
      const first = items[0];
      const end = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !cardRef.current.contains(at))) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && (at === end || !cardRef.current.contains(at))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const Icon = step.icon;
  const shown = !!pos;
  const ease = reduced ? undefined : "220ms cubic-bezier(0.22, 1, 0.36, 1)";
  const hole = box ? { top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 } : null;
  const welcome = step.key === "welcome";
  const done = step.key === "done";
  const middle = steps.length - 2;
  const at = Math.min(Math.max(i, 1), middle);
  const openProfile = () => { finish(); router.push("/data-building?tab=company"); };

  return createPortal(
    <div className="fixed inset-0 z-[1000]">
      <div className="absolute inset-0" onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} />
      {hole ? (
        <div aria-hidden className="absolute rounded-[10px] pointer-events-none"
          style={{
            ...hole,
            boxShadow: `0 0 0 9999px ${DIM}, 0 0 0 2px ${BRAND}, 0 0 0 6px rgba(201, 76, 30, 0.22)`,
            transition: ease ? `top ${ease}, left ${ease}, width ${ease}, height ${ease}` : undefined,
          }} />
      ) : (
        <div aria-hidden className="absolute inset-0 pointer-events-none backdrop-blur-[2px]" style={{ background: DIM }} />
      )}
      <div ref={cardRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId}
        className={cx("absolute bg-white border border-slate-200 rounded-2xl shadow-[0_28px_70px_-16px_rgba(15,23,42,0.5)] outline-none",
          welcome || done ? "w-[min(460px,calc(100vw-32px))]" : "w-[min(380px,calc(100vw-32px))]")}
        style={{
          top: pos?.top ?? 0, left: pos?.left ?? 0,
          opacity: shown ? 1 : 0,
          transform: shown || reduced ? "none" : "translateY(6px) scale(0.98)",
          transition: ease ? `top ${ease}, left ${ease}, opacity 180ms ease-out, transform ${ease}` : undefined,
          pointerEvents: shown ? "auto" : "none",
        }}>
        {pos && pos.side !== "center" && (
          <span aria-hidden className={cx("absolute w-3 h-3 rotate-45 bg-white border-slate-200", ARROW[pos.side])}
            style={pos.side === "left" || pos.side === "right" ? { top: pos.arrow } : { left: pos.arrow }} />
        )}
        <button type="button" onClick={finish} aria-label="Close tour" title="Close tour"
          className="absolute top-3 right-3 p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"><X size={16} /></button>

        {welcome ? (
          <div className="px-7 pt-7 pb-6">
            <img src={HARVIN_LOGO} alt="" width={44} height={44} className="rounded-xl" />
            <h2 id={titleId} className="mt-5 text-[21px] font-semibold tracking-tight text-slate-900">{step.title}</h2>
            <p id={bodyId} className="mt-2 text-[14px] leading-[1.6] text-slate-600">{step.body}</p>
            <ul className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {PREVIEW.map((p) => {
                const PIcon = p.icon;
                return (
                  <li key={p.title} className="flex items-center gap-3 px-3.5 py-2.5">
                    <span className="grid place-items-center w-8 h-8 rounded-lg bg-slate-100 text-slate-600 shrink-0"><PIcon size={16} strokeWidth={1.9} /></span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-slate-900">{p.title}</span>
                      <span className="block text-[12.5px] leading-snug text-slate-500">{p.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex items-center gap-3">
              <button type="button" onClick={finish} className="text-[13px] font-medium text-slate-500 hover:text-slate-800 transition-colors">Skip for now</button>
              <span className="ml-auto text-[12px] text-slate-400 hidden sm:inline">About a minute</span>
              <button ref={nextRef} type="button" onClick={next}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C94C1E]/50">
                Show me around <ArrowRight size={15} />
              </button>
            </div>
          </div>
        ) : done ? (
          <div className="px-7 pt-7 pb-6">
            <span className="grid place-items-center w-11 h-11 rounded-full bg-emerald-50 text-emerald-600"><Check size={22} strokeWidth={2.4} /></span>
            <h2 id={titleId} className="mt-5 text-[21px] font-semibold tracking-tight text-slate-900">{step.title}</h2>
            <p id={bodyId} className="mt-2 text-[14px] leading-[1.6] text-slate-600">{step.body}</p>
            <div className="mt-6 flex items-center gap-2">
              <button type="button" onClick={back} className="inline-flex items-center gap-1 h-9 px-2 text-[13px] font-medium text-slate-500 hover:text-slate-800 transition-colors"><ArrowLeft size={14} />Back</button>
              <div className="ml-auto flex items-center gap-2">
                {role === "admin" && (
                  <button type="button" onClick={openProfile}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors">
                    Set up Company Profile
                  </button>
                )}
                <button ref={nextRef} type="button" onClick={finish}
                  className="h-9 px-4 rounded-lg bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C94C1E]/50">
                  Get started
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="px-5 pt-5 pb-4 pr-11">
              <div className="flex items-center gap-3">
                <span className="grid place-items-center w-9 h-9 rounded-lg bg-[#C94C1E]/10 text-[#C94C1E] shrink-0"><Icon size={18} strokeWidth={1.9} /></span>
                <h2 id={titleId} className="text-[16px] font-semibold tracking-tight text-slate-900 leading-snug">{step.title}</h2>
              </div>
              <p id={bodyId} className="text-[13.5px] leading-[1.65] text-slate-600 mt-3">{step.body}</p>
            </div>
            <div className="flex items-center gap-3 px-5 py-3 border-t border-slate-100">
              <div className="flex items-center gap-1" aria-label={`Step ${at} of ${middle}`}>
                {Array.from({ length: middle }, (_, n) => (
                  <span key={n} className={cx("h-1.5 rounded-full transition-all", n + 1 === at ? "w-4 bg-[#C94C1E]" : n + 1 < at ? "w-1.5 bg-[#C94C1E]/40" : "w-1.5 bg-slate-200")} />
                ))}
              </div>
              <span className="text-[12px] text-slate-400 tabular-nums">{at} of {middle}</span>
              <div className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={back} aria-label="Back"
                  className="grid place-items-center h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/40">
                  <ArrowLeft size={15} />
                </button>
                <button ref={nextRef} type="button" onClick={next}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#C94C1E] text-white text-[13px] font-semibold hover:bg-[#A93D18] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C94C1E]/50">
                  Next <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
