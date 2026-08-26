"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronDown, ChevronUp, Loader2, RefreshCw, Archive, ArchiveRestore, UserPlus, Check, DollarSign, ListChecks, StickyNote, CornerUpRight, Phone, MoreVertical, MoreHorizontal, Megaphone, Info, Flag, Star, Copy, Reply, ReplyAll, Forward, Mail, ArrowDownRight, ArrowUpRight, X } from "lucide-react";
import { RichReplyComposer, type ReplyAttachment } from "@/components/inbox/rich-reply-composer";
import { normalizeInboxHtml } from "@/lib/sanitize-email-html";

export type Member = { name: string; email: string; role?: string };

type Thread = {
  threadKey: string;
  leadId: number;
  campaignId: number;
  campaignName: string;
  campaignStatus: string;
  leadFirstName: string;
  leadLastName: string;
  leadEmail: string;
  leadCompany: string;
  leadTitle: string;
  leadPhone?: string;
  /** Space-joined emails and names of everyone on the thread who is not us. */
  replyParticipants?: string;
  category: string;
  replyCount: number;
  lastReplyAt: string;
  lastReplyPreview: string;
  lastReplySubject: string;
  locallyReadAt: string | null;
  leadStatus?: string;
  starred?: boolean;
  archivedAt?: string | null;
  assignedTo?: string;
};

type Message = {
  messageId: string;
  threadKey: string;
  leadId: number;
  campaignId: number;
  time: string | null;
  type: string;
  subject: string;
  body: string;
  fromEmail: string;
  toEmail: string;
  manualReply?: boolean;
  sentBy?: string;
};

function prettyName(first?: string, last?: string, email?: string): string {
  const full = `${first || ""} ${last || ""}`.trim();
  if (full) return full;
  const local = (email || "").split("@")[0] || "";
  const parts = local.split(/[._\-+]+/).filter((p) => p && /^[a-zA-Z]/.test(p));
  if (parts.length > 0) {
    return parts
      .filter((p) => !/^\d+$/.test(p))
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ") || (email || "Unknown");
  }
  return email || "Unknown";
}

function fmtThreadTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  let h = d.getHours();
  const ampm = h >= 12 ? "pm" : "am";
  h = h % 12;
  if (h === 0) h = 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  const hh = String(h).padStart(2, "0");
  const year = d.getFullYear() === new Date().getFullYear() ? "" : `, ${d.getFullYear()}`;
  return `${month} ${day}${year} at ${hh}:${mm} ${ampm}`;
}

function initials(first: string, last: string, email: string): string {
  const a = (first || "").trim().charAt(0).toUpperCase();
  const b = (last || "").trim().charAt(0).toUpperCase();
  if (a || b) return (a + b) || a || b;
  return (email || "?").charAt(0).toUpperCase();
}

