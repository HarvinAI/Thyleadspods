"use client";

import { withBase } from "@/lib/base-path";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft, ArrowUpRight, ClipboardPaste, Copy, Delete, Grid3x3, Headphones, Loader2, Mic, MicOff, Phone, PhoneCall,
  PhoneIncoming, PhoneOff, Play, RefreshCw, Search, Settings2, Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useTwilioDevice, type DeviceState } from "./use-twilio-device";
import TwilioSetup, { type SetupData } from "./twilio-setup";

const KEYPAD: Array<{ d: string; l: string }> = [
  { d: "1", l: "" }, { d: "2", l: "ABC" }, { d: "3", l: "DEF" },
  { d: "4", l: "GHI" }, { d: "5", l: "JKL" }, { d: "6", l: "MNO" },
  { d: "7", l: "PQRS" }, { d: "8", l: "TUV" }, { d: "9", l: "WXYZ" },
  { d: "*", l: "" }, { d: "0", l: "+" }, { d: "#", l: "" },
];

type CallRow = {
  callSid: string; direction: string; from: string; to: string; actorEmail: string; callerId: string;
  status: string; duration: number; startedAt: string | null; recordingSid: string; recordingDuration: number;
  notes: string; outcome: string; source: "portal" | "twilio";
};

type Teammate = { name: string; email: string; identity: string };

