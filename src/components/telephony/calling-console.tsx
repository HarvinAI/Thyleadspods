"use client";

import { withBase } from "@/lib/base-path";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowDownLeft, FileText, Grid3x3, MicOff, Pause, Play, ArrowUpRight, CheckCircle2, ExternalLink, KeyRound, Loader2, Phone, PhoneCall,
  PhoneOff, RefreshCw, Search, Settings2, ShoppingCart, Users, Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, Card } from "@/components/enterprise/head/kit";
import { BRAND, Dropdown, IosKeypad, OutcomeChip, fmtClock, fmtDuration, longWhen, outcomeTone, when as dialerWhen } from "@/components/enterprise/sdr/dialer/dialer-ui";
import { QUICK_OUTCOMES } from "@/lib/enterprise/sdr-demo-dialer";

type Scope = "agency" | "company";
type Country = { iso: string; name: string; code: string };
type NumberRow = { sid: string; phoneNumber: string; friendlyName: string; country: string; region: string; voice: boolean; sms: boolean };
type Account = {
  sid: string; region: "in" | "sg"; status: "connected" | "error"; lastError: string; keyTail: string;
  balance: number | null; balanceAt: string | null; numbers: NumberRow[]; numbersAt: string | null; defaultCallerId: string;
  allowedCountries: string[]; record: boolean; maxMinutes: number; lowBalanceAt: number; lowBalance: boolean; connectedBy: string; connectedAt: string | null;
};
type Member = { email: string; name: string; role: string; phone: string; callerId: string; enabled: boolean };
type Snapshot = { me: { email: string; name: string; admin: boolean; scope: Scope }; account: Account | null; mine: Member; team: Member[]; countries: Country[]; outcomes: string[] };
type Call = {
  id: string; callSid: string; direction: string; actorEmail: string; actorName: string; to: string; toCountry: string; callerId: string;
  contactName: string; company: string; status: string; agentLeg: string; customerLeg: string; final: boolean;
  startedAt: string | null; answeredAt: string | null; endedAt: string | null; duration: number; talkSeconds: number; price: number | null;
  hasRecording: boolean; error: string; notes: string; outcome: string; createdAt: string;
};
type AgentStat = { email: string; name: string; calls: number; answered: number; talkSeconds: number; cost: number };
type CallList = { calls: Call[]; total: number; page: number; pageSize: number; totals: { calls: number; answered: number; talkSeconds: number; cost: number }; byAgent: AgentStat[] };

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(" ");
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const talk = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s`);
const when = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const flagOf = (iso: string) => (iso && iso.length === 2 ? String.fromCodePoint(...iso.split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "");

function money(n: number | null | undefined, region: "in" | "sg" | undefined) {
  if (n === null || n === undefined) return "—";
  return `${region === "sg" ? "$" : "₹"}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function statusLabel(c: Call): { text: string; cls: string } {
  if (!c.final) {
    if (c.status === "in-progress" && c.answeredAt) return { text: "Connected", cls: "bg-sky-50 text-sky-700" };
    return { text: "In progress", cls: "bg-amber-50 text-amber-700" };
  }
  if (c.talkSeconds > 0) return { text: "Answered", cls: "bg-emerald-50 text-emerald-700" };
  if (c.agentLeg && c.agentLeg !== "completed") return { text: "You missed it", cls: "bg-slate-100 text-slate-600" };
  if (c.status === "busy") return { text: "Busy", cls: "bg-rose-50 text-rose-700" };
  if (c.status === "no-answer" || c.customerLeg === "no-answer") return { text: "No answer", cls: "bg-rose-50 text-rose-700" };
  if (c.status === "failed") return { text: "Failed", cls: "bg-rose-50 text-rose-700" };
  return { text: c.status || "Ended", cls: "bg-slate-100 text-slate-600" };
}

function useTelephony(scope: Scope) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const fetchSnapshot = useCallback((refresh: boolean) => fetch(`/api/telephony?actor=${encodeURIComponent(actor)}&scope=${scope}${refresh ? "&refresh=1" : ""}`, { cache: "no-store" })
    .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }))
    .then(({ ok, j }) => {
      if (!ok) { setError(j.error || "Couldn't load calling."); return; }
      setError("");
      setData(j as Snapshot);
    })
    .catch(() => setError("Couldn't load calling.")), [actor, scope]);
  const load = useCallback(async (refresh = false) => { if (actor) await fetchSnapshot(refresh); }, [actor, fetchSnapshot]);
  useEffect(() => { if (actor) void fetchSnapshot(false); }, [actor, fetchSnapshot]);
  const post = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    const r = await fetch("/api/telephony", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, scope, action, ...payload }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false as const, error: String(j.error || "Something went wrong.") };
    if (j.me) setData(j as Snapshot);
    return { ok: true as const, data: j };
  }, [actor, scope]);
  return { actor, data, error, load, post };
}

