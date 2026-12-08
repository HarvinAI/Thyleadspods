"use client";

import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, CalendarDays, CheckCircle2, Clock, Copy, Globe2, MoreHorizontal, NotebookPen, PlayCircle, Video, XCircle,
} from "lucide-react";
import { Badge, Tabs, cx } from "@/components/enterprise/head/kit";
import { STAGE_TEXT, aeSend, fmtDate, fmtRange, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import { Btn, Field, FlashBar, Modal, copyText, inputCls, useFlash } from "./parts";
import { OverviewTab, ProspectAccountTab, TalkingPointsTab } from "./upcoming-tabs";
import InteractionsTab from "./interactions-tab";
import { ActionItemsTab, FeedbackTab, OpportunityTab, SummaryTab, TasksTab } from "./completed-tabs";
import type { DetailData, Interaction } from "./types";

export type Ctx = {
  d: DetailData;
  actor: string;
  reload: () => void;
  flash: (m: string) => void;
  openNote: () => void;
  remember: (kind: string, data: unknown, itemId?: string) => void;
};

function nowMs(): number {
  return Date.now();
}

function relative(ms: number, status: string): string {
  if (!ms) return "";
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60_000);
  const h = Math.round(abs / 3_600_000);
  const dd = Math.round(abs / 86_400_000);
  const span = m < 60 ? `${m} min` : h < 24 ? `${h} hour${h === 1 ? "" : "s"}` : `${dd} day${dd === 1 ? "" : "s"}`;
  if (status === "upcoming") return diff > 0 ? `in ${span}` : "Happening now";
  return diff > 0 ? `in ${span}` : `${span} ago`;
}

function tzLabel(tz: string): string {
  const zone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  if (!zone) return "";
  try {
    const short = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || "";
    const place = zone === "Asia/Kolkata" || zone === "Asia/Calcutta" ? "India" : zone.split("/").pop()?.replace(/_/g, " ") || zone;
    const label = short === "GMT+5:30" ? "IST" : short;
    return label ? `${place} (${label})` : place;
  } catch {
    return zone;
  }
}

const STATUS: Record<string, { label: string; tone: "amber" | "green" | "slate" | "red" }> = {
  upcoming: { label: "Upcoming", tone: "amber" },
  completed: { label: "Completed", tone: "green" },
  cancelled: { label: "Cancelled", tone: "slate" },
  no_show: { label: "No show", tone: "red" },
};

