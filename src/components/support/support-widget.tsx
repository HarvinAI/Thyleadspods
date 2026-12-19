"use client";

import { useVelocityTilt } from "@/components/ui/motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, ArrowUp, CalendarClock, Check, ChevronLeft, ChevronRight, Headphones, Headset, House, Loader2, MessageSquare, MessageSquareText, Send, Ticket, TicketCheck, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { HARVIN_LOGO } from "@/lib/base-path";

type Action = { type: "navigate"; href: string; label: string } | { type: "handoff"; label: string } | { type: "schedule"; label: string };
type Msg = { id: string; from: "user" | "bot" | "agent" | "system"; authorName: string; text: string; actions: Action[]; at: string };
type Conv = { id: string; status: "bot" | "waiting" | "open" | "closed"; agentName: string; unread: number };
type ConvRow = { id: string; title: string; status: string; agentName: string; lastMessage: string; at: string | null; unread: number };
type TicketRow = { id: string; number: number; kind: string; kindLabel: string; subject: string; details: string; preferred: string; status: string; statusLabel: string; meetingLink: string; meetingAt: string; unread: number; events: Array<{ at: string | null; by: string; text: string }>; createdAt: string | null };
type Home = { team: string[]; unread: number; ticketUpdates: number; name: string; email: string };
type View = "home" | "messages" | "tickets" | "thread" | "newTicket" | "ticket";

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(" ");
const KINDS = [{ key: "call", label: "Request a call" }, { key: "problem", label: "Report a problem" }, { key: "billing", label: "Billing" }, { key: "other", label: "Something else" }];

