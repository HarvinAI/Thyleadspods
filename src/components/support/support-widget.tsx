"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, ArrowUp, CalendarClock, Check, ChevronDown, Headphones, Loader2, MessageSquare, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Action = { type: "navigate"; href: string; label: string } | { type: "handoff"; label: string } | { type: "schedule"; label: string };
type Msg = { id: string; from: "user" | "bot" | "agent" | "system"; authorName: string; text: string; actions: Action[]; at: string };
type Conv = { id: string; status: "bot" | "waiting" | "open" | "closed"; agentName: string; meeting: { start: string; meetLink?: string } | null; unread: number };
type Slot = { start: string; end: string; label: string; day: string };

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(" ");
const QUICK = ["Where do I upload a sheet?", "How do credits work?", "Find people for a company", "Talk to our team", "Book a call"];

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noreferrer" className="underline break-all">{p}</a>
    : <span key={i}>{p}</span>);
}

function Mono({ who, size = 28, name = "" }: { who: "bot" | "agent"; size?: number; name?: string }) {
  return (
    <span className={cx("rounded-full grid place-items-center shrink-0 font-semibold", who === "bot" ? "bg-neutral-900 text-white" : "bg-white text-neutral-900 border border-neutral-300")}
      style={{ width: size, height: size, fontSize: size * 0.42 }}>{who === "bot" ? "H" : (name || "C").slice(0, 1).toUpperCase()}</span>
  );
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
  const sub = status === "open" ? "Customer success · Harvin" : status === "waiting" ? "Usually replies within a few minutes" : status === "closed" ? "Chat ended" : "Assistant · replies instantly";
  const unread = conv?.unread || 0;
  const fresh = msgs.filter((m) => m.from === "user").length === 0;

  return (
    <>
      {open && (
        <div role="dialog" aria-label="Harvin support chat"
          className="fixed z-[80] bottom-0 right-0 sm:bottom-24 sm:right-6 w-full sm:w-[392px] h-[100dvh] sm:h-[620px] sm:max-h-[calc(100dvh-120px)] bg-white sm:rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.18)] border border-neutral-200 flex flex-col overflow-hidden">
          <header className="flex items-center gap-3 px-4 h-16 border-b border-neutral-200 shrink-0">
            {status === "open" ? <Mono who="agent" size={34} name={conv?.agentName} /> : status === "waiting" ? <span className="w-[34px] h-[34px] rounded-full bg-neutral-100 text-neutral-700 grid place-items-center"><Headphones size={17} /></span> : <Mono who="bot" size={34} />}
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-semibold text-neutral-900 leading-tight truncate">{headline}</p>
              <p className="text-[12px] text-neutral-500 mt-0.5 flex items-center gap-1.5"><span className={cx("w-1.5 h-1.5 rounded-full", status === "waiting" ? "bg-neutral-400 animate-pulse" : status === "closed" ? "bg-neutral-300" : "bg-neutral-900")} />{sub}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Minimise chat" className="w-8 h-8 rounded-lg grid place-items-center text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"><ChevronDown size={18} /></button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {msgs.length === 0 && (
              <div className="pt-6 pb-2 text-center">
                <div className="mx-auto w-fit"><Mono who="bot" size={44} /></div>
                <p className="mt-3 text-[16px] font-semibold text-neutral-900">Hi {user?.name?.split(" ")[0] || "there"}, how can we help?</p>
                <p className="mt-1 text-[13px] text-neutral-500 px-4">Ask anything about Harvin. I can take you to any page, explain a feature, connect you with our team, or book a call.</p>
              </div>
            )}
            {msgs.map((m) => {
              if (m.from === "system") return (
                <div key={m.id} className="flex items-center gap-3 text-[11.5px] text-neutral-400"><span className="flex-1 h-px bg-neutral-200" /><span className="max-w-[78%] text-center whitespace-pre-line">{linkify(m.text)}</span><span className="flex-1 h-px bg-neutral-200" /></div>
              );
              const mine = m.from === "user";
              return (
                <div key={m.id} className={cx("flex gap-2.5", mine ? "justify-end" : "justify-start")}>
                  {!mine && <Mono who={m.from === "agent" ? "agent" : "bot"} name={m.authorName} />}
                  <div className={cx("max-w-[80%] min-w-0", mine && "flex flex-col items-end")}>
                    {!mine && <p className="text-[11.5px] text-neutral-500 mb-1">{m.from === "agent" ? m.authorName : "Harvin Assistant"}</p>}
                    <div className={cx("px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-line break-words rounded-2xl", mine ? "bg-neutral-900 text-white rounded-br-md" : "bg-neutral-100 text-neutral-900 rounded-tl-md")}>{linkify(m.text)}</div>
                    {m.actions.length > 0 && (
                      <div className="mt-2 flex flex-col gap-1.5 w-full">
                        {m.actions.map((a, i) => (
                          <button key={i} type="button" onClick={() => act(a)}
                            className="flex items-center justify-between gap-2 h-9 px-3 rounded-xl border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 hover:border-neutral-900 transition-colors text-left">
                            <span className="inline-flex items-center gap-2 min-w-0">{a.type === "schedule" ? <CalendarClock size={14} className="text-neutral-500 shrink-0" /> : a.type === "handoff" ? <Headphones size={14} className="text-neutral-500 shrink-0" /> : null}<span className="truncate">{a.label}</span></span>
                            <ArrowRight size={14} className="text-neutral-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {busy && status === "bot" && (
              <div className="flex gap-2.5"><Mono who="bot" />
                <div className="px-3.5 py-3 bg-neutral-100 rounded-2xl rounded-tl-md flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="w-1.5 h-1.5 rounded-full bg-neutral-400 animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />)}</div>
              </div>
            )}
            {(slots !== null || slotErr) && (
              <div className="rounded-2xl border border-neutral-200 p-4">
                <p className="text-[13.5px] font-semibold text-neutral-900 flex items-center gap-2"><CalendarClock size={15} />Book a call with our team</p>
                <p className="text-[12px] text-neutral-500 mt-0.5">Times in IST. You&apos;ll get a Google Meet invite by email.</p>
                {slots !== null && slots.length === 0 && !slotErr && <p className="mt-3 text-[12.5px] text-neutral-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Checking availability…</p>}
                {days.length > 0 && (
                  <>
                    <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                      {days.map((d) => <button key={d} type="button" onClick={() => { setDay(d); setPicked(null); }} className={cx("shrink-0 h-8 px-3 rounded-lg border text-[12px] font-medium", day === d ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700 hover:border-neutral-400")}>{d}</button>)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                      {(slots || []).filter((x) => x.day === day).map((x) => (
                        <button key={x.start} type="button" onClick={() => setPicked(x)} className={cx("h-8 rounded-lg border text-[12.5px] font-medium", picked?.start === x.start ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700 hover:border-neutral-400")}>{x.label}</button>
                      ))}
                    </div>
                  </>
                )}
                {slotErr && <p className="mt-2 text-[12.5px] text-neutral-700">{slotErr}</p>}
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => { setSlots(null); setSlotErr(""); }} className="h-9 px-3 rounded-lg border border-neutral-200 text-[12.5px] font-medium text-neutral-700 hover:bg-neutral-50">Cancel</button>
                  {!slotErr || picked
                    ? <button type="button" disabled={!picked || booking} onClick={() => void confirmSlot()} className="flex-1 h-9 rounded-lg bg-neutral-900 text-white text-[12.5px] font-medium disabled:opacity-40 inline-flex items-center justify-center gap-1.5">{booking ? <Loader2 size={14} className="animate-spin" /> : picked ? <Check size={14} /> : null}{picked ? `Confirm ${picked.day}, ${picked.label}` : "Pick a time"}</button>
                    : <button type="button" onClick={() => { setSlotErr(""); void handoff(); }} className="flex-1 h-9 rounded-lg bg-neutral-900 text-white text-[12.5px] font-medium">Ask our team instead</button>}
                </div>
              </div>
            )}
            {status === "closed" && (
              <div className="rounded-2xl border border-neutral-200 p-4 text-center">
                {rated ? <p className="text-[13px] text-neutral-600">Thanks for the feedback.</p> : (
                  <>
                    <p className="text-[13px] font-medium text-neutral-900">Was this chat helpful?</p>
                    <div className="mt-2.5 flex justify-center gap-2">
                      <button type="button" onClick={() => { setRated(5); void post({ action: "rate", rating: 5 }); }} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-neutral-200 text-[13px] font-medium text-neutral-800 hover:border-neutral-900"><ThumbsUp size={14} />Yes</button>
                      <button type="button" onClick={() => { setRated(1); void post({ action: "rate", rating: 1 }); }} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-neutral-200 text-[13px] font-medium text-neutral-800 hover:border-neutral-900"><ThumbsDown size={14} />No</button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {fresh && status === "bot" && (
            <div className="px-4 pb-2 flex flex-wrap gap-1.5">
              {QUICK.map((q) => <button key={q} type="button" onClick={() => void send(q)} className="h-8 px-3 rounded-full border border-neutral-200 text-[12.5px] text-neutral-700 hover:border-neutral-900 hover:text-neutral-900">{q}</button>)}
            </div>
          )}
          <div className="px-3 pb-3 pt-2 border-t border-neutral-100">
            <div className="flex items-end gap-2 rounded-2xl border border-neutral-200 focus-within:border-neutral-900 pl-3.5 pr-1.5 py-1.5 transition-colors">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={status === "closed" ? "Start a new conversation" : status === "bot" ? "Ask a question" : "Message our team"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                className="flex-1 resize-none max-h-28 text-[13.5px] bg-transparent focus:outline-none py-1.5 placeholder:text-neutral-400" />
              <button type="button" onClick={() => void send()} disabled={!text.trim() || busy} aria-label="Send" className="w-8 h-8 rounded-full grid place-items-center bg-neutral-900 text-white disabled:bg-neutral-200 disabled:text-neutral-400 shrink-0"><ArrowUp size={16} /></button>
            </div>
            <div className="mt-2 flex items-center justify-center gap-4 text-[11.5px]">
              {status === "bot" && <button type="button" onClick={() => void handoff()} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><Headphones size={12} />Talk to a person</button>}
              <button type="button" onClick={() => void openSlots()} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><CalendarClock size={12} />Book a call</button>
              {conv && status !== "closed" && <button type="button" onClick={() => void post({ action: "close" })} className="text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"><X size={12} />End chat</button>}
            </div>
          </div>
        </div>
      )}

      <button type="button" onClick={() => { setOpen((o) => !o); if (!open) void load({ seen: true }); }} aria-label={open ? "Close support chat" : "Open support chat"}
        className="fixed z-[80] bottom-5 right-5 sm:bottom-6 sm:right-6 w-[52px] h-[52px] rounded-full bg-neutral-900 text-white shadow-[0_10px_30px_rgba(0,0,0,0.25)] grid place-items-center hover:bg-black transition-colors"
        style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {open ? <X size={22} /> : <MessageSquare size={21} />}
        {!open && unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[19px] h-[19px] px-1 rounded-full bg-white text-neutral-900 border border-neutral-900 text-[10.5px] font-bold grid place-items-center">{unread}</span>}
      </button>
    </>
  );
}
