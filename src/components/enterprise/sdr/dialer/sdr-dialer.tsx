"use client";

import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, BarChart3, CalendarDays, Copy, ExternalLink, FileText, Grid3x3, Hash, ListChecks, Loader2, Mail, Maximize2, MessageSquare, Mic, MicOff, Pause, Phone, PhoneCall, PhoneIncoming, PhoneOff, Play, Radio, Square, UserPlus, UserRound, Users, Share2, CalendarCheck, Newspaper, Cpu, Zap, Lightbulb } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useSoftphone } from "@/lib/use-softphone";
import { CALL_ENDED_EVENT, type CallEndedDetail } from "@/components/dialer/call-wrap-up";
import { Avatar, Badge, Card, DemoNote, Tabs, cx } from "@/components/enterprise/head/kit";
import {
  CALL_OUTCOMES, NOT_INTERESTED_REASONS, QUICK_OUTCOMES, type QueueContact, type SdrCallRow,
} from "@/lib/enterprise/sdr-demo-dialer";
import {
  BRAND, CompanyLogo, Dropdown, IntentChip, IosKeypad, Kebab, KeypadModal, Modal, OutcomeChip, Toast,
  fmtClock, fmtDuration, istDayKey, longWhen, outcomeTone, when,
} from "./dialer-ui";

type Seat = { seat: string; borrowed: boolean; canCall: boolean; number: string };
type Target = { number: string; callId: string; at: string; name: string; client: string; durationSec?: number; ended?: boolean };
type Interaction = { kind: "email" | "reply" | "linkedin" | "call" | "meeting"; at: string | null; title: string; detail: string };
type Brief = {
  demo: boolean;
  account: { domain: string; company: string; projectId: string; industry: string; employees: string; country: string; score: number | null; signalScore: number | null } | null;
  summary: string[];
  sampleSummary?: string[];
  signals: Array<{ label: string; detail: string }>;
  news: Array<{ title: string; url: string; source: string; publishedAt: string; category: string }>;
  tech: string[];
  engagement: { sent: number; opens: number; replies: number; lastOpenAt: string | null };
  interactions: Interaction[];
  script: { name: string; body: string; sample: boolean };
};
type AutodialView = { sessionId: string; status: string; total: number; dialled: number; answered: number; current: { name: string; number: string; company: string } | null; lastError: string };
type ToastState = { message: string; tone: "slate" | "red" | "green" } | null;

const DAY_OPTIONS = ["Today", "Yesterday", "Last 7 Days"];
const OUTCOME_FILTERS = ["All Outcomes", ...CALL_OUTCOMES];

