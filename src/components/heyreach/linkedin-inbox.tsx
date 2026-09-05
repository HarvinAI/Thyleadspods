"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search, Send, ExternalLink, RefreshCw, MessageSquare, Plus, ChevronDown, PanelRight, Globe } from "lucide-react";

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

/** The clock time a message carries, which is what sits under each bubble. */
function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** Which day a message belongs to, as the label that divides the thread. */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return "";
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "long" });
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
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

/**
 * Which of our LinkedIn accounts this conversation went out on.
 *
 * Field names vary across payloads, so it is read the way everything else here is —
 * defensively, falling back to the id when only that is present. This is what the
 * "Received by" line on each card names: with a dozen sender accounts in one list, whose
 * inbox a reply landed in is the first thing you need to know.
 */
function senderAccountOf(c: Raw): { id: string; name: string; avatar: string } {
  const acct = (c.linkedInAccount || c.linkedinAccount || c.account || c.sender || {}) as Raw;
  const name =
    str(acct, ["name", "fullName", "displayName"]) ||
    [str(acct, ["firstName"]), str(acct, ["lastName"])].filter(Boolean).join(" ").trim() ||
    str(c, ["linkedInAccountName", "accountName", "senderName"]);
  const id = accountIdOf(c) || name;
  return { id, name: name || (id ? `Account ${id}` : ""), avatar: avatarUrlOf(acct) };
}

/** A profile photo when the payload carries one; the monogram covers the rest. */
function avatarUrlOf(o: Raw | undefined | null): string {
  return str(o, ["profilePicture", "profilePictureUrl", "photoUrl", "imageUrl", "avatarUrl", "picture", "avatar"]);
}