const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-colors disabled:opacity-50";
const primary = `${btn} px-3.5 py-2 bg-[var(--primary)] text-white hover:opacity-90`;
const ghost = `${btn} px-3 py-2 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const input = "w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[var(--primary)]";
const card = "bg-white border border-slate-200 rounded-2xl";

function Banner({ tone, children }: { tone: "error" | "warn" | "ok"; children: React.ReactNode }) {
  const cls = tone === "error" ? "bg-rose-50 border-rose-100 text-rose-700" : tone === "warn" ? "bg-amber-50 border-amber-100 text-amber-800" : "bg-emerald-50 border-emerald-100 text-emerald-700";
  return <div className={cx("flex items-start gap-2 px-3.5 py-2.5 rounded-xl border text-[13px]", cls)}>{tone === "ok" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}<div>{children}</div></div>;
}

function ConnectAccount({ post, admin }: { post: ReturnType<typeof useTelephony>["post"]; admin: boolean }) {
  const [sid, setSid] = useState("");
  const [key, setKey] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!admin) {
    return <div className={cx(card, "p-6")}><p className="text-[15px] font-semibold text-slate-900">Calling isn’t set up yet</p><p className="mt-1 text-[13.5px] text-slate-500">Your admin needs to connect your company’s calling account. Once that’s done you can call from here.</p></div>;
  }
  const steps = [
    { t: "Create your account", d: <>Sign up at <a href="https://my.in.exotel.com" target="_blank" rel="noreferrer" className="font-semibold text-[var(--primary)] hover:underline inline-flex items-center gap-0.5">my.in.exotel.com <ExternalLink size={11} /></a> with your company email.</> },
    { t: "Add company details", d: "Go to My Account → Profile → Company Info and enter your company's PAN." },
    { t: "Start eKYC", d: "Start the eKYC process from the Exotel dashboard." },
    { t: "Verify", d: "Complete face verification and sign the document from the link emailed to you." },
    { t: "Get approved", d: "Tell your Exotel contact once documents are submitted. After approval, buy a number and ask them to enable international calling." },
    { t: "Connect it here", d: "Copy the Account SID, API key and API token from Settings → API Settings and paste them below." },
  ];
  async function connect() {
    setBusy(true); setErr("");
    const r = await post("connect", { sid, apiKey: key, apiToken: token });
    setBusy(false);
    if (!r.ok) setErr(r.error);
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
      <div className={cx(card, "p-6")}>
        <p className="text-[15px] font-semibold text-slate-900">Set up international calling</p>
        <p className="mt-1 text-[13px] text-slate-500">Your company uses its own Exotel account and completes its own KYC, so you own your calling traffic and compliance. Calls and charges go to that account.</p>
        <ol className="mt-5 space-y-3.5">
          {steps.map((s, i) => (
            <li key={s.t} className="flex gap-3">
              <span className="w-6 h-6 shrink-0 rounded-full bg-[#FAEFF1] text-[var(--primary)] text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
              <div><p className="text-[13.5px] font-semibold text-slate-800">{s.t}</p><p className="text-[12.5px] text-slate-500">{s.d}</p></div>
            </li>
          ))}
        </ol>
      </div>
      <div className={cx(card, "p-6 h-fit")}>
        <p className="text-[15px] font-semibold text-slate-900 inline-flex items-center gap-2"><KeyRound size={16} /> Connect your account</p>
        <div className="mt-4 space-y-3">
          <label className="block"><span className="text-[12px] font-semibold text-slate-500">Account SID</span><input className={input} value={sid} onChange={(e) => setSid(e.target.value)} placeholder="e.g. yourcompany1" autoComplete="off" /></label>
          <label className="block"><span className="text-[12px] font-semibold text-slate-500">API key</span><input className={input} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /></label>
          <label className="block"><span className="text-[12px] font-semibold text-slate-500">API token</span><input className={input} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="new-password" /></label>
          {err && <Banner tone="error">{err}</Banner>}
          <button type="button" className={cx(primary, "w-full")} disabled={busy || !sid.trim() || !key.trim() || !token.trim()} onClick={() => void connect()}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} Verify and connect
          </button>
          <p className="text-[11.5px] text-slate-400">We check the keys against your account before saving. They’re stored encrypted and only used to place your team’s calls.</p>
        </div>
      </div>
    </div>
  );
}

function MyPhone({ mine, post, numbers }: { mine: Member; post: ReturnType<typeof useTelephony>["post"]; numbers: NumberRow[] }) {
  const [phone, setPhone] = useState(mine.phone);
  const [callerId, setCallerId] = useState(mine.callerId);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await post("agent", { phone, callerId });
    setBusy(false);
    setMsg(r.ok ? { tone: "ok", text: "Saved." } : { tone: "error", text: r.error });
  }
  return (
    <Card title="Your phone" subtitle="We ring this number first, then connect the person you’re calling." bodyClassName="!pt-3">
      <div className="grid gap-2.5">
        <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98XXXXXXXX" inputMode="tel" />
        {numbers.length > 1 && (
          <select className={input} value={callerId} onChange={(e) => setCallerId(e.target.value)}>
            <option value="">Show the team’s default number</option>
            {numbers.map((n) => <option key={n.phoneNumber} value={n.phoneNumber}>Show {n.phoneNumber}</option>)}
          </select>
        )}
        {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
        <button type="button" className={ghost} disabled={busy || (phone === mine.phone && callerId === mine.callerId)} onClick={() => void save()}>Save</button>
      </div>
    </Card>
  );
}

function Control({ icon: Icon, label }: { icon: typeof Phone; label: string }) {
  return (
    <span title="Use your phone’s own controls during the call" className="flex flex-col items-center gap-1.5 cursor-not-allowed">
      <span className="w-12 h-12 rounded-full grid place-items-center border border-slate-200 bg-white text-slate-700 shadow-sm opacity-40"><Icon size={19} /></span>
      <span className="text-[12px] font-medium text-slate-400">{label}</span>
    </span>
  );
}

const DAY_OPTIONS = ["Today", "Yesterday", "Last 7 Days"];
const dayKey = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);

function Dial({ scope, actor, data, post }: { scope: Scope; actor: string; data: Snapshot; post: ReturnType<typeof useTelephony>["post"] }) {
  const a = data.account!;
  const [live, setLive] = useState<Call | null>(null);
  const [target, setTarget] = useState<Call | null>(null);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [callerId, setCallerId] = useState("");
  const [err, setErr] = useState("");
  const [notes, setNotes] = useState("");
  const [outcome, setOutcome] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [recent, setRecent] = useState<Call[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [logOutcome, setLogOutcome] = useState("All Outcomes");
  const [logDay, setLogDay] = useState("Today");
  const [now, setNow] = useState(() => Date.now());
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let off = false;
    fetch(`/api/telephony/calls?actor=${encodeURIComponent(actor)}&scope=${scope}&who=me&days=7`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as CallList) : null))
      .then((j) => { if (off) return; if (j) setRecent(j.calls); setRecentLoading(false); })
      .catch(() => { if (!off) setRecentLoading(false); });
    return () => { off = true; };
  }, [actor, scope, version]);

  const liveId = live?.id || "";
  const liveFinal = !!live?.final;
  useEffect(() => {
    if (!liveId || liveFinal) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/telephony/calls/${liveId}?actor=${encodeURIComponent(actor)}&scope=${scope}`, { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.call) {
        const c = j.call as Call;
        setLive(c);
        setTarget((t0) => (t0 && t0.id === c.id ? { ...c, notes: t0.notes, outcome: t0.outcome } : t0));
        if (c.final) setVersion((v) => v + 1);
      }
    }, 3000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(t); clearInterval(tick); };
  }, [liveId, liveFinal, actor, scope]);

  async function call(number: string, contactName = name, co = company) {
    setErr(""); setSaved("");
    const r = await fetch("/api/telephony/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, scope, to: number, contactName, company: co, callerId }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error || "Couldn’t place the call."); return; }
    const c = j.call as Call;
    setLive(c); setTarget(c); setNotes(""); setOutcome(""); setNow(Date.now());
    setVersion((v) => v + 1);
  }

  function pick(c: Call) {
    if (live && !live.final) return;
    setTarget(c); setNotes(c.notes || ""); setOutcome(c.outcome || ""); setSaved("");
  }

  async function save() {
    if (!target) return;
    setSaving(true); setSaved("");
    const r = await fetch("/api/telephony/calls", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, scope, id: target.id, notes, outcome }) });
    setSaving(false);
    if (!r.ok) { const j = await r.json().catch(() => ({})); setSaved(j.error || "Couldn’t save."); return; }
    setSaved("Saved.");
    setRecent((rs) => rs.map((c) => (c.id === target.id ? { ...c, notes, outcome } : c)));
    if (live?.final && live.id === target.id) { setLive(null); setName(""); setCompany(""); }
  }

  function play(c: Call) {
    if (playing === c.id) { audio.current?.pause(); setPlaying(""); return; }
    audio.current?.pause();
    const el = new Audio(withBase(`/api/telephony/recording?actor=${encodeURIComponent(actor)}&scope=${scope}&id=${c.id}`));
    el.onended = () => setPlaying("");
    el.onerror = () => setPlaying("");
    audio.current = el;
    void el.play().then(() => setPlaying(c.id)).catch(() => setPlaying(""));
  }

  const country = live ? data.countries.find((x) => x.iso === live.toCountry) : null;
  const status = !live ? "Idle" : live.final ? "Call Ended" : live.answeredAt ? "Live Call" : live.status === "in-progress" ? "Connecting" : "Ringing You";
  const elapsed = !live ? 0 : live.final ? live.talkSeconds : live.answeredAt ? Math.max(0, (now - new Date(live.answeredAt).getTime()) / 1000) : 0;
  const busy = !!live && !live.final;
  const noNumber = a.numbers.length === 0;

  const logs = recent.filter((c) => {
    const t = Date.parse(c.createdAt);
    if (logDay === "Today" && dayKey(t) !== dayKey(now)) return false;
    if (logDay === "Yesterday" && dayKey(t) !== dayKey(now - 86_400_000)) return false;
    if (logOutcome !== "All Outcomes" && c.outcome !== logOutcome) return false;
    return true;
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(290px,0.85fr)_minmax(0,1.3fr)] 2xl:grid-cols-[minmax(300px,0.9fr)_minmax(0,1.35fr)_minmax(330px,1fr)] gap-4 items-start">
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 min-w-0">
        <div className="flex items-center justify-between gap-3">
          <span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border",
            status === "Live Call" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : status === "Ringing You" || status === "Connecting" ? "bg-amber-50 text-amber-700 border-amber-200"
                : "bg-slate-50 text-slate-600 border-slate-200")}>
            <span className={cx("w-2 h-2 rounded-full", status === "Live Call" ? "bg-emerald-500 animate-pulse" : status === "Ringing You" || status === "Connecting" ? "bg-amber-500 animate-pulse" : "bg-slate-400")} />
            {status}
          </span>
          {live ? <span className="text-[15px] font-bold text-slate-900 tabular-nums">{fmtClock(elapsed)}</span> : <p className="text-[12.5px] font-semibold text-slate-500">New call</p>}
        </div>

        {!live ? (
          <>
            <div className="mt-3">
              <IosKeypad onDial={(n) => call(n)} busyLabel="Calling"
                hint={a.record ? "Your phone rings first, then we connect you. Calls are recorded." : "Your phone rings first, then we connect you."} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <input className={cx(input, "py-1.5 text-[12.5px]")} value={name} onChange={(e) => setName(e.target.value)} placeholder="Contact name" />
              <input className={cx(input, "py-1.5 text-[12.5px]")} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" />
              {a.numbers.length > 1 && (
                <select className={cx(input, "py-1.5 text-[12.5px] col-span-2")} value={callerId} onChange={(e) => setCallerId(e.target.value)}>
                  <option value="">Show my usual number</option>
                  {a.numbers.map((n) => <option key={n.phoneNumber} value={n.phoneNumber}>Show {n.phoneNumber}</option>)}
                </select>
              )}
            </div>
            {a.allowedCountries.length > 0 && (
              <p className="mt-2 text-[11.5px] text-slate-400 text-center">Allowed: {a.allowedCountries.map((iso) => `${flagOf(iso)} ${data.countries.find((c) => c.iso === iso)?.name || iso}`).join(", ")}</p>
            )}
          </>
        ) : (
          <>
            <div className="mt-4 flex items-start gap-3.5">
              <Avatar name={live.contactName || live.to} size={60} />
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-bold text-slate-900 truncate">{live.contactName || live.to}</p>
                <p className="text-[12.5px] text-slate-500 truncate tabular-nums">{flagOf(live.toCountry)} {live.to}{country ? ` · ${country.name}` : ""}</p>
                {live.company && <p className="mt-2 text-[13px] font-semibold text-slate-800 truncate">{live.company}</p>}
                <p className="mt-1 text-[12px] text-slate-500">Showing {live.callerId}</p>
              </div>
            </div>
            <p className="mt-4 text-[12.5px] text-slate-600 text-center">
              {live.final ? (live.talkSeconds ? `Talked for ${fmtDuration(live.talkSeconds)}.` : statusLabel(live).text + ".") : live.answeredAt ? "You’re connected. Hang up on your phone to end the call." : live.status === "in-progress" ? `You picked up. Dialling ${live.to}…` : "Your phone is ringing. Pick up to connect."}
            </p>
            <div className="grid grid-cols-3 gap-y-4 mt-5">
              <Control icon={MicOff} label="Mute" />
              <Control icon={Pause} label="Hold" />
              <Control icon={Grid3x3} label="Keypad" />
            </div>
            <div className="mt-6">
              {busy ? (
                <span className="w-full h-12 rounded-full bg-slate-100 text-slate-500 text-[14px] font-semibold inline-flex items-center justify-center gap-2"><PhoneOff size={17} />End the call on your phone</span>
              ) : (
                <>
                  <button type="button" onClick={() => void call(live.to, live.contactName, live.company)} disabled={noNumber}
                    className="w-full h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50">
                    <PhoneCall size={18} />Call again
                  </button>
                  <button type="button" onClick={() => { setLive(null); setName(""); setCompany(""); }}
                    className="mt-2 w-full h-9 rounded-full text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50">Back to keypad</button>
                </>
              )}
            </div>
          </>
        )}

        {err && <div className="mt-3"><Banner tone="error">{err}</Banner></div>}
        {noNumber && <div className="mt-3"><Banner tone="warn">Your calling account has no number yet. Numbers become available after KYC is approved.</Banner></div>}
        {!data.mine.phone && <div className="mt-3"><Banner tone="warn">Add your own phone number under Your phone before calling.</Banner></div>}

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
          <p className="text-[13.5px] font-bold text-slate-900 flex items-center gap-2"><FileText size={16} className="text-blue-600" />Call Notes</p>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} disabled={!target} placeholder={target ? "Jot down key points, objections, next steps..." : "Notes attach to a call once you make or pick one."}
            className="mt-2 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/15 disabled:bg-slate-50" />
          <p className="text-[11px] text-slate-400 mt-1">Saved with the call when you save the disposition.</p>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div className="px-5 pt-4 pb-4 border-b border-slate-100">
          <p className="text-[14.5px] font-bold text-slate-900">Call Details</p>
          {!target ? (
            <p className="mt-6 mb-4 text-center text-[13px] text-slate-500">Dial a number or pick a call from your recent calls.</p>
          ) : (
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 text-[13px]">
              <dt className="text-slate-500">Number</dt><dd className="text-slate-800 tabular-nums">{flagOf(target.toCountry)} {target.to}</dd>
              <dt className="text-slate-500">Status</dt><dd><span className={cx("px-2 py-0.5 rounded-full text-[11px] font-semibold", statusLabel(target).cls)}>{statusLabel(target).text}</span></dd>
              <dt className="text-slate-500">When</dt><dd className="text-slate-800">{longWhen(target.createdAt)}</dd>
              <dt className="text-slate-500">Talk time</dt><dd className="text-slate-800 tabular-nums">{target.talkSeconds ? fmtDuration(target.talkSeconds) : "—"}</dd>
              <dt className="text-slate-500">Shown number</dt><dd className="text-slate-800 tabular-nums">{target.callerId || "—"}</dd>
              <dt className="text-slate-500">Cost</dt><dd className="text-slate-800 tabular-nums">{target.final && target.price === null ? "Updating…" : money(target.price, a.region)}</dd>
              {target.error && <><dt className="text-slate-500">Problem</dt><dd className="text-rose-600">{target.error}</dd></>}
              {target.hasRecording && <><dt className="text-slate-500">Recording</dt><dd><audio controls preload="none" className="h-8 w-full max-w-[260px]" src={withBase(`/api/telephony/recording?actor=${encodeURIComponent(actor)}&scope=${scope}&id=${target.id}`)} /></dd></>}
            </dl>
          )}
        </div>
        <div className="px-5 pt-5 pb-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[14.5px] font-bold text-slate-900">Disposition</p>
            {target && <p className="text-[11.5px] text-slate-500 truncate">For {target.contactName || target.to}{target.talkSeconds ? ` · ${fmtDuration(target.talkSeconds)}` : ""}</p>}
          </div>
          <Dropdown className="mt-2.5" value={outcome || "Select call outcome..."} options={data.outcomes} onChange={(o) => { setOutcome(o); setSaved(""); }} />
          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK_OUTCOMES.map((o) => (
              <button key={o} type="button" disabled={!target} onClick={() => { setOutcome(o); setSaved(""); }}
                className={cx("h-9 px-3.5 rounded-lg border text-[12.5px] font-semibold transition-shadow disabled:opacity-40", outcomeTone(o), outcome === o ? "ring-2 ring-offset-1 ring-[var(--select-border)]" : "opacity-90 hover:opacity-100")}>
                {o}
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-end gap-3">
            {saved && <span className={cx("text-[12.5px] font-semibold", saved === "Saved." ? "text-emerald-600" : "text-rose-600")}>{saved}</span>}
            <button type="button" onClick={() => void save()} disabled={saving || !target}
              className="inline-flex items-center justify-center gap-2 h-10 px-7 rounded-xl text-[13.5px] font-semibold text-white disabled:opacity-50" style={{ background: BRAND }}>
              {saving && <Loader2 size={14} className="animate-spin" />}Save
            </button>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4 min-w-0 lg:col-span-2 2xl:col-span-1">
        <Card title="Recent Call Logs" bodyClassName="!px-3"
          action={
            <div className="flex items-center gap-2">
              <Dropdown value={logOutcome} options={["All Outcomes", ...data.outcomes]} onChange={setLogOutcome} className="w-[138px]" />
              <Dropdown value={logDay} options={DAY_OPTIONS} onChange={setLogDay} className="w-[112px]" />
            </div>
          }>
          {recentLoading ? (
            <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
          ) : logs.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-slate-500">No calls {logDay === "Today" ? "yet today" : logDay === "Yesterday" ? "yesterday" : "in the last 7 days"}{logOutcome !== "All Outcomes" ? ` marked ${logOutcome}` : ""}.</p>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[420px] overflow-auto">
              {logs.slice(0, 50).map((c) => (
                <li key={c.id} className={cx("flex items-center gap-2.5 px-2 py-2.5 rounded-lg cursor-pointer hover:bg-slate-50", target?.id === c.id && "bg-[#FAEFF1]/60")} onClick={() => pick(c)}>
                  <Avatar name={c.contactName || c.to} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-slate-800 truncate">{c.contactName || c.to}</p>
                    <p className="text-[11.5px] text-slate-500 truncate">{c.company || `${flagOf(c.toCountry)} ${c.to}`}</p>
                  </div>
                  {c.outcome ? <OutcomeChip outcome={c.outcome} /> : <span className={cx("px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap", statusLabel(c).cls)}>{statusLabel(c).text}</span>}
                  <span className="w-[48px] text-right text-[12px] text-slate-600 tabular-nums">{c.talkSeconds ? fmtDuration(c.talkSeconds) : "—"}</span>
                  <span className="w-[64px] text-right text-[12px] text-slate-600 whitespace-nowrap">{dialerWhen(c.createdAt)}</span>
                  <button type="button" aria-label={c.hasRecording ? "Play recording" : "No recording"} title={c.hasRecording ? (playing === c.id ? "Pause recording" : "Play recording") : "No recording for this call"}
                    disabled={!c.hasRecording} onClick={(e) => { e.stopPropagation(); play(c); }}
                    className="w-8 h-8 rounded-full border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent shrink-0">
                    {playing === c.id ? <Pause size={13} /> : <Play size={13} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <MyPhone key={`${data.mine.phone}|${data.mine.callerId}`} mine={data.mine} post={post} numbers={a.numbers} />
      </div>
    </div>
  );
}

function Recording({ scope, actor, id }: { scope: Scope; actor: string; id: string }) {
  const [on, setOn] = useState(false);
  const src = withBase(`/api/telephony/recording?actor=${encodeURIComponent(actor)}&scope=${scope}&id=${id}`);
  if (!on) return <button type="button" onClick={() => setOn(true)} className="text-[12px] font-semibold text-[var(--primary)] hover:underline">Play</button>;
  return <audio src={src} controls autoPlay className="h-8 w-[220px]" />;
}

function NotesCell({ scope, actor, call, outcomes, onSaved }: { scope: Scope; actor: string; call: Call; outcomes: string[]; onSaved: (c: Call) => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(call.notes);
  const [outcome, setOutcome] = useState(call.outcome);
  async function save() {
    const r = await fetch("/api/telephony/calls", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, scope, id: call.id, notes, outcome }) });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.call) { onSaved({ ...call, notes, outcome }); setOpen(false); }
  }
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="text-left max-w-[220px]">
      {call.outcome && <span className="block text-[12px] font-semibold text-slate-700">{call.outcome}</span>}
      <span className="block text-[12px] text-slate-500 truncate">{call.notes || (call.outcome ? "" : "Add notes")}</span>
    </button>;
  }
  return (
    <div className="w-[240px] space-y-1.5">
      <select className={cx(input, "py-1 text-[12.5px]")} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
        <option value="">No outcome</option>
        {outcomes.map((o) => <option key={o}>{o}</option>)}
      </select>
      <textarea className={cx(input, "py-1 text-[12.5px]")} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="flex gap-1.5 justify-end">
        <button type="button" onClick={() => setOpen(false)} className="text-[12px] font-semibold text-slate-500 px-2 py-1">Cancel</button>
        <button type="button" onClick={() => void save()} className="text-[12px] font-semibold text-white bg-[var(--primary)] rounded-md px-2.5 py-1">Save</button>
      </div>
    </div>
  );
}

function CallLog({ scope, actor, data }: { scope: Scope; actor: string; data: Snapshot }) {
  const admin = data.me.admin;
  const [who, setWho] = useState(admin ? "" : "me");
  const [status, setStatus] = useState("");
  const [days, setDays] = useState(30);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<CallList | null>(null);
  const [version, setVersion] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const region = data.account?.region;
  const params = useMemo(() => new URLSearchParams({ actor, scope, who, status, days: String(days), q: query, page: String(page) }).toString(), [actor, scope, who, status, days, query, page]);
  const key = `${params}#${version}`;
  const loading = loadedKey !== key;
  const load = () => setVersion((v) => v + 1);
  useEffect(() => {
    let off = false;
    fetch(`/api/telephony/calls?${params}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as CallList) : null))
      .then((j) => { if (off) return; if (j) setList(j); setLoadedKey(key); })
      .catch(() => { if (!off) setLoadedKey(key); });
    return () => { off = true; };
  }, [params, key]);
  const t = list?.totals;
  const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { l: "Calls", v: t ? t.calls.toLocaleString() : "—" },
          { l: "Answered", v: t ? `${t.answered.toLocaleString()}${t.calls ? ` · ${Math.round((t.answered / t.calls) * 100)}%` : ""}` : "—" },
          { l: "Talk time", v: t ? talk(t.talkSeconds) : "—" },
          { l: "Cost", v: t ? money(t.cost, region) : "—" },
        ].map((s) => <div key={s.l} className={cx(card, "px-4 py-3")}><p className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">{s.l}</p><p className="mt-1 text-[20px] font-semibold text-slate-900 tabular-nums">{s.v}</p></div>)}
      </div>
      {admin && list && list.byAgent.length > 0 && (
        <div className={cx(card, "overflow-x-auto")}>
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-400"><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5 text-right">Calls</th><th className="px-4 py-2.5 text-right">Answered</th><th className="px-4 py-2.5 text-right">Talk time</th><th className="px-4 py-2.5 text-right">Cost</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.byAgent.map((r) => (
                <tr key={r.email || "none"} className="hover:bg-slate-50 cursor-pointer" onClick={() => { setWho(r.email); setPage(0); }}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{r.name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.calls}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-600">{r.answered}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{talk(r.talkSeconds)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(r.cost, region)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={card}>
        <div className="p-4 flex flex-wrap items-center gap-2">
          <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(0); }} className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={cx(input, "pl-9")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search number, contact, company or notes" />
          </form>
          {admin && (
            <select className={cx(input, "w-auto")} value={who} onChange={(e) => { setWho(e.target.value); setPage(0); }}>
              <option value="">Everyone</option>
              <option value="me">Just me</option>
              {data.team.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </select>
          )}
          <select className={cx(input, "w-auto")} value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
            <option value="">All calls</option><option value="answered">Answered</option><option value="missed">Not answered</option><option value="live">In progress</option>
          </select>
          <select className={cx(input, "w-auto")} value={days} onChange={(e) => { setDays(Number(e.target.value)); setPage(0); }}>
            {[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d === 1 ? "Today" : `Last ${d} days`}</option>)}
          </select>
          <button type="button" className={ghost} onClick={() => void load()}>{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-400 border-t border-slate-100">
              <th className="px-4 py-2.5">When</th>{admin && <th className="px-4 py-2.5">Person</th>}<th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5">Contact</th>
              <th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5 text-right">Talk</th><th className="px-4 py-2.5 text-right">Cost</th><th className="px-4 py-2.5">Recording</th><th className="px-4 py-2.5">Outcome & notes</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(list?.calls || []).map((c) => {
                const s = statusLabel(c);
                return (
                  <tr key={c.id} className="align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{when(c.createdAt)}</td>
                    {admin && <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">{c.actorName || "—"}</td>}
                    <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-800">
                      <span className="inline-flex items-center gap-1">{c.direction === "inbound" ? <ArrowDownLeft size={13} className="text-sky-500" /> : <ArrowUpRight size={13} className="text-emerald-500" />}{flagOf(c.toCountry)} {c.to}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{c.contactName || "—"}{c.company ? <span className="block text-[11.5px] text-slate-400">{c.company}</span> : null}</td>
                    <td className="px-4 py-2.5"><span className={cx("px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap", s.cls)}>{s.text}</span>{c.error && <span className="block mt-1 text-[11px] text-rose-500 max-w-[200px]">{c.error}</span>}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{c.talkSeconds ? mmss(c.talkSeconds) : "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{money(c.price, region)}</td>
                    <td className="px-4 py-2.5">{c.hasRecording ? <Recording scope={scope} actor={actor} id={c.id} /> : <span className="text-slate-300">—</span>}</td>
                    <td className="px-4 py-2.5"><NotesCell scope={scope} actor={actor} call={c} outcomes={data.outcomes} onSaved={(nc) => setList((l) => l && { ...l, calls: l.calls.map((x) => (x.id === nc.id ? nc : x)) })} /></td>
                  </tr>
                );
              })}
              {list && list.calls.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">No calls match.</td></tr>}
            </tbody>
          </table>
        </div>
        {list && list.total > list.pageSize && (
          <div className="px-4 py-3 flex items-center justify-between border-t border-slate-100 text-[12.5px] text-slate-500">
            <span>{list.total.toLocaleString()} calls</span>
            <div className="flex items-center gap-2">
              <button type="button" className={ghost} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span>{page + 1} / {pages}</span>
              <button type="button" className={ghost} disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TeamRow({ m, numbers, post }: { m: Member; numbers: NumberRow[]; post: ReturnType<typeof useTelephony>["post"] }) {
  const [phone, setPhone] = useState(m.phone);
  const [callerId, setCallerId] = useState(m.callerId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = phone !== m.phone || callerId !== m.callerId;
  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true); setErr("");
    const r = await post("agent", { email: m.email, phone, callerId, ...extra });
    setBusy(false);
    if (!r.ok) setErr(r.error);
  }
  return (
    <tr className="align-top">
      <td className="px-4 py-3"><p className="font-semibold text-slate-800">{m.name}</p><p className="text-[11.5px] text-slate-400">{m.role} · {m.email}</p></td>
      <td className="px-4 py-3"><input className={cx(input, "py-1.5 w-[190px]")} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98XXXXXXXX" />{err && <p className="mt-1 text-[11.5px] text-rose-600 max-w-[220px]">{err}</p>}</td>
      <td className="px-4 py-3">
        <select className={cx(input, "py-1.5 w-[190px]")} value={callerId} onChange={(e) => setCallerId(e.target.value)}>
          <option value="">Team default</option>
          {numbers.map((n) => <option key={n.phoneNumber} value={n.phoneNumber}>{n.phoneNumber}</option>)}
        </select>
      </td>
      <td className="px-4 py-3">
        <button type="button" disabled={busy} onClick={() => void save({ enabled: !m.enabled })}
          className={cx("relative w-10 h-6 rounded-full transition-colors", m.enabled ? "bg-emerald-500" : "bg-slate-300")} title={m.enabled ? "Calling on" : "Calling off"}>
          <span className={cx("absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all", m.enabled ? "left-[18px]" : "left-0.5")} />
        </button>
      </td>
      <td className="px-4 py-3 text-right"><button type="button" className={ghost} disabled={!dirty || busy} onClick={() => void save()}>{busy ? <Loader2 size={14} className="animate-spin" /> : "Save"}</button></td>
    </tr>
  );
}

function Team({ data, post }: { data: Snapshot; post: ReturnType<typeof useTelephony>["post"] }) {
  return (
    <div className={cx(card, "overflow-x-auto")}>
      <div className="px-5 pt-4 pb-2">
        <p className="text-[13.5px] font-semibold text-slate-800">Who can call</p>
        <p className="text-[12px] text-slate-500">Each person’s own phone rings first, then we connect them. Pick which of your numbers people see.</p>
      </div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-400"><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Their phone</th><th className="px-4 py-2.5">Shows number</th><th className="px-4 py-2.5">Calling</th><th className="px-4 py-2.5" /></tr></thead>
        <tbody className="divide-y divide-slate-100">{data.team.map((m) => <TeamRow key={`${m.email}|${m.phone}|${m.callerId}`} m={m} numbers={data.account?.numbers || []} post={post} />)}</tbody>
      </table>
    </div>
  );
}

function BuyNumber({ post, region }: { post: ReturnType<typeof useTelephony>["post"]; region: "in" | "sg" }) {
  const [country, setCountry] = useState("IN");
  const [type, setType] = useState("Landline");
  const [contains, setContains] = useState("");
  const [rows, setRows] = useState<Array<{ phoneNumber: string; region: string; numberType: string; rentalPrice: string }> | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  async function search() {
    setBusy(true); setMsg(null); setPick("");
    const r = await post("available", { country, type, contains });
    setBusy(false);
    if (!r.ok) { setMsg({ tone: "error", text: r.error }); setRows(null); return; }
    setRows(r.data.numbers || []);
  }
  async function buy() {
    setBusy(true); setMsg(null);
    const r = await post("purchase", { phoneNumber: pick, confirm: true });
    setBusy(false);
    if (!r.ok) { setMsg({ tone: "error", text: r.error }); return; }
    setMsg({ tone: "ok", text: `Bought ${pick}. It's on your account now.` });
    setRows(null); setPick("");
  }
  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <p className="text-[13px] font-semibold text-slate-800 inline-flex items-center gap-1.5"><ShoppingCart size={14} /> Buy a number</p>
      <p className="text-[12px] text-slate-500">Charged to your calling account. Only possible after KYC is approved.</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <input className={cx(input, "w-[80px]")} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} placeholder="IN" />
        <select className={cx(input, "w-auto")} value={type} onChange={(e) => setType(e.target.value)}><option>Landline</option><option>Mobile</option><option value="TollFree">Toll free</option></select>
        <input className={cx(input, "w-[150px]")} value={contains} onChange={(e) => setContains(e.target.value)} placeholder="Contains digits" />
        <button type="button" className={ghost} disabled={busy || country.length !== 2} onClick={() => void search()}>{busy && !pick ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Search</button>
      </div>
      {msg && <div className="mt-2.5"><Banner tone={msg.tone}>{msg.text}</Banner></div>}
      {rows && (
        rows.length === 0 ? <p className="mt-2.5 text-[12.5px] text-slate-400">No numbers available for that search.</p> : (
          <div className="mt-2.5 max-h-[240px] overflow-y-auto border border-slate-100 rounded-xl divide-y divide-slate-100">
            {rows.map((n) => (
              <label key={n.phoneNumber} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50 text-[13px]">
                <input type="radio" checked={pick === n.phoneNumber} onChange={() => setPick(n.phoneNumber)} />
                <span className="font-semibold tabular-nums text-slate-800">{n.phoneNumber}</span>
                <span className="text-slate-400">{n.numberType}{n.region ? ` · ${n.region}` : ""}</span>
                <span className="ml-auto text-slate-600">{money(Number(n.rentalPrice), region)}/month</span>
              </label>
            ))}
          </div>
        )
      )}
      {pick && (
        <div className="mt-2.5 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-100">
          <p className="text-[12.5px] text-amber-800">Buy <b>{pick}</b>? The monthly rent is charged to your calling account.</p>
          <button type="button" className={primary} disabled={busy} onClick={() => void buy()}>{busy ? <Loader2 size={14} className="animate-spin" /> : null} Buy</button>
        </div>
      )}
    </div>
  );
}

function Settings({ data, post }: { data: Snapshot; post: ReturnType<typeof useTelephony>["post"] }) {
  const a = data.account!;
  const [defaultCallerId, setDefault] = useState(a.defaultCallerId);
  const [record, setRecord] = useState(a.record);
  const [maxMinutes, setMax] = useState(String(a.maxMinutes));
  const [lowBalanceAt, setLow] = useState(String(a.lowBalanceAt));
  const [allowed, setAllowed] = useState<string[]>(a.allowedCountries);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await post("settings", { defaultCallerId, record, maxMinutes: Number(maxMinutes), lowBalanceAt: Number(lowBalanceAt), allowedCountries: allowed });
    setBusy(false);
    setMsg(r.ok ? { tone: "ok", text: "Saved." } : { tone: "error", text: r.error });
  }
  const toggle = (iso: string) => setAllowed((s) => (s.includes(iso) ? s.filter((x) => x !== iso) : [...s, iso]));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-5">
        <div className={cx(card, "p-5")}>
          <p className="text-[13.5px] font-semibold text-slate-800">Calling account</p>
          <dl className="mt-3 grid grid-cols-2 gap-y-2 text-[13px]">
            <dt className="text-slate-500">Account</dt><dd className="font-semibold text-slate-800">{a.sid}</dd>
            <dt className="text-slate-500">Data centre</dt><dd className="text-slate-800">{a.region === "sg" ? "Singapore" : "Mumbai"}</dd>
            <dt className="text-slate-500">API key</dt><dd className="text-slate-800">••••{a.keyTail}</dd>
            <dt className="text-slate-500">Balance</dt><dd className={cx("font-semibold", a.lowBalance ? "text-rose-600" : "text-slate-800")}>{money(a.balance, a.region)}</dd>
            <dt className="text-slate-500">Connected by</dt><dd className="text-slate-800 truncate">{a.connectedBy || "—"}</dd>
          </dl>
          <div className="mt-4 flex gap-2">
            {!confirmOff ? <button type="button" className={cx(ghost, "text-rose-600")} onClick={() => setConfirmOff(true)}>Disconnect</button> : (
              <>
                <span className="text-[12.5px] text-slate-600 self-center">Nobody will be able to call until it’s reconnected.</span>
                <button type="button" className={cx(btn, "px-3 py-2 bg-rose-600 text-white")} onClick={() => void post("disconnect")}>Disconnect</button>
                <button type="button" className={ghost} onClick={() => setConfirmOff(false)}>Cancel</button>
              </>
            )}
          </div>
        </div>
        <div className={cx(card, "p-5")}>
          <p className="text-[13.5px] font-semibold text-slate-800">Numbers</p>
          {a.numbers.length === 0 ? <p className="mt-2 text-[12.5px] text-slate-500">No numbers on the account yet. They appear here once KYC is approved and a number is bought.</p> : (
            <ul className="mt-2 divide-y divide-slate-100">
              {a.numbers.map((n) => (
                <li key={n.phoneNumber} className="py-2 flex items-center gap-3 text-[13px]">
                  <span>{flagOf(n.country)}</span><span className="font-semibold tabular-nums text-slate-800">{n.phoneNumber}</span>
                  <span className="text-slate-400">{[n.voice && "Voice", n.sms && "SMS"].filter(Boolean).join(" · ")}</span>
                  {n.phoneNumber === a.defaultCallerId && <span className="ml-auto px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">Default</span>}
                </li>
              ))}
            </ul>
          )}
          <BuyNumber post={post} region={a.region} />
        </div>
      </div>
      <div className={cx(card, "p-5 h-fit")}>
        <p className="text-[13.5px] font-semibold text-slate-800">Call settings</p>
        <div className="mt-3 space-y-3.5">
          <label className="block"><span className="text-[12px] font-semibold text-slate-500">Default number people see</span>
            <select className={input} value={defaultCallerId} onChange={(e) => setDefault(e.target.value)}>
              <option value="">{a.numbers.length ? "First number" : "No numbers yet"}</option>
              {a.numbers.map((n) => <option key={n.phoneNumber} value={n.phoneNumber}>{n.phoneNumber}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-3"><span className="text-[13px] text-slate-700">Record calls</span><input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} className="w-4 h-4 accent-[var(--primary)]" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="text-[12px] font-semibold text-slate-500">Max call length (min)</span><input className={input} value={maxMinutes} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} /></label>
            <label className="block"><span className="text-[12px] font-semibold text-slate-500">Low balance alert ({a.region === "sg" ? "$" : "₹"})</span><input className={input} value={lowBalanceAt} onChange={(e) => setLow(e.target.value.replace(/[^\d.]/g, ""))} /></label>
          </div>
          <div>
            <p className="text-[12px] font-semibold text-slate-500">Countries your team can call</p>
            <p className="text-[11.5px] text-slate-400 mb-2">{allowed.length ? `${allowed.length} selected. Calls to anywhere else are blocked.` : "None selected means every country is allowed."}</p>
            <div className="flex flex-wrap gap-1.5 max-h-[220px] overflow-y-auto">
              {data.countries.map((c) => (
                <button key={c.iso} type="button" onClick={() => toggle(c.iso)}
                  className={cx("px-2.5 py-1 rounded-full text-[12px] border", allowed.includes(c.iso) ? "bg-[var(--select-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                  {flagOf(c.iso)} {c.name} +{c.code}
                </button>
              ))}
            </div>
          </div>
          {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
          <button type="button" className={primary} disabled={busy} onClick={() => void save()}>{busy ? <Loader2 size={14} className="animate-spin" /> : null} Save settings</button>
        </div>
      </div>
    </div>
  );
}

type Tab = "dial" | "log" | "team" | "settings";

export default function CallingConsole({ scope }: { scope: Scope }) {
  const { actor, data, error, load, post } = useTelephony(scope);
  const [tab, setTab] = useState<Tab>("dial");
  const [refreshing, setRefreshing] = useState(false);
  const a = data?.account || null;
  const tabs: Array<{ key: Tab; label: string; icon: typeof Phone }> = [
    { key: "dial", label: "Dial", icon: Phone },
    { key: "log", label: "Call log", icon: PhoneCall },
    ...(data?.me.admin ? [{ key: "team" as Tab, label: "Team", icon: Users }, { key: "settings" as Tab, label: "Settings", icon: Settings2 }] : []),
  ];
  async function refresh() {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  }
  return (
    <div className="p-6 lg:p-8 max-w-[1280px] mx-auto">
      <div className="mb-5">
        <div>
          <h1 className="text-[24px] font-bold text-slate-900 tracking-tight">International Calling</h1>
          <p className="text-[13.5px] text-slate-500">Call prospects in any country from your team’s own numbers. Every call is logged{a?.record ? " and recorded" : ""}.</p>
        </div>
      </div>
      {error && <Banner tone="error">{error}</Banner>}
      {!data && !error && <div className="py-24 flex justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}
      {data && !a && <ConnectAccount post={post} admin={data.me.admin} />}
      {data && a && (
        <>
          {a.status === "error" && <div className="mb-4"><Banner tone="error">The calling account stopped accepting our keys: {a.lastError}. {data.me.admin ? "Reconnect it under Settings." : "Ask your admin to reconnect it."}</Banner></div>}
          {a.lowBalance && <div className="mb-4"><Banner tone="warn">Balance is low ({money(a.balance, a.region)}). Top up your calling account so calls don’t stop.</Banner></div>}
          <div className="flex items-end gap-1 mb-5 border-b border-slate-200">
            {tabs.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)}
                className={cx("inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13.5px] font-semibold border-b-2 -mb-px", tab === t.key ? "border-[var(--primary)] text-[var(--primary)]" : "border-transparent text-slate-500 hover:text-slate-800")}>
                <t.icon size={15} /> {t.label}
              </button>
            ))}
            <div className="ml-auto mb-1.5 flex items-center gap-2">
              <span className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[13px] font-semibold", a.lowBalance ? "bg-rose-50 border-rose-100 text-rose-700" : "bg-white border-slate-200 text-slate-700")} title="Calling account balance">
                <Wallet size={14} /> {money(a.balance, a.region)}
              </span>
              <button type="button" className={cx(ghost, "h-8 py-0")} onClick={() => void refresh()} title="Refresh balance and numbers">{refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>
            </div>
          </div>
          {tab === "dial" && <Dial scope={scope} actor={actor} data={data} post={post} />}
          {tab === "log" && <CallLog scope={scope} actor={actor} data={data} />}
          {tab === "team" && data.me.admin && <Team data={data} post={post} />}
          {tab === "settings" && data.me.admin && (a.status === "error" ? <div className="space-y-5"><ConnectAccount post={post} admin /><Settings data={data} post={post} /></div> : <Settings data={data} post={post} />)}
        </>
      )}
    </div>
  );
}
