"use client";

import { useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ClipboardCopy, ExternalLink, FileText, Info, Lightbulb, Loader2, MoreHorizontal, Plus, RefreshCw, TrendingUp, Unplug, UserPlus, Users } from "lucide-react";
import { Avatar, Badge, cx } from "@/components/enterprise/head/kit";
import { aeSend, ago, fmtDate, STAGE_TEXT, inrFull } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";
import { Btn, Field, Modal, PlatformMark, inputCls } from "./parts";
import type { Opp } from "./types";

const PLATFORMS = [
  { key: "Aligned", text: "Create and sync deal rooms with Aligned." },
  { key: "Highspot", text: "Create and sync deal rooms with Highspot." },
  { key: "Other", text: "Connect another platform." },
];

export const ROOM_SECTIONS = [
  "Opportunity details (account, stage, amount)",
  "Key contacts & stakeholders",
  "SDR discovery notes",
  "Meeting summaries",
  "Identified pain points & use cases",
  "Recommended resources (case studies, deck, ROI, etc.)",
];

export function buildRoomBrief(opp: Opp, meetings: AeMeeting[], sections: string[]): string {
  const out: string[] = [`${opp.company} × Harvin — ${opp.name}`, ""];
  const has = (s: string) => sections.some((x) => x.startsWith(s));
  if (has("Opportunity details")) {
    out.push("OPPORTUNITY", `Account: ${opp.company}${opp.domain ? ` (${opp.domain})` : ""}`, `Stage: ${STAGE_TEXT[opp.stage] || opp.stage}`);
    if (opp.amount) out.push(`Amount: ${inrFull(opp.amount)}`);
    if (opp.closeDate) out.push(`Target close: ${fmtDate(Date.parse(opp.closeDate))}`);
    if (opp.description) out.push("", opp.description);
    out.push("");
  }
  if (has("Key contacts") && opp.contacts.length) {
    out.push("STAKEHOLDERS", ...opp.contacts.map((c) => `- ${c.name}${c.title ? `, ${c.title}` : ""}${c.role ? ` (${c.role})` : ""}${c.email ? ` — ${c.email}` : ""}`), "");
  }
  if (has("SDR discovery")) {
    const sdr = meetings.map((m) => m.sdrNotes).filter(Boolean);
    if (sdr.length) out.push("DISCOVERY NOTES", ...sdr.map((n) => `- ${n}`), "");
  }
  if (has("Meeting summaries")) {
    const done = meetings.filter((m) => m.status === "completed");
    if (done.length) {
      out.push("MEETINGS");
      for (const m of done) {
        out.push(`- ${fmtDate(m.startAt)} · ${m.meetingType || m.title}${m.feedback ? ` — ${m.feedback}` : ""}`);
        for (const n of m.aeNotes) out.push(`  • ${n.text}`);
      }
      out.push("");
    }
  }
  if (has("Identified pain points") && opp.painPoints.length) out.push("PAIN POINTS & USE CASES", ...opp.painPoints.map((p) => `- ${p}`), "");
  if (has("Recommended resources")) out.push("RESOURCES", "- Product overview deck", "- Case study from a similar company", "- ROI calculator", "");
  if (opp.notes.length) out.push("NEXT STEPS", ...opp.notes.slice(-3).map((n) => `- ${n.text}`));
  return out.join("\n").trim();
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function StepDots({ step }: { step: number }) {
  const labels = ["Review", "Creating", "Done"];
  return (
    <div className="flex items-center gap-2 mb-5">
      {labels.map((l, i) => (
        <div key={l} className="flex items-center gap-2 flex-1 last:flex-none">
          <div className="flex flex-col items-center gap-1">
            <span className={cx("w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold",
              i < step ? "bg-emerald-500 text-white" : i === step ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-slate-100 text-slate-400")}>
              {i < step ? "✓" : i + 1}
            </span>
            <span className={cx("text-[11px] font-semibold whitespace-nowrap", i === step ? "text-slate-800" : "text-slate-400")}>{l}</span>
          </div>
          {i < labels.length - 1 && <span className={cx("h-px flex-1 -mt-4", i < step ? "bg-emerald-400" : "bg-slate-200")} />}
        </div>
      ))}
    </div>
  );
}

export function CreateDealRoomFlow({ opp, meetings, actor, onClose, onDone }: {
  opp: Opp; meetings: AeMeeting[]; actor: string; onClose: () => void; onDone: (o: Opp) => void;
}) {
  const [stage, setStage] = useState<"platform" | "review" | "creating" | "success">("platform");
  const [platform, setPlatform] = useState("Aligned");
  const [otherName, setOtherName] = useState("");
  const [picked, setPicked] = useState<string[]>(ROOM_SECTIONS);
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<Opp | null>(null);
  const label = platform === "Other" ? otherName.trim() || "your platform" : platform;
  const brief = useMemo(() => buildRoomBrief(opp, meetings, picked), [opp, meetings, picked]);

  async function create() {
    setErr("");
    setStage("creating");
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, {
      id: opp.id, action: "dealroom_create", platform, platformName: otherName.trim(), items: picked,
    });
    if (!r.ok || !r.data.opportunity) { setErr(r.error); setStage("review"); return; }
    setSaved(r.data.opportunity);
    setStage("success");
  }

  async function saveLink(): Promise<Opp | null> {
    setErr("");
    if (!url.trim()) return saved;
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, { id: opp.id, action: "dealroom_link", url: url.trim() });
    if (!r.ok || !r.data.opportunity) { setErr(r.error); return null; }
    setSaved(r.data.opportunity);
    return r.data.opportunity;
  }

  const close = () => { if (saved) onDone(saved); onClose(); };

  if (stage === "platform") {
    return (
      <Modal title="Create deal room" subtitle="Choose where to create the deal room for this opportunity." onClose={onClose}
        footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary disabled={platform === "Other" && !otherName.trim()} onClick={() => setStage("review")}>Continue</Btn></>}>
        <div className="space-y-2.5">
          {PLATFORMS.map((p) => (
            <button key={p.key} type="button" onClick={() => setPlatform(p.key)}
              className={cx("w-full flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-colors",
                platform === p.key ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:bg-slate-50")}>
              <PlatformMark platform={p.key} />
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold text-slate-900">{p.key}</span>
                <span className="block text-[12.5px] text-slate-500">{p.text}</span>
              </span>
              <span className={cx("w-4 h-4 rounded-full border-2", platform === p.key ? "border-[var(--select-border)] bg-[var(--select-fill)] shadow-[inset_0_0_0_2px_white]" : "border-slate-300")} />
            </button>
          ))}
          {platform === "Other" && (
            <Field label="Platform name"><input className={inputCls} value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="e.g. Dock, Trumpet, GetAccept" autoFocus /></Field>
          )}
        </div>
      </Modal>
    );
  }

  if (stage === "review" || stage === "creating") {
    return (
      <Modal title={`Create deal room in ${label}`} onClose={onClose}
        footer={<><Btn onClick={() => setStage("platform")} disabled={stage === "creating"}>Back</Btn>
          <Btn primary onClick={create} disabled={stage === "creating" || !picked.length}>{stage === "creating" ? <><Loader2 size={15} className="animate-spin" /> Creating…</> : "Create deal room"}</Btn></>}>
        <StepDots step={stage === "creating" ? 1 : 0} />
        <p className="text-[13px] text-slate-600 mb-3">Harvin prepares the deal room with this information from the opportunity:</p>
        <div className="space-y-2">
          {ROOM_SECTIONS.map((s) => {
            const on = picked.includes(s);
            return (
              <label key={s} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== s) : [...p, s]))} className="w-4 h-4 accent-[var(--select)]" />
                <span className="text-[13.5px] text-slate-800">{s}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-4 flex items-start gap-2 text-[12px] text-slate-500"><Info size={14} className="shrink-0 mt-0.5" />
          Harvin keeps the room&apos;s brief, activity and sync history here. {label === "your platform" ? "The platform" : label} isn&apos;t integrated yet, so in the next step you&apos;ll add the room link and paste in the prepared brief.</p>
        {err && <p className="mt-3 text-[12.5px] text-rose-600">{err}</p>}
      </Modal>
    );
  }

  const room = saved?.dealRoom;
  return (
    <Modal title="" onClose={close} width={520}>
      <div className="text-center pt-2">
        <span className="mx-auto w-16 h-16 rounded-full bg-emerald-50 grid place-items-center"><CheckCircle2 size={36} className="text-emerald-500" /></span>
        <h3 className="mt-4 text-[18px] font-bold text-slate-900">Deal room created</h3>
        <p className="mt-1.5 text-[13px] text-slate-500 max-w-sm mx-auto">Your deal room is set up in Harvin with the information you selected. Add the {label} room link to keep everything connected.</p>
      </div>
      <div className="mt-5 space-y-3">
        <Field label={`Paste your ${label} room link`}>
          <input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </Field>
        <button type="button" onClick={async () => { setCopied(await copyText(brief)); }}
          className="w-full flex items-center justify-center gap-2 h-10 rounded-xl border border-dashed border-slate-300 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
          <ClipboardCopy size={15} /> {copied ? "Room brief copied" : "Copy room brief"}
        </button>
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <Btn primary disabled={!url.trim() && !room?.url} onClick={async () => {
          const o = await saveLink();
          const link = o?.dealRoom?.url || url.trim();
          if (o && link) window.open(link, "_blank", "noopener,noreferrer");
        }}>Open in {label} <ExternalLink size={14} /></Btn>
        <Btn onClick={async () => { const o = await saveLink(); if (o) { onDone(o); onClose(); } }}>Go to opportunity</Btn>
      </div>
    </Modal>
  );
}

type UpdateItem = { key: string; title: string; sub: string; icon: typeof FileText };

export function roomUpdates(opp: Opp, meetings: AeMeeting[]): UpdateItem[] {
  const room = opp.dealRoom;
  if (!room) return [];
  const since = room.lastSyncedAt || room.createdAt;
  const out: UpdateItem[] = [];
  for (const m of meetings) {
    const touched = m.status === "completed" && (m.startAt > since || m.aeNotes.some((n) => n.at > since));
    if (touched) out.push({ key: `Meeting summary · ${fmtDate(m.startAt)}`, title: "Add meeting summary", sub: `${m.meetingType || m.title} on ${fmtDate(m.startAt)}`, icon: FileText });
  }
  for (const a of opp.activity) {
    if (a.kind === "stakeholder" && a.at > since) out.push({ key: `Stakeholder · ${a.detail}`, title: "Add new stakeholder", sub: a.detail, icon: UserPlus });
  }
  const freshNotes = opp.notes.filter((n) => n.at > since);
  if (freshNotes.length) out.push({ key: `Next steps · ${fmtDate(freshNotes[freshNotes.length - 1].at)}`, title: "Update next steps", sub: `${freshNotes.length} new note${freshNotes.length === 1 ? "" : "s"} from the team`, icon: CalendarDays });
  if (opp.painPoints.length && !room.shared.some((s) => s.startsWith("Identified pain points"))) {
    out.push({ key: ROOM_SECTIONS[4], title: "Add pain points & use cases", sub: `${opp.painPoints.length} identified`, icon: Lightbulb });
  }
  if (!room.shared.some((s) => s.startsWith("Recommended resources"))) {
    out.push({ key: ROOM_SECTIONS[5], title: "Add recommended resources", sub: "ROI calculator, case study, product deck", icon: FileText });
  }
  return out;
}

export function UpdateDealRoomModal({ opp, meetings, actor, onClose, onDone }: {
  opp: Opp; meetings: AeMeeting[]; actor: string; onClose: () => void; onDone: (o: Opp) => void;
}) {
  const items = useMemo(() => roomUpdates(opp, meetings), [opp, meetings]);
  const [picked, setPicked] = useState<string[]>(items.map((i) => i.key));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Opp | null>(null);
  const [copied, setCopied] = useState(false);
  const label = opp.dealRoom?.platform || "deal room";

  async function apply() {
    setBusy(true); setErr("");
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, { id: opp.id, action: "dealroom_update", items: picked });
    setBusy(false);
    if (!r.ok || !r.data.opportunity) { setErr(r.error); return; }
    setDone(r.data.opportunity);
    onDone(r.data.opportunity);
  }

  if (done) {
    const room = done.dealRoom;
    return (
      <Modal title="" onClose={onClose} width={480}>
        <div className="text-center pt-2">
          <span className="mx-auto w-16 h-16 rounded-full bg-emerald-50 grid place-items-center"><CheckCircle2 size={36} className="text-emerald-500" /></span>
          <h3 className="mt-4 text-[18px] font-bold text-slate-900">Deal room updated</h3>
          <p className="mt-1.5 text-[13px] text-slate-500">Your selected updates are saved in Harvin. Copy the updated brief into your {label} room.</p>
        </div>
        <div className="mt-5 flex flex-col gap-2">
          <Btn onClick={async () => setCopied(await copyText(buildRoomBrief(done, meetings, ROOM_SECTIONS)))}><ClipboardCopy size={15} /> {copied ? "Brief copied" : "Copy updated brief"}</Btn>
          {room?.url && <Btn primary onClick={() => window.open(room.url, "_blank", "noopener,noreferrer")}>Open in {label} <ExternalLink size={14} /></Btn>}
          <Btn onClick={onClose}>Done</Btn>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Update deal room" subtitle={items.length ? `${items.length} update${items.length === 1 ? "" : "s"} since the last sync. Add ${items.length === 1 ? "it" : "them"} to your ${label} room?` : "Nothing new since the last sync."}
      onClose={onClose}
      footer={<><Btn onClick={onClose}>Not now</Btn><Btn primary onClick={apply} disabled={busy || !picked.length}>{busy ? "Updating…" : "Update room"}</Btn></>}>
      {items.length === 0 ? (
        <p className="text-[13px] text-slate-500">Add meeting notes, stakeholders or next steps to the opportunity and they&apos;ll appear here.</p>
      ) : (
        <div className="space-y-2">
          {items.map((it) => {
            const on = picked.includes(it.key);
            const Icon = it.icon;
            return (
              <label key={it.key} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== it.key) : [...p, it.key]))} className="w-4 h-4 accent-[var(--select)]" />
                <span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center shrink-0"><Icon size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-800">{it.title}</span>
                  <span className="block text-[12px] text-slate-500 truncate">{it.sub}</span>
                </span>
              </label>
            );
          })}
        </div>
      )}
      {err && <p className="mt-3 text-[12.5px] text-rose-600">{err}</p>}
    </Modal>
  );
}