function ago(iso: string | null) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 2592000) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / 2592000)}mo`;
}

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noreferrer" className="underline break-all">{p}</a>
    : <span key={i}>{p}</span>);
}

function Mono({ name = "H", size = 32, dark = true }: { name?: string; size?: number; dark?: boolean }) {
  if (!name || name === "H" || name === "Harvin") {
    return (
      <span className="rounded-full grid place-items-center shrink-0 bg-white ring-2 ring-white border border-neutral-200" style={{ width: size, height: size }}>
        <img src={HARVIN_LOGO} alt="Harvin" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} style={{ width: size * 0.62, height: size * 0.62 }} />
      </span>
    );
  }
  return (
    <span className={cx("rounded-full grid place-items-center shrink-0 font-semibold ring-2 ring-white", dark ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-800")}
      style={{ width: size, height: size, fontSize: size * 0.4 }}>{(name || "H").slice(0, 1).toUpperCase()}</span>
  );
}

function Shell({ title, onClose, onBack, children, footer }: { title: ReactNode; onClose: () => void; onBack?: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <header className="relative flex items-center justify-center h-14 border-b border-neutral-200 shrink-0 px-12">
        {onBack && <button type="button" onClick={onBack} aria-label="Back" className="absolute left-3 w-8 h-8 rounded-lg grid place-items-center text-neutral-700 hover:bg-neutral-100"><ChevronLeft size={20} /></button>}
        <div className="text-[15.5px] font-semibold text-neutral-900 truncate">{title}</div>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 w-8 h-8 rounded-lg grid place-items-center text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"><X size={18} /></button>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto relative">{children}</div>
      {footer}
    </>
  );
}

const FAB_KEY = "harvin.supportFab";
const FAB_SIZE = 36;
const FAB_GAP = 12;

export default function SupportWidget() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "";
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("home");
  const [home, setHome] = useState<Home | null>(null);
  const [convs, setConvs] = useState<ConvRow[] | null>(null);
  const [tickets, setTickets] = useState<TicketRow[] | null>(null);
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<TicketRow | null>(null);
  const [form, setForm] = useState({ kind: "call", subject: "", details: "", preferred: "" });
  const [formErr, setFormErr] = useState("");
  const [saving, setSaving] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const [pos, setPos] = useState<{ right: number; bottom: number } | null>(null);
  const [vw, setVw] = useState({ w: 0, h: 0 });
  const drag = useRef<{ x: number; y: number; right: number; bottom: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const tilt = useVelocityTilt();
  useEffect(() => {
    const measure = () => setVw({ w: window.innerWidth, h: window.innerHeight });
    const frame = requestAnimationFrame(() => {
      measure();
      try {
        const saved = JSON.parse(window.localStorage.getItem(FAB_KEY) || "null") as { right?: number; bottom?: number } | null;
        if (saved && typeof saved.right === "number" && typeof saved.bottom === "number") setPos({ right: saved.right, bottom: saved.bottom });
      } catch {}
    });
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", measure); };
  }, []);
  const clampPos = useCallback((p: { right: number; bottom: number }) => ({
    right: Math.round(Math.min(Math.max(p.right, FAB_GAP), Math.max(FAB_GAP, (vw.w || window.innerWidth) - FAB_SIZE - FAB_GAP))),
    bottom: Math.round(Math.min(Math.max(p.bottom, FAB_GAP), Math.max(FAB_GAP, (vw.h || window.innerHeight) - FAB_SIZE - FAB_GAP))),
  }), [vw]);
  const fab = pos ? clampPos(pos) : null;
  function onFabDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom, moved: false };
    dragged.current = false;
    tilt.start(e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onFabMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    tilt.move(e.clientX);
    setPos(clampPos({ right: d.right - dx, bottom: d.bottom - dy }));
  }
  function onFabUp(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    drag.current = null;
    tilt.end();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d?.moved) return;
    dragged.current = true;
    const next = clampPos({ right: d.right - (e.clientX - d.x), bottom: d.bottom - (e.clientY - d.y) });
    setPos(next);
    try { window.localStorage.setItem(FAB_KEY, JSON.stringify(next)); } catch {}
  }
  const wide = vw.w >= 640;
  const panelStyle = wide && fab ? (() => {
    const h = Math.min(640, vw.h - 120);
    const right = Math.min(Math.max(fab.right, FAB_GAP), Math.max(FAB_GAP, vw.w - 392 - FAB_GAP));
    const above = fab.bottom + FAB_SIZE + 16;
    const bottom = above + h + FAB_GAP <= vw.h ? above : Math.max(FAB_GAP, fab.bottom - h - 16 > FAB_GAP ? fab.bottom - h - 16 : FAB_GAP);
    return { right, bottom, height: h } as React.CSSProperties;
  })() : undefined;
  const lastAt = msgs.length ? msgs[msgs.length - 1].at : "";
  const convId = conv?.id || "";

  const get = useCallback(async <T,>(params: Record<string, string>): Promise<T | null> => {
    if (!actor) return null;
    return fetch(`/api/support/chat?${new URLSearchParams({ actor, ...params })}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<T | null>;
  }, [actor]);
  const loadHome = useCallback(async () => { const j = await get<Home>({ view: "home" }); if (j) setHome(j); }, [get]);
  const loadConvs = useCallback(async () => { const j = await get<{ items: ConvRow[] }>({ view: "list" }); if (j) setConvs(j.items); }, [get]);
  const loadTickets = useCallback(async () => { const j = await get<{ items: TicketRow[] }>({ view: "tickets" }); if (j) setTickets(j.items); }, [get]);
  const loadThread = useCallback(async (after?: string) => {
    if (!convId) return;
    const j = await get<{ conversation: Conv | null; messages: Msg[] }>({ id: convId, seen: "1", ...(after ? { after } : {}) });
    if (!j) return;
    if (j.conversation) setConv(j.conversation);
    if (after) setMsgs((cur) => { const seen = new Set(cur.map((m) => m.id)); const add = (j.messages || []).filter((m) => !seen.has(m.id)); return add.length ? [...cur, ...add] : cur; });
    else setMsgs(j.messages || []);
  }, [convId, get]);

  useEffect(() => {
    if (!actor) return;
    const t = window.setTimeout(() => void loadHome(), 0);
    const i = window.setInterval(() => void loadHome(), open ? 15_000 : 30_000);
    return () => { window.clearTimeout(t); window.clearInterval(i); };
  }, [actor, open, loadHome]);
  useEffect(() => {
    if (!open) return;
    const run = () => { if (view === "messages") void loadConvs(); if (view === "tickets") void loadTickets(); };
    const t = window.setTimeout(run, 0);
    const i = window.setInterval(run, 15_000);
    return () => { window.clearTimeout(t); window.clearInterval(i); };
  }, [open, view, loadConvs, loadTickets]);
  useEffect(() => {
    if (!open || view !== "thread" || !convId) return;
    const ms = conv && conv.status !== "bot" ? 2500 : 6000;
    const i = window.setInterval(() => void loadThread(lastAt || undefined), ms);
    return () => window.clearInterval(i);
  }, [open, view, convId, conv, lastAt, loadThread]);
  useEffect(() => { if (view === "thread") endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [view, msgs.length, busy]);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("harvin:support", onOpen);
    return () => window.removeEventListener("harvin:support", onOpen);
  }, []);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/support/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id: convId || undefined, page: pathname, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (j.conversation) setConv(j.conversation);
    if (Array.isArray(j.messages)) setMsgs((cur) => { const seen = new Set(cur.map((m) => m.id)); return [...cur, ...(j.messages as Msg[]).filter((m) => !seen.has(m.id))]; });
    return { ok: !!r?.ok, error: String(j.error || ""), json: j };
  }

  function newChat() { setConv(null); setMsgs([]); setText(""); setView("thread"); }
  async function openChat(id: string) {
    setConv({ id, status: "bot", agentName: "", unread: 0 }); setMsgs([]); setView("thread");
    const j = await get<{ conversation: Conv | null; messages: Msg[] }>({ id, seen: "1" });
    if (j?.conversation) setConv(j.conversation);
    if (j) setMsgs(j.messages || []);
  }
  function newTicket(kind = "call", subject = "") { setForm({ kind, subject, details: "", preferred: "" }); setFormErr(""); setView("newTicket"); }
  async function openTicket(t: TicketRow) {
    setTicket(t); setView("ticket");
    const j = await get<{ ticket: TicketRow }>({ view: "ticket", id: t.id });
    if (j?.ticket) setTicket(j.ticket);
  }

  async function send(raw?: string) {
    const t = (raw ?? text).trim();
    if (!t || busy) return;
    setText("");
    setBusy(true);
    seq.current += 1;
    const temp: Msg = { id: `tmp${seq.current}`, from: "user", authorName: "", text: t, actions: [], at: lastAt };
    setMsgs((m) => [...m, temp]);
    const r = await post({ action: "send", text: t });
    setMsgs((m) => m.filter((x) => x.id !== temp.id || !r.ok));
    setBusy(false);
  }
  async function handoff() {
    setBusy(true);
    await post({ action: "handoff", reason: msgs.filter((m) => m.from === "user").slice(-1)[0]?.text || "" });
    setBusy(false);
  }
  async function submitTicket() {
    if (!form.subject.trim()) { setFormErr("Add a short subject."); return; }
    if (form.kind === "call" && !form.preferred.trim()) { setFormErr("Tell us when suits you for the call."); return; }
    setSaving(true);
    const r = await fetch("/api/support/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id: convId || undefined, page: pathname, action: "ticket", ...form }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setSaving(false);
    if (!r?.ok) { setFormErr(j.error || "Couldn't raise the ticket."); return; }
    void loadTickets();
    if (j.ticket) { setTicket(j.ticket); setView("ticket"); }
  }
  function act(a: Action) {
    if (a.type === "navigate") {
      if (a.href.startsWith("portal:")) window.dispatchEvent(new CustomEvent("harvin:portal-tab", { detail: a.href.slice(7) }));
      else router.push(a.href);
      return;
    }
    if (a.type === "handoff") void handoff();
    if (a.type === "schedule") newTicket("call", "Call with the Harvin team");
  }

  if (!actor) return null;
  const close = () => setOpen(false);
  const status = conv?.status || "bot";
  const team = home?.team || [];
  const unread = home?.unread || 0;
  const ticketDot = (home?.ticketUpdates || 0) > 0;
  const first = (user?.name || home?.name || "there").split(" ")[0];

  const nav = (
    <nav className="grid grid-cols-3 border-t border-neutral-200 bg-white shrink-0">
      {([["home", "Home", House], ["messages", "Messages", MessageSquareText], ["tickets", "Tickets", Ticket]] as const).map(([k, label, Icon]) => {
        const on = view === k;
        return (
          <button key={k} type="button" onClick={() => setView(k)} className={cx("relative flex flex-col items-center justify-center gap-1 h-16 text-[12.5px]", on ? "text-neutral-900 font-semibold" : "text-neutral-500 hover:text-neutral-800")}>
            <span className="relative"><Icon size={21} strokeWidth={on ? 2.4 : 1.8} />
              {k === "messages" && unread > 0 && <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-neutral-900 text-white text-[10px] font-bold grid place-items-center ring-2 ring-white">{unread}</span>}
              {k === "tickets" && ticketDot && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-neutral-900 ring-2 ring-white" />}
            </span>{label}
          </button>
        );
      })}
    </nav>
  );

  const pill = (label: string, onClick: () => void, icon: ReactNode) => (
    <div className="pointer-events-none sticky bottom-0 pt-8 pb-4 flex justify-center bg-gradient-to-t from-white via-white/90 to-transparent">
      <button type="button" onClick={onClick} className="pointer-events-auto inline-flex items-center gap-2.5 h-11 px-5 rounded-xl bg-neutral-900 text-white text-[14px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.18)] hover:bg-black">{label}{icon}</button>
    </div>
  );

  let body: ReactNode = null;
  if (view === "home") {
    body = (
      <>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="px-6 pt-6 pb-10 bg-gradient-to-b from-neutral-200 via-neutral-100 to-white">
            <div className="flex items-center justify-between">
              <img src={HARVIN_LOGO} alt="Harvin" width={36} height={36} className="w-9 h-9 object-contain" />
              <div className="flex items-center gap-3">
                <div className="flex -space-x-2.5">{(team.length ? team : ["Harvin"]).map((n, i) => <Mono key={i} name={n} size={34} />)}</div>
                <button type="button" onClick={close} aria-label="Close" className="w-8 h-8 rounded-lg grid place-items-center text-neutral-600 hover:bg-white/70"><X size={18} /></button>
              </div>
            </div>
            <p className="mt-10 text-[26px] leading-tight font-semibold text-neutral-400">Hi {first}! 👋</p>
            <p className="text-[26px] leading-tight font-semibold text-neutral-900">How can we help?</p>
            <div className="mt-6 space-y-2.5">
              <button type="button" onClick={newChat} className="w-full flex items-center justify-between gap-3 px-4 h-14 rounded-xl bg-white border border-neutral-200 shadow-[0_2px_8px_rgba(0,0,0,0.06)] hover:border-neutral-400 text-left">
                <span><span className="block text-[14px] font-semibold text-neutral-900">Send us a message</span><span className="block text-[12px] text-neutral-500">Answers in seconds, or chat with our team</span></span><Send size={17} className="text-neutral-900" />
              </button>
              <button type="button" onClick={() => newTicket("call", "Call with the Harvin team")} className="w-full flex items-center justify-between gap-3 px-4 h-14 rounded-xl bg-white border border-neutral-200 hover:border-neutral-400 text-left">
                <span><span className="block text-[14px] font-semibold text-neutral-900">Request a call</span><span className="block text-[12px] text-neutral-500">We&apos;ll email you a meeting link</span></span><CalendarClock size={17} className="text-neutral-900" />
              </button>
              <button type="button" onClick={() => newTicket("problem")} className="w-full flex items-center justify-between gap-3 px-4 h-14 rounded-xl bg-white border border-neutral-200 hover:border-neutral-400 text-left">
                <span><span className="block text-[14px] font-semibold text-neutral-900">Raise a ticket</span><span className="block text-[12px] text-neutral-500">Report a problem or ask about billing</span></span><Ticket size={17} className="text-neutral-900" />
              </button>
            </div>
          </div>
        </div>
        {nav}
      </>
    );
  } else if (view === "messages") {
    body = (
      <>
        <Shell title="Messages" onClose={close}>
          {convs === null ? <div className="p-6 grid place-items-center"><Loader2 size={18} className="animate-spin text-neutral-400" /></div>
            : convs.length === 0 ? <div className="px-8 py-16 text-center"><MessageSquare size={28} className="mx-auto text-neutral-300" /><p className="mt-3 text-[14px] font-semibold text-neutral-900">No messages yet</p><p className="mt-1 text-[13px] text-neutral-500">Start a conversation and it will show up here.</p></div>
              : (
                <ul className="px-4">
                  {convs.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => void openChat(c.id)} className="w-full flex items-center gap-3 py-3.5 border-b border-neutral-100 text-left hover:bg-neutral-50 -mx-1 px-1 rounded-lg">
                        <Mono name={c.agentName || "H"} size={40} dark={!c.agentName} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2"><span className={cx("text-[14px] truncate", c.unread ? "font-semibold text-neutral-900" : "text-neutral-900")}>{c.title}</span><span className="ml-auto text-[12px] text-neutral-400 shrink-0">{ago(c.at)}</span></span>
                          <span className="flex items-center gap-2"><span className="text-[13px] text-neutral-500 truncate flex-1">{c.status === "closed" ? "Conversation ended" : c.lastMessage}</span>{c.unread > 0 && <span className="w-2 h-2 rounded-full bg-neutral-900 shrink-0" />}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          {pill("Send us a message", newChat, <Send size={16} />)}
        </Shell>
        {nav}
      </>
    );
  } else if (view === "tickets") {
    body = (
      <>
        <Shell title="Tickets" onClose={close}>
          {tickets === null ? <div className="p-6 grid place-items-center"><Loader2 size={18} className="animate-spin text-neutral-400" /></div>
            : tickets.length === 0 ? <div className="px-8 py-16 text-center"><Ticket size={28} className="mx-auto text-neutral-300" /><p className="mt-3 text-[14px] font-semibold text-neutral-900">No tickets</p><p className="mt-1 text-[13px] text-neutral-500">Request a call or report a problem and track it here.</p></div>
              : (
                <ul className="px-4">
                  {tickets.map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => void openTicket(t)} className="w-full flex items-center gap-3 py-3.5 border-b border-neutral-100 text-left hover:bg-neutral-50 -mx-1 px-1 rounded-lg">
                        <span className={cx("w-10 h-10 rounded-full grid place-items-center shrink-0", t.status === "resolved" ? "bg-neutral-100 text-neutral-500" : "bg-neutral-900 text-white")}>{t.status === "resolved" ? <TicketCheck size={18} /> : <Ticket size={18} />}</span>
                        <span className="min-w-0 flex-1">
                          <span className={cx("block text-[14px] truncate", t.unread ? "font-semibold text-neutral-900" : "text-neutral-900")}>{t.subject}</span>
                          <span className="block text-[13px] text-neutral-500">#{t.number} · {t.statusLabel}</span>
                        </span>
                        {t.unread > 0 ? <span className="w-2 h-2 rounded-full bg-neutral-900 shrink-0" /> : <ChevronRight size={17} className="text-neutral-400 shrink-0" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          {pill("Raise a ticket", () => newTicket("problem"), <Ticket size={16} />)}
        </Shell>
        {nav}
      </>
    );
  } else if (view === "thread") {
    const title = status === "open" ? <span className="inline-flex items-center gap-2"><Mono name={conv?.agentName} size={26} dark={false} />{conv?.agentName}</span>
      : status === "waiting" ? "Connecting you to our team" : <span className="inline-flex items-center gap-2"><Mono size={26} />Harvin</span>;
    body = (
      <Shell title={title} onClose={close} onBack={() => { setView("messages"); void loadConvs(); }}
        footer={(
          <div className="px-3 pb-3 pt-2 border-t border-neutral-100 shrink-0">
            <div className="flex items-end gap-2 rounded-2xl border border-neutral-200 focus-within:border-neutral-900 pl-3.5 pr-1.5 py-1.5">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={status === "closed" ? "Start a new conversation" : status === "bot" ? "Ask a question" : "Message our team"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                className="flex-1 resize-none max-h-28 text-[13.5px] bg-transparent focus:outline-none py-1.5 placeholder:text-neutral-400" />
              <button type="button" onClick={() => void send()} disabled={!text.trim() || busy} aria-label="Send" className="w-8 h-8 rounded-full grid place-items-center bg-neutral-900 text-white disabled:bg-neutral-200 disabled:text-neutral-400 shrink-0"><ArrowUp size={16} /></button>
            </div>
            <div className="mt-2 flex items-center justify-center gap-4 text-[11.5px]">
              {status === "bot" && msgs.some((m) => m.from === "user") && <button type="button" onClick={() => void handoff()} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><Headphones size={12} />Talk to a person</button>}
              <button type="button" onClick={() => newTicket("call", "Call with the Harvin team")} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><CalendarClock size={12} />Request a call</button>
              {conv && status !== "closed" && <button type="button" onClick={() => void post({ action: "close" })} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><X size={12} />End chat</button>}
            </div>
          </div>
        )}>
        <div className="px-4 py-4 space-y-4">
          {msgs.length === 0 && (
            <div className="pt-6 pb-2 text-center">
              <div className="mx-auto w-fit"><Mono size={44} /></div>
              <p className="mt-3 text-[15px] font-semibold text-neutral-900">Ask us anything</p>
              <p className="mt-1 text-[13px] text-neutral-500 px-6">Harvin answers instantly and can take you to any page. Need a person? We&apos;re one click away.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {["Where do I upload a sheet?", "How do credits work?", "Find people for a company"].map((q) => <button key={q} type="button" onClick={() => void send(q)} className="h-8 px-3 rounded-full border border-neutral-200 text-[12.5px] text-neutral-700 hover:border-neutral-900">{q}</button>)}
              </div>
            </div>
          )}
          {msgs.map((m) => {
            if (m.from === "system") return <div key={m.id} className="flex items-center gap-3 text-[11.5px] text-neutral-400"><span className="flex-1 h-px bg-neutral-200" /><span className="max-w-[78%] text-center whitespace-pre-line">{linkify(m.text)}</span><span className="flex-1 h-px bg-neutral-200" /></div>;
            const mine = m.from === "user";
            return (
              <div key={m.id} className={cx("flex gap-2.5", mine ? "justify-end" : "justify-start")}>
                {!mine && <Mono name={m.from === "agent" ? m.authorName : "H"} size={28} dark={m.from !== "agent"} />}
                <div className={cx("max-w-[80%] min-w-0", mine && "flex flex-col items-end")}>
                  {!mine && <p className="text-[11.5px] text-neutral-500 mb-1">{m.from === "agent" ? m.authorName : "Harvin"}</p>}
                  <div className={cx("px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-line break-words rounded-2xl", mine ? "bg-neutral-900 text-white rounded-br-md" : "bg-neutral-100 text-neutral-900 rounded-tl-md")}>{linkify(m.text)}</div>
                  {m.actions.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 w-full">
                      {m.actions.map((a, i) => (
                        <button key={i} type="button" onClick={() => act(a)} className="flex items-center justify-between gap-2 h-9 px-3 rounded-xl border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 hover:border-neutral-900 text-left">
                          <span className="inline-flex items-center gap-2 min-w-0">{a.type === "schedule" ? <CalendarClock size={14} className="text-neutral-500 shrink-0" /> : a.type === "handoff" ? <Headphones size={14} className="text-neutral-500 shrink-0" /> : null}<span className="truncate">{a.type === "schedule" ? "Request a call" : a.label}</span></span>
                          <ArrowRight size={14} className="text-neutral-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {busy && status === "bot" && <div className="flex gap-2.5"><Mono size={28} /><div className="px-3.5 py-3 bg-neutral-100 rounded-2xl rounded-tl-md flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="w-1.5 h-1.5 rounded-full bg-neutral-400 animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />)}</div></div>}
          {status === "closed" && (
            <div className="rounded-2xl border border-neutral-200 p-4 text-center">
              <p className="text-[13px] font-medium text-neutral-900">This conversation has ended.</p>
              <button type="button" onClick={newChat} className="mt-2.5 h-9 px-4 rounded-lg bg-neutral-900 text-white text-[13px] font-medium">Start a new conversation</button>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </Shell>
    );
  } else if (view === "newTicket") {
    const field = "w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 text-[13.5px] focus:outline-none focus:border-neutral-900";
    body = (
      <Shell title="Raise a ticket" onClose={close} onBack={() => setView("tickets")}>
        <div className="p-5 space-y-4">
          <div>
            <p className="text-[12.5px] font-semibold text-neutral-700 mb-1.5">What do you need?</p>
            <div className="grid grid-cols-2 gap-1.5">
              {KINDS.map((k) => <button key={k.key} type="button" onClick={() => setForm({ ...form, kind: k.key, subject: k.key === "call" && !form.subject ? "Call with the Harvin team" : form.subject })} className={cx("h-10 rounded-xl border text-[13px] font-medium", form.kind === k.key ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700 hover:border-neutral-400")}>{k.label}</button>)}
            </div>
          </div>
          <label className="block"><span className="block text-[12.5px] font-semibold text-neutral-700 mb-1.5">Subject</span>
            <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="A short summary" className={field} /></label>
          {form.kind === "call" && (
            <label className="block"><span className="block text-[12.5px] font-semibold text-neutral-700 mb-1.5">When suits you?</span>
              <input value={form.preferred} onChange={(e) => setForm({ ...form, preferred: e.target.value })} placeholder="e.g. Tomorrow after 3pm IST, or any weekday morning" className={field} /></label>
          )}
          <label className="block"><span className="block text-[12.5px] font-semibold text-neutral-700 mb-1.5">Details <span className="font-normal text-neutral-400">(optional)</span></span>
            <textarea value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} rows={4} placeholder={form.kind === "call" ? "What would you like to cover?" : "What happened, and where?"} className={cx(field, "resize-none")} /></label>
          {form.kind === "call" && <p className="text-[12.5px] text-neutral-500 flex items-start gap-2"><CalendarClock size={14} className="mt-0.5 shrink-0" />Our team will email the meeting link to {home?.email || user?.email}.</p>}
          {formErr && <p className="text-[12.5px] text-neutral-900 font-medium">{formErr}</p>}
          <button type="button" onClick={() => void submitTicket()} disabled={saving} className="w-full h-11 rounded-xl bg-neutral-900 text-white text-[14px] font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-2">{saving && <Loader2 size={16} className="animate-spin" />}Submit ticket</button>
        </div>
      </Shell>
    );
  } else if (view === "ticket" && ticket) {
    body = (
      <Shell title={`Ticket #${ticket.number}`} onClose={close} onBack={() => { setView("tickets"); void loadTickets(); void loadHome(); }}>
        <div className="p-5 space-y-5">
          <div>
            <span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold", ticket.status === "resolved" ? "bg-neutral-100 text-neutral-600" : "bg-neutral-900 text-white")}>{ticket.status === "resolved" ? <Check size={13} /> : <Ticket size={13} />}{ticket.statusLabel}</span>
            <p className="mt-3 text-[17px] font-semibold text-neutral-900">{ticket.subject}</p>
            <p className="text-[12.5px] text-neutral-500">{ticket.kindLabel} · raised {ago(ticket.createdAt)} ago</p>
            {ticket.preferred && <p className="mt-3 text-[13px] text-neutral-700"><span className="text-neutral-500">Preferred time:</span> {ticket.preferred}</p>}
            {ticket.details && <p className="mt-2 text-[13.5px] text-neutral-800 whitespace-pre-line">{ticket.details}</p>}
          </div>
          {ticket.meetingLink && (
            <div className="rounded-2xl border border-neutral-900 p-4">
              <p className="text-[13.5px] font-semibold text-neutral-900 flex items-center gap-2"><CalendarClock size={15} />Your call is set{ticket.meetingAt ? ` for ${ticket.meetingAt}` : ""}</p>
              <p className="text-[12.5px] text-neutral-500 mt-0.5">We also emailed this link to you.</p>
              <a href={ticket.meetingLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-neutral-900 text-white text-[13.5px] font-semibold">Join the meeting<ArrowRight size={15} /></a>
            </div>
          )}
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-2">Updates</p>
            <ol className="relative border-l border-neutral-200 ml-1.5 space-y-3">
              {ticket.events.slice().reverse().map((e, i) => (
                <li key={i} className="pl-4 relative"><span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-neutral-900 ring-2 ring-white" />
                  <p className="text-[13px] text-neutral-900">{e.text}</p><p className="text-[11.5px] text-neutral-400">{e.by}{e.at ? ` · ${ago(e.at)} ago` : ""}</p></li>
              ))}
            </ol>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <>
      {open && (
        <div role="dialog" aria-label="Harvin support" style={panelStyle}
          className="fixed z-[80] bottom-0 right-0 sm:bottom-16 sm:right-3 w-full sm:w-[392px] h-[100dvh] sm:h-[640px] sm:max-h-[calc(100dvh-120px)] bg-white sm:rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.20)] border border-neutral-200 flex flex-col overflow-hidden">
          {body}
        </div>
      )}
      <button type="button" onClick={() => { if (dragged.current) { dragged.current = false; return; } setOpen((o) => !o); if (!open) void loadHome(); }} aria-label={open ? "Close support" : "Open support"}
        title={open ? undefined : "Support. Drag to move"}
        onPointerDown={onFabDown} onPointerMove={onFabMove} onPointerUp={onFabUp} onPointerCancel={() => { drag.current = null; tilt.end(); }}
        className={cx("print:hidden fixed z-[80] w-9 h-9 rounded-full border grid place-items-center transition-colors touch-none select-none cursor-grab active:cursor-grabbing shadow-[0_4px_14px_rgba(15,23,42,0.16)]", open ? "bg-slate-900 border-slate-900 text-white" : "bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300", !fab && "bottom-3 right-3")}
        style={fab ? { right: fab.right, bottom: fab.bottom } : { marginBottom: "env(safe-area-inset-bottom, 0px)" }}>
        <span className="grid place-items-center" style={tilt.style}>{open ? <X size={16} /> : <Headset size={17} />}</span>
        {!open && (unread > 0 || ticketDot) && <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#8B2E3A] text-white ring-2 ring-white text-[9.5px] font-bold grid place-items-center">{unread || ""}</span>}
      </button>
    </>
  );
}
