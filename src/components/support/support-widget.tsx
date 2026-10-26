"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, CalendarClock, ChevronDown, Headphones, Loader2, MessageCircle, Send, Sparkles, Star, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Action = { type: "navigate"; href: string; label: string } | { type: "handoff"; label: string } | { type: "schedule"; label: string };
type Msg = { id: string; from: "user" | "bot" | "agent" | "system"; authorName: string; text: string; actions: Action[]; at: string };
type Conv = { id: string; status: "bot" | "waiting" | "open" | "closed"; agentName: string; meeting: { start: string; meetLink?: string } | null; unread: number };
type Slot = { start: string; end: string; label: string; day: string };

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(" ");
const BRAND = "#C94C1E";
const QUICK = ["Where do I upload a sheet?", "How do credits work?", "Talk to our team", "Book a call"];

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noreferrer" className="underline break-all">{p}</a>
    : <span key={i}>{p}</span>);
}

export default function SupportWidget() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "";
  const [open, setOpen] = useState(false);
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotErr, setSlotErr] = useState("");
  const [day, setDay] = useState("");
  const [picked, setPicked] = useState<Slot | null>(null);
  const [booking, setBooking] = useState(false);
  const [rated, setRated] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const lastAt = msgs.length ? msgs[msgs.length - 1].at : "";
  const convId = conv?.id || "";

  const merge = useCallback((list: Msg[]) => setMsgs((cur) => {
    const seen = new Set(cur.map((m) => m.id));
    const add = list.filter((m) => !seen.has(m.id));
    return add.length ? [...cur, ...add] : cur;
  }), []);

  const load = useCallback(async (opts: { after?: string; seen?: boolean } = {}) => {
    if (!actor) return;
    const sp = new URLSearchParams({ actor });
    if (convId) sp.set("id", convId);
    if (opts.after) sp.set("after", opts.after);
    if (opts.seen) sp.set("seen", "1");
    const j = await fetch(`/api/support/chat?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { conversation: Conv | null; messages: Msg[] } | null;
    if (!j) return;
    if (j.conversation) setConv(j.conversation);
    if (opts.after) merge(j.messages || []); else setMsgs(j.messages || []);
  }, [actor, convId, merge]);

  useEffect(() => {
    if (!actor) return;
    const first = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(first);
  }, [actor]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!actor) return;
    const ms = open ? (conv && conv.status !== "bot" ? 2500 : 6000) : 20_000;
    const t = window.setInterval(() => void load({ after: lastAt || undefined, seen: open }), ms);
    return () => window.clearInterval(t);
  }, [actor, open, conv, lastAt, load]);

  useEffect(() => { if (open) endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [open, msgs.length, slots]);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("harvin:support", onOpen);
    return () => window.removeEventListener("harvin:support", onOpen);
  }, []);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/support/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id: conv?.id, page: pathname, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (j.conversation) setConv(j.conversation);
    if (Array.isArray(j.messages)) merge(j.messages);
    return { ok: !!r?.ok, error: String(j.error || "") };
  }

  async function send(raw?: string) {
    const t = (raw ?? text).trim();
    if (!t || busy) return;
    if (/^talk to our team$/i.test(t)) { await handoff(); return; }
    if (/^book a call$/i.test(t)) { void openSlots(); return; }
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

  async function openSlots() {
    setSlots([]); setSlotErr(""); setPicked(null);
    if (!conv) await post({ action: "new" });
    const j = await fetch(`/api/support/chat?actor=${encodeURIComponent(actor)}&view=slots`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { ok: boolean; slots: Slot[]; error?: string } | null;
    if (!j?.ok) { setSlots(null); setSlotErr(j?.error || "Couldn't load available times."); return; }
    setSlots(j.slots);
    setDay(j.slots[0]?.day || "");
  }

  async function confirmSlot() {
    if (!picked) return;
    setBooking(true);
    const r = await post({ action: "book", start: picked.start });
    setBooking(false);
    if (!r.ok) { setSlotErr(r.error || "Couldn't book that time."); return; }
    setSlots(null); setPicked(null);
  }

  function act(a: Action) {
    if (a.type === "navigate") {
      if (a.href.startsWith("portal:")) window.dispatchEvent(new CustomEvent("harvin:portal-tab", { detail: a.href.slice(7) }));
      else router.push(a.href);
      return;
    }
    if (a.type === "handoff") void handoff();
    if (a.type === "schedule") void openSlots();
  }

  if (!actor) return null;
  const status = conv?.status || "bot";
  const days = Array.from(new Set((slots || []).map((s) => s.day)));
  const headline = status === "open" ? `${conv?.agentName || "Customer success"}` : status === "waiting" ? "Connecting you to our team" : "Harvin Support";
  const sub = status === "open" ? "Harvin customer success · usually replies in minutes" : status === "waiting" ? "We'll reply here shortly" : "Instant answers from Harvin Assistant";
  const unread = conv?.unread || 0;
  const fresh = msgs.filter((m) => m.from === "user").length === 0;

  return (
    <>
      {open && (
        <div role="dialog" aria-label="Harvin support chat"
          className="fixed z-[80] bottom-0 right-0 sm:bottom-24 sm:right-6 w-full sm:w-[400px] h-[100dvh] sm:h-[640px] sm:max-h-[calc(100dvh-120px)] bg-white sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.28)] border border-slate-200 flex flex-col overflow-hidden">
          <header className="px-5 pt-5 pb-4 text-white" style={{ background: "linear-gradient(135deg,#0F172A 0%,#1E293B 60%,#3B1D12 100%)" }}>
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: status === "open" ? "#334155" : BRAND }}>
                {status === "open" ? <span className="text-[15px] font-bold">{(conv?.agentName || "C").slice(0, 1).toUpperCase()}</span> : status === "waiting" ? <Headphones size={19} /> : <Sparkles size={19} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-semibold leading-tight truncate">{headline}</p>
                <p className="text-[12.5px] text-slate-300 mt-0.5 flex items-center gap-1.5"><span className={cx("w-2 h-2 rounded-full", status === "waiting" ? "bg-amber-400 animate-pulse" : "bg-emerald-400")} />{sub}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Minimise chat" className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"><ChevronDown size={19} /></button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/60">
            {msgs.length === 0 && (
              <div className="rounded-2xl bg-white border border-slate-200 p-4">
                <p className="text-[14px] font-semibold text-slate-900">Hi {user?.name?.split(" ")[0] || "there"} 👋</p>
                <p className="text-[13px] text-slate-600 mt-1">Ask anything about Harvin. I can take you to any page, explain a feature, connect you with our customer success team, or book a call.</p>
              </div>
            )}
            {msgs.map((m) => {
              if (m.from === "system") return <p key={m.id} className="text-center text-[12px] text-slate-500 px-6 whitespace-pre-line">{linkify(m.text)}</p>;
              const mine = m.from === "user";
              return (
                <div key={m.id} className={cx("flex gap-2", mine ? "justify-end" : "justify-start")}>
                  {!mine && (
                    <span className={cx("w-7 h-7 rounded-full grid place-items-center shrink-0 mt-0.5 text-white text-[11px] font-bold", m.from === "agent" ? "bg-slate-700" : "")} style={m.from === "bot" ? { background: BRAND } : undefined}>
                      {m.from === "agent" ? (m.authorName || "C").slice(0, 1).toUpperCase() : <Sparkles size={13} />}
                    </span>
                  )}
                  <div className={cx("max-w-[80%] min-w-0", mine && "items-end flex flex-col")}>
                    {!mine && <p className="text-[11px] text-slate-500 mb-0.5 ml-1">{m.from === "agent" ? m.authorName : "Harvin Assistant"}</p>}
                    <div className={cx("px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-line break-words", mine ? "text-white rounded-2xl rounded-br-md" : "bg-white border border-slate-200 text-slate-800 rounded-2xl rounded-bl-md")}
                      style={mine ? { background: BRAND } : undefined}>{linkify(m.text)}</div>
                    {m.actions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {m.actions.map((a, i) => (
                          <button key={i} type="button" onClick={() => act(a)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-50">
                            {a.type === "navigate" ? <ArrowRight size={13} /> : a.type === "schedule" ? <CalendarClock size={13} /> : <Headphones size={13} />}{a.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {busy && status === "bot" && (
              <div className="flex gap-2"><span className="w-7 h-7 rounded-full grid place-items-center text-white" style={{ background: BRAND }}><Sparkles size={13} /></span>
                <div className="px-3.5 py-3 bg-white border border-slate-200 rounded-2xl rounded-bl-md flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />)}</div>
              </div>
            )}
            {(slots !== null || slotErr) && (
              <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
                <p className="text-[13.5px] font-semibold text-slate-900 flex items-center gap-1.5"><CalendarClock size={15} />Book a call with our team</p>
                <p className="text-[12px] text-slate-500 mt-0.5">Times shown in IST. You&apos;ll get a Google Meet invite.</p>
                {slots !== null && slots.length === 0 && !slotErr && <p className="mt-3 text-[12.5px] text-slate-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Checking our calendar…</p>}
                {days.length > 0 && (
                  <>
                    <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                      {days.map((d) => <button key={d} type="button" onClick={() => { setDay(d); setPicked(null); }} className={cx("shrink-0 h-8 px-3 rounded-lg border text-[12px] font-semibold", day === d ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>{d}</button>)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                      {(slots || []).filter((s) => s.day === day).map((s) => (
                        <button key={s.start} type="button" onClick={() => setPicked(s)} className={cx("h-8 rounded-lg border text-[12.5px] font-medium", picked?.start === s.start ? "text-white border-transparent" : "border-slate-200 text-slate-700 hover:bg-slate-50")} style={picked?.start === s.start ? { background: BRAND } : undefined}>{s.label}</button>
                      ))}
                    </div>
                  </>
                )}
                {slotErr && <p className="mt-2 text-[12.5px] text-rose-600">{slotErr}</p>}
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => { setSlots(null); setSlotErr(""); }} className="h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
                  {!slotErr || picked ? <button type="button" disabled={!picked || booking} onClick={() => void confirmSlot()} className="flex-1 h-9 rounded-lg text-white text-[12.5px] font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-1.5" style={{ background: BRAND }}>
                    {booking && <Loader2 size={14} className="animate-spin" />}{picked ? `Book ${picked.day}, ${picked.label}` : "Pick a time"}
                  </button> : <button type="button" onClick={() => { setSlotErr(""); void handoff(); }} className="flex-1 h-9 rounded-lg text-white text-[12.5px] font-semibold" style={{ background: BRAND }}>Ask our team instead</button>}
                </div>
              </div>
            )}
            {status === "closed" && (
              <div className="rounded-2xl bg-white border border-slate-200 p-3.5 text-center">
                <p className="text-[13px] font-semibold text-slate-800">How was your chat?</p>
                <div className="mt-2 flex justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} stars`} onClick={() => { setRated(n); void post({ action: "rate", rating: n }); }}><Star size={22} className={n <= rated ? "fill-amber-400 text-amber-400" : "text-slate-300"} /></button>)}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {fresh && status === "bot" && (
            <div className="px-4 pt-2 flex flex-wrap gap-1.5 bg-white">
              {QUICK.map((q) => <button key={q} type="button" onClick={() => void send(q)} className="h-8 px-3 rounded-full border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">{q}</button>)}
            </div>
          )}
          <div className="p-3 bg-white border-t border-slate-100">
            <div className="flex items-end gap-2 rounded-xl border border-slate-200 focus-within:border-slate-400 px-3 py-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={status === "closed" ? "Start a new conversation…" : status === "bot" ? "Ask Harvin anything…" : "Message our team…"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                className="flex-1 resize-none max-h-28 text-[13.5px] bg-transparent focus:outline-none py-1" />
              <button type="button" onClick={() => void send()} disabled={!text.trim() || busy} aria-label="Send" className="w-9 h-9 rounded-lg grid place-items-center text-white disabled:opacity-40 shrink-0" style={{ background: BRAND }}><Send size={16} /></button>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px] text-slate-400">
              <span>{status === "bot" ? "Answers by Harvin Assistant" : "Your chat is with Harvin customer success"}</span>
              <span className="flex items-center gap-3">
                {status === "bot" && <button type="button" onClick={() => void handoff()} className="font-semibold text-slate-500 hover:text-slate-800">Talk to a person</button>}
                <button type="button" onClick={() => void openSlots()} className="font-semibold text-slate-500 hover:text-slate-800">Book a call</button>
                {conv && status !== "closed" && <button type="button" onClick={() => void post({ action: "close" })} className="font-semibold text-slate-500 hover:text-slate-800">End chat</button>}
              </span>
            </div>
          </div>
        </div>
      )}

      <button type="button" onClick={() => { setOpen((o) => !o); if (!open) void load({ seen: true }); }} aria-label={open ? "Close support chat" : "Open support chat"}
        className="fixed z-[80] bottom-5 right-5 sm:bottom-6 sm:right-6 w-14 h-14 rounded-full text-white shadow-[0_12px_32px_rgba(201,76,30,0.45)] grid place-items-center hover:scale-105 transition-transform"
        style={{ background: BRAND, marginBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {open ? <X size={24} /> : <MessageCircle size={24} />}
        {!open && unread > 0 && <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-white text-[11px] font-bold grid place-items-center" style={{ color: BRAND }}>{unread}</span>}
      </button>
    </>
  );
}