function roomInsights(opp: Opp, meetings: AeMeeting[]) {
  const now = Date.now();
  const out: Array<{ icon: typeof TrendingUp; tone: string; title: string; body: string }> = [];
  const recentStake = opp.activity.filter((a) => a.kind === "stakeholder" && now - a.at < 7 * 86_400_000);
  if (recentStake.length) out.push({ icon: Users, tone: "bg-amber-50 text-amber-600", title: "New stakeholder engaged", body: `${recentStake[0].detail} was added ${ago(recentStake[0].at)}. Share the room with them.` });
  const noRecap = meetings.filter((m) => m.status === "completed" && !m.feedback && !m.aeNotes.length);
  if (noRecap.length) out.push({ icon: FileText, tone: "bg-blue-50 text-blue-600", title: `${noRecap.length} meeting${noRecap.length === 1 ? "" : "s"} without a recap`, body: "Add a recap so the room reflects what was discussed." });
  const close = opp.closeDate ? Date.parse(opp.closeDate) : 0;
  const open = !opp.stage.startsWith("closed");
  if (open && close && close - now < 14 * 86_400_000 && close > now) out.push({ icon: CalendarDays, tone: "bg-rose-50 text-rose-600", title: "Close date approaching", body: `Expected close ${fmtDate(close)}. Confirm the mutual action plan.` });
  if (open && close && close < now) out.push({ icon: CalendarDays, tone: "bg-rose-50 text-rose-600", title: "Close date has passed", body: `It was ${fmtDate(close)}. Update the date or the stage.` });
  if (open && opp.lastActivityAt && now - opp.lastActivityAt > 14 * 86_400_000) out.push({ icon: TrendingUp, tone: "bg-slate-100 text-slate-600", title: "Deal has gone quiet", body: `No activity for ${Math.round((now - opp.lastActivityAt) / 86_400_000)} days. Re-engage the champion.` });
  if (!out.length) out.push({ icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600", title: "On track", body: "Activity is recent, the close date is ahead and meetings are recapped. Update the room after each call." });
  return out.slice(0, 4);
}

const RANGES = [{ k: "7", t: "Last 7 days" }, { k: "30", t: "Last 30 days" }, { k: "90", t: "Last 90 days" }, { k: "all", t: "All time" }];

export function DealRoomTab({ opp, meetings, actor, onChange, flash }: {
  opp: Opp; meetings: AeMeeting[]; actor: string; onChange: (o: Opp) => void; flash: (m: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [tab, setTab] = useState<"activity" | "shared" | "engagement">("activity");
  const [range, setRange] = useState("30");
  const [menu, setMenu] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editLink, setEditLink] = useState(false);
  const [link, setLink] = useState("");
  const [now] = useState(() => Date.now());
  const room = opp.dealRoom;
  const updates = useMemo(() => roomUpdates(opp, meetings), [opp, meetings]);

  const rows = useMemo(() => {
    if (!room) return [];
    const cutoff = range === "all" ? 0 : now - Number(range) * 86_400_000;
    const merged = [
      ...room.activity.map((a) => ({ ...a, source: a.source || "Harvin" })),
      ...opp.activity.filter((a) => a.kind !== "dealroom" && a.at >= room.createdAt),
    ];
    return merged.filter((a) => a.at >= cutoff).sort((a, b) => b.at - a.at);
  }, [room, opp.activity, range, now]);

  async function act(action: string, extra: Record<string, unknown> = {}, msg = "") {
    setBusy(true);
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, { id: opp.id, action, ...extra });
    setBusy(false);
    if (!r.ok || !r.data.opportunity) { flash(r.error); return false; }
    onChange(r.data.opportunity);
    if (msg) flash(msg);
    return true;
  }

  if (!room) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center">
        <span className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 grid place-items-center text-slate-400"><FileText size={26} /></span>
        <h3 className="mt-4 text-[16px] font-bold text-slate-900">No deal room connected yet</h3>
        <p className="mt-1.5 text-[13px] text-slate-500 max-w-md mx-auto">Create a deal room in your preferred platform to collaborate with buyers and share key resources.</p>
        <div className="mt-5 flex justify-center"><Btn primary onClick={() => setCreating(true)}><Plus size={15} /> Create deal room</Btn></div>
        {creating && <CreateDealRoomFlow opp={opp} meetings={meetings} actor={actor} onClose={() => setCreating(false)} onDone={onChange} />}
      </div>
    );
  }

  const insights = roomInsights(opp, meetings);
  return (
    <div className="grid gap-5 @min-[1000px]:grid-cols-[minmax(0,1fr)_380px]">
      <div className="bg-white rounded-2xl border border-slate-200/80 min-w-0">
        <div className="p-5 flex items-start gap-4 flex-wrap border-b border-slate-100">
          <PlatformMark platform={room.platform} size={56} />
          <div className="flex-1 min-w-[200px]">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[17px] font-bold text-slate-900">Connected to {room.platform}</h3>
              <Badge tone="green" dot>Synced {ago(room.lastSyncedAt || room.createdAt)}</Badge>
            </div>
            <p className="text-[13px] text-slate-500 mt-1">Your deal room is tracked in Harvin{room.url ? "" : ". Add the room link to open it from here"}.</p>
          </div>
          <div className="flex items-center gap-2">
            <Btn disabled={busy} onClick={() => { if (updates.length) setUpdating(true); else void act("dealroom_sync", {}, "Room brief refreshed. No new updates."); }}><RefreshCw size={14} className={busy ? "animate-spin" : ""} /> {updates.length ? `Sync now (${updates.length})` : "Sync now"}</Btn>
            <div className="relative">
              <button type="button" onClick={() => setMenu((m) => !m)} className="w-10 h-10 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><MoreHorizontal size={16} /></button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                  <div className="absolute right-0 z-40 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                    <button type="button" onClick={() => { setMenu(false); setLink(room.url); setEditLink(true); }} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">{room.url ? "Change room link" : "Add room link"}</button>
                    <button type="button" onClick={async () => { setMenu(false); const ok = await copyText(buildRoomBrief(opp, meetings, ROOM_SECTIONS)); flash(ok ? "Room brief copied" : "Couldn't copy. Your browser blocked clipboard access."); }} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Copy room brief</button>
                    <button type="button" onClick={() => { setMenu(false); void act("dealroom_sync", {}, "Room brief refreshed"); }} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Refresh room brief</button>
                    <button type="button" onClick={() => { setMenu(false); setConfirmRemove(true); }} className="w-full text-left px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50">Disconnect deal room</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {confirmRemove && (
          <div className="mx-5 mt-4 p-3.5 rounded-xl border border-rose-200 bg-rose-50 flex items-center gap-3 flex-wrap">
            <Unplug size={16} className="text-rose-600" />
            <span className="flex-1 text-[13px] text-rose-800">Disconnect this deal room? Its history in Harvin will be removed. The room in {room.platform} isn&apos;t affected.</span>
            <Btn onClick={() => setConfirmRemove(false)}>Cancel</Btn>
            <Btn danger disabled={busy} onClick={async () => { if (await act("dealroom_remove", {}, "Deal room disconnected")) setConfirmRemove(false); }}>Disconnect</Btn>
          </div>
        )}
        {editLink && (
          <div className="mx-5 mt-4 p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-2 flex-wrap">
            <input className={cx(inputCls, "flex-1 min-w-[220px]")} value={link} onChange={(e) => setLink(e.target.value)} placeholder={`Paste your ${room.platform} room link`} autoFocus />
            <Btn onClick={() => setEditLink(false)}>Cancel</Btn>
            <Btn primary disabled={busy || !link.trim()} onClick={async () => { if (await act("dealroom_link", { url: link.trim() }, "Room link saved")) setEditLink(false); }}>Save link</Btn>
          </div>
        )}
        <div className="px-5 pt-4 flex items-center justify-between gap-3 flex-wrap border-b border-slate-100">
          <div className="flex items-center gap-6">
            {([["activity", "Room activity"], ["shared", "Shared information"], ["engagement", "Buyer engagement"]] as const).map(([k, t]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cx("relative pb-3 text-[13.5px] font-semibold", tab === k ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
                {t}{tab === k && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />}
              </button>
            ))}
          </div>
          {tab === "activity" && (
            <select value={range} onChange={(e) => setRange(e.target.value)} className="mb-2 h-9 px-3 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700">
              {RANGES.map((r) => <option key={r.k} value={r.k}>{r.t}</option>)}
            </select>
          )}
        </div>
        {tab === "activity" && (
          rows.length === 0 ? <p className="px-5 py-10 text-center text-[13px] text-slate-500">No room activity in this period.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-[12px] text-slate-500 bg-slate-50/70">
                  <th className="px-5 py-2.5 font-semibold">Date</th><th className="px-3 py-2.5 font-semibold">Activity</th>
                  <th className="px-3 py-2.5 font-semibold">Source</th><th className="px-3 py-2.5 font-semibold">Updated by</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, 40).map((a) => (
                    <tr key={a.id || `${a.at}-${a.title}`}>
                      <td className="px-5 py-3 text-slate-600 whitespace-nowrap">{new Date(a.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                      <td className="px-3 py-3"><p className="font-semibold text-slate-800">{a.title}</p>{a.detail && <p className="text-[12px] text-slate-500 max-w-[340px] truncate">{a.detail}</p>}</td>
                      <td className="px-3 py-3 text-slate-600">{a.source || "Harvin"}</td>
                      <td className="px-3 py-3"><span className="inline-flex items-center gap-2"><Avatar name={a.byName || a.by} size={26} /><span className="text-slate-700">{a.byName || a.by || "—"}</span></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
        {tab === "shared" && (
          <div className="p-5">
            {room.shared.length === 0 ? <p className="text-[13px] text-slate-500">No information has been prepared for this room yet.</p> : (
              <ul className="space-y-2">
                {room.shared.map((s) => (
                  <li key={s} className="flex items-center gap-2.5 text-[13.5px] text-slate-700"><CheckCircle2 size={16} className="text-emerald-500 shrink-0" />{s}</li>
                ))}
              </ul>
            )}
            <button type="button" onClick={async () => { const ok = await copyText(buildRoomBrief(opp, meetings, room.shared.length ? room.shared : ROOM_SECTIONS)); flash(ok ? "Room brief copied" : "Couldn't copy. Your browser blocked clipboard access."); }}
              className="mt-4 inline-flex items-center gap-2 text-[13px] font-semibold text-[#8B2E3A] hover:underline"><ClipboardCopy size={14} /> Copy full brief</button>
          </div>
        )}
        {tab === "engagement" && (
          <div className="p-10 text-center">
            <span className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 grid place-items-center text-slate-400"><TrendingUp size={22} /></span>
            <p className="mt-3 text-[14px] font-semibold text-slate-800">Buyer engagement isn&apos;t available yet</p>
            <p className="mt-1 text-[12.5px] text-slate-500 max-w-md mx-auto">Views, active stakeholders and time spent appear here once {room.platform} is integrated with Harvin.</p>
          </div>
        )}
        <div className="px-5 py-3 border-t border-slate-100">
          <button type="button" onClick={() => setRange("all")} className="text-[13px] font-semibold text-blue-600 hover:text-blue-700">View all activity →</button>
        </div>
      </div>

      <div className="space-y-5 min-w-0">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
          <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><FileText size={16} className="text-slate-500" /> Deal room overview</h3>
          <div className="mt-4 flex items-center gap-3 flex-wrap">
            <PlatformMark platform={room.platform} size={44} />
            <div className="flex-1 min-w-0">
              <p className="text-[14px] font-semibold text-slate-900 truncate">{room.title}</p>
              <p className="text-[12px] text-slate-500">Created on {fmtDate(room.createdAt)}</p>
            </div>
            {room.url
              ? <a href={room.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-blue-200 text-[12.5px] font-semibold text-blue-600 hover:bg-blue-50">Open in {room.platform} <ExternalLink size={13} /></a>
              : <button type="button" onClick={() => { setLink(""); setEditLink(true); }} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Add room link</button>}
          </div>
          <div className="mt-4 flex items-center gap-3 text-[12px] text-slate-500">
            <Badge tone="green" dot>Live</Badge>
            <span className="inline-flex items-center gap-1"><RefreshCw size={12} /> Last synced {ago(room.lastSyncedAt || room.createdAt)}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
          <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><Lightbulb size={16} className="text-violet-500" /> AI insights</h3>
          <ul className="mt-3 space-y-3">
            {insights.map((it) => {
              const Icon = it.icon;
              return (
                <li key={it.title} className="flex items-start gap-3">
                  <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", it.tone)}><Icon size={16} /></span>
                  <span className="min-w-0"><span className="block text-[13.5px] font-semibold text-slate-800">{it.title}</span><span className="block text-[12.5px] text-slate-500">{it.body}</span></span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      {updating && <UpdateDealRoomModal opp={opp} meetings={meetings} actor={actor} onClose={() => setUpdating(false)} onDone={onChange} />}
    </div>
  );
}