const STATE_CHIP: Record<DeviceState, { label: string; cls: string }> = {
  loading: { label: "Loading", cls: "bg-slate-100 text-slate-600" },
  connecting: { label: "Connecting", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  ready: { label: "Ready", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  offline: { label: "Offline", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  "not-configured": { label: "Not configured", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  "no-access": { label: "No access", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  "mic-blocked": { label: "Mic blocked", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const STATUS_PILL: Record<string, string> = {
  completed: "bg-emerald-50 text-emerald-700",
  "in-progress": "bg-sky-50 text-sky-700",
  ringing: "bg-amber-50 text-amber-700",
  initiated: "bg-slate-100 text-slate-600",
  queued: "bg-slate-100 text-slate-600",
  busy: "bg-rose-50 text-rose-700",
  failed: "bg-rose-50 text-rose-700",
  "no-answer": "bg-rose-50 text-rose-700",
  canceled: "bg-slate-100 text-slate-500",
};

const OUTCOME_LABEL: Record<string, string> = {
  connected: "Connected", voicemail: "Voicemail", "no-answer": "No answer", "wrong-number": "Wrong number",
  callback: "Call back", interested: "Interested", "not-interested": "Not interested",
};

function toE164(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const plus = s.startsWith("+") || s.startsWith("00");
  const digits = s.replace(/\D/g, "").replace(/^00/, "");
  if (digits.length < 7 || digits.length > 15) return "";
  if (plus) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

function pastedNumber(text: string): string {
  const m = text.match(/\+?[\d][\d\s().-]{6,}\d/);
  return m ? m[0].replace(/[^\d+]/g, "") : "";
}

function mmss(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function when(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function partyOf(r: CallRow): string {
  const other = r.direction === "inbound" ? r.from : r.to;
  return other.replace(/^client:/, "");
}

function Keypad({ ready, onDial, busy }: { ready: boolean; onDial: (to: string) => Promise<void>; busy: boolean }) {
  const [number, setNumber] = useState("");
  const [note, setNote] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialled = toE164(number);

  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(""), 1500); };

  async function paste() {
    try {
      const found = pastedNumber(await navigator.clipboard.readText());
      if (found) { setNumber(found); flash("Pasted"); } else flash("No phone number on the clipboard");
    } catch { inputRef.current?.focus(); flash("Press ⌘V to paste"); }
  }

  async function copy() {
    if (!number) return;
    try { await navigator.clipboard.writeText(dialled || number); flash("Copied"); } catch { inputRef.current?.select(); }
  }

  async function call() {
    if (!dialled) { flash("Enter a full number with country code"); return; }
    await onDial(dialled);
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5">
      <p className="text-[12.5px] font-semibold text-slate-500">Call a phone number</p>
      <div className="h-16 mt-1 flex flex-col items-center justify-center">
        <input
          ref={inputRef}
          value={number}
          onChange={(e) => setNumber(e.target.value.replace(/[^0-9+*#()\-.\s]/g, ""))}
          onPaste={(e) => {
            const found = pastedNumber(e.clipboardData.getData("text"));
            if (found) { e.preventDefault(); setNumber(found); flash("Pasted"); }
          }}
          onKeyDown={(e) => { if (e.key === "Enter") void call(); }}
          inputMode="tel"
          aria-label="Phone number"
          placeholder="+1 415 555 0100"
          className="w-full bg-transparent text-center text-[26px] font-light tracking-wide text-slate-900 tabular-nums outline-none placeholder:text-slate-300"
        />
        {dialled && dialled !== number && <p className="text-[11px] text-slate-400 tabular-nums">will dial {dialled}</p>}
      </div>
      <div className="flex items-center justify-center gap-1.5">
        <button type="button" onClick={() => void paste()} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[var(--primary)] hover:bg-slate-100"><ClipboardPaste size={12} /> Paste</button>
        {number && <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[var(--primary)] hover:bg-slate-100"><Copy size={12} /> Copy</button>}
        {number && <button type="button" onClick={() => setNumber("")} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-rose-600 hover:bg-slate-100">Clear</button>}
      </div>
      <div className="grid grid-cols-3 gap-3 mt-3 justify-items-center">
        {KEYPAD.map((k) => (
          <button key={k.d} type="button" onClick={() => setNumber((n) => n + k.d)}
            onContextMenu={k.d === "0" ? (e) => { e.preventDefault(); setNumber((n) => n + "+"); } : undefined}
            title={k.d === "0" ? "Right-click for +" : undefined}
            className="w-[64px] h-[64px] rounded-full bg-slate-100 hover:bg-slate-200 active:bg-slate-300 transition-colors flex flex-col items-center justify-center leading-none">
            <span className="text-[24px] text-slate-900">{k.d}</span>
            {k.l && <span className="text-[9px] font-semibold tracking-[0.12em] text-slate-500 mt-0.5">{k.l}</span>}
          </button>
        ))}
      </div>
      <p className="h-5 mt-2 text-center text-[11.5px] font-semibold text-emerald-600">{note}</p>
      <div className="grid grid-cols-3 items-center mt-1 justify-items-center">
        <span />
        <button type="button" onClick={() => void call()} disabled={!ready || busy || !number}
          title={ready ? "Call" : "Calling isn't connected"}
          className="w-[64px] h-[64px] rounded-full bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30">
          {busy ? <Loader2 size={24} className="animate-spin" /> : <Phone size={24} />}
        </button>
        {number ? (
          <button type="button" onClick={() => setNumber((n) => n.slice(0, -1))} className="w-10 h-10 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center" aria-label="Delete"><Delete size={18} /></button>
        ) : <span />}
      </div>
    </div>
  );
}

function LivePanel({ dev }: { dev: ReturnType<typeof useTwilioDevice> }) {
  const { live } = dev;
  const [now, setNow] = useState(() => Date.now());
  const [pad, setPad] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (live.phase === "idle" || live.phase === "incoming") return null;
  const phaseLabel = live.phase === "connecting" ? "Connecting…" : live.phase === "ringing" ? "Ringing…" : "On call";
  const secs = live.answeredAt ? (now - live.answeredAt) / 1000 : 0;
  return (
    <div className="bg-[#0F172A] text-white rounded-2xl p-5 shadow-xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${live.phase === "in-call" ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />{phaseLabel}
          </p>
          <p className="mt-1 text-[22px] font-semibold truncate">{live.label}</p>
          <p className="text-[12px] text-slate-400">{live.direction === "inbound" ? "Incoming call" : "Outgoing call"}{live.label !== live.to ? ` · ${live.to}` : ""}</p>
        </div>
        <p className="text-[26px] font-light tabular-nums">{live.answeredAt ? mmss(secs) : "--:--"}</p>
      </div>
      {pad && (
        <div className="grid grid-cols-3 gap-2 mt-4 max-w-[240px]">
          {KEYPAD.map((k) => (
            <button key={k.d} type="button" onClick={() => dev.sendDigits(k.d === "0" ? "0" : k.d)}
              className="h-11 rounded-xl bg-white/10 hover:bg-white/20 text-[18px]">{k.d}</button>
          ))}
        </div>
      )}
      <div className="mt-5 flex items-center gap-3">
        <button type="button" onClick={dev.toggleMute} disabled={live.phase !== "in-call"}
          className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold ${live.muted ? "bg-amber-500 text-white" : "bg-white/10 hover:bg-white/20"} disabled:opacity-40`}>
          {live.muted ? <MicOff size={15} /> : <Mic size={15} />}{live.muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" onClick={() => setPad((p) => !p)} disabled={live.phase !== "in-call"}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold bg-white/10 hover:bg-white/20 disabled:opacity-40">
          <Grid3x3 size={15} />Keypad
        </button>
        <button type="button" onClick={dev.hangup}
          className="ml-auto inline-flex items-center gap-2 h-10 px-5 rounded-xl text-[13px] font-semibold bg-rose-600 hover:bg-rose-700">
          <PhoneOff size={15} />Hang up
        </button>
      </div>
    </div>
  );
}

function IncomingBanner({ dev }: { dev: ReturnType<typeof useTwilioDevice> }) {
  if (dev.live.phase !== "incoming") return null;
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] w-[min(440px,92vw)] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 flex items-center gap-3">
      <span className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center animate-pulse"><PhoneIncoming size={20} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-slate-500">Incoming call</p>
        <p className="text-[15px] font-semibold text-slate-900 truncate">{dev.live.label}</p>
      </div>
      <button type="button" onClick={dev.reject} className="h-10 px-4 rounded-xl text-[13px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100">Decline</button>
      <button type="button" onClick={dev.accept} className="h-10 px-4 rounded-xl text-[13px] font-semibold bg-emerald-500 text-white hover:bg-emerald-600">Accept</button>
    </div>
  );
}

function Teammates({ actor, ready, onCall, busy }: { actor: string; ready: boolean; onCall: (identity: string, label: string) => void; busy: boolean }) {
  const [list, setList] = useState<Teammate[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/twilio/teammates?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { teammates: [] }))
      .then((j) => { if (!off) setList(j.teammates || []); })
      .catch(() => { if (!off) setList([]); });
    return () => { off = true; };
  }, [actor]);
  const shown = (list || []).filter((t) => !q || `${t.name} ${t.email}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4">
      <p className="text-[13px] font-semibold text-slate-900 inline-flex items-center gap-2"><Users size={15} className="text-[#8B2E3A]" />Call a teammate</p>
      <p className="text-[11.5px] text-slate-500 mt-0.5">Browser-to-browser — works on the trial account with no phone number. They need this page open.</p>
      <div className="relative mt-3">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teammates…" className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20" />
      </div>
      <ul className="mt-2 divide-y divide-slate-100">
        {list === null && <li className="py-4 text-center text-[12px] text-slate-400">Loading…</li>}
        {list !== null && shown.length === 0 && <li className="py-4 text-center text-[12px] text-slate-400">No teammates found.</li>}
        {shown.map((t) => (
          <li key={t.email} className="py-2 flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold grid place-items-center">{t.name.slice(0, 2).toUpperCase()}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-medium text-slate-800 truncate">{t.name}</span>
              <span className="block text-[11px] text-slate-400 truncate">{t.email}</span>
            </span>
            <button type="button" disabled={!ready || busy} onClick={() => onCall(t.identity, t.name)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-40">
              <PhoneCall size={12} />Call
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function History({ actor, refreshKey }: { actor: string; refreshKey: number }) {
  const [rows, setRows] = useState<CallRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [stats, setStats] = useState({ total: 0, completed: 0, missed: 0, minutes: 0 });
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [direction, setDirection] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!actor) return;
    let off = false;
    const qs = new URLSearchParams({ actor, page: String(page), per: "12" });
    if (q.trim()) qs.set("q", q.trim());
    if (direction) qs.set("direction", direction);
    if (status) qs.set("status", status);
    fetch(`/api/twilio/calls?${qs}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }))
      .then(({ ok, j }) => {
        if (off) return;
        if (!ok) { setError(j.error || "Couldn't load call history"); setRows([]); return; }
        setError(""); setRows(j.calls || []); setTotal(j.total || 0); setPages(j.pages || 1);
        setStats(j.stats || { total: 0, completed: 0, missed: 0, minutes: 0 }); setOutcomes(j.outcomes || []);
      })
      .catch(() => { if (!off) { setError("Network error"); setRows([]); } });
    return () => { off = true; };
  }, [actor, page, q, direction, status, refreshKey, tick]);

  async function save(row: CallRow, patch: { notes?: string; outcome?: string }) {
    setRows((rs) => (rs || []).map((r) => (r.callSid === row.callSid ? { ...r, ...patch } : r)));
    const r = await fetch("/api/twilio/calls", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, callSid: row.callSid, ...patch }) }).catch(() => null);
    if (!r || !r.ok) { const j = r ? await r.json().catch(() => ({})) : {}; setError(j.error || "Couldn't save"); setTick((t) => t + 1); }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3 flex-wrap">
        <div>
          <p className="text-[15px] font-semibold text-slate-900">Call history</p>
          <p className="text-[12px] text-slate-500">{stats.total} calls · {stats.completed} completed · {stats.missed} missed · {stats.minutes} min talked</p>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search number, notes…" className="h-9 w-52 pl-8 pr-3 rounded-lg border border-slate-200 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20" />
          </div>
          <select value={direction} onChange={(e) => { setDirection(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 text-[12.5px]">
            <option value="">All directions</option><option value="outbound">Outgoing</option><option value="inbound">Incoming</option>
          </select>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 text-[12.5px]">
            <option value="">Any status</option><option value="completed">Completed</option><option value="missed">Missed / failed</option>
          </select>
          <button type="button" onClick={() => setTick((t) => t + 1)} className="h-9 w-9 grid place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw size={14} /></button>
        </div>
      </div>
      {error && <p className="px-5 py-2 text-[12px] text-rose-700 bg-rose-50 border-b border-rose-100">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Call</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold">Duration</th>
              <th className="px-4 py-2.5 font-semibold">When</th>
              <th className="px-4 py-2.5 font-semibold">By</th>
              <th className="px-4 py-2.5 font-semibold">Outcome</th>
              <th className="px-4 py-2.5 font-semibold">Notes</th>
              <th className="px-4 py-2.5 font-semibold">Recording</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows === null && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading…</td></tr>}
            {rows !== null && rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-12 text-center">
                <p className="text-[13.5px] font-semibold text-slate-700">No calls yet</p>
                <p className="text-[12px] text-slate-500 mt-0.5">Calls you place or receive here will be listed with their status, duration and recording.</p>
              </td></tr>
            )}
            {(rows || []).map((r) => (
              <tr key={r.callSid} className="align-top">
                <td className="px-4 py-2.5">
                  <span className="inline-flex items-center gap-2">
                    {r.direction === "inbound" ? <ArrowDownLeft size={14} className="text-sky-600" /> : <ArrowUpRight size={14} className="text-emerald-600" />}
                    <span className="font-medium text-slate-800 tabular-nums">{partyOf(r) || "—"}</span>
                  </span>
                  {r.callerId && <span className="block text-[11px] text-slate-400 ml-6">via {r.callerId.replace(/^client:/, "")}</span>}
                </td>
                <td className="px-4 py-2.5"><span className={`inline-block px-2 py-0.5 rounded-md text-[11.5px] font-semibold ${STATUS_PILL[r.status] || "bg-slate-100 text-slate-600"}`}>{r.status || "—"}</span></td>
                <td className="px-4 py-2.5 tabular-nums text-slate-700">{r.duration ? mmss(r.duration) : "—"}</td>
                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{when(r.startedAt)}</td>
                <td className="px-4 py-2.5 text-slate-600">{r.actorEmail ? r.actorEmail.split("@")[0] : r.source === "twilio" ? "Twilio log" : "—"}</td>
                <td className="px-4 py-2.5">
                  <select value={r.outcome} onChange={(e) => void save(r, { outcome: e.target.value })} className="h-8 px-2 rounded-lg border border-slate-200 text-[12px]">
                    <option value="">—</option>
                    {outcomes.map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o] || o}</option>)}
                  </select>
                </td>
                <td className="px-4 py-2.5 min-w-[180px]">
                  <input defaultValue={r.notes} onBlur={(e) => { if (e.target.value !== r.notes) void save(r, { notes: e.target.value }); }}
                    placeholder="Add a note…" className="w-full h-8 px-2 rounded-lg border border-transparent hover:border-slate-200 focus:border-slate-300 text-[12px] focus:outline-none" />
                </td>
                <td className="px-4 py-2.5">
                  {r.recordingSid ? (
                    playing === r.recordingSid ? (
                      <audio controls autoPlay className="h-8 w-56" src={withBase(`/api/twilio/recording-audio?actor=${encodeURIComponent(actor)}&sid=${encodeURIComponent(r.recordingSid)}`)} />
                    ) : (
                      <button type="button" onClick={() => setPlaying(r.recordingSid)} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA]"><Play size={12} />{mmss(r.recordingDuration)}</button>
                    )
                  ) : <span className="text-slate-400">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
        <span>{total ? `Page ${page} of ${pages} · ${total} calls` : ""}</span>
        <span className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 px-3 rounded-lg border border-slate-200 disabled:opacity-40">Previous</button>
          <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="h-8 px-3 rounded-lg border border-slate-200 disabled:opacity-40">Next</button>
        </span>
      </div>
    </div>
  );
}

export default function TwilioConsole() {
  const { user } = useAuth();
  const actor = (user?.email || "").toLowerCase();
  const [tab, setTab] = useState<"dialer" | "setup">("dialer");
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [setupTick, setSetupTick] = useState(0);
  const [callerId, setCallerId] = useState("");
  const [dialing, setDialing] = useState(false);
  const [flash, setFlash] = useState("");

  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/twilio/setup?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => r.json().catch(() => ({})))
      .then((j: SetupData) => { if (!off) setSetup(j); })
      .catch(() => { if (!off) setSetup({ configured: false, admin: false }); });
    return () => { off = true; };
  }, [actor, setupTick]);

  const callerOptions = useMemo(() => [
    ...(setup?.numbers || []).map((n) => ({ value: n.phone, label: `${n.phone} · Twilio number` })),
    ...(setup?.verifiedCallerIds || []).map((v) => ({ value: v.phone, label: `${v.phone} · Verified caller ID` })),
  ], [setup]);
  const effectiveCaller = callerId || callerOptions[0]?.value || "";

  const dev = useTwilioDevice(actor, effectiveCaller);
  const chip = STATE_CHIP[dev.state];
  const ready = dev.state === "ready";

  const place = useCallback(async (to: string, label?: string) => {
    setDialing(true);
    const res = await dev.dial(to, label);
    setDialing(false);
    if (!res.ok) setFlash(res.error || "Couldn't place the call");
  }, [dev]);

  const dialPhone = useCallback(async (to: string) => {
    if (!effectiveCaller) { setFlash("Add a Twilio number or verify a caller ID in Setup before calling phones."); return; }
    await place(to);
  }, [effectiveCaller, place]);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(""), 5000);
    return () => window.clearTimeout(t);
  }, [flash]);

  return (
    <div className="px-8 pt-6 pb-10 max-w-[1500px]">
      <IncomingBanner dev={dev} />
      <div className="flex items-start gap-4 flex-wrap">
        <span className="w-11 h-11 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center"><Headphones size={20} /></span>
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold text-slate-900 inline-flex items-center gap-2">Twilio
            <span className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-full border ${chip.cls}`}>{chip.label}</span>
            {setup?.account?.type === "Trial" && <span className="text-[11.5px] font-semibold px-2 py-0.5 rounded-full border bg-violet-50 text-violet-700 border-violet-200">Trial account</span>}
          </h1>
          <p className="text-[13px] text-slate-500">Browser calling through Twilio — testing alongside the main Dialer.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="text-[12px] text-slate-500">Caller ID</label>
          <select value={effectiveCaller} onChange={(e) => setCallerId(e.target.value)} disabled={callerOptions.length === 0}
            title={callerOptions.length === 0 ? "No Twilio number or verified caller ID yet — see Setup" : "Number the other side will see"}
            className="h-9 px-2 rounded-lg border border-slate-200 text-[12.5px] min-w-[220px] disabled:bg-slate-50 disabled:text-slate-400">
            {callerOptions.length === 0 && <option value="">No caller ID available</option>}
            {callerOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-1 border-b border-slate-200">
        {([["dialer", "Dialer", Phone], ["setup", "Setup", Settings2]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 px-4 h-10 text-[13px] font-semibold border-b-2 -mb-px ${tab === k ? "border-[var(--select-border)] text-[var(--select)]" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            <Icon size={14} />{label}
          </button>
        ))}
      </div>

      {(dev.error || flash) && (
        <p className="mt-4 text-[12.5px] px-3 py-2 rounded-lg border bg-amber-50 border-amber-200 text-amber-900">{flash || dev.error}</p>
      )}
      {dev.state === "not-configured" && <p className="mt-4 text-[12.5px] px-3 py-2 rounded-lg border bg-rose-50 border-rose-200 text-rose-800">Twilio isn&apos;t configured on the server yet, so calling is off.</p>}
      {dev.state === "no-access" && <p className="mt-4 text-[12.5px] px-3 py-2 rounded-lg border bg-rose-50 border-rose-200 text-rose-800">You don&apos;t have access to Twilio calling. Ask an admin to grant the Twilio tab.</p>}

      {tab === "dialer" ? (
        <div className="mt-5 grid grid-cols-1 xl:grid-cols-[340px_1fr] gap-5">
          <div className="space-y-5">
            <Keypad ready={ready} busy={dialing || dev.live.phase !== "idle"} onDial={dialPhone} />
            {!effectiveCaller && setup?.configured && (
              <p className="text-[12px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">
                Calls to phones need a Twilio number or a verified caller ID. Open <button type="button" onClick={() => setTab("setup")} className="font-semibold text-[#8B2E3A] hover:underline">Setup</button> to add one.
              </p>
            )}
            <Teammates actor={actor} ready={ready} busy={dialing || dev.live.phase !== "idle"} onCall={(identity, name) => void place(`client:${identity}`, name)} />
          </div>
          <div className="space-y-5 min-w-0">
            <LivePanel dev={dev} />
            <History actor={actor} refreshKey={dev.lastEnded} />
          </div>
        </div>
      ) : (
        <div className="mt-5">
          <TwilioSetup actor={actor} data={setup} deviceState={dev.state} identity={dev.identity} onChanged={() => setSetupTick((t) => t + 1)} />
        </div>
      )}
    </div>
  );
}