function tail(n: string): string {
  const d = String(n || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

function hiddenKey(): string {
  return `sdr-dialer:hidden:${istDayKey(Date.now())}`;
}

function readHidden(): string[] {
  try { return JSON.parse(localStorage.getItem(hiddenKey()) || "[]") as string[]; } catch { return []; }
}

function writeHidden(ids: string[]): void {
  try { localStorage.setItem(hiddenKey(), JSON.stringify(ids)); } catch { }
}

export default function SdrDialer({ accountsBase = "/accounts", analyticsHref = "/dialer/analytics", rightExtra, subtitle }: {
  accountsBase?: string; analyticsHref?: string | null; rightExtra?: React.ReactNode; subtitle?: string;
} = {}) {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const startNumber = (params.get("number") || "").trim();
  const actor = user?.email || "";
  const phone = useSoftphone(actor);

  const [seat, setSeat] = useState<Seat | null>(null);
  const [queue, setQueue] = useState<QueueContact[]>([]);
  const [queueDemo, setQueueDemo] = useState(false);
  const [queueLoading, setQueueLoading] = useState(true);
  const [calls, setCalls] = useState<SdrCallRow[]>([]);
  const [callsDemo, setCallsDemo] = useState(false);
  const [callsError, setCallsError] = useState("");
  const [callsLoading, setCallsLoading] = useState(true);
  const [hidden, setHidden] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [manual, setManual] = useState<QueueContact | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [tab, setTab] = useState("brief");
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [reason, setReason] = useState("");
  const [reasonOther, setReasonOther] = useState("");
  const [niOpen, setNiOpen] = useState(false);
  const [nextStep, setNextStep] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [callNotes, setCallNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [keypad, setKeypad] = useState(false);
  const [fullQueue, setFullQueue] = useState(false);
  const [contactOpen, setContactOpen] = useState<QueueContact | null>(null);
  const [followUp, setFollowUp] = useState(false);
  const [setup, setSetup] = useState<"lists" | "numbers" | "users" | null>(null);
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [autodial, setAutodial] = useState<AutodialView | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [logOutcome, setLogOutcome] = useState("All Outcomes");
  const [logDay, setLogDay] = useState("Today");
  const [playing, setPlaying] = useState("");
  const [toast, setToast] = useState<ToastState>(null);
  const [now, setNow] = useState(() => Date.now());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dateRef = useRef<HTMLInputElement | null>(null);

  const flash = useCallback((message: string, tone: "slate" | "red" | "green" = "slate") => setToast({ message, tone }), []);

  useEffect(() => { setHidden(readHidden()); }, []);

  const loadQueue = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/dialer/queue?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash(j.error || "Couldn't load your calling queue. Try again.", "red"); return; }
      setSeat(j.seat || null);
      const rows: QueueContact[] = j.queue || [];
      setQueueDemo(!!j.demo || rows.length === 0);
      setQueue(rows);
    } catch { flash("Couldn't load your calling queue. Try again.", "red"); } finally { setQueueLoading(false); }
  }, [actor, flash]);

  const loadCalls = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/dialer/calls?actor=${encodeURIComponent(actor)}&days=7`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setCallsError(j.error || "Couldn't load call logs. Try again."); return; }
      setCallsError(j.configured === false ? "Calling isn't set up for this workspace yet." : "");
      setSeat((s) => s || j.seat || null);
      setCalls(j.calls || []);
      setCallsDemo(!!j.demo);
    } catch { setCallsError("Couldn't load call logs. Try again."); } finally { setCallsLoading(false); }
  }, [actor]);

  const loadAutodial = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/dialer/autodial?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setAutodial(j.session || null);
    } catch { }
  }, [actor]);

  useEffect(() => { void loadQueue(); void loadCalls(); void loadAutodial(); }, [loadQueue, loadCalls, loadAutodial]);
  useEffect(() => {
    const t = window.setInterval(() => { void loadCalls(); }, 60_000);
    return () => window.clearInterval(t);
  }, [loadCalls]);
  useEffect(() => {
    if (!autodial || autodial.status !== "running") return;
    const t = window.setInterval(() => { void loadAutodial(); void loadCalls(); }, 5000);
    return () => window.clearInterval(t);
  }, [autodial, loadAutodial, loadCalls]);

  const live = phone.busy && !!phone.call;
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [live]);

  const todayNumbers = useMemo(() => {
    const today = istDayKey(Date.now());
    return new Set(calls.filter((c) => c.at && istDayKey(Date.parse(c.at)) === today).map((c) => tail(c.number)));
  }, [calls]);

  const displayQueue = useMemo(() => {
    const base = queueDemo && queue.length === 0 ? [] : queue;
    const rows = base.filter((c) => !hidden.includes(c.id) && (c.intent === "Priority" || !todayNumbers.has(tail(c.phone))));
    const head = rows.filter((c) => !skipped.includes(c.id));
    const back = skipped.map((id) => rows.find((c) => c.id === id)).filter(Boolean) as QueueContact[];
    return [...head, ...back];
  }, [queue, queueDemo, hidden, skipped, todayNumbers]);

  const findByNumber = useCallback((n: string) => {
    const k = tail(n);
    return k ? queue.find((c) => tail(c.phone) === k) || null : null;
  }, [queue]);

  const liveNumber = live && phone.call ? phone.call.number : "";
  const liveName = phone.call?.name || "";
  const liveRole = phone.call?.role || "";
  const liveCompany = phone.call?.company || "";
  const active = useMemo<QueueContact | null>(() => (liveNumber ? findByNumber(liveNumber) : null)
    || (liveNumber ? {
      id: `live:${liveNumber}`, name: liveName || liveNumber, title: liveRole, company: liveCompany,
      domain: "", email: "", phone: liveNumber, linkedin: "", client: "", projectId: "", intent: "Normal", why: "", industry: "", employees: "", country: "",
    } : null)
    || manual
    || displayQueue.find((c) => c.id === activeId)
    || displayQueue[0]
    || null, [liveNumber, liveName, liveRole, liveCompany, findByNumber, manual, displayQueue, activeId]);

  const briefQuery = active && actor
    ? new URLSearchParams({ actor, domain: active.domain, email: active.email, number: active.phone, name: active.name, company: active.company, linkedin: active.linkedin }).toString()
    : "";
  useEffect(() => {
    if (!briefQuery) { setBrief(null); return; }
    let off = false;
    setBriefLoading(true);
    void fetch(`/api/sdr/dialer/brief?${briefQuery}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }))
      .then(({ ok, j }) => { if (!off) setBrief(ok ? (j as Brief) : null); })
      .catch(() => { if (!off) setBrief(null); })
      .finally(() => { if (!off) setBriefLoading(false); });
    return () => { off = true; };
  }, [briefQuery]);

  const resetDisposition = useCallback(() => {
    setOutcome(""); setReason(""); setReasonOther(""); setNextStep(""); setNextDate(""); setCallNotes("");
  }, []);

  useEffect(() => {
    const onEnded = (e: Event) => {
      const d = (e as CustomEvent<CallEndedDetail>).detail;
      e.stopImmediatePropagation();
      if (!d?.number) return;
      setTarget((t) => {
        const started = t && tail(t.number) === tail(d.number) ? Date.parse(t.at) : Date.now();
        return { number: d.number, callId: d.callId || t?.callId || "", at: new Date(started).toISOString(), name: d.name || t?.name || "", client: t?.client || "", durationSec: Math.round((Date.now() - started) / 1000), ended: true };
      });
      flash("Call ended. Log the outcome in Disposition and save.", "slate");
      window.setTimeout(() => { void loadCalls(); }, 4000);
      window.setTimeout(() => { void loadCalls(); }, 15000);
    };
    window.addEventListener(CALL_ENDED_EVENT, onEnded, true);
    return () => window.removeEventListener(CALL_ENDED_EVENT, onEnded, true);
  }, [flash, loadCalls]);

  const dial = useCallback(async (number: string, contact: QueueContact | null) => {
    if (contact?.sample) {
      setManual(null); setActiveId(contact.id);
      flash("This is a sample contact. Add phone numbers to your leads to call real prospects.");
      return;
    }
    if (!number || tail(number).length < 10) { flash("This contact has no valid phone number.", "red"); return; }
    if (seat && !seat.canCall) { flash("You have view-only access to this line and can't place calls from it.", "red"); return; }
    if (phone.busy) { flash("End the current call before starting another.", "red"); return; }
    if (contact) {
      if (queue.some((q) => q.id === contact.id)) { setManual(null); setActiveId(contact.id); } else setManual(contact);
    }
    resetDisposition();
    setTarget({ number, callId: "", at: new Date().toISOString(), name: contact?.name || "", client: contact?.client || "" });
    if (phone.state === "ready") {
      const r = await phone.dial(number, contact?.name, seat?.number || undefined);
      if (!r.ok) flash(r.error || "Couldn't place the call. Try again.", "red");
      return;
    }
    try {
      const r = await fetch("/api/sdr/dialer/call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, number, name: contact?.name || "" }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash(j.error || "Couldn't place the call. Try again.", "red"); return; }
      flash("Calling now. Your phone rings first, then the contact is connected.", "green");
      window.setTimeout(() => { void loadCalls(); }, 20000);
    } catch { flash("Couldn't place the call. Try again.", "red"); }
  }, [actor, flash, loadCalls, phone, queue, resetDisposition, seat]);

  const dialManual = useCallback(async (raw: string) => {
    const known = findByNumber(raw);
    const contact: QueueContact = known || {
      id: `manual:${tail(raw)}`, name: raw, title: "", company: "", domain: "", email: "", phone: raw, linkedin: "", client: "", projectId: "",
      intent: "Normal", why: "Dialled from the keypad", industry: "", employees: "", country: "",
    };
    setKeypad(false);
    await dial(raw, contact);
  }, [dial, findByNumber]);

  const hide = useCallback((id: string) => {
    setHidden((h) => { const next = Array.from(new Set([...h, id])); writeHidden(next); return next; });
    if (activeId === id) setActiveId(null);
    flash("Removed from today's queue.");
  }, [activeId, flash]);

  const skip = useCallback((id: string) => {
    setSkipped((s) => [...s.filter((x) => x !== id), id]);
    if (activeId === id || (!activeId && displayQueue[0]?.id === id)) setActiveId(displayQueue.find((c) => c.id !== id)?.id || null);
    setManual(null);
  }, [activeId, displayQueue]);

  const pickOutcome = useCallback((o: string) => {
    setOutcome(o);
    if (o === "Not Interested") setNiOpen(true);
    else { setReason(""); setReasonOther(""); }
  }, []);

  const save = useCallback(async () => {
    const number = target?.number || active?.phone || "";
    if (!number || tail(number).length < 8) { flash("Select a call or a contact with a phone number first.", "red"); return; }
    if (!outcome && !callNotes.trim() && !nextStep.trim()) { flash("Select an outcome, or add notes or a next step, before saving.", "red"); return; }
    if (outcome === "Not Interested" && !reason) { setNiOpen(true); return; }
    setSaving(true);
    try {
      const r = await fetch("/api/sdr/dialer/disposition", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor, number, callId: target?.callId || "", at: target?.at || new Date().toISOString(),
          contactName: target?.name || active?.name || "", client: target?.client || active?.client || "",
          outcome, reason, reasonOther, callNotes, nextStep, nextStepAt: nextDate ? `${nextDate}T09:00:00` : "",
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash(j.error || "Couldn't save the disposition. Try again.", "red"); return; }
      if (nextStep.trim() && nextDate) {
        const t = await fetch("/api/sdr/tasks", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            actor, title: nextStep.trim().slice(0, 300), type: "call", priority: "medium", dueAt: `${nextDate}T09:00:00`,
            relatedCompany: active?.company || "", relatedContact: active?.name || "", relatedDomain: active?.domain || "", projectId: active?.projectId || "",
          }),
        }).catch(() => null);
        flash(t?.ok ? "Saved. A follow-up task was added to Tasks." : "Saved. The follow-up is stored with the call.", "green");
      } else {
        flash("Disposition saved.", "green");
      }
      resetDisposition();
      setTarget(null);
      setManual(null);
      void loadCalls();
      void loadQueue();
    } catch { flash("Couldn't save the disposition. Try again.", "red"); } finally { setSaving(false); }
  }, [actor, active, callNotes, flash, loadCalls, loadQueue, nextDate, nextStep, outcome, reason, reasonOther, resetDisposition, target]);

  const startAutodial = useCallback(async () => {
    const contacts = displayQueue.filter((c) => !c.sample && tail(c.phone).length >= 10)
      .map((c) => ({ name: c.name, number: c.phone, role: c.title, company: c.company, client: c.client }));
    setAutoConfirm(false);
    if (contacts.length === 0) { flash("No contacts in your queue have a phone number to AutoDial.", "red"); return; }
    try {
      const r = await fetch("/api/sdr/dialer/autodial", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, contacts }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash(j.error || "Couldn't start AutoDial. Try again.", "red"); return; }
      flash(`AutoDial started on ${j.total} contacts.`, "green");
      void loadAutodial();
    } catch { flash("Couldn't start AutoDial. Try again.", "red"); }
  }, [actor, displayQueue, flash, loadAutodial]);

  const autodialAction = useCallback(async (action: "pause" | "resume" | "stop") => {
    if (!autodial) return;
    const r = await fetch("/api/sdr/dialer/autodial", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, sessionId: autodial.sessionId, action }),
    }).catch(() => null);
    if (!r?.ok) { const j = await r?.json().catch(() => ({})); flash(j?.error || "Couldn't update AutoDial. Try again.", "red"); return; }
    if (action === "stop") { setAutodial(null); flash("AutoDial stopped."); } else void loadAutodial();
  }, [actor, autodial, flash, loadAutodial]);

  const play = useCallback((c: SdrCallRow) => {
    const el = audioRef.current;
    if (!el || !c.recording) return;
    if (playing === c.id) { el.pause(); setPlaying(""); return; }
    el.src = `/api/dialer/recording?u=${encodeURIComponent(c.recording)}`;
    void el.play().then(() => setPlaying(c.id)).catch(() => { setPlaying(""); flash("Couldn't play this recording.", "red"); });
  }, [flash, playing]);

  const selectLog = useCallback((c: SdrCallRow) => {
    const known = findByNumber(c.number);
    const contact: QueueContact = known || {
      id: `log:${c.id}`, name: c.name || c.number, title: c.title, company: c.company, domain: "", email: "", phone: c.number, linkedin: "", client: "",
      projectId: "", intent: "Normal", why: "From your call logs", industry: "", employees: "", country: "",
    };
    if (!phone.busy) {
      if (known && queue.some((q) => q.id === known.id)) { setManual(null); setActiveId(known.id); } else setManual(contact);
    }
    resetDisposition();
    setTarget({ number: c.number, callId: c.callId, at: c.at || new Date().toISOString(), name: c.name, client: contact.client, durationSec: c.durationSec, ended: true });
    if (CALL_OUTCOMES.includes(c.outcome as (typeof CALL_OUTCOMES)[number]) && c.outcome !== "Not Interested") setOutcome(c.outcome);
  }, [findByNumber, phone.busy, queue, resetDisposition]);

  const logs = useMemo(() => {
    const today = istDayKey(Date.now());
    const yday = istDayKey(Date.now() - 86_400_000);
    return calls.filter((c) => {
      const d = c.at ? istDayKey(Date.parse(c.at)) : "";
      if (logDay === "Today" && d !== today) return false;
      if (logDay === "Yesterday" && d !== yday) return false;
      if (logOutcome !== "All Outcomes" && c.outcome !== logOutcome) return false;
      return true;
    });
  }, [calls, logDay, logOutcome]);

  const history = useMemo(() => {
    const k = active ? tail(active.phone) : "";
    const fromBrief = (brief?.interactions || []).filter((i) => i.kind !== "call");
    const fromCalls: Interaction[] = k ? calls.filter((c) => tail(c.number) === k).map((c) => ({
      kind: "call", at: c.at, title: `Call: ${c.outcome}${c.reason ? ` (${c.reason})` : ""}`, detail: [c.durationSec > 0 ? `Talked ${fmtDuration(c.durationSec)}` : "", c.notes].filter(Boolean).join(" · "),
    })) : [];
    const callIds = new Set(fromCalls.map((c) => c.at));
    const olderCalls = (brief?.interactions || []).filter((i) => i.kind === "call" && !callIds.has(i.at));
    return [...fromBrief, ...fromCalls, ...olderCalls].sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0));
  }, [active, brief, calls]);

  const elapsed = live && phone.call ? Math.round((now - (phone.call.answeredAt || phone.call.startedAt)) / 1000) : target?.ended ? target.durationSec || 0 : 0;
  const showCall = live || phone.state === "incoming" || phone.state === "calling" || phone.state === "ringing" || !!target;
  const padRef = useRef<HTMLElement | null>(null);
  const goKeypad = () => {
    if (live && phone.state === "on-call") { setKeypad(true); return; }
    setTarget(null);
    setManual(null);
    setTimeout(() => {
      const box = padRef.current;
      if (!box) return;
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.querySelector<HTMLInputElement>('input[aria-label="Phone number"]')?.focus();
    }, 60);
  };
  const status = phone.state === "incoming" ? "Incoming" : phone.state === "on-call" ? "Live Call" : phone.state === "calling" || phone.state === "ringing" ? "Ringing" : target?.ended ? "Call Ended" : "Idle";
  const remaining = queueDemo && queue.length === 0 ? 0 : displayQueue.length;
  const showSampleQueue = !queueLoading && queue.length === 0;
  const queueRows = showSampleQueue ? [] : displayQueue;

  const openAnalytics = () => {
    if (!analyticsHref) return;
    if (phone.busy) window.open(analyticsHref, "_blank", "noopener");
    else router.push(analyticsHref);
  };

  const accountHref = active?.domain ? `${accountsBase}/${encodeURIComponent(active.domain)}` : "";

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <audio ref={phone.remoteRef} autoPlay className="hidden" />
      <audio ref={phone.localRef} muted className="hidden" />
      <audio ref={audioRef} className="hidden" onEnded={() => setPlaying("")} />

      <div className="flex items-start justify-between gap-x-6 gap-y-4 flex-wrap @min-[1100px]:flex-nowrap mb-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">Dialer</h1>
          <p className="text-[14px] text-slate-500 mt-1">{subtitle || "Place calls, manage your numbers and review your conversations."}</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <span className="inline-flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-800">
            <span className="w-7 h-7 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center"><Phone size={14} /></span>
            {remaining} call{remaining === 1 ? "" : "s"} remaining today
          </span>
          {analyticsHref && (
            <button type="button" onClick={openAnalytics} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">
              <BarChart3 size={16} className="text-[#8B2E3A]" />View analytics
            </button>
          )}
          <button type="button" onClick={() => (autodial ? undefined : setAutoConfirm(true))} disabled={!!autodial}
            title={autodial ? "AutoDial is already running. Use the controls below." : "Dial your queue automatically"}
            className="inline-flex items-center gap-2 h-11 px-3 rounded-xl text-[17px] font-bold text-[#8B2E3A] hover:bg-[#FAEFF1] disabled:opacity-60">
            <Radio size={22} />{autodial ? `AutoDial ${autodial.status === "paused" ? "paused" : "on"}` : "AutoDial"}
          </button>
        </div>
      </div>

      {autodial && (
        <div className="mb-4 flex items-center gap-3 flex-wrap rounded-2xl border border-[#F2D6DA] bg-[#FAEFF1] px-4 py-3">
          <span className="w-9 h-9 rounded-xl bg-white text-[#8B2E3A] grid place-items-center shrink-0"><Radio size={18} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-semibold text-slate-900">
              AutoDial {autodial.status === "paused" ? "paused" : "running"} · {autodial.dialled} of {autodial.total} dialled · {autodial.answered} answered
            </p>
            <p className="text-[12px] text-slate-600 truncate">
              {autodial.current ? `Calling ${autodial.current.name || autodial.current.number}${autodial.current.company ? ` at ${autodial.current.company}` : ""}. Your phone rings first.` : autodial.lastError ? autodial.lastError : "Waiting for the next call in your queue."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {autodial.status === "running"
              ? <button type="button" onClick={() => void autodialAction("pause")} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Pause size={14} />Pause</button>
              : <button type="button" onClick={() => void autodialAction("resume")} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Play size={14} />Resume</button>}
            <button type="button" onClick={() => void autodialAction("stop")} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold hover:bg-rose-700"><Square size={13} />Stop</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-[minmax(290px,0.85fr)_minmax(0,1.3fr)] @min-[1250px]:grid-cols-[minmax(300px,0.9fr)_minmax(0,1.35fr)_minmax(330px,1fr)] gap-4 items-start">
        <section ref={padRef} className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 min-w-0">
          {!showCall ? (
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border bg-slate-50 text-slate-600 border-slate-200">
                  <span className="w-2 h-2 rounded-full bg-slate-400" />Idle
                </span>
                <p className="text-[12.5px] font-semibold text-slate-500">New call</p>
              </div>
              <div className="mt-3">
                <IosKeypad onDial={dialManual} initial={startNumber}
                  hint={phone.state === "ready" ? "The call plays in this browser. Check your headset." : "Your phone rings first, then the call connects."} />
              </div>
              <div className="mt-3"><SoftphoneLine phone={phone} actor={actor} /></div>
              {displayQueue[0] && (
                <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex items-center gap-3">
                  <Avatar name={displayQueue[0].name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Up next in your queue</p>
                    <p className="text-[13.5px] font-semibold text-slate-900 truncate">{displayQueue[0].name}</p>
                    <p className="text-[12px] text-slate-500 truncate">{[displayQueue[0].title, displayQueue[0].company].filter(Boolean).join(" | ")}</p>
                  </div>
                  <button type="button" onClick={() => void dial(displayQueue[0].phone, displayQueue[0])} title={`Call ${displayQueue[0].name}`}
                    className="w-10 h-10 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white grid place-items-center shrink-0"><PhoneCall size={17} /></button>
                </div>
              )}
            </div>
          ) : (
          <>
          <div className="flex items-center justify-between gap-3">
            <span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border",
              status === "Live Call" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : status === "Ringing" || status === "Incoming" ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-slate-50 text-slate-600 border-slate-200")}>
              <span className={cx("w-2 h-2 rounded-full", status === "Live Call" ? "bg-emerald-500 animate-pulse" : status === "Ringing" || status === "Incoming" ? "bg-amber-500 animate-pulse" : "bg-slate-400")} />
              {status}
            </span>
            <span className="text-[15px] font-bold text-slate-900 tabular-nums">{fmtClock(elapsed)}</span>
            <Kebab items={[
              { label: "View contact", onClick: () => active && setContactOpen(active), disabled: !active },
              { label: "Copy number", onClick: () => { if (active?.phone) void navigator.clipboard?.writeText(active.phone).then(() => flash("Number copied.")); }, disabled: !active?.phone },
              { label: "Skip to next contact", onClick: () => active && skip(active.id), disabled: !active || live || !!manual },
              { label: "Remove from today's queue", onClick: () => active && hide(active.id), disabled: !active || live || !!manual, danger: true },
            ]} />
          </div>

          {active ? (
            <div className="mt-4 flex items-start gap-3.5">
              <Avatar name={active.name} size={60} />
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-bold text-slate-900 truncate">{active.name}</p>
                <p className="text-[12.5px] text-slate-500 truncate">{[active.title, active.company].filter(Boolean).join(" | ") || active.phone}</p>
                {active.company && (
                  <p className="mt-2 flex items-center gap-2 text-[13px] font-semibold text-slate-800 min-w-0">
                    <CompanyLogo domain={active.domain} name={active.company} /><span className="truncate">{active.company}</span>
                  </p>
                )}
                {(active.industry || active.employees || active.country || brief?.account) && (
                  <p className="mt-1 text-[12px] text-slate-500 leading-snug">
                    {[active.industry || brief?.account?.industry, active.employees || brief?.account?.employees, active.country || brief?.account?.country].filter(Boolean).join(" | ")}
                  </p>
                )}
                {accountHref ? (
                  <Link href={accountHref} className="mt-2.5 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">
                    View account <ArrowRight size={13} />
                  </Link>
                ) : (
                  <span title="No company website on record for this contact" className="mt-2.5 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-100 text-[12.5px] font-semibold text-slate-400 cursor-not-allowed">
                    View account <ArrowRight size={13} />
                  </span>
                )}
                {active.sample && <DemoNote>Sample contact</DemoNote>}
              </div>
            </div>
          ) : (
            <div className="mt-6 mb-2 text-center">
              <p className="text-[14px] font-semibold text-slate-700">{queueLoading ? "Loading your queue..." : "Your queue is empty"}</p>
              <p className="text-[12.5px] text-slate-500 mt-1">Use the keypad to dial any number.</p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-y-4 mt-6">
            <Control icon={phone.muted ? MicOff : Mic} label={phone.muted ? "Unmute" : "Mute"} active={phone.muted} disabled={!live || phone.state !== "on-call"} hint="Available during a browser call" onClick={() => void phone.toggleMute()} />
            <Control icon={phone.held ? Play : Pause} label={phone.held ? "Resume" : "Hold"} active={phone.held} disabled={!live || phone.state !== "on-call"} hint="Available during a browser call" onClick={() => void phone.toggleHold()} />
            <Control icon={Grid3x3} label="Keypad" disabled={!live || phone.state !== "on-call"} hint="Send keypad tones during a browser call" onClick={() => setKeypad(true)} />
            <Control icon={UserPlus} label="Add call" disabled hint="Conference calls aren't available on your calling line yet" onClick={() => undefined} />
            <Control icon={ArrowLeftRight} label="Transfer" disabled hint="Call transfer isn't available on your calling line yet" onClick={() => undefined} />
          </div>

          <div className="mt-6">
            {phone.state === "incoming" ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void phone.answer().then((r) => { if (!r.ok) flash(r.error || "Couldn't answer the call.", "red"); })}
                  className="h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2"><PhoneIncoming size={17} />Answer</button>
                <button type="button" onClick={() => void phone.decline()}
                  className="h-12 rounded-full bg-[#E5484D] hover:bg-[#D13438] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2"><PhoneOff size={17} />Decline</button>
              </div>
            ) : live ? (
              <button type="button" onClick={() => void phone.hangUp()}
                className="w-full h-12 rounded-full bg-[#E5484D] hover:bg-[#D13438] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 shadow-sm">
                <PhoneOff size={18} />End call
              </button>
            ) : (
              <button type="button" onClick={() => (active ? void dial(active.phone, active) : goKeypad())}
                className="w-full h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 shadow-sm">
                <PhoneCall size={18} />{active ? `Call ${active.name.split(" ")[0]}` : "Dial a number"}
              </button>
            )}
            {!live && phone.state !== "incoming" && target && (
              <button type="button" onClick={() => { setTarget(null); setManual(null); resetDisposition(); }}
                className="mt-2 w-full h-9 rounded-full text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50">Back to keypad</button>
            )}
            <SoftphoneLine phone={phone} actor={actor} />
          </div>

          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <div className="flex items-center justify-between">
              <p className="text-[13.5px] font-bold text-slate-900 flex items-center gap-2"><FileText size={16} className="text-blue-600" />Call notes</p>
              <button type="button" aria-label="Expand notes" onClick={() => setNotesOpen(true)} className="w-7 h-7 rounded-md grid place-items-center text-slate-400 hover:bg-white hover:text-slate-700"><Maximize2 size={14} /></button>
            </div>
            <textarea value={callNotes} onChange={(e) => setCallNotes(e.target.value)} rows={2} placeholder="Jot down key points, objections, next steps..."
              className="mt-2 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
            <p className="text-[11px] text-slate-400 mt-1">Saved with the call when you save the disposition.</p>
          </div>

          <p className="mt-5 text-[13.5px] font-bold text-slate-900">Quick actions</p>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            <QuickAction icon={UserRound} label="View contact" disabled={!active} onClick={() => active && setContactOpen(active)} />
            <QuickAction icon={ExternalLink} label="Open account" disabled={!accountHref} hint="No company website on record" onClick={() => router.push(accountHref)} />
            <QuickAction icon={CalendarDays} label="Schedule follow-up" disabled={!active} onClick={() => setFollowUp(true)} />
          </div>
          </>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <div className="px-5 pt-3 overflow-x-auto">
            <Tabs value={tab} onChange={setTab} className="min-w-max" tabs={[
              { key: "brief", label: "Call brief" }, { key: "info", label: "Account info" },
              { key: "history", label: "Past interactions" }, { key: "script", label: "Suggested script" },
            ]} />
          </div>
          <div className="px-5 pt-4">
            <div className="h-[340px] overflow-auto rounded-xl">
              {!active ? (
                <EmptyPanel text="Select a contact from your queue to see their brief." />
              ) : briefLoading && !brief ? (
                <div className="h-full grid place-items-center text-slate-400"><Loader2 size={20} className="animate-spin" /></div>
              ) : tab === "brief" ? (
                <BriefPanel brief={brief} callCount={calls.filter((c) => tail(c.number) === tail(active.phone)).length} />
              ) : tab === "info" ? (
                <InfoPanel brief={brief} />
              ) : tab === "history" ? (
                <HistoryPanel items={history} />
              ) : (
                <ScriptPanel brief={brief} onCopy={(t) => void navigator.clipboard?.writeText(t).then(() => flash("Script copied."))} />
              )}
            </div>
          </div>

          <div className="px-5 pt-5 pb-5 mt-4 border-t border-slate-100">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[14.5px] font-bold text-slate-900">Disposition</p>
              {target && (
                <p className="text-[11.5px] text-slate-500 truncate">
                  For {target.name || target.number}{target.ended && target.durationSec ? ` · ${fmtDuration(target.durationSec)}` : ""} · {longWhen(target.at)}
                </p>
              )}
            </div>
            <Dropdown className="mt-2.5" value={outcome || "Select an outcome..."} options={[...CALL_OUTCOMES]} onChange={pickOutcome} />
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK_OUTCOMES.map((o) => (
                <button key={o} type="button" onClick={() => pickOutcome(o)}
                  className={cx("h-9 px-3.5 rounded-lg border text-[12.5px] font-semibold transition-shadow", outcomeTone(o), outcome === o ? "ring-2 ring-offset-1 ring-[var(--select-border)]" : "opacity-90 hover:opacity-100")}>
                  {o}
                </button>
              ))}
            </div>
            {outcome === "Not Interested" && reason && (
              <p className="mt-2 text-[12px] text-slate-600">Reason: <span className="font-semibold">{reason === "Other" && reasonOther ? reasonOther : reason}</span> · <button type="button" onClick={() => setNiOpen(true)} className="text-[#8B2E3A] font-semibold hover:underline">Change</button></p>
            )}
            <p className="mt-4 text-[14px] font-bold text-slate-900">Next steps</p>
            <textarea value={nextStep} onChange={(e) => setNextStep(e.target.value)} rows={2} placeholder="Add next steps..."
              className="mt-2 w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
            <div className="mt-3 flex items-center justify-end gap-2.5 flex-wrap">
              <div className="relative">
                <button type="button" onClick={() => { const el = dateRef.current; if (!el) return; try { el.showPicker(); } catch { el.focus(); } }}
                  className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 hover:bg-slate-50">
                  <CalendarDays size={15} className="text-slate-500" />
                  {nextDate ? new Date(`${nextDate}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Select date"}
                </button>
                <input ref={dateRef} type="date" value={nextDate} min={istDayKey(Date.now())} onChange={(e) => setNextDate(e.target.value)}
                  className="absolute inset-0 opacity-0 pointer-events-none" tabIndex={-1} aria-hidden />
              </div>
              <button type="button" onClick={() => void save()} disabled={saving}
                className="inline-flex items-center justify-center gap-2 h-10 px-7 rounded-xl text-[13.5px] font-semibold text-white disabled:opacity-60" style={{ background: BRAND }}>
                {saving && <Loader2 size={14} className="animate-spin" />}Save
              </button>
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-4 min-w-0 @min-[820px]:col-span-2 @min-[1250px]:col-span-1">
          <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1250px]:grid-cols-1 gap-4">
            <Card title={`Today's calling queue (${queueRows.length || (showSampleQueue ? 0 : remaining)})`} bodyClassName="!px-3"
              action={<button type="button" onClick={() => setFullQueue(true)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-blue-600 hover:text-blue-700">View full queue <ArrowRight size={13} /></button>}>
              {queueLoading ? (
                <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
              ) : showSampleQueue ? (
                <EmptyQueue onKeypad={goKeypad} />
              ) : queueRows.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-slate-500">You&apos;ve called everyone in your queue today.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {queueRows.slice(0, 5).map((c, i) => (
                    <QueueRow key={c.id} c={c} rank={i + 1} selected={active?.id === c.id}
                      onSelect={() => { if (!live) { setManual(null); setActiveId(c.id); } }}
                      onCall={() => void dial(c.phone, c)} onSkip={() => skip(c.id)} onRemove={() => hide(c.id)} onView={() => setContactOpen(c)} />
                  ))}
                </ul>
              )}
              {queueRows.some((c) => c.sample) && <DemoNote>Sample queue</DemoNote>}
            </Card>

            <Card title="Recent call logs" bodyClassName="!px-3"
              action={
                <div className="flex items-center gap-2">
                  <Dropdown value={logOutcome} options={OUTCOME_FILTERS} onChange={setLogOutcome} className="w-[138px]" />
                  <Dropdown value={logDay} options={DAY_OPTIONS} onChange={setLogDay} className="w-[112px]" />
                </div>
              }>
              {callsLoading ? (
                <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
              ) : callsError && calls.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-slate-500">{callsError}</p>
              ) : logs.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-slate-500">No calls {logDay === "Today" ? "yet today" : logDay === "Yesterday" ? "yesterday" : "in the last 7 days"}{logOutcome !== "All Outcomes" ? ` marked ${logOutcome}` : ""}.</p>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-[330px] overflow-auto">
                  {logs.slice(0, 50).map((c) => (
                    <li key={c.id} className={cx("flex items-center gap-2.5 px-2 py-2.5 rounded-lg cursor-pointer hover:bg-slate-50", target?.callId && target.callId === c.callId && "bg-[#FAEFF1]/60")} onClick={() => selectLog(c)}>
                      <Avatar name={c.name || c.number} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-slate-800 truncate">{c.name || c.number}</p>
                        <p className="text-[11.5px] text-slate-500 truncate">{c.company || c.number}</p>
                      </div>
                      <OutcomeChip outcome={c.outcome} />
                      <span className="hidden @min-[1450px]:block w-[60px] text-right text-[12px] text-slate-600 tabular-nums">{fmtDuration(c.durationSec)}</span>
                      <span className="w-[64px] text-right text-[12px] text-slate-600 whitespace-nowrap">{when(c.at)}</span>
                      <button type="button" aria-label={c.recording ? "Play recording" : "No recording"} title={c.recording ? (playing === c.id ? "Pause recording" : "Play recording") : "No recording for this call"}
                        disabled={!c.recording} onClick={(e) => { e.stopPropagation(); play(c); }}
                        className="w-8 h-8 rounded-full border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent shrink-0">
                        {playing === c.id ? <Pause size={13} /> : <Play size={13} />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {callsDemo && <DemoNote>Sample call history</DemoNote>}
            </Card>
          </div>

          <section className="bg-white rounded-2xl border border-slate-200/80 px-5 py-4">
            <p className="text-[11px] font-bold tracking-[0.14em] text-slate-400">SETUP</p>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
              <SetupLink icon={ListChecks} label="Contact lists" onClick={() => setSetup("lists")} />
              <SetupLink icon={Hash} label="Virtual numbers" onClick={() => setSetup("numbers")} />
              <SetupLink icon={Users} label="Users" onClick={() => setSetup("users")} />
            </div>
          </section>
          {rightExtra}
        </div>
      </div>

      {keypad && (
        <KeypadModal initial={startNumber} onClose={() => setKeypad(false)} inCall={live && phone.state === "on-call"}
          onDigit={(d) => void phone.sendDigit(d)} onDial={dialManual}
          hint={phone.state === "ready" ? "The call rings in this browser." : "Your phone rings first, then the number is connected."} />
      )}

      {niOpen && (
        <Modal title="Why weren't they interested?" subtitle="Choose the closest reason. It's used in your call analytics." onClose={() => { setNiOpen(false); if (!reason) setOutcome(""); }} width={440}
          footer={<>
            <button type="button" onClick={() => { setNiOpen(false); if (!reason) setOutcome(""); }} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" disabled={!reason || (reason === "Other" && !reasonOther.trim())} onClick={() => setNiOpen(false)} className="h-9 px-4 rounded-lg text-white text-[13px] font-semibold disabled:opacity-40" style={{ background: BRAND }}>Confirm</button>
          </>}>
          <div className="space-y-1.5">
            {NOT_INTERESTED_REASONS.map((r) => (
              <label key={r} className={cx("flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer text-[13px]", reason === r ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:bg-slate-50")}>
                <input type="radio" name="ni-reason" checked={reason === r} onChange={() => setReason(r)} className="accent-[var(--select)]" />
                <span className="text-slate-800">{r}</span>
              </label>
            ))}
            {reason === "Other" && (
              <input value={reasonOther} onChange={(e) => setReasonOther(e.target.value)} placeholder="Describe the reason" autoFocus
                className="mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
            )}
          </div>
        </Modal>
      )}

      {notesOpen && (
        <Modal title="Call notes" subtitle={active ? `${active.name}${active.company ? ` · ${active.company}` : ""}` : undefined} onClose={() => setNotesOpen(false)} width={640}
          footer={<button type="button" onClick={() => setNotesOpen(false)} className="h-9 px-4 rounded-lg text-white text-[13px] font-semibold" style={{ background: BRAND }}>Done</button>}>
          <textarea value={callNotes} onChange={(e) => setCallNotes(e.target.value)} rows={12} autoFocus placeholder="Jot down key points, objections, next steps..."
            className="w-full resize-y rounded-xl border border-slate-200 px-3.5 py-3 text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
          <p className="text-[11.5px] text-slate-400 mt-2">Notes are saved with the call when you save the disposition.</p>
        </Modal>
      )}

      {fullQueue && (
        <FullQueueModal rows={queueRows} actor={actor} sample={showSampleQueue} onClose={() => setFullQueue(false)} flash={flash}
          onCall={(c) => { setFullQueue(false); void dial(c.phone, c); }}
          onSelect={(c) => { setFullQueue(false); if (!live) { setManual(null); setActiveId(c.id); } }}
          onSkip={skip} onRemove={hide} onView={(c) => setContactOpen(c)} />
      )}

      {contactOpen && (
        <ContactModal c={contactOpen} accountsBase={accountsBase} onClose={() => setContactOpen(null)} flash={flash}
          onCall={() => { const c = contactOpen; setContactOpen(null); void dial(c.phone, c); }} />
      )}

      {followUp && active && (
        <FollowUpModal contact={active} actor={actor} onClose={() => setFollowUp(false)} flash={flash}
          onSaved={() => { setFollowUp(false); void loadQueue(); }} />
      )}

      {setup && <SetupModal kind={setup} setKind={setSetup} actor={actor} queue={queueRows} flash={flash} onClose={() => setSetup(null)} />}

      {autoConfirm && (
        <Modal title="Start AutoDial?" onClose={() => setAutoConfirm(false)} width={460}
          footer={<>
            <button type="button" onClick={() => setAutoConfirm(false)} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => void startAutodial()} className="h-9 px-4 rounded-lg text-white text-[13px] font-semibold inline-flex items-center gap-2" style={{ background: BRAND }}><Radio size={14} />Start AutoDial</button>
          </>}>
          <p className="text-[13.5px] text-slate-700 leading-relaxed">
            AutoDial calls the {displayQueue.filter((c) => !c.sample).length} contacts in today&apos;s queue one after another, leaving 20 seconds between calls.
            For each call your phone rings first, then the contact is connected. You can pause or stop at any time.
          </p>
          {showSampleQueue && <p className="mt-3 text-[12.5px] text-amber-700">No contacts in your queue have phone numbers yet, so there is nothing to dial.</p>}
        </Modal>
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}

function Control({ icon: Icon, label, onClick, disabled, active, hint }: {
  icon: typeof Mic; label: string; onClick: () => void; disabled?: boolean; active?: boolean; hint?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={disabled ? hint : label} className="flex flex-col items-center gap-1.5 group disabled:cursor-not-allowed">
      <span className={cx("w-12 h-12 rounded-full grid place-items-center border shadow-sm transition-colors",
        active ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 group-hover:bg-slate-50",
        disabled && "opacity-40")}>
        <Icon size={19} />
      </span>
      <span className={cx("text-[12px] font-medium", disabled ? "text-slate-400" : "text-slate-700")}>{label}</span>
    </button>
  );
}

function QuickAction({ icon: Icon, label, onClick, disabled, hint }: { icon: typeof Mic; label: string; onClick: () => void; disabled?: boolean; hint?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={disabled ? hint : label}
      className="flex flex-col items-center justify-center gap-2 min-h-[78px] px-1.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed">
      <Icon size={18} className="text-slate-700" />
      <span className="text-[11.5px] font-medium text-slate-700 text-center leading-tight">{label}</span>
    </button>
  );
}

function SetupLink({ icon: Icon, label, onClick }: { icon: typeof Mic; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2.5 py-2 text-[14px] text-slate-600 hover:text-slate-900 min-w-0">
      <Icon size={17} className="text-slate-400 shrink-0" /><span className="truncate">{label}</span>
    </button>
  );
}

function SoftphoneLine({ phone, actor }: { phone: ReturnType<typeof useSoftphone>; actor: string }) {
  if (phone.state === "ready" || phone.busy) {
    return <p className="mt-2 text-center text-[11.5px] text-emerald-600 font-medium">Browser calling connected</p>;
  }
  if (phone.state === "connecting") return <p className="mt-2 text-center text-[11.5px] text-slate-500">Connecting browser calling...</p>;
  if (phone.state === "error") {
    return (
      <p className="mt-2 text-center text-[11.5px] text-rose-600">
        {phone.error || "Browser calling couldn't connect."} <button type="button" onClick={() => void phone.retry()} className="font-semibold underline">Retry</button>
      </p>
    );
  }
  return (
    <p className="mt-2 text-center text-[11.5px] text-slate-500">
      {phone.needsReconnect ? "Reconnect browser calling to continue. " : "Calls ring your phone first. "}
      <a href={withBase(`/api/dialer/oauth/start?actor=${encodeURIComponent(actor)}`)} className="font-semibold text-[#8B2E3A] hover:underline">Connect browser calling</a>
    </p>
  );
}

function EmptyPanel({ text }: { text: string }) {
  return <div className="h-full grid place-items-center text-center text-[13px] text-slate-500 px-6">{text}</div>;
}

function BriefPanel({ brief, callCount }: { brief: Brief | null; callCount: number }) {
  if (!brief) return <EmptyPanel text="No brief available for this contact." />;
  const points = brief.summary.length ? brief.summary : brief.sampleSummary || [];
  const sample = brief.demo || brief.summary.length === 0;
  return (
    <div className="h-full rounded-xl bg-slate-50 border border-slate-100 p-5 flex flex-col">
      <p className="text-[17px] font-bold text-slate-900 flex items-center gap-2"><Lightbulb size={17} className="text-[#8B2E3A]" />AI summary</p>
      <div className="mt-3 grid grid-cols-2 @min-[620px]:grid-cols-4 gap-2">
        <MiniStat label="Emails sent" value={brief.engagement.sent} />
        <MiniStat label="Opens" value={brief.engagement.opens} />
        <MiniStat label="Replies" value={brief.engagement.replies} />
        <MiniStat label="Calls (7 days)" value={callCount} />
      </div>
      <ul className="mt-4 space-y-2.5">
        {points.map((p, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[13.5px] text-slate-700 leading-relaxed">
            <span className="mt-2 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: BRAND }} />{p}
          </li>
        ))}
      </ul>
      {brief.demo && <DemoNote>Sample brief</DemoNote>}
      {!brief.demo && points.length === 0 && <p className="mt-1 text-[13px] text-slate-500">No emails, replies or calls on record for this contact yet.</p>}
      {!brief.demo && points.length > 0 && sample && <DemoNote>Suggested talking points. No activity on record for this contact yet.</DemoNote>}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
      <p className="text-[16px] font-bold text-slate-900 leading-none">{value}</p>
      <p className="text-[11px] text-slate-500 mt-1">{label}</p>
    </div>
  );
}

function InfoPanel({ brief }: { brief: Brief | null }) {
  if (!brief) return <EmptyPanel text="No account information available yet." />;
  const a = brief.account;
  return (
    <div className="space-y-5 pr-1">
      {a && (
        <div className="grid grid-cols-2 @min-[1060px]:grid-cols-3 gap-2">
          {[["Industry", a.industry], ["Employees", a.employees], ["Location", a.country], ["Fit score", a.score != null ? String(Math.round(a.score)) : ""], ["Signal score", a.signalScore != null ? `${Math.round(a.signalScore)}/100` : ""]]
            .filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="rounded-lg border border-slate-200 px-3 py-2 min-w-0">
                <p className="text-[11px] text-slate-500">{k}</p>
                <p className="text-[13px] font-semibold text-slate-800 truncate">{v}</p>
              </div>
            ))}
        </div>
      )}
      <InfoBlock icon={Zap} title="Signals" empty="No buying signals for this account yet.">
        {brief.signals.map((s, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[13px]"><Badge tone="green">{s.label}</Badge><span className="text-slate-700 leading-snug">{s.detail}</span></li>
        ))}
      </InfoBlock>
      <InfoBlock icon={Newspaper} title="News" empty="No recent news found for this account.">
        {brief.news.map((n, i) => (
          <li key={i} className="text-[13px] leading-snug">
            {n.url ? <a href={n.url} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-800 hover:text-[#8B2E3A]">{n.title}</a> : <span className="font-medium text-slate-800">{n.title}</span>}
            <span className="block text-[11.5px] text-slate-500">{[n.source, n.publishedAt ? longWhen(n.publishedAt) : ""].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </InfoBlock>
      <InfoBlock icon={Cpu} title="Tech stack" empty="No tech stack on record for this account.">
        {brief.tech.length > 0 && <li className="flex flex-wrap gap-1.5">{brief.tech.map((t) => <Badge key={t} tone="slate">{t}</Badge>)}</li>}
      </InfoBlock>
      {brief.demo && <DemoNote>Sample account information</DemoNote>}
    </div>
  );
}

function InfoBlock({ icon: Icon, title, empty, children }: { icon: typeof Mic; title: string; empty: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <div>
      <p className="text-[13px] font-bold text-slate-900 flex items-center gap-2 mb-2"><Icon size={15} className="text-slate-500" />{title}</p>
      {items.length ? <ul className="space-y-2">{children}</ul> : <p className="text-[12.5px] text-slate-500">{empty}</p>}
    </div>
  );
}

const KIND_ICON: Record<Interaction["kind"], typeof Mic> = { email: Mail, reply: MessageSquare, linkedin: Share2, call: Phone, meeting: CalendarCheck };
const KIND_TONE: Record<Interaction["kind"], string> = {
  email: "bg-blue-50 text-blue-600", reply: "bg-emerald-50 text-emerald-600", linkedin: "bg-sky-50 text-sky-700", call: "bg-orange-50 text-orange-600", meeting: "bg-violet-50 text-violet-600",
};

function HistoryPanel({ items }: { items: Interaction[] }) {
  if (items.length === 0) return <EmptyPanel text="No emails, LinkedIn activity or calls with this contact yet." />;
  return (
    <ul className="space-y-3 pr-1">
      {items.map((it, i) => {
        const Icon = KIND_ICON[it.kind];
        return (
          <li key={i} className="flex items-start gap-3">
            <span className={cx("w-8 h-8 rounded-lg grid place-items-center shrink-0", KIND_TONE[it.kind])}><Icon size={15} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-slate-800 leading-snug break-words">{it.title}</p>
              {it.detail && <p className="text-[12px] text-slate-500 leading-snug mt-0.5 break-words">{it.detail}</p>}
            </div>
            <span className="text-[11.5px] text-slate-400 whitespace-nowrap">{when(it.at)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function ScriptPanel({ brief, onCopy }: { brief: Brief | null; onCopy: (t: string) => void }) {
  if (!brief) return <EmptyPanel text="No script available." />;
  return (
    <div className="pr-1">
      <div className="flex items-center justify-between gap-3 mb-3">
        <p className="text-[14px] font-bold text-slate-900">{brief.script.name}</p>
        <button type="button" onClick={() => onCopy(brief.script.body)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"><Copy size={13} />Copy</button>
      </div>
      <div className="rounded-xl bg-slate-50 border border-slate-100 p-4 text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-wrap">{brief.script.body}</div>
      {brief.script.sample && <p className="mt-2 text-[11.5px] text-slate-500">Default cold call script. Add a cold call template in Templates to use your own.</p>}
    </div>
  );
}

function QueueRow({ c, rank, selected, onSelect, onCall, onSkip, onRemove, onView }: {
  c: QueueContact; rank: number; selected: boolean; onSelect: () => void; onCall: () => void; onSkip: () => void; onRemove: () => void; onView: () => void;
}) {
  return (
    <li className={cx("flex items-center gap-2.5 px-2 py-2.5 rounded-lg cursor-pointer", selected ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")} onClick={onSelect}>
      <span className="w-5 text-center text-[13px] font-semibold text-slate-500 shrink-0">{rank}</span>
      <Avatar name={c.name} size={36} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-slate-800 truncate">{c.name}</p>
        <p className="text-[11.5px] text-slate-500 truncate" title={c.why}>{[c.title, c.company].filter(Boolean).join(" | ") || c.why}</p>
      </div>
      <IntentChip intent={c.intent} />
      <button type="button" aria-label={`Call ${c.name}`} title={`Call ${c.name}`} onClick={(e) => { e.stopPropagation(); onCall(); }}
        className="w-8 h-8 rounded-full bg-rose-50 text-[#E5484D] grid place-items-center hover:bg-rose-100 shrink-0"><Phone size={14} /></button>
      <span onClick={(e) => e.stopPropagation()}>
        <Kebab items={[{ label: "View contact", onClick: onView }, { label: "Skip for now", onClick: onSkip }, { label: "Remove from today's queue", onClick: onRemove, danger: true }]} />
      </span>
    </li>
  );
}

function EmptyQueue({ onKeypad }: { onKeypad: () => void }) {
  return (
    <div className="py-6 px-3 text-center">
      <p className="text-[13.5px] font-semibold text-slate-700">No contacts with phone numbers yet</p>
      <p className="text-[12.5px] text-slate-500 mt-1 leading-relaxed">Your queue is built from leads with a phone number and contacts in Meeting Details, ranked by intent.</p>
      <button type="button" onClick={onKeypad} className="mt-3 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Grid3x3 size={14} />Dial a number</button>
    </div>
  );
}

function FullQueueModal({ rows, actor, sample, onClose, onCall, onSelect, onSkip, onRemove, onView, flash }: {
  rows: QueueContact[]; actor: string; sample: boolean; onClose: () => void; onCall: (c: QueueContact) => void; onSelect: (c: QueueContact) => void;
  onSkip: (id: string) => void; onRemove: (id: string) => void; onView: (c: QueueContact) => void; flash: (m: string, t?: "slate" | "red" | "green") => void;
}) {
  const [q, setQ] = useState("");
  const [intent, setIntent] = useState("All");
  const [saving, setSaving] = useState(false);
  const shown = rows.filter((c) => (intent === "All" || c.intent === intent) && `${c.name} ${c.company} ${c.title}`.toLowerCase().includes(q.trim().toLowerCase()));
  const saveList = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/sdr/dialer/setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, title: `Calling queue ${new Date().toISOString().slice(0, 10)}`, contacts: rows.map((c) => ({ name: c.name, number: c.phone, role: c.title, company: c.company })) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash(j.error || "Couldn't save the list. Try again.", "red"); else flash(`Saved ${j.added} contacts as a contact list.`, "green");
    } catch { flash("Couldn't save the list. Try again.", "red"); } finally { setSaving(false); }
  };
  return (
    <Modal title={`Today's calling queue (${rows.length})`} subtitle="Ranked by follow-ups due, replies, account signals and fit." onClose={onClose} width={760}
      footer={rows.length > 0 ? <button type="button" disabled={saving} onClick={() => void saveList()} className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><ListChecks size={14} />{saving ? "Saving..." : "Save as contact list"}</button> : undefined}>
      {sample ? (
        <p className="py-6 text-center text-[13px] text-slate-500">Your queue is built from leads with a phone number and contacts in Meeting Details.</p>
      ) : (
        <>
          <div className="flex items-center gap-2 flex-wrap mb-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, company or title"
              className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
            <Dropdown value={intent} options={["All", "High Intent", "Priority", "Normal"]} onChange={setIntent} className="w-[140px]" />
          </div>
          {shown.length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">No matching contacts.</p> : (
            <ul className="divide-y divide-slate-100">
              {shown.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2.5 cursor-pointer hover:bg-slate-50 rounded-lg px-2" onClick={() => onSelect(c)}>
                  <span className="w-6 text-center text-[13px] font-semibold text-slate-500">{rows.indexOf(c) + 1}</span>
                  <Avatar name={c.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-slate-800 truncate">{c.name}<span className="font-normal text-slate-500">{c.title || c.company ? ` · ${[c.title, c.company].filter(Boolean).join(" | ")}` : ""}</span></p>
                    <p className="text-[11.5px] text-slate-500 truncate">{c.why}{c.client ? ` · ${c.client}` : ""}</p>
                  </div>
                  <IntentChip intent={c.intent} />
                  <button type="button" aria-label={`Call ${c.name}`} onClick={(e) => { e.stopPropagation(); onCall(c); }} className="w-8 h-8 rounded-full bg-rose-50 text-[#E5484D] grid place-items-center hover:bg-rose-100"><Phone size={14} /></button>
                  <span onClick={(e) => e.stopPropagation()}>
                    <Kebab items={[{ label: "View contact", onClick: () => onView(c) }, { label: "Skip for now", onClick: () => onSkip(c.id) }, { label: "Remove from today's queue", onClick: () => onRemove(c.id), danger: true }]} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}

function ContactModal({ c, onClose, onCall, flash, accountsBase = "/accounts" }: { c: QueueContact; onClose: () => void; onCall: () => void; flash: (m: string) => void; accountsBase?: string }) {
  const rows: Array<[string, React.ReactNode]> = [
    ["Title", c.title], ["Company", c.company], ["Email", c.email ? <a href={`mailto:${c.email}`} className="text-blue-600 hover:underline">{c.email}</a> : ""],
    ["Phone", c.phone], ["LinkedIn", c.linkedin ? <a href={c.linkedin} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline break-all">{c.linkedin}</a> : ""],
    ["Client", c.client], ["Website", c.domain], ["Why in queue", c.why],
  ];
  return (
    <Modal title={c.name} subtitle={[c.title, c.company].filter(Boolean).join(" | ")} onClose={onClose} width={480}
      footer={<>
        {c.domain && <Link href={`${accountsBase}/${encodeURIComponent(c.domain)}`} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">View account <ArrowRight size={13} /></Link>}
        {c.phone && <button type="button" onClick={() => void navigator.clipboard?.writeText(c.phone).then(() => flash("Number copied."))} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><Copy size={13} />Copy number</button>}
        <button type="button" onClick={onCall} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[13px] font-semibold"><Phone size={14} />Call</button>
      </>}>
      <div className="flex items-center gap-3 mb-4"><Avatar name={c.name} size={48} /><IntentChip intent={c.intent} /></div>
      <dl className="divide-y divide-slate-100">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-4 py-2 text-[13px]"><dt className="w-[110px] shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 text-slate-800">{v}</dd></div>
        ))}
      </dl>
    </Modal>
  );
}

function FollowUpModal({ contact, actor, onClose, onSaved, flash }: { contact: QueueContact; actor: string; onClose: () => void; onSaved: () => void; flash: (m: string, t?: "slate" | "red" | "green") => void }) {
  const tomorrow = istDayKey(Date.now() + 86_400_000);
  const [title, setTitle] = useState(`Follow-up call with ${contact.name}`);
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState("10:00");
  const [priority, setPriority] = useState("Medium");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!title.trim() || !date) return;
    setSaving(true);
    const dueAt = new Date(`${date}T${time || "10:00"}:00`).toISOString();
    try {
      const r = await fetch("/api/sdr/tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, title: title.trim(), type: "call", priority: priority.toLowerCase(), dueAt, relatedCompany: contact.company, relatedContact: contact.name, relatedDomain: contact.domain, projectId: contact.projectId, description: contact.phone ? `Call ${contact.phone}` : "" }),
      });
      if (r.ok) { flash("Follow-up added to your Tasks.", "green"); onSaved(); return; }
      if (r.status !== 404 && r.status !== 405) { const j = await r.json().catch(() => ({})); flash(j.error || "Couldn't schedule the follow-up. Try again.", "red"); return; }
      if (!contact.phone) { flash("Couldn't schedule the follow-up. This contact has no phone number.", "red"); return; }
      const f = await fetch("/api/sdr/dialer/disposition", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, number: contact.phone, contactName: contact.name, client: contact.client, nextStep: title.trim(), nextStepAt: dueAt }),
      });
      if (!f.ok) { const j = await f.json().catch(() => ({})); flash(j.error || "Couldn't schedule the follow-up. Try again.", "red"); return; }
      flash("Follow-up saved. It will appear as Priority in your queue on the due date.", "green");
      onSaved();
    } catch { flash("Couldn't schedule the follow-up. Try again.", "red"); } finally { setSaving(false); }
  };
  return (
    <Modal title="Schedule follow-up" subtitle={`${contact.name}${contact.company ? ` · ${contact.company}` : ""}`} onClose={onClose} width={460}
      footer={<>
        <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="button" disabled={saving || !title.trim() || !date} onClick={() => void submit()} className="h-9 px-4 rounded-lg text-white text-[13px] font-semibold disabled:opacity-50" style={{ background: BRAND }}>{saving ? "Saving..." : "Schedule"}</button>
      </>}>
      <label className="block text-[12.5px] font-semibold text-slate-700">Task</label>
      <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1.5 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15" />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[12.5px] font-semibold text-slate-700">Date</label>
          <input type="date" value={date} min={istDayKey(Date.now())} onChange={(e) => setDate(e.target.value)} className="mt-1.5 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px]" />
        </div>
        <div>
          <label className="block text-[12.5px] font-semibold text-slate-700">Time</label>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1.5 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13px]" />
        </div>
      </div>
      <label className="block mt-3 text-[12.5px] font-semibold text-slate-700">Priority</label>
      <div className="mt-1.5 flex gap-2">
        {["High", "Medium", "Low"].map((p) => (
          <button key={p} type="button" onClick={() => setPriority(p)} className={cx("h-9 px-4 rounded-lg border text-[12.5px] font-semibold", priority === p ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{p}</button>
        ))}
      </div>
    </Modal>
  );
}

type SetupData = {
  lists?: Array<{ list_id: string; title: string; total_contacts: number; assigned_contacts: number; created_at: string }>;
  numbers?: Array<{ name: string; number: string; pinned: boolean }>;
  users?: Array<{ name: string; email: string; phone: string; active: boolean; status: string; numbers: string[] }>;
  demo?: boolean; configured?: boolean; error?: string;
};

function SetupModal({ kind, setKind, actor, queue, flash, onClose }: {
  kind: "lists" | "numbers" | "users"; setKind: (k: "lists" | "numbers" | "users") => void; actor: string; queue: QueueContact[];
  flash: (m: string, t?: "slate" | "red" | "green") => void; onClose: () => void;
}) {
  const [data, setData] = useState<SetupData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/sdr/dialer/setup?actor=${encodeURIComponent(actor)}&kind=${kind}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      setData(r.ok ? j : { error: j.error || "Couldn't load dialer settings. Try again." });
    } catch { setData({ error: "Couldn't load dialer settings. Try again." }); } finally { setLoading(false); }
  }, [actor, kind]);
  useEffect(() => { void load(); }, [load]);

  const saveQueue = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/sdr/dialer/setup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, title: `Calling queue ${new Date().toISOString().slice(0, 10)}`, contacts: queue.map((c) => ({ name: c.name, number: c.phone, role: c.title, company: c.company })) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash(j.error || "Couldn't save the list. Try again.", "red"); return; }
      flash(`Saved ${j.added} contacts as a contact list.`, "green");
      void load();
    } catch { flash("Couldn't save the list. Try again.", "red"); } finally { setSaving(false); }
  };

  const tabs: Array<{ key: "lists" | "numbers" | "users"; label: string }> = [{ key: "lists", label: "Contact lists" }, { key: "numbers", label: "Virtual numbers" }, { key: "users", label: "Users" }];
  return (
    <Modal title="Dialer setup" subtitle="Your calling line, numbers and contact lists." onClose={onClose} width={640}>
      <Tabs tabs={tabs} value={kind} onChange={(k) => setKind(k as "lists" | "numbers" | "users")} className="mb-4" />
      {loading ? (
        <div className="py-10 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
      ) : data?.error ? (
        <p className="py-6 text-center text-[13px] text-rose-600">{data.error}</p>
      ) : data?.demo ? (
        <p className="py-6 text-center text-[13px] text-slate-500">This is a sample workspace, so no calling line is connected.</p>
      ) : data?.configured === false ? (
        <p className="py-6 text-center text-[13px] text-slate-500">Calling isn&apos;t set up for this workspace yet. Ask your admin to set up the Dialer.</p>
      ) : kind === "lists" ? (
        <>
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="text-[12.5px] text-slate-500">{(data?.lists || []).length} list{(data?.lists || []).length === 1 ? "" : "s"} on your line</p>
            <button type="button" disabled={saving || queue.length === 0} onClick={() => void saveQueue()} title={queue.length === 0 ? "Your queue is empty" : "Save today's queue as a contact list"}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-white text-[12.5px] font-semibold disabled:opacity-50" style={{ background: BRAND }}>
              <ListChecks size={14} />{saving ? "Saving..." : "Save queue as list"}
            </button>
          </div>
          {(data?.lists || []).length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">No contact lists yet.</p> : (
            <ul className="divide-y divide-slate-100">
              {(data?.lists || []).map((l) => (
                <li key={l.list_id} className="flex items-center gap-3 py-2.5">
                  <span className="w-9 h-9 rounded-lg bg-slate-100 text-slate-500 grid place-items-center"><ListChecks size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-slate-800 truncate">{l.title}</p>
                    <p className="text-[11.5px] text-slate-500">{l.total_contacts} contacts · created {longWhen(l.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : kind === "numbers" ? (
        (data?.numbers || []).length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">No virtual numbers are assigned to your line yet. Ask your admin to assign one.</p> : (
          <ul className="divide-y divide-slate-100">
            {(data?.numbers || []).map((n) => (
              <li key={n.number} className="flex items-center gap-3 py-2.5">
                <span className="w-9 h-9 rounded-lg bg-slate-100 text-slate-500 grid place-items-center"><Hash size={16} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-800">{n.number}</p>
                  <p className="text-[11.5px] text-slate-500">{n.name || "Virtual number"}</p>
                </div>
                {n.pinned && <Badge tone="green">Your caller ID</Badge>}
              </li>
            ))}
          </ul>
        )
      ) : (
        (data?.users || []).length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">Your calling seat isn&apos;t set up yet. Ask your admin to add you as a Dialer user.</p> : (
          <ul className="divide-y divide-slate-100">
            {(data?.users || []).map((u) => (
              <li key={u.email} className="flex items-center gap-3 py-2.5">
                <Avatar name={u.name} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-800 truncate">{u.name}</p>
                  <p className="text-[11.5px] text-slate-500 truncate">{u.email}{u.phone ? ` · ${u.phone}` : ""}{u.numbers.length ? ` · ${u.numbers.join(", ")}` : ""}</p>
                </div>
                <Badge tone={u.active ? "green" : "slate"} dot>{u.active ? "Active" : "Inactive"}</Badge>
              </li>
            ))}
          </ul>
        )
      )}
    </Modal>
  );
}
