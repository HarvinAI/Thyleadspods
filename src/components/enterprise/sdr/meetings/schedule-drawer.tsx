"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase, Building2, CalendarCheck2, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, ChevronUp, FileText, Info,
  Loader2, Megaphone, Phone, Send, User, Users, Video, Link2, Globe2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import {
  CloseButton, Combo, Dropdown, ErrorText, FieldLabel, Modal, Portal, inputCls,
} from "@/components/enterprise/sdr/meetings/ui";
import {
  DAY, INDUSTRIES, PLATFORMS, SOURCES, fmtLong, hm, toMeeting, tzLabel, tzName, ymd,
  type Ae, type ApiMeeting, type Meeting,
} from "@/components/enterprise/sdr/meetings/meeting-utils";

export type DrawerMode = "create" | "edit" | "reschedule";

type Form = {
  projectId: string; account: string; industry: string; leadName: string; title: string; email: string; phone: string;
  source: string; campaign: string; aeEmail: string; notes: string; platform: string; link: string;
};

type Errors = Partial<Record<keyof Form | "slot", string>>;

const SLOT_MINUTES = Array.from({ length: 18 }, (_, i) => 9 * 60 + i * 30);
const NOTES_MAX = 500;

function businessDays(now: number, offset: number): number[] {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const out: number[] = [];
  let skip = offset * 5;
  let t = d.getTime();
  while (out.length < 5) {
    const dow = new Date(t).getDay();
    if (dow !== 0 && dow !== 6) {
      if (skip > 0) skip--;
      else out.push(t);
    }
    t += DAY;
  }
  return out;
}

function offsetFor(now: number, at: number): number {
  if (!at || at < now) return 0;
  for (let o = 0; o < 26; o++) {
    const days = businessDays(now, o);
    if (at < days[4] + DAY) return o;
  }
  return 0;
}

function rangeLabel(days: number[]): string {
  const a = new Date(days[0]);
  const b = new Date(days[days.length - 1]);
  const left = a.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const right = a.getMonth() === b.getMonth()
    ? `${b.getDate()}, ${b.getFullYear()}`
    : b.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return a.getMonth() === b.getMonth() ? `${left} – ${a.toLocaleDateString("en-US", { month: "short" })} ${right}` : `${left} – ${right}`;
}

function emptyForm(projectId: string): Form {
  return { projectId, account: "", industry: "", leadName: "", title: "", email: "", phone: "", source: "Outbound", campaign: "", aeEmail: "", notes: "", platform: "Google Meet", link: "" };
}

function formFrom(m: Meeting, fallbackProject: string): Form {
  const generated = /^https:\/\/meet\.google\.com\/(demo-|[a-z]{3}-[a-z]{4}-[a-z]{3}$)/.test(m.link);
  return {
    projectId: m.projectId || fallbackProject, account: m.company, industry: m.industry, leadName: m.prospect, title: m.title, email: m.email,
    phone: m.phone, source: m.source || "Outbound", campaign: m.campaign, aeEmail: m.aeEmail, notes: m.notes.slice(0, NOTES_MAX),
    platform: m.platform || "Google Meet", link: generated ? "" : m.link,
  };
}

function validate(f: Form, slot: number): Errors {
  const e: Errors = {};
  if (!f.account.trim()) e.account = "Enter the account name";
  if (!f.industry.trim()) e.industry = "Choose an industry";
  if (!f.leadName.trim()) e.leadName = "Enter the lead's name";
  if (!f.title.trim()) e.title = "Enter the lead's title";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = f.email.trim() ? "Enter a valid email" : "Enter the lead's email";
  if (f.phone.trim() && !/^[0-9 ()+-]{6,30}$/.test(f.phone.trim())) e.phone = "Enter a valid phone number";
  if (!f.source) e.source = "Choose a source";
  if (!f.aeEmail) e.aeEmail = "Select the AE who will take this meeting";
  if (f.link.trim() && !/^https?:\/\/\S+$/i.test(f.link.trim())) e.link = "Enter a full link starting with https://";
  if (!slot) e.slot = "Pick a time slot";
  return e;
}

