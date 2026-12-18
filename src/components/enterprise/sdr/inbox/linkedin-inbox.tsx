"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CheckCheck, ChevronDown, Copy, Eye, ExternalLink, Image as ImageIcon, Loader2, MapPin, MessageSquare, MessageSquareMore,
  MoreHorizontal, Paperclip, PanelRight, RefreshCw, Search, SendHorizontal, Smile, UserRound, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { SDR_EMOJIS, sdrDemoLinkedInExtras } from "@/lib/enterprise/sdr-demo-inbox";
import { Initials, LinkedInGlyph, MenuItem, Popover, initialsOf, type ToastFn } from "./parts";

type Raw = Record<string, unknown>;
type Msg = { id: string; body: string; mine: boolean; at: string };
type Convo = {
  id: string;
  name: string;
  headline: string;
  avatar: string;
  profileUrl: string;
  sender: { id: string; name: string; avatar: string };
  messages: Msg[];
  lastAt: string;
  about: string;
  location: string;
  connections: string;
  mutual: number | null;
  demo: boolean;
};

function str(o: unknown, keys: string[]): string {
  if (!o || typeof o !== "object") return "";
  const r = o as Raw;
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

function toConvo(c: Raw): Convo {
  const corr = (c.correspondentProfile || c.lead || c.profile || {}) as Raw;
  const id = str(c, ["id", "conversationId", "threadId", "chatId"]);
  const name = str(corr, ["name", "fullName"]) || [str(corr, ["firstName"]), str(corr, ["lastName"])].filter(Boolean).join(" ") || "LinkedIn contact";
  const acct = (c.linkedInAccount || c.linkedinAccount || c.account || c.sender || {}) as Raw;
  const senderName = str(acct, ["name", "fullName", "displayName"]) || [str(acct, ["firstName"]), str(acct, ["lastName"])].filter(Boolean).join(" ") || str(c, ["linkedInAccountName", "accountName", "senderName"]);
  const senderId = str(c, ["linkedInAccountId", "linkedinAccountId", "accountId", "senderId"]) || senderName;
  const profileUrl = str(corr, ["profileUrl", "linkedinUrl", "linkedInUrl", "url", "publicProfileUrl"]);
  const rawMsgs = (["messages", "conversationMessages", "chatMessages", "messageList"].map((k) => c[k]).find(Array.isArray) || []) as Raw[];
  const corrUrl = profileUrl.toLowerCase();
  let messages: Msg[] = rawMsgs.map((m, i) => {
    let mine: boolean | null = null;
    for (const k of ["isFromMe", "fromMe", "isSender", "mine", "outbound"]) if (typeof m[k] === "boolean") { mine = m[k] as boolean; break; }
    if (mine === null) {
      const senderUrl = (str(m, ["senderProfileUrl", "fromProfileUrl"]) || str(m.sender || m.from, ["profileUrl", "url", "linkedinUrl"])).toLowerCase();
      if (corrUrl && senderUrl) mine = senderUrl !== corrUrl;
    }
    if (mine === null) {
      const hint = str(m, ["sender", "from", "direction", "senderType", "type", "side"]).toLowerCase();
      mine = /correspond|them|received|incoming|lead|recipient/.test(hint) ? false : /\b(me|mine|user|self|sender|sent|outgoing|account)\b/.test(hint);
    }
    return {
      id: str(m, ["id", "messageId"]) || `m${i}`,
      body: str(m, ["body", "text", "message", "messageText", "content", "snippet"]),
      mine: mine === true,
      at: str(m, ["createdAt", "time", "timestamp", "sentAt", "date", "dateTime"]),
    };
  }).filter((m) => m.body);
  if (!messages.length) {
    const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]);
    if (last) messages = [{ id: "last", body: last, mine: false, at: str(c, ["lastMessageAt", "lastMessageDate", "updatedAt"]) }];
  }
  messages.sort((a, b) => new Date(a.at || 0).getTime() - new Date(b.at || 0).getTime());
  const demo = id.startsWith("demo-li-");
  const extras = demo ? sdrDemoLinkedInExtras(id + name) : null;
  const mutualRaw = Number(str(corr, ["mutualConnections", "mutualConnectionsCount", "sharedConnections"]));
  return {
    id,
    name,
    headline: str(corr, ["headline", "title", "position", "occupation"]),
    avatar: str(corr, ["profilePicture", "profilePictureUrl", "photoUrl", "imageUrl", "avatarUrl", "picture"]),
    profileUrl,
    sender: { id: senderId, name: senderName || "LinkedIn account", avatar: str(acct, ["profilePicture", "profilePictureUrl", "avatarUrl"]) },
    messages,
    lastAt: messages[messages.length - 1]?.at || str(c, ["lastMessageAt", "lastMessageDate", "updatedAt"]),
    about: str(corr, ["summary", "about", "description"]) || extras?.about || "",
    location: str(corr, ["location", "locationName", "geoLocation", "country"]) || extras?.location || "",
    connections: str(corr, ["connectionsCount", "connections", "numConnections"]) || extras?.connections || "",
    mutual: Number.isFinite(mutualRaw) && mutualRaw > 0 ? mutualRaw : extras?.mutual ?? null,
    demo,
  };
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function clock(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "Earlier";
  const mid = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((mid(new Date()) - mid(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function ago(iso: string): string {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  const w = Math.floor(days / 7);
  if (w < 5) return `${w} week${w === 1 ? "" : "s"} ago`;
  const m = Math.floor(days / 30);
  return `${m} month${m === 1 ? "" : "s"} ago`;
}

function Photo({ src, name, size }: { src: string; name: string; size: number }) {
  const [bad, setBad] = useState(false);
  if (src && !bad) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" onError={() => setBad(true)} className="rounded-full object-cover shrink-0 bg-slate-100" style={{ width: size, height: size }} />
    );
  }
  return <Initials name={name} size={size} />;
}

function SenderChip({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full border border-slate-200 bg-white text-[12px] font-medium text-slate-700 max-w-[150px]">
      <span className="w-[18px] h-[18px] rounded-full grid place-items-center bg-[#FAEFF1] border border-[#E7B2B9] text-[9px] font-bold text-[#8B2E3A] shrink-0">{(name || "?").charAt(0).toUpperCase()}</span>
      <span className="truncate">{name}</span>
    </span>
  );
}

export type LinkedInDetailsInput = { name: string; headline: string; profileUrl: string; avatar: string; location: string; about: string };

export default function LinkedInInboxView({ toast, apiPath = "/api/sdr/inbox/linkedin", renderDetails, quickReplies, heading }: {
  toast: ToastFn;
  apiPath?: string;
  renderDetails?: (c: LinkedInDetailsInput) => ReactNode;
  quickReplies?: string[];
  heading?: { title: string; sub: string };
}) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [items, setItems] = useState<Convo[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "warming" | "error">("loading");
  const [linked, setLinked] = useState(true);
  const [sendBlocked, setSendBlocked] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [sender, setSender] = useState("all");
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set());
  const scroller = useRef<HTMLDivElement | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (manual?: boolean) => {
    if (!actor) return;
    if (manual) setRefreshing(true);
    try {
      const r = await fetch(`${apiPath}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setState("error"); return; }
      const list = ((j.items || []) as Raw[]).map(toConvo).filter((c) => c.id);
      setItems(list);
      setLinked(!!j.linked);
      setSendBlocked(typeof j.sendBlocked === "string" ? j.sendBlocked : "");
      if (j.warming) {
        setState(list.length ? "ready" : "warming");
        if (retry.current) clearTimeout(retry.current);
        retry.current = setTimeout(() => void load(), 3000);
      } else setState("ready");
      if (manual) toast(list.length ? `${list.length} conversation${list.length === 1 ? "" : "s"} up to date` : "No conversations yet");
    } catch {
      setState("error");
    } finally {
      setRefreshing(false);
    }
  }, [actor, toast, apiPath]);

  useEffect(() => { void load(); return () => { if (retry.current) clearTimeout(retry.current); }; }, [load]);

  const senders = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number }>();
    for (const c of items) {
      const k = c.sender.id || c.sender.name;
      const prev = m.get(k);
      m.set(k, { id: k, name: c.sender.name, n: (prev?.n || 0) + 1 });
    }
    return Array.from(m.values()).sort((a, b) => b.n - a.n);
  }, [items]);

  const bySender = useMemo(() => items.filter((c) => sender === "all" || (c.sender.id || c.sender.name) === sender), [items, sender]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return bySender;
    return bySender.filter((c) => `${c.name} ${c.headline} ${c.sender.name} ${c.messages.map((m) => m.body).join(" ")}`.toLowerCase().includes(n));
  }, [bySender, q]);

  useEffect(() => {
    if (!shown.length) return;
    if (!selectedId || !shown.some((c) => c.id === selectedId)) setSelectedId(shown[0].id);
  }, [shown, selectedId]);

  const current = items.find((c) => c.id === selectedId) || null;

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [current?.id, current?.messages.length]);

  async function send() {
    const body = text.trim();
    if (!current || !body || sending) return;
    setSending(true);
    try {
      const r = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, conversationId: current.id, message: body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast(j.error || "Couldn't send your message. Try again.", "err"); return; }
      const msg = j.message as { id: string; body: string; createdAt: string };
      setItems((prev) => prev.map((c) => c.id === current.id ? { ...c, messages: [...c.messages, { id: msg.id, body: msg.body, mine: true, at: msg.createdAt }], lastAt: msg.createdAt } : c));
      setText("");
      toast(`Message sent to ${current.name}`);
    } catch {
      toast("Network error. Your message wasn't sent.", "err");
    } finally {
      setSending(false);
    }
  }

  function openProfile(c: Convo | null) {
    if (!c?.profileUrl) { toast("This contact has no LinkedIn profile link", "warn"); return; }
    window.open(c.profileUrl, "_blank", "noopener,noreferrer");
  }

  async function copy(v: string, what: string) {
    try { await navigator.clipboard.writeText(v); toast(`${what} copied`); } catch { toast(`Couldn't copy the ${what.toLowerCase()}`, "err"); }
  }

  const grouped = useMemo(() => {
    const out: Array<{ day: string; msgs: Msg[] }> = [];
    for (const m of current?.messages || []) {
      const d = dayLabel(m.at);
      const last = out[out.length - 1];
      if (last && last.day === d) last.msgs.push(m);
      else out.push({ day: d, msgs: [m] });
    }
    return out;
  }, [current]);

  const activity = useMemo(() => {
    if (!current) return [] as Array<{ icon: LucideIcon; tone: string; title: string; when: string }>;
    const inbound = [...current.messages].reverse().find((m) => !m.mine);
    const outbound = [...current.messages].reverse().find((m) => m.mine);
    const firstMsg = current.messages[0];
    const rows: Array<{ icon: LucideIcon; tone: string; title: string; when: string; at: string }> = [];
    if (inbound) rows.push({ icon: MessageSquareMore, tone: "bg-violet-50 text-violet-600", title: `${current.name.split(" ")[0]} replied to you`, when: ago(inbound.at), at: inbound.at });
    if (outbound) rows.push({ icon: SendHorizontal, tone: "bg-[#FAEFF1] text-[#8B2E3A]", title: `${outbound.id.startsWith("local-") ? "You" : current.sender.name} sent a message`, when: ago(outbound.at), at: outbound.at });
    if (firstMsg) rows.push({ icon: Users, tone: "bg-sky-50 text-sky-600", title: `Connected via ${current.sender.name}`, when: ago(firstMsg.at), at: firstMsg.at });
    return rows.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [current]);

  const details = current && (renderDetails ? renderDetails({ name: current.name, headline: current.headline, profileUrl: current.profileUrl, avatar: current.avatar, location: current.location, about: current.about }) : (
    <div className="flex flex-col gap-3 min-h-0 overflow-y-auto">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4">
        <h3 className="text-[15px] font-bold text-slate-900">Contact details</h3>
        <div className="flex items-center gap-3 mt-3">
          <Photo src={current.avatar} name={current.name} size={56} />
          <p className="text-[16px] font-bold text-slate-900 flex items-center gap-1.5 min-w-0"><span className="truncate">{current.name}</span><LinkedInGlyph size={17} /></p>
        </div>
        {current.headline && <p className="mt-3 text-[13px] text-slate-500 leading-snug">{current.headline}</p>}
        <button type="button" onClick={() => openProfile(current)}
          className="mt-3 w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13.5px] font-semibold">
          View LinkedIn profile <ExternalLink size={15} />
        </button>
        <div className="mt-3 inline-block rounded-lg bg-slate-50 px-2.5 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Sender account</p>
          <SenderChip name={current.sender.name} />
        </div>
        {current.about && (
          <>
            <p className="mt-3 text-[13.5px] font-bold text-slate-900">About</p>
            <p className="mt-1 text-[13px] text-slate-500 leading-snug">{current.about}</p>
          </>
        )}
        <div className="mt-3 space-y-2 text-[13px] text-slate-500">
          {current.location && <p className="flex items-center gap-2.5"><MapPin size={15} className="text-slate-400 shrink-0" />{current.location}</p>}
          {current.connections && <p className="flex items-center gap-2.5"><Users size={15} className="text-slate-400 shrink-0" />{current.connections} connections</p>}
          {current.mutual ? <p className="flex items-center gap-2.5"><UserRound size={15} className="text-slate-400 shrink-0" />{current.mutual} mutual connection{current.mutual === 1 ? "" : "s"}</p> : null}
        </div>
      </section>
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4">
        <h3 className="text-[14px] font-bold text-slate-900">Recent activity</h3>
        {activity.length === 0 ? <p className="mt-2 text-[12.5px] text-slate-400">No activity yet.</p> : (
          <ul className="mt-3 space-y-3">
            {activity.map((a, i) => {
              const Icon = a.icon;
              return (
                <li key={i} className="flex items-start gap-3">
                  <span className={cx("w-9 h-9 rounded-xl grid place-items-center shrink-0", a.tone)}><Icon size={16} /></span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-slate-800 leading-snug">{a.title}</span>
                    <span className="block text-[12px] text-slate-400">{a.when}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  ));

  return (
    <div className="flex-1 min-h-0 flex gap-3">
      <section className="flex flex-col w-[290px] @min-[1100px]:w-[330px] @min-[1500px]:w-[380px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
        <div className="px-5 pt-5 pb-3">
          <h2 className="text-[26px] font-bold text-slate-900 leading-tight">{heading?.title ?? "Conversations"}</h2>
          <p className="text-[13px] text-slate-500 mt-1">{heading?.sub ?? "One inbox for all your LinkedIn accounts"}</p>
          <div className="relative mt-4 inline-block">
            <button type="button" onClick={() => setMenu(menu === "sender" ? "" : "sender")}
              className="inline-flex items-center gap-3 h-11 px-4 rounded-xl border border-slate-200 text-[14px] text-slate-700 hover:bg-slate-50 max-w-[260px]">
              <span className="truncate">{sender === "all" ? "All senders" : senders.find((s) => s.id === sender)?.name || "Sender"}</span><ChevronDown size={16} className="text-slate-500" />
            </button>
            <Popover open={menu === "sender"} onClose={() => setMenu("")} className="w-64 max-h-72 overflow-y-auto">
              <MenuItem label="All senders" hint={items.length} active={sender === "all"} onClick={() => { setSender("all"); setMenu(""); }} />
              {senders.map((s) => <MenuItem key={s.id} label={s.name} hint={s.n} active={sender === s.id} onClick={() => { setSender(s.id); setMenu(""); }} />)}
            </Popover>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 focus-within:border-[#8B2E3A]/60">
              <Search size={16} className="text-slate-400 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages..." className="flex-1 min-w-0 bg-transparent text-[13.5px] placeholder:text-slate-400 focus:outline-none" />
              {q && <button type="button" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={14} /></button>}
            </label>
            <button type="button" onClick={() => void load(true)} title="Refresh conversations" disabled={refreshing}
              className="w-11 h-11 grid place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-60">
              <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
            </button>
          </div>
          <p className="mt-4 text-[11.5px] font-bold uppercase tracking-wider text-slate-400">Showing {shown.length} of {bySender.length} active conversations</p>
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3">
          {(state === "loading" || state === "warming") && items.length === 0 ? (
            Array.from({ length: 3 }).map((_, i) => <li key={i} className="h-[130px] rounded-2xl skln" />)
          ) : state === "error" ? (
            <li className="p-3 rounded-xl bg-amber-50 text-amber-800 text-[13px]">Couldn&apos;t load LinkedIn conversations. <button type="button" onClick={() => void load(true)} className="font-semibold underline">Try again</button></li>
          ) : shown.length === 0 ? (
            <li className="py-12 px-4 text-center">
              <MessageSquare size={26} className="mx-auto text-slate-300 mb-2" />
              <p className="text-[13.5px] font-semibold text-slate-600">{q ? "No matching conversations" : linked ? "No conversations yet" : "No LinkedIn campaign linked"}</p>
              <p className="text-[12.5px] text-slate-400 mt-1">{q ? "Try a different search." : "Replies from your LinkedIn campaigns appear here."}</p>
            </li>
          ) : shown.map((c) => {
            const on = c.id === selectedId;
            const last = c.messages[c.messages.length - 1];
            return (
              <li key={c.id}>
                <button type="button" onClick={() => { setSelectedId(c.id); setUnreadIds((p) => { const n = new Set(p); n.delete(c.id); return n; }); }}
                  className={cx("w-full text-left rounded-2xl border transition-colors overflow-hidden", on ? "bg-[var(--select-soft)] border-[#F2B79A]" : "bg-white border-slate-200 hover:border-slate-300")}>
                  <div className="flex gap-3 px-4 pt-4 pb-3">
                    <Photo src={c.avatar} name={c.name} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className={cx("text-[15px] text-slate-900 truncate", unreadIds.has(c.id) ? "font-extrabold" : "font-bold")}>{c.name}</p>
                      <p className="text-[13px] text-slate-600 line-clamp-2 leading-snug mt-0.5">{last?.body || c.headline || "No messages yet"}</p>
                    </div>
                  </div>
                  <div className={cx("flex items-center justify-between gap-2 px-4 py-2.5 border-t text-[12px] text-slate-400", on ? "border-[#F6CDB8]" : "border-slate-100")}>
                    <span className="flex items-center gap-1.5 min-w-0">{last?.mine ? "Sent by" : "Received by"} <SenderChip name={c.sender.name} /></span>
                    <span className="shrink-0">{shortDate(c.lastAt)}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="relative flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 min-h-0 flex flex-col overflow-hidden">
        {!current ? (
          <div className="flex-1 grid place-items-center text-center px-6">
            {state === "warming" || state === "loading" ? <Loader2 size={22} className="animate-spin text-slate-300" /> : (
              <div>
                <MessageSquare size={30} className="mx-auto text-slate-300 mb-2" />
                <p className="text-[14px] font-semibold text-slate-600">Select a conversation</p>
                <p className="text-[12.5px] text-slate-400 mt-1">Choose a conversation to read and reply.</p>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-start gap-4 px-5 py-4 border-b border-slate-100 shrink-0">
              <Photo src={current.avatar} name={current.name} size={56} />
              <div className="min-w-0 flex-1 pt-1">
                <p className="text-[18px] font-bold text-slate-900 flex items-center gap-2 min-w-0"><span className="truncate">{current.name}</span><LinkedInGlyph size={18} /></p>
                {current.headline && <p className="text-[13px] text-slate-500 truncate mt-0.5" title={current.headline}>{current.headline}</p>}
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <div className="relative">
                  <button type="button" onClick={() => setMenu(menu === "kebab" ? "" : "kebab")} className="w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="More"><MoreHorizontal size={18} /></button>
                  <Popover open={menu === "kebab"} onClose={() => setMenu("")} align="right" className="w-60">
                    <MenuItem icon={PanelRight} label="Contact details" onClick={() => { setMenu(""); setDetailsOpen(true); }} />
                    <MenuItem icon={ExternalLink} label="Open LinkedIn profile" onClick={() => { setMenu(""); openProfile(current); }} />
                    <MenuItem icon={Copy} label="Copy profile link" onClick={() => { setMenu(""); if (current.profileUrl) void copy(current.profileUrl, "Profile link"); else toast("This contact has no LinkedIn profile link", "warn"); }} />
                    <MenuItem icon={Eye} label="Mark as unread" onClick={() => { setMenu(""); setUnreadIds((p) => new Set(p).add(current.id)); toast("Marked as unread"); }} />
                  </Popover>
                </div>
                <button type="button" onClick={() => openProfile(current)} className="h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50">View profile</button>
              </div>
            </div>
            <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto px-5 py-5">
              {grouped.length === 0 && <p className="text-center text-[13px] text-slate-400 py-10">No messages in this conversation yet.</p>}
              {grouped.map((g) => (
                <div key={g.day}>
                  <div className="flex justify-center my-4"><span className="px-3 py-1 rounded-full bg-slate-100 text-[12px] text-slate-500">{g.day}</span></div>
                  <div className="space-y-4">
                    {g.msgs.map((m) => m.mine ? (
                      <div key={m.id} className="flex items-end justify-end gap-2.5">
                        <div className="max-w-[78%] flex flex-col items-end">
                          <div className="px-4 py-3 rounded-2xl rounded-br-md bg-[#FBDCCB] text-[14px] text-slate-800 leading-relaxed whitespace-pre-wrap break-words">{m.body}</div>
                          <span className="mt-1 text-[11.5px] text-slate-400 inline-flex items-center gap-1">{clock(m.at)} <CheckCheck size={14} className="text-[#3B82F6]" /></span>
                        </div>
                        <span className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 text-[11px] font-semibold grid place-items-center shrink-0 mb-5" title={current.sender.name}>{initialsOf(current.sender.name)}</span>
                      </div>
                    ) : (
                      <div key={m.id} className="flex items-start gap-2.5">
                        <Photo src={current.avatar} name={current.name} size={32} />
                        <div className="max-w-[78%]">
                          <div className="px-4 py-3 rounded-2xl rounded-tl-md bg-slate-100 text-[14px] text-slate-800 leading-relaxed whitespace-pre-wrap break-words">{m.body}</div>
                          <span className="mt-1 block text-[11.5px] text-slate-400">{clock(m.at)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {quickReplies && quickReplies.length > 0 && !sendBlocked && (
              <div className="shrink-0 px-4 pb-2 flex flex-wrap gap-2">
                {quickReplies.map((qr) => (
                  <button key={qr} type="button" onClick={() => setText((t) => (t ? `${t} ${qr}` : qr))}
                    className="h-9 px-3.5 rounded-xl border border-slate-200 text-[13px] text-slate-700 hover:bg-slate-50">{qr}</button>
                ))}
              </div>
            )}
            {sendBlocked ? (
              <div className="shrink-0 mx-4 mb-4 p-3.5 rounded-2xl border border-amber-200 bg-amber-50 text-[13px] text-amber-800">{sendBlocked}</div>
            ) : (
            <div className="shrink-0 px-4 pb-4">
              <div className="rounded-2xl border border-slate-200 bg-white">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Type a message..."
                  onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void send(); } }}
                  className="w-full px-4 pt-3.5 pb-1 text-[14px] text-slate-800 placeholder:text-slate-400 resize-none focus:outline-none bg-transparent" />
                <div className="flex items-end justify-between gap-2 px-3 pb-3">
                  <div className="flex items-center gap-1">
                    <button type="button" title="Attach a file" onClick={() => toast("LinkedIn messages support text only. Paste a link to share a file.", "warn")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Paperclip size={18} /></button>
                    <div className="relative">
                      <button type="button" title="Emoji" onClick={() => setMenu(menu === "emoji" ? "" : "emoji")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Smile size={18} /></button>
                      <Popover open={menu === "emoji"} onClose={() => setMenu("")} className="bottom-11 w-56 p-2">
                        <div className="grid grid-cols-8 gap-0.5">
                          {SDR_EMOJIS.map((em) => <button key={em} type="button" onClick={() => { setText((t) => t + em); setMenu(""); }} className="h-7 rounded-md hover:bg-slate-100 text-[16px]">{em}</button>)}
                        </div>
                      </Popover>
                    </div>
                    <button type="button" title="Add an image" onClick={() => toast("LinkedIn messages support text only. Paste an image link instead.", "warn")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><ImageIcon size={18} /></button>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <button type="button" onClick={() => void send()} disabled={!text.trim() || sending}
                      className={cx("inline-flex items-center gap-2 h-10 px-6 rounded-xl text-white text-[14px] font-semibold transition-colors", text.trim() ? "bg-[#8B2E3A] hover:bg-[#70232E]" : "bg-[#EFA98A] cursor-not-allowed")}>
                      {sending ? <Loader2 size={15} className="animate-spin" /> : <SendHorizontal size={15} />} Send
                    </button>
                    <span className="text-[11.5px] text-slate-400">⌘ + Enter to send</span>
                  </div>
                </div>
              </div>
            </div>
            )}
            {detailsOpen && (
              <div className="@min-[1250px]:hidden absolute inset-0 z-30 flex justify-end bg-slate-900/20" onClick={() => setDetailsOpen(false)}>
                <div className="w-[320px] max-w-full h-full bg-[#F6F7F9] p-3 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end mb-2"><button type="button" onClick={() => setDetailsOpen(false)} className="w-8 h-8 grid place-items-center rounded-lg bg-white border border-slate-200 text-slate-500" aria-label="Close details"><X size={16} /></button></div>
                  {details}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {current && <aside className="hidden @min-[1250px]:flex flex-col w-[300px] @min-[1500px]:w-[320px] shrink-0 min-h-0">{details}</aside>}
    </div>
  );
}
