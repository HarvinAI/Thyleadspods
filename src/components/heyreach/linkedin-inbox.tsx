"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search, Send, ExternalLink, RefreshCw, MessageSquare } from "lucide-react";

type Raw = Record<string, unknown>;

function str(o: Raw | undefined | null, keys: string[]): string {
  if (!o) return "";
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

function bool(o: Raw, keys: string[]): boolean | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "boolean") return v;
  }
  return null;
}

function firstArray(o: Raw, keys: string[]): Raw[] {
  for (const k of keys) {
    const v = o[k];
    if (Array.isArray(v)) return v as Raw[];
  }
  return [];
}

type Msg = { id: string; body: string; mine: boolean; at: string };

function fmtTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function corrOf(c: Raw): Raw {
  return (c.correspondentProfile || c.lead || c.profile || {}) as Raw;
}
function nameOf(c: Raw): string {
  const corr = corrOf(c);
  const full = str(corr, ["name", "fullName"]);
  if (full) return full;
  const fl = [str(corr, ["firstName"]), str(corr, ["lastName"])].filter(Boolean).join(" ").trim();
  return fl || str(c, ["name", "leadName"]) || "LinkedIn contact";
}
function convoId(c: Raw): string {
  return str(c, ["id", "conversationId", "threadId", "chatId"]);
}
function profileUrlOf(c: Raw): string {
  return str(corrOf(c), ["profileUrl", "linkedinUrl", "linkedInUrl", "url", "publicProfileUrl"]);
}
function accountIdOf(c: Raw): string {
  return str(c, ["linkedInAccountId", "linkedinAccountId", "accountId", "senderId"]);
}

// HeyReach V2 conversations carry the full message list. Field names vary, so
// pull them defensively and decide direction from whatever the payload exposes.
function messagesOf(c: Raw): Msg[] {
  const raw = firstArray(c, ["messages", "conversationMessages", "chatMessages", "messageList"]);
  if (raw.length === 0) {
    // Fallback for payloads that only carry the latest message on the summary.
    const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]);
    if (!last) return [];
    return [{ id: "last", body: last, mine: false, at: str(c, ["lastMessageAt", "lastMessageDate", "updatedAt"]) }];
  }
  const corrUrl = profileUrlOf(c).toLowerCase();
  const acctId = accountIdOf(c);
  return raw.map((m, i) => {
    const body = str(m, ["body", "text", "message", "messageText", "content", "snippet"]);
    const at = str(m, ["createdAt", "time", "timestamp", "sentAt", "date", "dateTime"]);
    let mine: boolean | null = bool(m, ["isFromMe", "fromMe", "isSender", "mine", "outbound"]);
    if (mine === null) {
      const senderObj = (m.sender || m.from || m.author) as Raw | undefined;
      const senderUrl = (str(m, ["senderProfileUrl", "fromProfileUrl"]) || str(senderObj, ["profileUrl", "url", "linkedinUrl"])).toLowerCase();
      const senderAcct = str(m, ["senderId", "accountId", "linkedInAccountId"]) || str(senderObj, ["id", "accountId"]);
      if (corrUrl && senderUrl) mine = senderUrl !== corrUrl;
      else if (acctId && senderAcct) mine = senderAcct === acctId;
    }
    if (mine === null) {
      const hint = str(m, ["sender", "from", "direction", "senderType", "type", "side"]).toLowerCase();
      if (/correspond|them|received|incoming|lead|recipient/.test(hint)) mine = false;
      else if (/\b(me|mine|user|self|sender|sent|outgoing|account)\b/.test(hint)) mine = true;
    }
    return { id: str(m, ["id", "messageId"]) || `m${i}`, body, mine: mine === true, at };
  }).filter((m) => m.body);
}

// A conversation counts as a REPLY when the correspondent (the lead) has actually
// messaged us back — not just our own outreach.
function hasReply(c: Raw): boolean {
  return messagesOf(c).some((m) => !m.mine && m.body.trim());
}

function Avatar({ name, size = 40 }: { name: string; size?: number; blue?: boolean }) {
  return (
    <span
      className="rounded-lg flex items-center justify-center font-bold shrink-0 bg-violet-50 border border-violet-200 text-[#C94C1E]"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );
}