function Step({ n, label, state, onClick }: { n: number; label: string; state: "done" | "active" | "todo"; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2.5 min-w-0 group">
      <span className={cx("w-8 h-8 rounded-full grid place-items-center text-[13px] font-bold shrink-0 transition-colors",
        state === "active" ? "bg-[#C94C1E] text-white" : state === "done" ? "bg-[#FCE6DB] text-[#C94C1E]" : "bg-slate-100 text-slate-500")}>
        {state === "done" ? <Check size={15} strokeWidth={3} /> : n}
      </span>
      <span className={cx("text-[13.5px] truncate", state === "active" ? "font-semibold text-slate-900" : state === "done" ? "font-medium text-slate-700" : "text-slate-500 group-hover:text-slate-700")}>{label}</span>
    </button>
  );
}

function SummaryRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-100 grid place-items-center text-slate-500 shrink-0"><Icon size={16} /></span>
      <div className="min-w-0">
        <p className="text-[12px] text-slate-500">{label}</p>
        <div className="text-[14px] font-semibold text-slate-900 break-words">{children}</div>
      </div>
    </div>
  );
}

function Confetti() {
  const bits = [
    { l: 12, t: 30, c: "#8B5CF6", r: 30 }, { l: 22, t: 12, c: "#F97316", r: -20 }, { l: 30, t: 52, c: "#3B82F6", r: 60 },
    { l: 8, t: 62, c: "#F59E0B", r: -40 }, { l: 40, t: 6, c: "#14B8A6", r: 10 }, { l: 62, t: 6, c: "#14B8A6", r: -30 },
    { l: 70, t: 30, c: "#F97316", r: 45 }, { l: 78, t: 18, c: "#3B82F6", r: -60 }, { l: 74, t: 54, c: "#C026D3", r: 20 },
    { l: 88, t: 42, c: "#14B8A6", r: -10 }, { l: 92, t: 66, c: "#8B5CF6", r: 70 }, { l: 18, t: 80, c: "#22C55E", r: -15 },
  ];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-6 h-28" aria-hidden>
      {bits.map((b, i) => (
        <span key={i} className="absolute w-[7px] h-[12px] rounded-[2px] sdr-confetti"
          style={{ left: `${b.l}%`, top: `${b.t}%`, background: b.c, transform: `rotate(${b.r}deg)`, animationDelay: `${i * 40}ms` }} />
      ))}
      <style>{`@keyframes sdrConfetti{0%{opacity:0;translate:0 -14px}60%{opacity:1}100%{opacity:1;translate:0 0}}.sdr-confetti{animation:sdrConfetti .7s ease-out both}`}</style>
    </div>
  );
}