function briefText(d: DetailData): string {
  const m = d.meeting;
  const b = d.ai.brief;
  const s = d.ai.summary;
  const lines = [
    `${m.title} — ${fmtDate(m.startAt, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}, ${fmtRange(m.startAt, m.durationMin)}`,
    m.link ? `Join: ${m.link}` : "",
    `Prospect: ${[d.prospect.name, d.prospect.title, d.account?.company || m.company].filter(Boolean).join(" · ")}`,
    d.sdr ? `Booked by: ${d.sdr.name} (SDR)` : "",
    "",
    b?.brief ? `Brief: ${b.brief}` : "",
    b?.whyNow ? `Why now: ${b.whyNow}` : "",
    b?.painPoints?.length ? `Pain points:\n${b.painPoints.map((p) => `• ${p}`).join("\n")}` : "",
    s?.summary ? `Summary: ${s.summary}` : "",
    !b?.painPoints?.length && m.sdrNotes ? `SDR notes: ${m.sdrNotes}` : "",
  ];
  return lines.filter((l, i) => l || (i === 4)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function EditModal({ ctx, eventNotes, onClose }: { ctx: Ctx; eventNotes: string; onClose: () => void }) {
  const m = ctx.d.meeting;
  const own = m.source !== "sdr";
  const start = new Date(m.startAt || nowMs());
  const pad = (n: number) => String(n).padStart(2, "0");
  const [title, setTitle] = useState(m.title);
  const [date, setDate] = useState(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`);
  const [time, setTime] = useState(`${pad(start.getHours())}:${pad(start.getMinutes())}`);
  const [duration, setDuration] = useState(m.durationMin || 30);
  const [platform, setPlatform] = useState(m.platform || "Google Meet");
  const [link, setLink] = useState(m.link);
  const [notes, setNotes] = useState(eventNotes);
  const [stage, setStage] = useState(m.stage || "discovery");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true); setErr("");
    if (own) {
      const at = new Date(`${date}T${time}:00`).getTime();
      if (!title.trim() || !Number.isFinite(at)) { setErr("Enter a title, date and time."); setBusy(false); return; }
      const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, {
        key: m.key, action: "edit",
        kind: m.source === "internal" ? "internal" : "ae", title, meetingType: m.meetingType, stage: m.stage,
        startAt: at, durationMin: duration, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, platform, link,
        company: m.company, domain: m.domain, projectId: m.projectId, contactName: m.prospect, contactTitle: m.prospectTitle,
        contactEmail: m.email, contactPhone: m.phone, attendees: m.attendees, opportunityId: m.opportunityId, notes,
      });
      setBusy(false);
      if (!r.ok) { setErr(r.error); return; }
    } else {
      if (stage !== m.stage) {
        const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: m.key, action: "stage", stage });
        if (!r.ok) { setErr(r.error); setBusy(false); return; }
      }
      if (note.trim()) {
        const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: m.key, action: "note", text: note.trim() });
        if (!r.ok) { setErr(r.error); setBusy(false); return; }
      }
      setBusy(false);
    }
    ctx.flash("Meeting updated");
    ctx.reload();
    onClose();
  }

  return (
    <Modal title="Edit meeting" subtitle={own ? "Update the time, link and details." : "Booked by your SDR. You can update the deal stage and add a note."} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary busy={busy} onClick={() => void save()}>Save changes</Btn></>}>
      <div className="space-y-3.5">
        {own ? (
          <>
            <Field label="Title"><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="Time"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
              <Field label="Duration">
                <select className={inputCls} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {[15, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n} min</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Platform">
                <select className={inputCls} value={platform} onChange={(e) => setPlatform(e.target.value)}>
                  {["Google Meet", "Zoom", "Microsoft Teams", "Phone", "In person"].map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Meeting link"><input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></Field>
            </div>
            <Field label="Notes"><textarea className={cx(inputCls, "min-h-[80px]")} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </>
        ) : (
          <>
            <Field label="Deal stage">
              <select className={inputCls} value={stage} onChange={(e) => setStage(e.target.value)}>
                {Object.entries(STAGE_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Add a note (optional)"><textarea className={cx(inputCls, "min-h-[90px]")} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed?" /></Field>
          </>
        )}
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}

export function NoteModal({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    if (!text.trim()) { setErr("Enter a note before saving."); return; }
    setBusy(true); setErr("");
    const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: ctx.d.meeting.key, action: "note", text: text.trim() });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    ctx.flash("Note added");
    ctx.reload();
    onClose();
  }
  return (
    <Modal title="Add a note" subtitle={ctx.d.meeting.title} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary busy={busy} onClick={() => void save()}>Save note</Btn></>}>
      <textarea autoFocus className={cx(inputCls, "min-h-[140px]")} value={text} onChange={(e) => setText(e.target.value)} placeholder="Prep notes, key learnings or follow-ups" />
      {err && <p className="mt-2 text-[12.5px] text-rose-600">{err}</p>}
    </Modal>
  );
}

function RecordingModal({ call, onClose }: { call: Interaction; onClose: () => void }) {
  return (
    <Modal title={call.title} subtitle={fmtDate(call.at, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} onClose={onClose}>
      <audio controls autoPlay className="w-full" src={withBase(`/api/dialer/recording?u=${encodeURIComponent(call.recording)}`)} />
      {call.notes && <p className="mt-3 text-[13px] text-slate-600 whitespace-pre-wrap">{call.notes}</p>}
    </Modal>
  );
}

function MoreMenu({ ctx, onEdit }: { ctx: Ctx; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const m = ctx.d.meeting;
  const own = m.source !== "sdr";
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  async function act(action: "complete" | "cancel") {
    setOpen(false);
    const r = await aeSend("/api/ae/meetings", "PATCH", ctx.actor, { key: m.key, action });
    ctx.flash(r.ok ? (action === "complete" ? "Marked as completed" : "Meeting cancelled") : r.error);
    if (r.ok) ctx.reload();
  }
  const item = "w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-left text-slate-700 hover:bg-slate-50 disabled:opacity-50";
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="h-11 w-12 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50" aria-label="More actions">
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40">
          <button type="button" disabled={!m.link} className={item} onClick={async () => { setOpen(false); ctx.flash(await copyText(m.link) ? "Meeting link copied" : "Couldn't copy the link. Try again."); }}>
            <Copy size={15} /> Copy meeting link
          </button>
          <button type="button" className={item} onClick={async () => { setOpen(false); ctx.flash(await copyText(briefText(ctx.d)) ? "Meeting brief copied" : "Couldn't copy the brief. Try again."); }}>
            <Copy size={15} /> Copy meeting brief
          </button>
          <button type="button" className={item} onClick={() => { setOpen(false); ctx.openNote(); }}><NotebookPen size={15} /> Add a note</button>
          <button type="button" className={item} onClick={() => { setOpen(false); onEdit(); }}><CalendarDays size={15} /> Edit meeting</button>
          {own && m.status !== "completed" && m.status !== "cancelled" && (
            <button type="button" className={item} onClick={() => void act("complete")}><CheckCircle2 size={15} /> Mark as completed</button>
          )}
          {own && m.status !== "cancelled" && (
            <button type="button" className={cx(item, "text-rose-600")} onClick={() => void act("cancel")}><XCircle size={15} /> Cancel meeting</button>
          )}
        </div>
      )}
    </div>
  );
}

export default function MeetingDetail({ meetingKey }: { meetingKey: string }) {
  const actor = useAeActor();
  const params = useSearchParams();
  const fromCalendar = params?.get("from") === "calendar";
  const { data, error, loading, reload } = useAeData<DetailData & { eventNotes?: string }>(`/api/ae/meetings/detail?key=${encodeURIComponent(meetingKey)}`);
  const [tab, setTab] = useState("");
  const [editing, setEditing] = useState(false);
  const [noting, setNoting] = useState(false);
  const [recording, setRecording] = useState<Interaction | null>(null);
  const [aiMemo, setAiMemo] = useState<{ key: string; ai: Record<string, unknown> }>({ key: "", ai: {} });
  const [msg, flash] = useFlash();

  const back = fromCalendar ? { href: "/ae", label: "Back to calendar" } : { href: "/ae/meetings", label: "Back to meetings" };

  if (loading && !data) {
    return (
      <div className="px-8 pt-4 pb-10">
        <div className="h-5 w-40 rounded bg-slate-200/70 animate-pulse" />
        <div className="mt-5 h-9 w-96 rounded bg-slate-200/70 animate-pulse" />
        <div className="mt-3 h-5 w-[520px] max-w-full rounded bg-slate-200/60 animate-pulse" />
        <div className="mt-8 grid grid-cols-1 @min-[1100px]:grid-cols-3 gap-5">
          {[0, 1, 2].map((i) => <div key={i} className="h-72 rounded-2xl bg-white border border-slate-200 animate-pulse" />)}
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="px-8 pt-4 pb-10">
        <Link href={back.href} className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900"><ArrowLeft size={16} /> {back.label}</Link>
        <div className="mt-10 text-center">
          <p className="text-[15px] font-semibold text-slate-800">{error || "This meeting couldn't be found."}</p>
          <p className="mt-1 text-[13px] text-slate-500">It may have been reassigned to another AE or deleted.</p>
        </div>
      </div>
    );
  }

  const memo = aiMemo.key === meetingKey ? aiMemo.ai : {};
  const merged: DetailData = {
    ...data,
    ai: {
      ...data.ai,
      ...memo,
      interactions: { ...(data.ai.interactions || {}), ...((memo.interactions || {}) as Record<string, never>) },
    },
  };
  const remember = (kind: string, value: unknown, itemId?: string) => {
    setAiMemo((cur) => {
      const base = cur.key === meetingKey ? cur.ai : {};
      if (kind === "interaction" && itemId) {
        return { key: meetingKey, ai: { ...base, interactions: { ...((base.interactions || {}) as Record<string, unknown>), [itemId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120)]: value } } };
      }
      return { key: meetingKey, ai: { ...base, [kind]: value } };
    });
  };
  const m = data.meeting;
  const done = m.status === "completed" || m.status === "no_show";
  const tabs = done
    ? [{ key: "summary", label: "Summary" }, { key: "actions", label: "Action items" }, { key: "tasks", label: "Tasks and follow-ups" }, { key: "opportunity", label: "Opportunity" }, { key: "feedback", label: "Feedback" }]
    : [{ key: "overview", label: "Overview" }, { key: "prospect", label: "Prospect and account" }, { key: "interactions", label: "Previous interactions" }, { key: "talking", label: "Talking points" }];
  const current = tabs.some((t) => t.key === tab) ? tab : tabs[0].key;
  const st = STATUS[m.status] || STATUS.upcoming;
  const ctx: Ctx = { d: merged, actor, reload, flash, openNote: () => setNoting(true), remember };
  const windowEnd = m.startAt + (m.durationMin + 90) * 60_000;
  const recordingCall = data.interactions.find((i) => i.kind === "call" && i.recording && i.at >= m.startAt - 30 * 60_000 && i.at <= windowEnd) || null;

  return (
    <div className="px-8 pt-4 pb-10 max-w-[1680px]">
      <Link href={back.href} className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900"><ArrowLeft size={16} /> {back.label}</Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{m.title}</h1>
            <Badge tone={st.tone}>{st.label}</Badge>
            {m.status !== "cancelled" && <span className="text-[14px] text-slate-500">{relative(m.startAt, m.status)}</span>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-slate-600">
            <span className="inline-flex items-center gap-2"><CalendarDays size={16} className="text-slate-400" /> {fmtDate(m.startAt, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
            <span className="inline-flex items-center gap-2"><Clock size={16} className="text-slate-400" /> {fmtRange(m.startAt, m.durationMin)}</span>
            {m.platform && <span className="inline-flex items-center gap-2"><Video size={16} className="text-slate-400" /> {m.platform}</span>}
            <span className="inline-flex items-center gap-2"><Globe2 size={16} className="text-slate-400" /> {tzLabel(m.tz)}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {!done && <Btn className="h-11 px-6" onClick={() => setEditing(true)}>Edit</Btn>}
          {done ? (
            recordingCall && (
              <Btn className="h-11 px-5" onClick={() => setRecording(recordingCall)}><PlayCircle size={18} className="text-blue-600" /> View recording</Btn>
            )
          ) : m.link ? (
            <a href={m.link} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 h-11 px-6 rounded-xl text-[14px] font-semibold bg-[#8B2E3A] hover:bg-[#70232E] text-white shadow-sm">
              <Video size={18} /> Join meeting
            </a>
          ) : (
            <span title="No meeting link yet. Select Edit to add one." className="inline-flex items-center gap-2 h-11 px-6 rounded-xl text-[14px] font-semibold bg-[#8B2E3A]/40 text-white cursor-not-allowed">
              <Video size={18} /> Join meeting
            </span>
          )}
          <MoreMenu ctx={ctx} onEdit={() => setEditing(true)} />
        </div>
      </div>

      <div className="mt-6 bg-white rounded-2xl border border-slate-200/80 px-6 pt-4">
        <Tabs tabs={tabs} value={current} onChange={setTab} className="border-b-0 justify-between max-w-[1100px]" />
      </div>

      <div className="mt-5">
        {current === "overview" && <OverviewTab ctx={ctx} onTab={setTab} />}
        {current === "prospect" && <ProspectAccountTab ctx={ctx} />}
        {current === "interactions" && <InteractionsTab ctx={ctx} />}
        {current === "talking" && <TalkingPointsTab ctx={ctx} />}
        {current === "summary" && <SummaryTab ctx={ctx} />}
        {current === "actions" && <ActionItemsTab ctx={ctx} />}
        {current === "tasks" && <TasksTab ctx={ctx} />}
        {current === "opportunity" && <OpportunityTab ctx={ctx} />}
        {current === "feedback" && <FeedbackTab ctx={ctx} />}
      </div>

      {editing && <EditModal ctx={ctx} eventNotes={data.eventNotes || ""} onClose={() => setEditing(false)} />}
      {noting && <NoteModal ctx={ctx} onClose={() => setNoting(false)} />}
      {recording && <RecordingModal call={recording} onClose={() => setRecording(null)} />}
      <FlashBar msg={msg} />
    </div>
  );
}

export { briefText };
