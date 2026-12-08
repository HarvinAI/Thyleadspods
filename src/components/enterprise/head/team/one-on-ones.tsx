"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Clock, Loader2, UserCircle, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, Card, cx } from "@/components/enterprise/head/kit";

export type OneOnOne = {
  id: string; headEmail: string; headName: string; memberEmail: string; memberName: string; memberRole: string;
  startAt: number; durationMin: number; agenda: string; status: string;
};
export type TeamMember = { email: string; name: string; role: string };

function gcalStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function googleCalendarUrl(o: Pick<OneOnOne, "memberName" | "memberEmail" | "headName" | "startAt" | "durationMin" | "agenda">): string {
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: `1:1: ${o.headName} and ${o.memberName}`,
    dates: `${gcalStamp(o.startAt)}/${gcalStamp(o.startAt + o.durationMin * 60_000)}`,
    details: o.agenda || "1:1 check-in",
    add: o.memberEmail,
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

function fmt(ms: number): string {
  return new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function useOneOnOnes(member?: string) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [items, setItems] = useState<OneOnOne[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    const qs = new URLSearchParams({ actor });
    if (member) qs.set("member", member);
    fetch(`/api/enterprise/one-on-ones?${qs}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (off) return; setItems(Array.isArray(j?.items) ? j.items : []); setMembers(Array.isArray(j?.members) ? j.members : []); setLoaded(true); })
      .catch(() => { if (!off) setLoaded(true); });
    return () => { off = true; };
  }, [actor, member, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { actor, items, members, loaded, reload };
}

export function OneOnOneModal({ actor, members, presetMember, onClose, onSaved }: {
  actor: string; members: TeamMember[]; presetMember?: string; onClose: () => void; onSaved: (o: OneOnOne) => void;
}) {
  const [memberEmail, setMemberEmail] = useState(presetMember || "");
  const [date, setDate] = useState(() => localDate(new Date(Date.now() + 86_400_000)));
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(30);
  const [agenda, setAgenda] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<OneOnOne | null>(null);
  const sdrs = members.filter((m) => m.role === "sdr");
  const aes = members.filter((m) => m.role === "ae");

  async function save() {
    setErr("");
    if (!memberEmail) { setErr("Choose who the 1:1 is with."); return; }
    const startAt = new Date(`${date}T${time}:00`).getTime();
    if (!Number.isFinite(startAt)) { setErr("Enter a valid date and time."); return; }
    setBusy(true);
    const r = await fetch("/api/enterprise/one-on-ones", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, memberEmail, startAt, durationMin: duration, agenda }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok || !j.item) { setErr(j.error || "Couldn't schedule the 1:1. Try again."); return; }
    setSaved(j.item);
    onSaved(j.item);
  }

  const field = "w-full h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]/60";
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/40" onClick={onClose} />
      <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-32px)] max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between px-6 pt-5">
          <h3 className="text-[17px] font-bold text-slate-900 inline-flex items-center gap-2"><UserCircle size={18} className="text-[#8B2E3A]" />{saved ? "1:1 scheduled" : "Schedule a 1:1"}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={17} /></button>
        </div>
        {saved ? (
          <div className="px-6 py-5">
            <p className="text-[13.5px] text-slate-600">{saved.memberName} has been notified in Harvin about your 1:1 on <b className="text-slate-800">{fmt(saved.startAt)}</b>.</p>
            <a href={googleCalendarUrl(saved)} target="_blank" rel="noreferrer"
              className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13.5px] font-semibold">
              <CalendarPlus size={15} /> Add to Google Calendar
            </a>
            <p className="mt-2 text-[11.5px] text-slate-400">Opens Google Calendar with {saved.memberEmail} invited, so it appears on both calendars.</p>
            <div className="mt-5 flex justify-end"><button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Done</button></div>
          </div>
        ) : (
          <div className="px-6 py-5 space-y-3.5">
            <label className="block">
              <span className="block mb-1 text-[12.5px] font-semibold text-slate-700">With</span>
              <select value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} className={field}>
                <option value="">Select an SDR or AE…</option>
                {sdrs.length > 0 && <optgroup label="SDRs">{sdrs.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}</optgroup>}
                {aes.length > 0 && <optgroup label="Account executives">{aes.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}</optgroup>}
              </select>
              {members.length === 0 && <span className="block mt-1 text-[12px] text-amber-700">Add SDRs or AEs in Team settings first.</span>}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              <label className="block col-span-1"><span className="block mb-1 text-[12.5px] font-semibold text-slate-700">Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} /></label>
              <label className="block col-span-1"><span className="block mb-1 text-[12.5px] font-semibold text-slate-700">Time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} /></label>
              <label className="block col-span-1"><span className="block mb-1 text-[12.5px] font-semibold text-slate-700">Duration</span>
                <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className={field}>
                  {[15, 30, 45, 60].map((d) => <option key={d} value={d}>{d} min</option>)}
                </select>
              </label>
            </div>
            <label className="block"><span className="block mb-1 text-[12.5px] font-semibold text-slate-700">Agenda <span className="font-normal text-slate-400">(optional)</span></span>
              <textarea value={agenda} onChange={(e) => setAgenda(e.target.value)} rows={3} placeholder="For example, review last week's calls and Q4 pipeline"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13.5px] resize-none focus:outline-none focus:border-[#8B2E3A]/60" />
            </label>
            {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={() => void save()} disabled={busy} className="h-10 px-4 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13.5px] font-semibold disabled:opacity-60 inline-flex items-center gap-2">
                {busy && <Loader2 size={14} className="animate-spin" />} Schedule 1:1
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export function OneOnOnesCard({ member, title = "Upcoming 1:1s", openCreate, onCreateHandled, className }: {
  member?: string; title?: string; openCreate?: boolean; onCreateHandled?: () => void; className?: string;
}) {
  const { actor, items, members, loaded, reload } = useOneOnOnes(member);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  if (openCreate && !open) {
    setOpen(true);
    onCreateHandled?.();
  }
  async function cancel(id: string) {
    await fetch(`/api/enterprise/one-on-ones?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    setConfirm("");
    reload();
  }
  return (
    <Card className={className} title={title}
      action={<button type="button" onClick={() => setOpen(true)} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Schedule</button>}>
      {!loaded ? (
        <div className="h-16 skln rounded-xl" />
      ) : items.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-slate-500">No 1:1s scheduled. Select <b>Schedule</b> to set one up.</p>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, 5).map((o) => (
            <li key={o.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
              <Avatar name={o.memberName} size={32} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-800 truncate">{o.memberName} <span className="font-normal text-slate-400">· {o.memberRole === "ae" ? "AE" : "SDR"}</span></p>
                <p className="text-[12px] text-slate-500 inline-flex items-center gap-1"><Clock size={11} />{fmt(o.startAt)} · {o.durationMin} min</p>
              </div>
              {confirm === o.id ? (
                <span className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => void cancel(o.id)} className="text-[12px] font-semibold text-rose-600 hover:underline">Cancel 1:1</button>
                  <button type="button" onClick={() => setConfirm("")} className="text-[12px] text-slate-500 hover:underline">Keep</button>
                </span>
              ) : (
                <span className="flex items-center gap-1 shrink-0">
                  <a href={googleCalendarUrl(o)} target="_blank" rel="noreferrer" title="Add to Google Calendar" className="p-1.5 rounded-lg text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-50"><CalendarPlus size={15} /></a>
                  <button type="button" onClick={() => setConfirm(o.id)} title="Cancel 1:1" className={cx("p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50")}><X size={15} /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && <OneOnOneModal actor={actor} members={members} presetMember={member} onClose={() => setOpen(false)} onSaved={() => reload()} />}
    </Card>
  );
}