function categoryStyle(cat: string): { bg: string; text: string; border: string } {
  const v = (cat || "").toLowerCase();
  if (/not.*interest|not.*relevant|wrong.*person|do.*not.*contact|bounce|sender.*originat|unsub|reject|invalid|negative|block/.test(v))
                                                       return { bg: "bg-rose-50",    text: "text-rose-700",    border: "border-rose-200" };
  if (/out.*of.*office|ooo|vacation|holiday/.test(v))   return { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200" };
  if (/interest|positive|book|meeting|qualified|follow/.test(v)) return { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" };
  if (/info|later/.test(v))                             return { bg: "bg-indigo-50",  text: "text-indigo-700",  border: "border-indigo-200" };
  return { bg: "bg-[#f0e6ff]", text: "text-[#6800FF]", border: "border-[#6800FF]/20" };
}


const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #6800FF 0%, #9b5cff 100%)",
  "linear-gradient(135deg, #0ea5e9 0%, #38bdf8 100%)",
  "linear-gradient(135deg, #10b981 0%, #34d399 100%)",
  "linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%)",
  "linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #a78bfa 100%)",
  "linear-gradient(135deg, #14b8a6 0%, #2dd4bf 100%)",
  "linear-gradient(135deg, #ec4899 0%, #f472b6 100%)",
];

function avatarGradient(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_GRADIENTS[Math.abs(h) % AVATAR_GRADIENTS.length];
}

export function InboxConversation({
  thread,
  messages,
  loading,
  onBack,
  onToggleStar,
  onToggleArchive,
  members,
  onAssign,
  availableCategories,
  onChangeCategory,
  onClearCategory,
  onForceRefresh,
  onReply,
  onForward,
  onGenerateReply,
  onSchedule,
  campaignTimezone,
  repliesOnly,
  readOnly = false,
}: {
  thread: Thread | null;
  messages: Message[];
  loading: boolean;
  onBack: () => void;
  onToggleStar: (next: boolean) => void;
  onToggleArchive: (next: boolean) => void;
  members: Member[];
  onAssign: (assignee: string) => void;
  availableCategories: { id: number; name: string; description: string }[];
  onChangeCategory: (categoryId: number, categoryName: string) => Promise<void>;
  onClearCategory: () => Promise<void>;
  onForceRefresh: () => Promise<void>;
  onReply: (htmlBody: string, to: string, cc: string, bcc: string, attachments: ReplyAttachment[], messageId?: string) => Promise<void>;
  onForward: (htmlBody: string, to: string, cc: string, bcc: string, attachments: ReplyAttachment[]) => Promise<void>;
  onGenerateReply: () => Promise<string>;
  onSchedule: (htmlBody: string, whenISO: string, timezone: string, cc: string, bcc: string, attachments: ReplyAttachment[], messageId?: string) => Promise<void>;
  campaignTimezone?: string;
  repliesOnly?: boolean;
  readOnly?: boolean;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [updatingCategory, setUpdatingCategory] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [forceRefreshing, setForceRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [composer, setComposer] = useState<{ mode: "reply" | "forward"; messageId: string; body: string; replyTo?: string; replyCc?: string } | null>(null);
  useEffect(() => { setComposer(null); setCopied(false); }, [thread?.threadKey]);
  if (!thread) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
        {loading ? <><Loader2 size={14} className="animate-spin mr-2" /> Loading thread…</> : "Thread unavailable"}
      </div>
    );
  }
  const name = prettyName(thread.leadFirstName, thread.leadLastName, thread.leadEmail);
  async function pick(c: { id: number; name: string }) {
    setUpdateError("");
    setPickerOpen(false);
    setUpdatingCategory(true);
    try {
      await onChangeCategory(c.id, c.name);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to update category");
    } finally {
      setUpdatingCategory(false);
    }
  }
  async function clearCat() {
    setUpdateError("");
    setPickerOpen(false);
    setUpdatingCategory(true);
    try {
      await onClearCategory();
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to clear category");
    } finally {
      setUpdatingCategory(false);
    }
  }
  const avatarBg = avatarGradient(thread.leadFirstName + thread.leadLastName + thread.leadEmail);
  const seqMap = (() => {
    const map = new Map<string, number>();
    let s = 0;
    for (const m of [...messages].reverse()) {
      if ((m.type || "").toUpperCase() !== "REPLY" && !m.manualReply) s++;
      map.set(m.messageId, s);
    }
    return map;
  })();
  const normalizeBody = (b: string) => (b || "").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const manualKeys = messages.filter((m) => m.manualReply).map((m) => normalizeBody(m.body).slice(0, 140)).filter((k) => k.length >= 12);
  // The dedup only removes the sending-platform's SYNCED COPY of a manual reply (an
  // outbound duplicate). It must NEVER drop a genuine inbound REPLY — those can quote
  // earlier thread history (incl. a past manual reply) and were being wrongly removed,
  // which hid a real reply (e.g. a colleague's "Yes, we'd like to sign up").
  const deduped = manualKeys.length === 0
    ? messages
    : messages.filter((m) => {
        if (m.manualReply || (m.type || "").toUpperCase() === "REPLY") return true;
        return !manualKeys.some((k) => normalizeBody(m.body).includes(k));
      });
  const displayMessages = repliesOnly
    ? deduped.filter((m) => (m.type || "").toUpperCase() === "REPLY" || m.manualReply)
    : deduped;
  const isArchived = !!thread.archivedAt;
  const assignedMember = members.find((m) => m.email === thread.assignedTo || m.name === thread.assignedTo);
  const assignedLabel = assignedMember?.name || (thread.assignedTo ? thread.assignedTo : "Assign to");
  const mailbox = messages.find((m) => (m.type || "").toUpperCase() !== "REPLY")?.fromEmail
    || messages.find((m) => (m.type || "").toUpperCase() === "REPLY")?.toEmail || "";
  function buildQuote(m: Message): string {
    const when = m.time ? new Date(m.time).toLocaleString() : "";
    return `<br><br><div style="color:#64748b;border-left:2px solid #e2e8f0;padding-left:10px;margin-top:8px">---------- Forwarded message ----------<br>From: ${m.fromEmail || ""}<br>${when ? `Date: ${when}<br>` : ""}${m.subject ? `Subject: ${m.subject}<br>` : ""}<br>${m.body || ""}</div>`;
  }
  function replyQuote(m: Message): string {
    const when = m.time ? new Date(m.time).toLocaleString() : "";
    const who = m.fromEmail || "the sender";
    return `<div><br></div><div><br></div><div style="color:#64748b;border-left:2px solid #e2e8f0;padding-left:12px">On ${when}, ${who} wrote:<br><br>${m.body || ""}</div>`;
  }
  const openReply = (m: Message) => {
    const isOutbound = (m.type || "").toUpperCase() !== "REPLY";
    const replyTo = isOutbound ? (thread?.leadEmail || m.fromEmail || "") : (m.fromEmail || thread?.leadEmail || "");
    setComposer({ mode: "reply", messageId: m.messageId, body: replyQuote(m), replyTo });
  };
  const openForward = (m: Message) => setComposer({ mode: "forward", messageId: m.messageId, body: buildQuote(m) });
  const openReplyAll = (m: Message) => {
    const isOutbound = (m.type || "").toUpperCase() !== "REPLY";
    const to = isOutbound ? (thread?.leadEmail || m.fromEmail || "") : (m.fromEmail || thread?.leadEmail || "");
    const seen = new Map<string, string>();
    const add = (raw?: string) => (raw || "").split(/[,;]+/).forEach((e) => {
      const t = e.trim();
      const k = t.toLowerCase();
      if (t && /@/.test(t) && !seen.has(k)) seen.set(k, t);
    });
    for (const msg of messages) { add(msg.fromEmail); add(msg.toEmail); }
    add(thread?.leadEmail);
    const exclude = new Set([to.toLowerCase(), (mailbox || "").toLowerCase()]);
    const cc = [...seen.entries()].filter(([k]) => !exclude.has(k)).map(([, v]) => v).join(", ");
    setComposer({ mode: "reply", messageId: m.messageId, body: replyQuote(m), replyTo: to, replyCc: cc });
  };
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-slate-200">
        <div className="px-3 py-1.5 flex items-center gap-1 border-b border-slate-100 flex-wrap">
          <ToolbarBtn icon={<DollarSign size={15} />} label="Deal" />
          <ToolbarBtn icon={<ListChecks size={15} />} label="Task" />
          <ToolbarBtn icon={<StickyNote size={15} />} label="Notes" />
          <ToolbarBtn icon={<CornerUpRight size={15} />} label="Push Lead To" />
          <a
            href={thread.leadPhone ? `tel:${thread.leadPhone}` : undefined}
            onClick={(e) => { if (!thread.leadPhone) e.preventDefault(); }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-semibold text-[#6800FF] bg-[#f0e6ff] hover:bg-[#e6d4ff] whitespace-nowrap shrink-0 transition-colors"
            title={thread.leadPhone ? `Call ${thread.leadPhone}` : "No phone number on file"}
          >
            <Phone size={15} /> Call Lead
          </a>
          <ToolbarBtn icon={<MoreVertical size={15} />} label="More" />
          <div className="flex-1 min-w-[8px]" />
          <button
            onClick={async () => {
              setUpdateError("");
              setForceRefreshing(true);
              try { await onForceRefresh(); }
              catch (e) { setUpdateError(e instanceof Error ? e.message : "Refresh failed"); }
              finally { setForceRefreshing(false); }
            }}
            disabled={forceRefreshing}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60 shrink-0"
            title="Refresh conversation"
          >
            <RefreshCw size={15} className={forceRefreshing ? "animate-spin" : ""} />
          </button>
          {!readOnly && (
          <button
            onClick={() => onToggleArchive(!isArchived)}
            className={`p-1.5 rounded-lg shrink-0 ${isArchived ? "text-[#6800FF] bg-[#f0e6ff] hover:bg-[#e6d4ff]" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"}`}
            title={isArchived ? "Unarchive conversation" : "Archive conversation"}
          >
            {isArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </button>
          )}
          {!readOnly && <span className="w-px h-5 bg-slate-200 mx-1 shrink-0" />}
          {!readOnly && (
          <div className="relative shrink-0">
            <button
              onClick={() => setAssignOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap ${assignedMember || thread.assignedTo ? "text-[#6800FF] bg-[#f0e6ff] hover:bg-[#e6d4ff]" : "text-slate-600 hover:bg-slate-100"}`}
              title="Assign this conversation to a teammate"
            >
              <UserPlus size={15} /> {assignedLabel}
              <ChevronDown size={12} />
            </button>
            {assignOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAssignOpen(false)} />
                <div className="absolute z-50 right-0 mt-1 w-60 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                  {thread.assignedTo && (
                    <button
                      onClick={() => { onAssign(""); setAssignOpen(false); }}
                      className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-rose-50 text-rose-700 border-b border-slate-100"
                    >
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-rose-300 bg-rose-50 text-rose-600 text-[11px]">×</span>
                      <span className="flex-1 truncate font-medium">Unassign</span>
                    </button>
                  )}
                  {members.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-slate-400">No teammates found.</p>
                  ) : (
                    members.map((mem) => {
                      const selected = thread.assignedTo === mem.email || thread.assignedTo === mem.name;
                      return (
                        <button
                          key={mem.email}
                          onClick={() => { onAssign(mem.email); setAssignOpen(false); }}
                          className={`w-full text-left px-3 py-2 text-[12.5px] flex items-center gap-2 hover:bg-slate-50 ${selected ? "bg-slate-50" : ""}`}
                        >
                          <span className="flex-1 truncate font-medium text-slate-700">{mem.name || mem.email}</span>
                          {selected && <Check size={13} className="text-[#6800FF] shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
          )}
        </div>

        <div className="px-5 pt-2.5 pb-2 flex items-center gap-3 border-b border-slate-100">
          <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1 text-[12.5px]">
            {thread.campaignName && (
              <span className="inline-flex items-center gap-1 text-slate-600 font-medium truncate max-w-[220px]" title={thread.campaignName}>
                <Megaphone size={13} className="text-slate-400 shrink-0" /> {thread.campaignName}
              </span>
            )}
            <span className="text-slate-300">•</span>
            <span className="inline-flex items-center gap-1 text-[#6800FF] font-medium">
              <Megaphone size={13} /> Push to Subsequence
            </span>
            <Info size={13} className="text-slate-300" />
            <span className="inline-flex items-center gap-1 text-slate-500 ml-1">
              <Flag size={13} className="text-slate-400" /> All Activities <ChevronDown size={12} className="text-slate-400" />
            </span>
          </div>
          {readOnly && thread.category && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-slate-700 bg-slate-100 shrink-0">{thread.category}</span>
          )}
          {!readOnly && (
          <div className="relative shrink-0">
            <button
              onClick={() => setPickerOpen((v) => !v)}
              disabled={updatingCategory || availableCategories.length === 0}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 min-w-[150px] justify-between"
              title="Mark lead as"
            >
              {updatingCategory && <Loader2 size={12} className="animate-spin" />}
              <span className="truncate">{thread.category || "Mark lead as"}</span>
              <ChevronDown size={14} className="text-slate-400 shrink-0" />
            </button>
            {pickerOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
                <div className="absolute z-50 right-0 mt-1 w-64 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                  {thread.category && (
                    <button
                      onClick={() => void clearCat()}
                      className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-rose-50 text-rose-700 border-b border-slate-100"
                    >
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-rose-300 bg-rose-50 text-rose-600">×</span>
                      <span className="flex-1 truncate font-medium">Clear category</span>
                    </button>
                  )}
                  {availableCategories.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-slate-400">No categories available.</p>
                  ) : (
                    availableCategories.map((c) => {
                      const s = categoryStyle(c.name);
                      const selected = thread.category === c.name;
                      return (
                        <button
                          key={c.id}
                          onClick={() => void pick(c)}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-slate-50 ${selected ? "bg-slate-50" : ""}`}
                        >
                          <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full border ${selected ? `${s.bg} ${s.text} ${s.border}` : "border-slate-200 bg-white text-transparent"}`}>
                            <Check size={10} />
                          </span>
                          <span className="flex-1 truncate font-medium text-slate-700">{c.name}</span>
                          <span className={`w-2 h-2 rounded-full ${s.bg.replace("50", "400").replace("100", "400")}`} />
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
          )}
        </div>

        <div className="px-5 pt-3 pb-3 flex items-start gap-3">
          <button onClick={onBack} className="lg:hidden p-1 rounded text-slate-400 hover:bg-slate-100 shrink-0" aria-label="Back">
            <ChevronLeft size={16} />
          </button>
          <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shadow-sm shrink-0" style={{ background: avatarBg }}>
            {initials(thread.leadFirstName, thread.leadLastName, thread.leadEmail)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-bold text-slate-900 truncate leading-tight">{name}</h2>
              {!readOnly && (
              <button
                onClick={() => onToggleStar(!thread.starred)}
                className={`shrink-0 ${thread.starred ? "text-amber-400" : "text-slate-300 hover:text-amber-400"}`}
                title={thread.starred ? "Unstar" : "Mark important"}
              >
                <Star size={15} className={thread.starred ? "fill-amber-400" : ""} />
              </button>
              )}
              <Info size={14} className="text-slate-300 shrink-0" />
              <button
                onClick={() => { navigator.clipboard?.writeText(thread.leadEmail).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
                className={`shrink-0 transition-colors ${copied ? "text-emerald-600" : "text-slate-300 hover:text-slate-500"}`}
                title={copied ? "Copied!" : "Copy email address"}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
              </button>
              {thread.leadStatus && (
                <>
                  <span className="w-px h-4 bg-slate-200 shrink-0" />
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full pl-1 pr-2 py-0.5 shrink-0">
                    <Check size={11} className="rounded-full bg-emerald-500 text-white p-px" /> {thread.leadStatus}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              <a href={`mailto:${thread.leadEmail}`} className="hover:text-[#6800FF]">{thread.leadEmail}</a>
              {(thread.leadCompany || thread.leadTitle) && <span className="text-slate-300"> · </span>}
              {thread.leadCompany}
              {thread.leadTitle && <span className="text-slate-400"> · {thread.leadTitle}</span>}
            </p>
            {/* The rest of the thread.
                A thread is labelled with whoever replied, which is not always who we
                wrote to — we mailed chandu.potti@, ckp@ answered, and the person we had
                actually contacted disappeared from the page. Everyone else on it is
                named here. */}
            {(() => {
              const mine = (thread.leadEmail || "").toLowerCase();
              const others = Array.from(new Set(
                (thread.replyParticipants || "")
                  .split(/\s+/)
                  .filter((v) => v.includes("@"))
                  .map((v) => v.toLowerCase()),
              )).filter((e) => e !== mine);
              if (others.length === 0) return null;
              return (
                <p className="text-[11.5px] text-slate-400 mt-0.5">
                  Also on this thread:{" "}
                  {others.map((e, i) => (
                    <span key={e}>
                      {i > 0 && ", "}
                      <a href={`mailto:${e}`} className="hover:text-[#6800FF]">{e}</a>
                    </span>
                  ))}
                </p>
              );
            })()}
          </div>
          <p className="text-[11px] text-slate-400 tabular-nums shrink-0" title={new Date(thread.lastReplyAt).toLocaleString()}>{fmtThreadTime(thread.lastReplyAt)}</p>
        </div>
        {updateError && <p className="px-5 pb-2 text-[11px] text-rose-600">{updateError}</p>}
      </div>

      <div className="flex-1 overflow-y-auto bg-slate-50/40">
        <div className="max-w-3xl mx-auto px-6 py-6">
          {loading && displayMessages.length === 0 ? (
            <div className="space-y-4" role="status" aria-live="polite">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                  <div className="skln h-3 w-40 rounded" />
                  <div className="skln h-2.5 w-full rounded" />
                  <div className="skln h-2.5 w-5/6 rounded" />
                  <div className="skln h-2.5 w-2/3 rounded" />
                </div>
              ))}
              <span className="sr-only">Loading messages…</span>
            </div>
          ) : displayMessages.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">No replies in this thread yet.</div>
          ) : (
            <div className="relative pl-9">
              <div className="absolute left-[13px] top-3 bottom-3 w-px bg-slate-200" />
              <div className="space-y-5">
                {displayMessages.map((m, idx) => (
                  <TimelineMessage
                    key={m.messageId}
                    message={m}
                    campaignName={thread.campaignName}
                    seq={seqMap.get(m.messageId) || 0}
                    defaultExpanded={idx === 0}
                    onReplyClick={readOnly ? undefined : () => openReply(m)}
                    onReplyAllClick={readOnly ? undefined : () => openReplyAll(m)}
                    onForwardClick={readOnly ? undefined : () => openForward(m)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {composer && !readOnly && (
        <>
          <div className="fixed inset-0 bg-slate-900/30 z-40" onClick={() => setComposer(null)} />
          <div className="fixed inset-y-0 right-0 z-50 w-[58%] min-w-[560px] max-w-[920px] bg-white shadow-2xl border-l border-slate-200 flex flex-col animate-[slideIn_0.18s_ease-out]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
              <p className="text-[15px] font-bold text-slate-900">
                {composer.mode === "forward" ? `Forward ${name}` : <>Reply to <span className="text-[#6800FF]">{name}</span>{mailbox ? <> from <span className="text-[#6800FF]">{mailbox}</span></> : null}</>}
              </p>
              <button onClick={() => setComposer(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Close">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <RichReplyComposer
                key={composer.messageId + composer.mode}
                inline
                leadEmail={thread.leadEmail}
                leadName={name}
                mailbox={mailbox}
                mode={composer.mode}
                initialTo={composer.replyTo}
                initialCc={composer.replyCc}
                initialBody={composer.body}
                campaignTimezone={campaignTimezone}
                onReply={(html, to, cc, bcc, atts) => onReply(html, to, cc, bcc, atts, composer.messageId)}
                onForward={onForward}
                onGenerate={onGenerateReply}
                onSchedule={(html, whenISO, tz, cc, bcc, atts) => onSchedule(html, whenISO, tz, cc, bcc, atts, composer.messageId)}
                onClose={() => setComposer(null)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ToolbarBtn({ icon, label, labelHidden }: { icon: React.ReactNode; label: string; labelHidden?: boolean }) {
  return (
    <button
      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[12.5px] font-medium text-slate-600 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
      title={label}
    >
      {icon}
      {!labelHidden && <span>{label}</span>}
    </button>
  );
}

function TimelineMessage({ message, campaignName, seq, defaultExpanded, onReplyClick, onReplyAllClick, onForwardClick }: { message: Message; campaignName?: string; seq: number; defaultExpanded?: boolean; onReplyClick?: () => void; onReplyAllClick?: () => void; onForwardClick?: () => void }) {
  const [expanded, setExpanded] = useState(!!defaultExpanded);
  const isReply = (message.type || "").toUpperCase() === "REPLY";
  const isManual = !!message.manualReply;
  const fmtFull = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const subject = (message.subject || "").trim();
  const safeBody = normalizeInboxHtml(message.body);
  const previewText = (message.body || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hasBody = !!message.body;
  const seqLabel = seq > 0 ? ` (Email Sequence: ${seq})` : "";
  return (
    <div className="relative">
      <span className="absolute -left-[34px] top-0 w-7 h-7 rounded-full bg-white border border-slate-200 flex items-center justify-center shadow-sm">
        {isReply ? <ArrowDownRight size={13} className="text-emerald-500" /> : <ArrowUpRight size={13} className={isManual ? "text-[#6800FF]" : "text-slate-400"} />}
      </span>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500 truncate min-w-0">
          {isReply ? (
            <>Replied to <span className="font-semibold text-slate-700">{campaignName || "campaign"}</span>{seqLabel} on {fmtFull(message.time)}</>
          ) : isManual ? (
            <><span className="font-semibold text-[#6800FF]">You replied</span>{message.sentBy ? <span className="text-slate-400"> · {message.sentBy}</span> : null} on {fmtFull(message.time)}</>
          ) : (
            <><span className="font-semibold text-slate-700">{campaignName || "campaign"}</span>{seqLabel} email has sent on {fmtFull(message.time)}</>
          )}
        </p>
      </div>
      <div className="rounded-xl bg-white border border-slate-200 shadow-[0_1px_2px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-5 pt-4 pb-2 flex items-start justify-between gap-2">
          {subject ? (
            <h3 className="text-[15px] font-bold text-slate-900 leading-snug min-w-0" title={subject}>{subject}</h3>
          ) : (
            <span className="text-[12px] text-slate-400 min-w-0 truncate">{isReply ? "Reply" : isManual ? "Your reply" : "Sent"}</span>
          )}
          <div className="flex items-center gap-0.5 shrink-0 text-slate-400">
            {onReplyClick && <button onClick={onReplyClick} className="p-1.5 rounded-md hover:bg-slate-100 hover:text-[#6800FF]" title="Reply to this email"><Reply size={14} /></button>}
            {onReplyAllClick && <button onClick={onReplyAllClick} className="p-1.5 rounded-md hover:bg-slate-100 hover:text-[#6800FF]" title="Reply all"><ReplyAll size={14} /></button>}
            {onForwardClick && <button onClick={onForwardClick} className="p-1.5 rounded-md hover:bg-slate-100 hover:text-[#6800FF]" title="Forward this email"><Forward size={14} /></button>}
            <button className="p-1.5 rounded-md hover:bg-slate-100 hover:text-slate-700" title="More"><MoreHorizontal size={14} /></button>
          </div>
        </div>
        <div className="px-5 pb-2 pt-1 space-y-1">
          <div className="flex items-center gap-2 text-[12px]">
            <span className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center shrink-0"><Mail size={12} className="text-slate-400" /></span>
            <span className="font-semibold text-slate-700 truncate" title={message.fromEmail}>{message.fromEmail || "(unknown)"}</span>
          </div>
          {message.toEmail && (
            <div className="flex items-center gap-2 text-[12px] text-slate-500 pl-9">
              <span className="text-slate-400">To:</span>
              <span className="truncate" title={message.toEmail}>{message.toEmail}</span>
            </div>
          )}
        </div>
        <div className="px-5 pb-3 pt-2">
          {hasBody ? (
            expanded ? (
              <div
                className="max-w-none break-words text-[13.5px] leading-[1.65] text-slate-700 [&_*]:!font-[inherit] [&_*]:max-w-full [&_a]:!text-[#6800FF] [&_a]:underline [&_img]:max-w-full [&_img]:h-auto [&_img]:max-h-32 [&_img]:object-contain [&_img]:inline-block [&_img]:my-1 [&_table]:w-auto [&_table]:max-w-full [&_td]:align-top [&_p]:my-2.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-2.5 [&_li]:my-1 [&_li]:pl-1 [&_li>ul]:my-1 [&_li>ol]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:my-2 [&_blockquote]:text-slate-500 [&_h1]:text-[17px] [&_h1]:font-bold [&_h1]:my-2 [&_h2]:text-[15px] [&_h2]:font-bold [&_h2]:my-2 [&_h3]:font-semibold [&_h3]:my-1.5 [&_hr]:my-3 [&_hr]:border-slate-200 [&_strong]:font-semibold [&_b]:font-semibold"
                dangerouslySetInnerHTML={{ __html: safeBody }}
              />
            ) : (
              <p className="text-[13px] text-slate-600 line-clamp-2 leading-relaxed">{previewText || "(no preview)"}</p>
            )
          ) : (
            <p className="text-xs text-slate-400 italic">No body content.</p>
          )}
        </div>
        {hasBody && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="w-full py-2 border-t border-slate-100 hover:bg-slate-50 flex items-center justify-center text-slate-400 hover:text-[#6800FF] transition-colors"
            aria-label={expanded ? "Collapse message" : "Expand message"}
            title={expanded ? "Collapse" : "Show full email"}
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
      </div>
    </div>
  );
}