/** Whatever the conversation has been labelled with, if anything. */
function categoryOf(c: Raw): string {
  return str(c, ["category", "status", "label", "tag", "leadStatus", "conversationStatus"]);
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

function Avatar({ name, size = 40, src = "" }: { name: string; size?: number; src?: string; blue?: boolean }) {
  if (src) {
    return (
      // A remote avatar from LinkedIn, not an asset we ship: next/image would want the
      // host allow-listed for a picture that is decorative and already sized.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className="rounded-full object-cover shrink-0 bg-slate-100"
        style={{ width: size, height: size }}
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
      />
    );
  }
  return (
    <span
      className="rounded-full flex items-center justify-center font-bold shrink-0 bg-[var(--primary-light)] border border-[var(--primary)]/25 text-[var(--primary)]"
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
  // Which sender accounts the list is narrowed to. Empty means all of them.
  const [accountFilter, setAccountFilter] = useState<Set<string>>(new Set());
  const [allAccountsOpen, setAllAccountsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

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

  // Every conversation the lead actually replied to — the pool the counter reports against.
  const replied = useMemo(() => convos.filter(hasReply), [convos]);

  // The sender accounts in play, most-used first, so the chips lead with the ones that
  // actually carry the conversation.
  const accounts = useMemo(() => {
    const m = new Map<string, { id: string; name: string; avatar: string; n: number }>();
    for (const c of replied) {
      const a = senderAccountOf(c);
      if (!a.id || !a.name) continue;
      const hit = m.get(a.id);
      if (hit) hit.n += 1;
      else m.set(a.id, { ...a, n: 1 });
    }
    return Array.from(m.values()).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name));
  }, [replied]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return replied.filter((c) => {
      if (accountFilter.size > 0 && !accountFilter.has(senderAccountOf(c).id)) return false;
      if (!needle) return true;
      const name = nameOf(c).toLowerCase();
      const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]).toLowerCase();
      const camp = str(c, ["campaignName"]).toLowerCase();
      return name.includes(needle) || last.includes(needle) || camp.includes(needle);
    });
  }, [replied, q, accountFilter]);

  const selected = useMemo(() => convos.find((c) => convoId(c) === selectedId) || null, [convos, selectedId]);

  // Keep the open conversation inside the filter. Narrowing to one sender used to leave
  // the previous thread on the right — nothing in the list highlighted, and "Sending from"
  // naming an account you had just filtered away.
  useEffect(() => {
    if (filtered.length === 0) {
      if (selectedId) setSelectedId("");
      return;
    }
    if (!selectedId || !filtered.some((c) => convoId(c) === selectedId)) {
      setSelectedId(convoId(filtered[0]));
    }
  }, [filtered, selectedId]);

  const messages = useMemo(() => {
    if (!selected) return [];
    const base = messagesOf(selected);
    const extra = localMsgs[selectedId] || [];
    return [...base, ...extra];
  }, [selected, localMsgs, selectedId]);

  /**
   * Open a conversation at its newest message.
   *
   * A smooth scroll on mount does not arrive: the container has only just been laid out,
   * and the animation is dropped — which left every conversation opening at the oldest
   * message with the recent ones below the fold, looking like the composer had covered
   * them. Jumping is also the right behaviour on selection: you asked for this thread, not
   * for a scroll animation through it. Smooth is kept for a message arriving in the thread
   * you are already reading, where the movement is the point.
   */
  const lastConvoRef = useRef<string>("");
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const switched = lastConvoRef.current !== selectedId;
    lastConvoRef.current = selectedId;
    // scrollTo on the container, never scrollIntoView: the latter walks up the ancestors
    // and scrolls whichever of them can move, and here that was the root element — the
    // whole app chrome slid off the top of the window every time a thread was opened.
    el.scrollTo({ top: el.scrollHeight, behavior: switched ? "auto" : "smooth" });
  }, [messages.length, selectedId]);

  function toggleAccount(id: string) {
    setAccountFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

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

  const shownAccounts = allAccountsOpen ? accounts : accounts.slice(0, 2);
  const restCount = accounts.length - shownAccounts.length;

  return (
    <div className="h-full flex min-h-0 w-full overflow-hidden bg-[#F7F7FB]">
      {/* ── The list ─────────────────────────────────────────────────────────── */}
      <aside className="w-[352px] shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0">
        <div className="px-5 pt-5 pb-4 shrink-0">
          <h2 className="text-[26px] font-bold text-slate-900 tracking-tight leading-none">Unibox</h2>
          <p className="text-[12px] text-slate-500 mt-1.5">The central Inbox for all LinkedIn accounts</p>

          {/* The accounts these conversations arrived on. Clicking one narrows the list —
              with a dozen senders in one inbox, "just this one" is the filter you reach for
              first, so the chips do that rather than only naming them. */}
          {accounts.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap mt-4">
              {shownAccounts.map((a) => {
                const on = accountFilter.has(a.id);
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleAccount(a.id)}
                    title={`${a.n} conversation${a.n === 1 ? "" : "s"} — click to ${on ? "clear" : "show only this account"}`}
                    aria-pressed={on}
                    className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-[12px] font-medium transition-colors ${
                      on
                        ? "bg-[var(--primary-light)] border-[var(--primary)]/40 text-[var(--primary)]"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Avatar name={a.name} size={20} src={a.avatar} />
                    <span className="truncate max-w-[92px]">{a.name}</span>
                    <Globe size={11} className="text-slate-400 shrink-0" />
                  </button>
                );
              })}
              {restCount > 0 && (
                <button
                  onClick={() => setAllAccountsOpen(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-[12px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  +{restCount} more <ChevronDown size={12} />
                </button>
              )}
              {allAccountsOpen && accounts.length > 2 && (
                <button
                  onClick={() => setAllAccountsOpen(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-[12px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  Show fewer <ChevronDown size={12} className="rotate-180" />
                </button>
              )}
              {accountFilter.size > 0 && (
                <button
                  onClick={() => setAccountFilter(new Set())}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--primary)]/30 bg-[var(--primary-light)] text-[12px] font-semibold text-[var(--primary)]"
                >
                  <Plus size={12} className="rotate-45" /> Clear
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 pb-3 shrink-0 flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search all messages..."
              className="w-full pl-9 pr-3 py-2.5 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
          <button
            onClick={() => void load()}
            title="Refresh conversations"
            aria-label="Refresh conversations"
            className="p-2.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700 shrink-0"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>

        <div className="px-5 pb-2 shrink-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            {loading && convos.length === 0
              ? "Loading conversations"
              : `Showing ${filtered.length} of ${replied.length} active conversation${replied.length === 1 ? "" : "s"}`}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {loading && convos.length === 0 ? (
            <div className="p-1 space-y-3" role="status" aria-live="polite"><div className="skln h-24 rounded-2xl" /><div className="skln h-24 rounded-2xl" /><div className="skln h-24 rounded-2xl" /><span className="sr-only">Loading</span></div>
          ) : filtered.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 py-10 text-center px-4">
              {error === "loaderror"
                ? "Couldn't load LinkedIn conversations right now."
                : accountFilter.size > 0 || q.trim()
                  ? "Nothing matches that."
                  : "No replies yet."}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {filtered.map((c, i) => {
                const id = convoId(c) || `i${i}`;
                const name = nameOf(c);
                const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]);
                const camp = str(c, ["campaignName"]);
                const cat = categoryOf(c);
                const when = str(c, ["lastMessageAt", "lastMessageDate", "updatedAt", "lastActivityAt"]);
                const acct = senderAccountOf(c);
                const msgs = messagesOf(c);
                const theyLast = msgs.length > 0 ? !msgs[msgs.length - 1].mine : true;
                const active = id === selectedId;
                return (
                  <li key={id}>
                    <button
                      onClick={() => { setSelectedId(id); setSendErr(""); }}
                      className={`w-full text-left rounded-2xl border transition-colors ${
                        active
                          ? "bg-[var(--primary-light)] border-[var(--primary)]/40"
                          : "bg-white border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="px-3.5 pt-3.5 pb-3 flex gap-3">
                        <Avatar name={name} size={38} src={avatarUrlOf(corrOf(c))} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-bold text-slate-900 truncate">{name}</p>
                          {last && <p className="text-[12.5px] mt-1 text-slate-600 line-clamp-2 leading-snug">{last}</p>}
                        </div>
                      </div>
                      <div className={`px-3.5 py-2 border-t flex items-center gap-2 flex-wrap ${active ? "border-[var(--primary)]/20" : "border-slate-100"}`}>
                        {acct.name && (
                          <>
                            <span className="text-[11px] text-slate-400 shrink-0">{theyLast ? "Received by" : "Sent by"}</span>
                            <span className="inline-flex items-center gap-1.5 pl-0.5 pr-2 py-0.5 rounded-full bg-white border border-slate-200 max-w-[132px]">
                              <Avatar name={acct.name} size={17} src={acct.avatar} />
                              <span className="text-[11px] font-medium text-slate-700 truncate">{acct.name}</span>
                            </span>
                          </>
                        )}
                        {cat && (
                          <span className="inline-flex items-center text-[10.5px] font-semibold rounded-full px-2 py-0.5 bg-[var(--primary)] text-white capitalize shrink-0">{cat}</span>
                        )}
                        {!cat && clientName && (
                          <span className="inline-flex items-center text-[10.5px] font-semibold rounded-full px-2 py-0.5 border bg-[var(--primary-light)] text-[var(--primary)] border-[var(--primary)]/25 shrink-0">{clientName}</span>
                        )}
                        {!cat && !clientName && camp && (
                          <span className="inline-flex items-center text-[10.5px] font-semibold rounded-full px-2 py-0.5 border bg-slate-50 text-slate-600 border-slate-200 truncate max-w-[120px]" title={camp}>{camp}</span>
                        )}
                        {when && <span className="text-[11px] text-slate-400 tabular-nums ml-auto shrink-0">{fmtTime(when)}</span>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* ── The conversation ─────────────────────────────────────────────────── */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-white">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2">
            <MessageSquare size={30} className="text-slate-300" />
            <p className="text-[13px]">Select a conversation to read and reply.</p>
          </div>
        ) : (
          <>
            <div className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center gap-3 shrink-0">
              <Avatar name={nameOf(selected)} size={44} src={avatarUrlOf(corrOf(selected))} />
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-bold text-slate-900 truncate flex items-center gap-1.5">
                  {nameOf(selected)}
                  <span className="inline-flex items-center justify-center w-[17px] h-[17px] rounded-[3px] bg-[#0a66c2] text-white text-[10px] font-bold shrink-0" title="LinkedIn">in</span>
                </p>
                <p className="text-[12.5px] text-slate-500 truncate">
                  {str(corrOf(selected), ["headline", "occupation", "position"]) || "LinkedIn"}
                  {str(selected, ["campaignName"]) && <span className="text-slate-300"> · {str(selected, ["campaignName"])}</span>}
                </p>
              </div>
              {profileUrlOf(selected) && (
                <a
                  href={profileUrlOf(selected)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--primary)] hover:underline shrink-0"
                >
                  Profile <ExternalLink size={12} />
                </a>
              )}
              <button
                onClick={() => setDetailOpen((v) => !v)}
                title={detailOpen ? "Hide conversation details" : "Show conversation details"}
                aria-label={detailOpen ? "Hide conversation details" : "Show conversation details"}
                aria-pressed={detailOpen}
                className={`p-1.5 rounded-lg shrink-0 transition-colors ${detailOpen ? "text-[var(--primary)] bg-[var(--primary-light)]" : "text-slate-400 hover:text-slate-700 hover:bg-slate-100"}`}
              >
                <PanelRight size={17} />
              </button>
            </div>

            <div className="flex-1 flex min-h-0">
              <div className="flex-1 min-w-0 flex flex-col min-h-0">
                <div ref={scrollRef} className="flex-1 overflow-y-auto px-8 py-6 bg-white">
                  <div className="space-y-1">
                    {messages.length === 0 ? (
                      <div className="text-center py-10 text-[13px] text-slate-400">No messages in this conversation yet.</div>
                    ) : (
                      messages.map((m, i) => {
                        // A divider whenever the day changes, so a thread spanning weeks
                        // reads as the conversation it was rather than one block of text.
                        const prev = i > 0 ? messages[i - 1] : null;
                        const day = dayLabel(m.at);
                        const showDay = !!day && (!prev || dayLabel(prev.at) !== day);
                        return (
                          <div key={m.id}>
                            {showDay && (
                              <div className="flex justify-center my-4">
                                <span className="text-[11.5px] font-medium text-[var(--primary)] bg-[var(--primary-light)] rounded-full px-3 py-1">{day}</span>
                              </div>
                            )}
                            <div className={`flex flex-col ${m.mine ? "items-end" : "items-start"} mb-3`}>
                              <div
                                className={`max-w-[68%] rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words ${
                                  m.mine
                                    ? "bg-[var(--primary)] text-white"
                                    : "bg-white border border-slate-200 text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,.04)]"
                                }`}
                              >
                                {m.body}
                              </div>
                              <div className={`flex items-center gap-2 mt-1.5 ${m.mine ? "flex-row-reverse" : ""}`}>
                                <Avatar
                                  name={m.mine ? senderAccountOf(selected).name || "You" : nameOf(selected)}
                                  size={22}
                                  src={m.mine ? senderAccountOf(selected).avatar : avatarUrlOf(corrOf(selected))}
                                />
                                {m.at && <span className="text-[11px] text-slate-400 tabular-nums">{fmtClock(m.at)}</span>}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="px-8 pb-5 pt-1 shrink-0 bg-white">
                  {sendErr && <p className="text-[11.5px] text-rose-600 mb-1.5">{sendErr}</p>}
                  <div className="rounded-2xl border border-slate-200 bg-white focus-within:border-[var(--primary)] transition-colors">
                    <textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void sendReply(); } }}
                      rows={2}
                      placeholder="Type your message here..."
                      className="w-full resize-none max-h-40 px-4 pt-3.5 pb-2 text-[13.5px] bg-transparent rounded-2xl focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
                      <span className="text-[10.5px] text-slate-400 pl-1">⌘/Ctrl + Enter to send</span>
                      <button
                        onClick={() => void sendReply()}
                        disabled={sending || !reply.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-xl transition-opacity disabled:opacity-40 shrink-0"
                      >
                        {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        Send
                      </button>
                    </div>
                  </div>
                  {senderAccountOf(selected).name && (
                    <p className="text-[11px] text-slate-400 mt-2 flex items-center justify-end gap-1.5">
                      Sending from:
                      <Avatar name={senderAccountOf(selected).name} size={18} src={senderAccountOf(selected).avatar} />
                      <span className="font-medium text-slate-600">{senderAccountOf(selected).name}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* What is known about this conversation, beside it rather than crammed into
                  the header. Toggled from the header's panel button. */}
              {detailOpen && (
                <aside className="w-[248px] shrink-0 border-l border-slate-200 bg-[#F7F7FB] overflow-y-auto p-4 space-y-4 hidden xl:block">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Contact</p>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={nameOf(selected)} size={34} src={avatarUrlOf(corrOf(selected))} />
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-slate-800 truncate">{nameOf(selected)}</p>
                        {str(corrOf(selected), ["companyName", "company"]) && (
                          <p className="text-[11.5px] text-slate-500 truncate">{str(corrOf(selected), ["companyName", "company"])}</p>
                        )}
                      </div>
                    </div>
                    {str(corrOf(selected), ["location", "geo", "country"]) && (
                      <p className="text-[11.5px] text-slate-500 mt-2.5">{str(corrOf(selected), ["location", "geo", "country"])}</p>
                    )}
                  </div>

                  {senderAccountOf(selected).name && (
                    <div className="pt-3 border-t border-slate-200">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Sender account</p>
                      <div className="flex items-center gap-2">
                        <Avatar name={senderAccountOf(selected).name} size={24} src={senderAccountOf(selected).avatar} />
                        <span className="text-[12.5px] text-slate-700 truncate">{senderAccountOf(selected).name}</span>
                      </div>
                    </div>
                  )}

                  {str(selected, ["campaignName"]) && (
                    <div className="pt-3 border-t border-slate-200">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Campaign</p>
                      <p className="text-[12.5px] text-slate-700">{str(selected, ["campaignName"])}</p>
                    </div>
                  )}

                  {categoryOf(selected) && (
                    <div className="pt-3 border-t border-slate-200">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Status</p>
                      <span className="inline-flex items-center text-[11px] font-semibold rounded-full px-2.5 py-1 bg-[var(--primary)] text-white capitalize">{categoryOf(selected)}</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Messages</p>
                    <p className="text-[12.5px] text-slate-700 tabular-nums">{messages.length}</p>
                  </div>
                </aside>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