export function LinkedInInbox({ actorEmail, projectId, clientName }: { actorEmail: string; projectId?: string; clientName?: string }) {
  const [convos, setConvos] = useState<Raw[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [q, setQ] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState("");
  const [localMsgs, setLocalMsgs] = useState<Record<string, Msg[]>>({});
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Project-scoped for the client views; global when no project is given.
      const url = projectId
        ? `/api/heyreach/client/inbox?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`
        : `/api/heyreach/inbox?actor=${encodeURIComponent(actorEmail)}&limit=100`;
      const r = await fetch(url, { cache: "no-store" });
      const j = await r.json();
      if (j.configured === false) { setError("notconfigured"); setConvos([]); return; }
      const items = Array.isArray(j.items) ? (j.items as Raw[]) : [];
      setConvos(items);
      setError(items.length === 0 && j.error ? "loaderror" : "");
    } catch {
      setError("loaderror");
    } finally {
      setLoading(false);
    }
  }, [actorEmail, projectId]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    // Only conversations where the lead actually replied — not sent-only outreach.
    const replied = convos.filter(hasReply);
    const needle = q.trim().toLowerCase();
    if (!needle) return replied;
    return replied.filter((c) => {
      const name = nameOf(c).toLowerCase();
      const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]).toLowerCase();
      const camp = str(c, ["campaignName"]).toLowerCase();
      return name.includes(needle) || last.includes(needle) || camp.includes(needle);
    });
  }, [convos, q]);

  const selected = useMemo(() => convos.find((c) => convoId(c) === selectedId) || null, [convos, selectedId]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) setSelectedId(convoId(filtered[0]));
  }, [filtered, selectedId]);

  const messages = useMemo(() => {
    if (!selected) return [];
    const base = messagesOf(selected);
    const extra = localMsgs[selectedId] || [];
    return [...base, ...extra];
  }, [selected, localMsgs, selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedId]);

  async function sendReply() {
    const text = reply.trim();
    if (!text || !selected || sending) return;
    setSending(true);
    setSendErr("");
    try {
      const res = await fetch("/api/heyreach/inbox/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail,
          conversationId: convoId(selected),
          accountId: accountIdOf(selected),
          profileUrl: profileUrlOf(selected),
          message: text,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Couldn't send the message.");
      setLocalMsgs((prev) => ({
        ...prev,
        [selectedId]: [...(prev[selectedId] || []), { id: `local-${Date.now()}`, body: text, mine: true, at: new Date().toISOString() }],
      }));
      setReply("");
    } catch (e) {
      setSendErr(e instanceof Error ? e.message : "Couldn't send the message.");
    } finally {
      setSending(false);
    }
  }

  if (error === "notconfigured") {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-5 text-[13px] text-amber-800">
          The LinkedIn channel isn&apos;t connected yet. Add the API key on the server to load conversations.
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex min-h-0 w-full overflow-hidden">
      {/* Conversation list */}
      <aside className="w-[300px] shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0">
        <div className="p-3 border-b border-slate-100 shrink-0 flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search conversations…"
              className="w-full pl-8 pr-2 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]"
            />
          </div>
          <button onClick={() => void load()} title="Refresh" className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {loading && convos.length === 0 ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : filtered.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 py-10 text-center px-4">{error === "loaderror" ? "Couldn't load LinkedIn conversations right now." : "No replies yet."}</p>
          ) : (
            <ul>
              {filtered.map((c, i) => {
                const id = convoId(c) || `i${i}`;
                const name = nameOf(c);
                const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]);
                const camp = str(c, ["campaignName"]);
                const when = str(c, ["lastMessageAt", "lastMessageDate", "updatedAt", "lastActivityAt"]);
                const active = id === selectedId;
                return (
                  <li key={id}>
                    <button
                      onClick={() => { setSelectedId(id); setSendErr(""); }}
                      className={`w-full text-left px-4 py-3 flex gap-3 transition-colors border-l-2 ${active ? "bg-[#FEF3EE] border-l-[#C94C1E]" : "border-l-transparent hover:bg-slate-50"}`}
                    >
                      <Avatar name={name} size={36} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <p className={`text-[13.5px] truncate ${active ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{name}</p>
                          {when && <span className="text-[11px] text-slate-400 shrink-0 ml-auto tabular-nums whitespace-nowrap">{fmtTime(when)}</span>}
                        </div>
                        {last && <p className="text-[12px] mt-1 truncate text-slate-600">{last}</p>}
                        <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                          {clientName && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold rounded-md px-1.5 py-0.5 border bg-violet-50 text-[#C94C1E] border-violet-200">{clientName}</span>
                          )}
                          {camp && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold rounded-md px-1.5 py-0.5 border bg-slate-50 text-slate-600 border-slate-200 truncate max-w-[160px]" title={camp}>{camp}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Conversation detail */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-slate-50/40">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2">
            <MessageSquare size={30} className="text-slate-300" />
            <p className="text-[13px]">Select a conversation to read and reply.</p>
          </div>
        ) : (
          <>
            <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center gap-3 shrink-0">
              <Avatar name={nameOf(selected)} size={40} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-slate-900 truncate">{nameOf(selected)}</p>
                <p className="text-[11.5px] text-slate-500 truncate">
                  {str(corrOf(selected), ["headline", "occupation", "position"]) || "LinkedIn"}
                  {str(selected, ["campaignName"]) && <span className="text-slate-300"> · {str(selected, ["campaignName"])}</span>}
                </p>
              </div>
              {profileUrlOf(selected) && (
                <a
                  href={profileUrlOf(selected)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C94C1E] hover:underline shrink-0"
                >
                  Profile <ExternalLink size={12} />
                </a>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="max-w-2xl mx-auto space-y-3">
                {messages.length === 0 ? (
                  <div className="text-center py-10 text-[13px] text-slate-400">No messages in this conversation yet.</div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`flex items-end gap-2 ${m.mine ? "justify-end" : "justify-start"}`}>
                      {!m.mine && <Avatar name={nameOf(selected)} size={28} />}
                      <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${m.mine ? "bg-[#C94C1E] text-white rounded-br-md" : "bg-white border border-slate-200 text-slate-800 rounded-bl-md"}`}>
                        {m.body}
                        {m.at && <span className={`block text-[10px] mt-1 ${m.mine ? "text-white/70" : "text-slate-400"}`}>{fmtTime(m.at)}</span>}
                      </div>
                    </div>
                  ))
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            <div className="bg-white border-t border-slate-200 px-6 py-3 shrink-0">
              <div className="max-w-2xl mx-auto">
                {sendErr && <p className="text-[11.5px] text-rose-600 mb-1.5">{sendErr}</p>}
                <div className="flex items-end gap-2">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void sendReply(); } }}
                    rows={1}
                    placeholder={`Message ${nameOf(selected)}…`}
                    className="flex-1 resize-none max-h-32 px-3.5 py-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E] focus:bg-white"
                    style={{ minHeight: 42 }}
                  />
                  <button
                    onClick={() => void sendReply()}
                    disabled={sending || !reply.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-xl transition-colors disabled:opacity-50 shrink-0"
                  >
                    {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Send
                  </button>
                </div>
                <p className="text-[10.5px] text-slate-400 mt-1.5">Press ⌘/Ctrl + Enter to send</p>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