export default function ScheduleDrawer({
  mode, meeting, aes, projects, meetings, actor, now, onClose, onSaved, onView, toast,
}: {
  mode: DrawerMode;
  meeting: Meeting | null;
  aes: Ae[];
  projects: Array<{ id: string; clientName: string }>;
  meetings: Meeting[];
  actor: string;
  now: number;
  onClose: () => void;
  onSaved: (m: Meeting, mode: DrawerMode) => void;
  onView: (key: string) => void;
  toast: (kind: "ok" | "err", text: string) => void;
}) {
  const firstProject = projects[0]?.id || "";
  const [form, setForm] = useState<Form>(() => (meeting ? formFrom(meeting, firstProject) : emptyForm(firstProject)));
  const [slot, setSlot] = useState<number>(() => (meeting && mode === "edit" ? meeting.at : 0));
  const [week, setWeek] = useState(() => (meeting ? offsetFor(now, meeting.at) : 0));
  const [errors, setErrors] = useState<Errors>({});
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Meeting | null>(null);
  const [platformOpen, setPlatformOpen] = useState(false);
  const [accountHits, setAccountHits] = useState<Array<{ company: string; industry: string; domain: string }>>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLInputElement>(null);
  const tz = tzLabel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !confirming && !done) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, done, onClose]);

  useEffect(() => {
    const q = form.account.trim();
    if (!actor || q.length < 2) { setAccountHits([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/sdr/meetings?actor=${encodeURIComponent(actor)}&accounts=${encodeURIComponent(q)}`, { cache: "no-store", signal: ctl.signal });
        if (!r.ok) return;
        const j = await r.json();
        setAccountHits(Array.isArray(j.accounts) ? j.accounts : []);
      } catch { }
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [form.account, actor]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const accountOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const h of accountHits) if (h.company && !seen.has(h.company)) seen.set(h.company, h.industry || "");
    for (const m of meetings) if (m.real && m.company && !seen.has(m.company)) seen.set(m.company, m.industry || "");
    return Array.from(seen.entries()).map(([value, hint]) => ({ value, hint }));
  }, [accountHits, meetings]);

  const industryOptions = useMemo(() => {
    const all = new Set<string>(INDUSTRIES);
    for (const m of meetings) if (m.industry) all.add(m.industry);
    return Array.from(all).map((value) => ({ value }));
  }, [meetings]);

  const campaignOptions = useMemo(() => {
    const all = new Set<string>();
    for (const m of meetings) if (m.campaign) all.add(m.campaign);
    return Array.from(all).sort().map((value) => ({ value }));
  }, [meetings]);

  const days = useMemo(() => businessDays(now, week), [now, week]);

  const busy = useMemo(() => {
    const out: number[] = [];
    if (!form.aeEmail) return out;
    for (const m of meetings) {
      if (!m.real || m.sdrState === "cancelled" || !m.at) continue;
      if (meeting && m.key === meeting.key) continue;
      if (m.aeEmail === form.aeEmail) out.push(m.at);
    }
    return out;
  }, [meetings, form.aeEmail, meeting]);

  const [gcal, setGcal] = useState<{ ae: string; from: number; connected: boolean; busy: Array<{ start: number; end: number }>; error: string } | null>(null);
  const rangeFrom = days[0] || 0;
  const rangeTo = (days[days.length - 1] || 0) + DAY;
  useEffect(() => {
    if (!form.aeEmail || !rangeFrom) return;
    let off = false;
    const qs = new URLSearchParams({ actor, ae: form.aeEmail, from: String(rangeFrom), to: String(rangeTo) });
    fetch(`/api/sdr/meetings/ae-busy?${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) setGcal({ ae: form.aeEmail, from: rangeFrom, connected: !!j.connected, busy: Array.isArray(j.busy) ? j.busy : [], error: String(j.error || "") }); })
      .catch(() => { if (!off) setGcal({ ae: form.aeEmail, from: rangeFrom, connected: false, busy: [], error: "" }); });
    return () => { off = true; };
  }, [actor, form.aeEmail, rangeFrom, rangeTo]);
  const calBusy = useMemo(() => (gcal && gcal.ae === form.aeEmail && gcal.from === rangeFrom ? gcal.busy : []), [gcal, form.aeEmail, rangeFrom]);
  const inCalendar = (t: number) => calBusy.some((b) => b.start < t + 30 * 60_000 && b.end > t);
  const isBusy = (t: number) => busy.some((b) => Math.abs(b - t) < 30 * 60_000) || inCalendar(t);

  useEffect(() => {
    if (mode === "edit") return;
    setSlot((s) => (s && (busy.some((b) => Math.abs(b - s) < 30 * 60_000) || calBusy.some((b) => b.start < s + 30 * 60_000 && b.end > s)) ? 0 : s));
  }, [busy, calBusy, mode]);

  const ae = aes.find((a) => a.email === form.aeEmail) || null;
  const aeName = ae?.name || meeting?.aeName || "";
  const detailsOk = Object.keys(validate(form, 1)).length === 0;
  const step = !detailsOk ? 1 : !slot ? 2 : 3;

  function scrollTo(el: HTMLElement | null) {
    if (!el || !scroller.current) return;
    scroller.current.scrollTo({ top: el.offsetTop - 16, behavior: "smooth" });
  }

  function submit() {
    const e = validate(form, slot);
    setErrors(e);
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      if (first === "slot") scrollTo(timeRef.current);
      else {
        const el = document.getElementById(`sdr-mtg-${first}`);
        if (el) { scrollTo(el.parentElement); el.focus(); }
      }
      toast("err", "Please fill in the highlighted fields");
      return;
    }
    setConfirming(true);
  }

  async function confirm() {
    if (saving) return;
    const payload = {
      actor, projectId: form.projectId, account: form.account, industry: form.industry, leadName: form.leadName, title: form.title,
      email: form.email, phone: form.phone, source: form.source, campaign: form.campaign, aeEmail: form.aeEmail,
      date: ymd(slot), time: hm(slot), meetingAt: slot, durationMin: 30, notes: form.notes, platform: form.platform, link: form.link.trim(), tz: tzName(),
    };
    if (meeting && !meeting.real) {
      const local: Meeting = {
        ...meeting, company: form.account, industry: form.industry, prospect: form.leadName, title: form.title, email: form.email, phone: form.phone,
        source: form.source, campaign: form.campaign, aeEmail: form.aeEmail, aeName, notes: form.notes, platform: form.platform,
        link: form.link || meeting.link, at: slot, meetingAt: slot, meetingDate: ymd(slot), meetingTime: hm(slot),
        sdrState: mode === "reschedule" || meeting.sdrState === "cancelled" ? "rescheduled" : meeting.sdrState,
      };
      onSaved(local, mode);
      setConfirming(false);
      setDone(local);
      return;
    }
    setSaving(true);
    try {
      const r = await fetch("/api/sdr/meetings", {
        method: meeting ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(meeting ? { ...payload, projectId: meeting.projectId, id: meeting.id, action: mode === "reschedule" ? "reschedule" : "edit" } : payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.meeting) { toast("err", j.error || "Couldn't save the meeting. Please try again."); return; }
      const saved = toMeeting(j.meeting as ApiMeeting);
      onSaved(saved, mode);
      setConfirming(false);
      setDone(saved);
    } catch {
      toast("err", "Network error — the meeting wasn't saved");
    } finally {
      setSaving(false);
    }
  }

  const title = mode === "create" ? "Schedule a New Meeting" : mode === "reschedule" ? "Reschedule Meeting" : "Edit Meeting";
  const cta = mode === "create" ? "Create Meeting" : mode === "reschedule" ? "Reschedule" : "Save Changes";
  const aeOptions = aes.map((a) => ({ value: a.email, label: a.name }));
  if (meeting && meeting.aeEmail && !aes.some((a) => a.email === meeting.aeEmail) && meeting.real) {
    aeOptions.push({ value: meeting.aeEmail, label: meeting.aeName || meeting.aeEmail });
  }
  const aeInfo = (email: string) => aes.find((a) => a.email === email) || { email, name: meeting?.aeName || email, title: "Account Executive", pending: false };
  const linkPlaceholder = form.platform === "Google Meet" ? "Leave blank to generate a Google Meet link" : form.platform === "Phone Call" ? "Dial-in or phone number (optional)" : "https://…";

  return (
    <>
      <Portal>
        <aside role="dialog" aria-label={title}
          className="fixed top-0 right-0 bottom-0 z-[60] w-full max-w-[520px] bg-white border-l border-slate-200 shadow-[-12px_0_32px_rgba(15,23,42,0.10)] flex flex-col">
          <header className="px-7 pt-6 pb-0 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[20px] font-bold text-slate-900 tracking-tight">{title}</h2>
              <CloseButton onClick={onClose} />
            </div>
            <div className="mt-5 pb-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <Step n={1} label="Meeting Details" state={step === 1 ? "active" : "done"} onClick={() => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })} />
              <Step n={2} label="Find Time" state={step === 2 ? "active" : step > 2 ? "done" : "todo"} onClick={() => scrollTo(timeRef.current)} />
              <Step n={3} label="Confirm" state={step === 3 ? "active" : "todo"} onClick={submit} />
            </div>
          </header>

          <div ref={scroller} className="relative flex-1 overflow-y-auto px-7 pb-6">
            {mode === "reschedule" && meeting && (
              <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800">
                Currently {meeting.at ? fmtLong(meeting.at, meeting.durationMin) : "unscheduled"}. Pick a new slot below.
              </div>
            )}
            <h3 className="mt-5 text-[16px] font-bold text-slate-900">Account &amp; Prospect Details</h3>
            {projects.length > 1 && (
              <div className="mt-3">
                <FieldLabel required>Client workspace</FieldLabel>
                <Dropdown value={form.projectId} onChange={(v) => set("projectId", v)} options={projects.map((p) => ({ value: p.id, label: p.clientName }))} />
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3.5">
              <div>
                <FieldLabel required htmlFor="sdr-mtg-account">Account Name</FieldLabel>
                <Combo id="sdr-mtg-account" inputRef={accountRef} value={form.account} onChange={(v) => set("account", v)} options={accountOptions} placeholder="e.g. Acme Corp" error={!!errors.account}
                  onPick={(v) => {
                    const hit = accountHits.find((h) => h.company === v);
                    const known = hit?.industry || meetings.find((m) => m.company === v)?.industry || "";
                    if (known && !form.industry) set("industry", known);
                  }} />
                <ErrorText>{errors.account}</ErrorText>
              </div>
              <div>
                <FieldLabel required htmlFor="sdr-mtg-industry">Industry</FieldLabel>
                <Combo id="sdr-mtg-industry" value={form.industry} onChange={(v) => set("industry", v)} options={industryOptions} placeholder="Select industry" error={!!errors.industry} />
                <ErrorText>{errors.industry}</ErrorText>
              </div>
              <div>
                <FieldLabel required htmlFor="sdr-mtg-leadName">Lead Name</FieldLabel>
                <input id="sdr-mtg-leadName" value={form.leadName} onChange={(e) => set("leadName", e.target.value)} placeholder="Full name"
                  className={cx(inputCls, errors.leadName ? "border-rose-400" : "border-slate-200")} />
                <ErrorText>{errors.leadName}</ErrorText>
              </div>
              <div>
                <FieldLabel required htmlFor="sdr-mtg-title">Title</FieldLabel>
                <input id="sdr-mtg-title" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Head of Growth"
                  className={cx(inputCls, errors.title ? "border-rose-400" : "border-slate-200")} />
                <ErrorText>{errors.title}</ErrorText>
              </div>
              <div>
                <FieldLabel required htmlFor="sdr-mtg-email">Email</FieldLabel>
                <input id="sdr-mtg-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="name@company.com"
                  className={cx(inputCls, errors.email ? "border-rose-400" : "border-slate-200")} />
                <ErrorText>{errors.email}</ErrorText>
              </div>
              <div>
                <FieldLabel optional htmlFor="sdr-mtg-phone">Phone</FieldLabel>
                <input id="sdr-mtg-phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210"
                  className={cx(inputCls, errors.phone ? "border-rose-400" : "border-slate-200")} />
                <ErrorText>{errors.phone}</ErrorText>
              </div>
              <div>
                <FieldLabel required htmlFor="sdr-mtg-source">Source</FieldLabel>
                <Dropdown id="sdr-mtg-source" value={form.source} onChange={(v) => set("source", v)} options={SOURCES.map((s) => ({ value: s, label: s }))} error={!!errors.source} />
                <ErrorText>{errors.source}</ErrorText>
              </div>
              <div>
                <FieldLabel htmlFor="sdr-mtg-campaign">Campaign / Sequence</FieldLabel>
                <Combo id="sdr-mtg-campaign" value={form.campaign} onChange={(v) => set("campaign", v)} options={campaignOptions} placeholder="e.g. Q3 Outbound" />
              </div>
            </div>

            <div className="mt-6">
              <div className="flex items-center gap-1.5 mb-2">
                <h3 className="text-[16px] font-bold text-slate-900">Select AE<span className="text-rose-500"> *</span></h3>
                <span title="The account executive who will take this meeting. Only AEs in your company are listed." className="text-slate-400"><Info size={15} /></span>
              </div>
              {aeOptions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 px-4 py-3.5 text-[13px] text-slate-600">
                  No AEs in your workspace yet. <Link href="/profile?tab=aes" className="font-semibold text-[#C94C1E] hover:underline">Invite an AE</Link> to assign meetings.
                </div>
              ) : (
                <Dropdown id="sdr-mtg-aeEmail" value={form.aeEmail} onChange={(v) => set("aeEmail", v)} options={aeOptions} placeholder="Choose an AE" error={!!errors.aeEmail}
                  className="[&>button]:h-auto [&>button]:min-h-[60px] [&>button]:py-2.5"
                  render={(v) => {
                    const a = aeInfo(v);
                    return (
                      <span className="flex items-center gap-3 min-w-0">
                        <Avatar name={a.name} size={36} />
                        <span className="min-w-0">
                          <span className="block text-[14px] font-semibold text-slate-900 truncate">{a.name}</span>
                          <span className="block text-[12.5px] text-slate-500 truncate">{a.title}{a.pending ? " · invite pending" : ""}</span>
                        </span>
                      </span>
                    );
                  }} />
              )}
              <ErrorText>{errors.aeEmail}</ErrorText>
            </div>

            <div ref={timeRef} className="mt-6">
              <div className="flex items-baseline justify-between gap-3 mb-2">
                <h3 className="text-[16px] font-bold text-slate-900">Find a Time</h3>
                <span className="text-[11.5px] text-slate-500">30 min{tz ? ` · ${tz}` : ""}</span>
              </div>
              <div className={cx("rounded-xl border overflow-hidden", errors.slot ? "border-rose-300" : "border-slate-200")}>
                <div className="flex items-center justify-between px-2 py-2 border-b border-slate-200">
                  <button type="button" disabled={week === 0} onClick={() => setWeek((w) => Math.max(0, w - 1))} aria-label="Previous week"
                    className="w-8 h-8 rounded-lg border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-transparent"><ChevronLeft size={16} /></button>
                  <span className="text-[13.5px] font-semibold text-slate-800">{rangeLabel(days)}</span>
                  <button type="button" onClick={() => setWeek((w) => Math.min(25, w + 1))} aria-label="Next week"
                    className="w-8 h-8 rounded-lg border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50"><ChevronRight size={16} /></button>
                </div>
                <div className="grid grid-cols-5 divide-x divide-slate-100">
                  {days.map((d) => (
                    <div key={d} className="text-center py-2 border-b border-slate-100">
                      <p className="text-[13px] font-medium text-slate-800">{new Date(d).toLocaleDateString("en-US", { weekday: "short" })}</p>
                      <p className="text-[11.5px] text-slate-500">{new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>
                    </div>
                  ))}
                </div>
                <div className="max-h-[188px] overflow-y-auto">
                  <div className="grid grid-cols-5 divide-x divide-slate-100">
                    {days.map((d) => (
                      <div key={d} className="flex flex-col gap-2 p-1.5">
                        {SLOT_MINUTES.map((min) => {
                          const t = d + min * 60_000;
                          const past = t < now + 15 * 60_000;
                          const taken = isBusy(t);
                          const on = slot === t;
                          return (
                            <button key={min} type="button" disabled={(past || taken) && !on}
                              title={taken ? (inCalendar(t) ? `${aeName || "The AE"} is busy then in their calendar` : `${aeName || "The AE"} already has a meeting then`) : past ? "This time has passed" : undefined}
                              onClick={() => { setSlot(t); if (errors.slot) setErrors((e) => ({ ...e, slot: undefined })); }}
                              className={cx("h-8 rounded-md text-[11.5px] font-medium border transition-colors whitespace-nowrap",
                                on ? "bg-[#C94C1E] border-[#C94C1E] text-white" :
                                taken ? "bg-slate-50 border-slate-100 text-slate-300 line-through cursor-not-allowed" :
                                past ? "bg-white border-slate-100 text-slate-300 cursor-not-allowed" :
                                "bg-white border-slate-200 text-slate-700 hover:border-[#C94C1E] hover:text-[#C94C1E]")}>
                              {new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <ErrorText>{errors.slot}</ErrorText>
              {slot > 0 && <p className="mt-2 text-[12.5px] text-slate-600"><span className="font-semibold text-slate-800">Selected:</span> {fmtLong(slot)}</p>}
              {form.aeEmail && gcal?.ae === form.aeEmail && (
                gcal.connected ? (
                  <p className="mt-1 text-[11.5px] text-emerald-700 inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Showing {aeName || "this AE"}&apos;s live Google Calendar — greyed-out slots are busy{gcal.error ? ` (${gcal.error})` : ""}.</p>
                ) : (
                  <p className="mt-1 text-[11.5px] text-slate-500">{aeName || "This AE"} hasn&apos;t connected a calendar yet, so only their Harvin meetings are greyed out.</p>
                )
              )}
            </div>

            <div className="mt-6">
              <FieldLabel optional htmlFor="sdr-mtg-link">Meeting Link</FieldLabel>
              <input id="sdr-mtg-link" value={form.link} onChange={(e) => set("link", e.target.value)} placeholder={linkPlaceholder}
                className={cx(inputCls, errors.link ? "border-rose-400" : "border-slate-200")} />
              <ErrorText>{errors.link}</ErrorText>
            </div>

            <div className="mt-4">
              <FieldLabel optional htmlFor="sdr-mtg-notes">Additional Notes</FieldLabel>
              <textarea id="sdr-mtg-notes" value={form.notes} maxLength={NOTES_MAX} rows={3} onChange={(e) => set("notes", e.target.value.slice(0, NOTES_MAX))}
                placeholder="Add context for the AE (e.g., discussion points, prospect needs, etc.)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E] resize-y" />
              <p className="text-right text-[11.5px] text-slate-400">{form.notes.length}/{NOTES_MAX}</p>
            </div>
          </div>

          <footer className="shrink-0 border-t border-slate-200 px-7 py-4 bg-white">
            <p className="text-[14px] font-semibold text-slate-800 mb-2">Platform</p>
            <div className="flex items-center gap-3">
              <div className="relative flex-1 min-w-0">
                <button type="button" onClick={() => setPlatformOpen((o) => !o)} aria-haspopup="listbox"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 flex items-center justify-between gap-2 hover:border-slate-300">
                  <span className="truncate">{form.platform}</span>
                  {platformOpen ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronRight size={16} className="text-slate-500" />}
                </button>
                {platformOpen && (
                  <>
                    <div className="fixed inset-0 z-[61]" onClick={() => setPlatformOpen(false)} />
                    <div className="absolute bottom-full mb-1 left-0 right-0 z-[62] bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                      {PLATFORMS.map((p) => (
                        <button key={p} type="button" onClick={() => { set("platform", p); setPlatformOpen(false); }}
                          className={cx("w-full text-left px-3.5 py-2 text-[13.5px] hover:bg-slate-50", p === form.platform ? "font-semibold text-slate-900" : "text-slate-700")}>{p}</button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <button type="button" onClick={onClose} className="h-11 px-6 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={submit} className="h-11 px-6 rounded-xl bg-[#C94C1E] text-white text-[14px] font-semibold hover:bg-[#A93D18] shadow-sm whitespace-nowrap">{cta}</button>
            </div>
          </footer>
        </aside>
      </Portal>

      {confirming && (
        <Modal onClose={() => !saving && setConfirming(false)} width={680} z={100} label="Confirm Meeting Details">
          <div className="@container p-6">
            <div className="flex items-start gap-5">
              <span className="w-[76px] h-[76px] rounded-full bg-emerald-50 grid place-items-center text-emerald-600 shrink-0"><CalendarCheck2 size={34} strokeWidth={1.7} /></span>
              <div className="flex-1 min-w-0 pt-1">
                <h3 className="text-[21px] font-bold text-slate-900">Confirm Meeting Details</h3>
                <p className="text-[13.5px] text-slate-500 mt-1 leading-relaxed">Review the details below before {mode === "create" ? "scheduling" : "saving"}. The meeting will be added to your meetings list and assigned to {aeName || "the AE"}.</p>
              </div>
              <CloseButton onClick={() => !saving && setConfirming(false)} className="-mt-1 -mr-1" />
            </div>
            <div className="mt-5 grid grid-cols-1 @min-[560px]:grid-cols-2 gap-3">
              <section className="rounded-xl border border-slate-200 px-4 py-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[14.5px] font-bold text-slate-900">Account &amp; Prospect</h4>
                  <button type="button" onClick={() => { setConfirming(false); setTimeout(() => { scroller.current?.scrollTo({ top: 0, behavior: "smooth" }); accountRef.current?.focus(); }, 50); }}
                    className="text-[13px] font-semibold text-blue-600 hover:underline">Edit</button>
                </div>
                <SummaryRow icon={Building2} label="Account">{form.account}</SummaryRow>
                <SummaryRow icon={Briefcase} label="Industry">{form.industry}</SummaryRow>
                <SummaryRow icon={User} label="Lead">
                  {form.leadName}
                  <span className="block text-[12.5px] font-normal text-slate-500">{form.title}</span>
                  <span className="block text-[12.5px] font-normal text-slate-500 break-all">{form.email}</span>
                  {form.phone && <span className="block text-[12.5px] font-normal text-slate-500">{form.phone}</span>}
                </SummaryRow>
                <SummaryRow icon={Send} label="Source">{form.source}</SummaryRow>
                {form.campaign && <SummaryRow icon={Megaphone} label="Campaign / Sequence">{form.campaign}</SummaryRow>}
              </section>
              <section className="rounded-xl border border-slate-200 px-4 py-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[14.5px] font-bold text-slate-900">Meeting Details</h4>
                  <button type="button" onClick={() => { setConfirming(false); setTimeout(() => scrollTo(timeRef.current), 50); }}
                    className="text-[13px] font-semibold text-blue-600 hover:underline">Edit</button>
                </div>
                <SummaryRow icon={CalendarDays} label="Date & Time">{fmtLong(slot)}</SummaryRow>
                <SummaryRow icon={Users} label="Assigned AE">
                  {aeName}
                  <span className="block text-[12.5px] font-normal text-slate-500">{ae?.title || "Account Executive"}</span>
                </SummaryRow>
                <SummaryRow icon={form.platform === "Phone Call" ? Phone : form.platform === "Other link" ? Globe2 : Video} label="Meeting Type">
                  {form.platform === "Phone Call" ? "Phone Call" : `Video Call (${form.platform})`}
                  {form.link.trim() ? <span className="block text-[12.5px] font-normal text-slate-500 break-all">{form.link.trim()}</span>
                    : form.platform === "Google Meet" && !meeting?.link ? <span className="block text-[12.5px] font-normal text-slate-500">A Google Meet link will be generated</span> : null}
                </SummaryRow>
                {form.notes.trim() && <SummaryRow icon={FileText} label="Additional Notes"><span className="font-medium whitespace-pre-wrap">{form.notes.trim()}</span></SummaryRow>}
              </section>
            </div>
            <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-100 px-4 py-3 text-[13px] text-emerald-800">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-px" />
              <span>{aeName || "The AE"} will see this meeting in Harvin straight away. Calendar invites aren&apos;t sent automatically yet — share the meeting link with {form.leadName || "the prospect"}.</span>
            </div>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" disabled={saving} onClick={() => setConfirming(false)} className="h-11 px-7 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Back</button>
              <button type="button" disabled={saving} onClick={confirm}
                className="h-11 px-6 rounded-xl bg-[#C94C1E] text-white text-[14px] font-semibold hover:bg-[#A93D18] shadow-sm inline-flex items-center gap-2 disabled:opacity-70">
                {saving && <Loader2 size={16} className="animate-spin" />}
                {mode === "create" ? "Confirm & Schedule" : mode === "reschedule" ? "Confirm & Reschedule" : "Save Changes"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {done && (
        <Modal onClose={onClose} width={540} z={100} label="Meeting Scheduled">
          <div className="relative px-8 pt-8 pb-7 text-center">
            <CloseButton onClick={onClose} className="absolute right-4 top-4" />
            <Confetti />
            <span className="relative mx-auto w-[96px] h-[96px] rounded-full bg-emerald-50 grid place-items-center text-emerald-600"><CalendarCheck2 size={44} strokeWidth={1.6} /></span>
            <h3 className="mt-5 text-[26px] font-bold text-slate-900 tracking-tight">{mode === "create" ? "Meeting Scheduled!" : mode === "reschedule" ? "Meeting Rescheduled!" : "Meeting Updated!"}</h3>
            <p className="mt-1.5 text-[14.5px] text-slate-600 leading-relaxed">
              Your meeting with {done.prospect}{done.company ? ` from ${done.company}` : ""} has been {mode === "edit" ? "updated" : "added to your meetings list"}.
            </p>
            <div className="mt-5 rounded-xl bg-slate-50 px-5 py-4 text-left space-y-2.5">
              <p className="flex items-start gap-3 text-[14px] text-slate-800"><CalendarDays size={17} className="text-slate-500 shrink-0 mt-0.5" />{fmtLong(done.at, done.durationMin)}</p>
              <p className="flex items-start gap-3 text-[14px] text-slate-800"><Users size={17} className="text-slate-500 shrink-0 mt-0.5" />With: {done.prospect}{done.title ? ` (${done.title})` : ""}</p>
              <p className="flex items-start gap-3 text-[14px] text-slate-800"><Building2 size={17} className="text-slate-500 shrink-0 mt-0.5" />Account: {done.company}</p>
              <p className="flex items-start gap-3 text-[14px] text-slate-800"><Users size={17} className="text-slate-500 shrink-0 mt-0.5" />AE: {done.aeName || aeName}</p>
              {done.link && done.real && <p className="flex items-start gap-3 text-[14px] text-slate-800 min-w-0"><Link2 size={17} className="text-slate-500 shrink-0 mt-0.5" /><span className="break-all">{done.link}</span></p>}
            </div>
            <div className="mt-6 flex justify-center gap-3">
              <button type="button" onClick={() => { onView(done.key); onClose(); }} className="h-11 w-40 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-800 hover:bg-slate-50">View Meeting</button>
              <button type="button" onClick={onClose} className="h-11 w-44 rounded-xl bg-[#C94C1E] text-white text-[14px] font-semibold hover:bg-[#A93D18] shadow-sm">Back to Meetings</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
