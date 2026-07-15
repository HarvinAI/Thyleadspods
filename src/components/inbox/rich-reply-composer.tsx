"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send, X, Check, Bold, Italic, Underline, Strikethrough, List, ListOrdered, AlignLeft, AlignCenter, AlignRight, Link2, Paperclip, RemoveFormatting, Sparkles, CalendarClock } from "lucide-react";

const TIMEZONES = ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];

export type ReplyAttachment = { name: string; type: string; dataBase64: string };

// Normalise the editor's HTML so the recipient sees the same single paragraph gaps
// the composer shows: drop stray empty lines, then put ONE blank line between
// consecutive paragraph blocks.
function spacedHtml(html: string): string {
  if (!html) return "";
  const cleaned = html.replace(/<(div|p)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>/gi, "");
  return cleaned.replace(/<\/(div|p)>\s*(?=<(?:div|p)\b)/gi, "</$1><div><br></div>");
}

function ToolBtn({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button type="button" title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors">
      {children}
    </button>
  );
}

export function RichReplyComposer({
  leadEmail,
  leadName,
  onReply,
  mailbox,
  mode = "reply",
  initialTo = "",
  initialBody = "",
  onClose,
  onGenerate,
  onForward,
  onSchedule,
  campaignTimezone,
  inline,
}: {
  leadEmail: string;
  leadName?: string;
  onReply: (htmlBody: string, cc: string, bcc: string, attachments: ReplyAttachment[]) => Promise<void>;
  mailbox?: string;
  mode?: "reply" | "forward";
  initialTo?: string;
  initialBody?: string;
  onClose?: () => void;
  onGenerate?: () => Promise<string>;
  onForward?: (htmlBody: string, to: string, cc: string, bcc: string, attachments: ReplyAttachment[]) => Promise<void>;
  onSchedule?: (htmlBody: string, whenISO: string, timezone: string, cc: string, bcc: string, attachments: ReplyAttachment[]) => Promise<void>;
  campaignTimezone?: string;
  inline?: boolean;
}) {
  const isForward = mode === "forward";
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [toAddr, setToAddr] = useState(initialTo);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [empty, setEmpty] = useState(!initialBody);
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("09:00");
  const [schedTz, setSchedTz] = useState(campaignTimezone || (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC") || "UTC");
  const [scheduling, setScheduling] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (editorRef.current && initialBody) {
      editorRef.current.innerHTML = initialBody;
      setEmpty(false);
    }
  }, [initialBody]);

  function exec(cmd: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    setEmpty(!editorRef.current?.textContent?.trim());
  }
  function addLink() {
    const url = window.prompt("Link URL");
    if (url) exec("createLink", url.startsWith("http") ? url : `https://${url}`);
  }
  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length) setAttachments((prev) => [...prev, ...files]);
    e.target.value = "";
  }
  function fileToB64(file: File): Promise<ReplyAttachment> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve({ name: file.name, type: file.type || "application/octet-stream", dataBase64: String(r.result || "").split(",")[1] || "" });
      r.onerror = () => reject(new Error("Failed to read file"));
      r.readAsDataURL(file);
    });
  }

  async function generate() {
    if (!onGenerate || generating) return;
    setError("");
    setGenerating(true);
    try {
      const html = await onGenerate();
      if (editorRef.current && html) {
        editorRef.current.innerHTML = html;
        setEmpty(!editorRef.current.textContent?.trim());
        editorRef.current.focus();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't generate a reply");
    } finally {
      setGenerating(false);
    }
  }

  async function scheduleSend() {
    if (!onSchedule || scheduling) return;
    const html = spacedHtml(editorRef.current?.innerHTML || "");
    const text = editorRef.current?.textContent?.trim() || "";
    if (!text) { setError("Write a message before scheduling."); return; }
    if (!schedDate) { setError("Pick a date to schedule."); return; }
    const whenISO = `${schedDate}T${schedTime || "09:00"}:00`;
    setError("");
    setScheduling(true);
    try {
      const atts = await Promise.all(attachments.map(fileToB64));
      await onSchedule(html, whenISO, schedTz, cc.trim(), bcc.trim(), atts);
      setScheduleOpen(false);
      if (editorRef.current) editorRef.current.innerHTML = "";
      setEmpty(true); setAttachments([]);
      setSent(true);
      setTimeout(() => { setSent(false); onClose?.(); }, 1600);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't schedule the send");
    } finally {
      setScheduling(false);
    }
  }

  async function send() {
    const html = spacedHtml(editorRef.current?.innerHTML || "");
    const text = editorRef.current?.textContent?.trim() || "";
    if (!text || sending) return;
    if (isForward && !toAddr.trim()) { setError("Add a recipient to forward to."); return; }
    setError("");
    setSending(true);
    try {
      const atts = await Promise.all(attachments.map(fileToB64));
      if (isForward && onForward) {
        await onForward(html, toAddr.trim(), cc.trim(), bcc.trim(), atts);
      } else {
        await onReply(html, cc.trim(), bcc.trim(), atts);
      }
      if (editorRef.current) editorRef.current.innerHTML = "";
      setCc(""); setBcc(""); setShowCc(false); setShowBcc(false); setAttachments([]); setEmpty(true);
      setSent(true);
      setTimeout(() => { setSent(false); onClose?.(); }, 1400);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  const headerLabel = isForward
    ? `Forward ${leadName || leadEmail || "conversation"}`
    : mailbox
      ? <>Reply to <span className="font-semibold text-slate-800">{leadName || leadEmail || "lead"}</span> from <span className="font-semibold text-slate-800">{mailbox}</span></>
      : <>Reply to <span className="font-semibold text-slate-700">{leadName || leadEmail || "lead"}</span></>;

  return (
    <div className={inline ? "h-full flex flex-col" : "border-t border-slate-200 bg-slate-50/60 px-4 py-3"}>
      <div className={inline ? "h-full flex flex-col min-h-0" : "max-w-3xl mx-auto"}>
        {!inline && (
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[12px] text-slate-600">{headerLabel}</p>
            {onClose && (
              <button onClick={onClose} className="p-1 rounded-md text-slate-400 hover:bg-slate-200 hover:text-slate-700" title="Close composer">
                <X size={15} />
              </button>
            )}
          </div>
        )}
        <div className={`bg-white flex flex-col ${inline ? "flex-1 min-h-0" : "border border-slate-200 rounded-xl shadow-sm overflow-hidden"}`}>
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 text-[12.5px]">
            <span className="text-slate-400 w-8 shrink-0">To</span>
            {isForward ? (
              <input value={toAddr} onChange={(e) => setToAddr(e.target.value)} placeholder="recipient@example.com" className="flex-1 text-[12.5px] focus:outline-none placeholder:text-slate-300" />
            ) : (
              <span className="flex-1 text-slate-700 truncate">{leadName ? `${leadName} <${leadEmail}>` : leadEmail}</span>
            )}
            {!showCc && <button onClick={() => setShowCc(true)} className="text-[12px] font-semibold text-[#6800FF] hover:underline">Cc</button>}
            {!showBcc && <button onClick={() => setShowBcc(true)} className="text-[12px] font-semibold text-[#6800FF] hover:underline">Bcc</button>}
          </div>
          {showCc && (
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-400 w-8 shrink-0 text-[12.5px]">Cc</span>
              <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="cc@example.com, …" className="flex-1 text-[12.5px] focus:outline-none placeholder:text-slate-300" />
              <button onClick={() => { setShowCc(false); setCc(""); }} className="text-slate-300 hover:text-slate-500"><X size={13} /></button>
            </div>
          )}
          {showBcc && (
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-400 w-8 shrink-0 text-[12.5px]">Bcc</span>
              <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder="bcc@example.com, …" className="flex-1 text-[12.5px] focus:outline-none placeholder:text-slate-300" />
              <button onClick={() => { setShowBcc(false); setBcc(""); }} className="text-slate-300 hover:text-slate-500"><X size={13} /></button>
            </div>
          )}

          <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-slate-100 flex-wrap">
            <ToolBtn onClick={() => exec("bold")} title="Bold"><Bold size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("italic")} title="Italic"><Italic size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("underline")} title="Underline"><Underline size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("strikeThrough")} title="Strikethrough"><Strikethrough size={15} /></ToolBtn>
            <span className="w-px h-5 bg-slate-200 mx-1" />
            <ToolBtn onClick={() => exec("insertUnorderedList")} title="Bullet list"><List size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("insertOrderedList")} title="Numbered list"><ListOrdered size={15} /></ToolBtn>
            <span className="w-px h-5 bg-slate-200 mx-1" />
            <ToolBtn onClick={() => exec("justifyLeft")} title="Align left"><AlignLeft size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("justifyCenter")} title="Align center"><AlignCenter size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("justifyRight")} title="Align right"><AlignRight size={15} /></ToolBtn>
            <span className="w-px h-5 bg-slate-200 mx-1" />
            <ToolBtn onClick={addLink} title="Insert link"><Link2 size={15} /></ToolBtn>
            <ToolBtn onClick={() => fileRef.current?.click()} title="Attach files"><Paperclip size={15} /></ToolBtn>
            <ToolBtn onClick={() => exec("removeFormat")} title="Clear formatting"><RemoveFormatting size={15} /></ToolBtn>
            <input ref={fileRef} type="file" multiple className="hidden" onChange={onPickFiles} />
          </div>

          <div className={`relative ${inline ? "flex-1 min-h-0 flex flex-col" : ""}`}>
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={() => setEmpty(!editorRef.current?.textContent?.trim())}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void send(); } }}
              className={`reply-editor px-4 py-3 text-[13.5px] text-slate-800 leading-relaxed overflow-y-auto focus:outline-none [&>div]:mt-4 [&>div:first-child]:mt-0 [&>p]:my-4 [&>p:first-child]:mt-0 ${inline ? "flex-1 min-h-0" : "min-h-[200px] max-h-[420px]"}`}
            />
            {empty && <span className="absolute left-4 top-3 text-[13.5px] text-slate-300 pointer-events-none">{isForward ? "Add a note…" : "Write your reply…"}</span>}
          </div>

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 py-2 border-t border-slate-100">
              {attachments.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 max-w-[200px] px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-md">
                  <Paperclip size={11} className="shrink-0" /> <span className="truncate">{f.name}</span>
                  <button onClick={() => setAttachments((prev) => prev.filter((_, x) => x !== i))} className="text-slate-400 hover:text-rose-600 shrink-0"><X size={11} /></button>
                </span>
              ))}
            </div>
          )}

          <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/60">
            <div className="flex items-center gap-2">
              {onGenerate && !isForward && (
                <button onClick={generate} disabled={generating} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-[#6800FF] bg-[#f0e6ff] rounded-lg hover:bg-[#e6d4ff] disabled:opacity-60 transition-colors">
                  {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {generating ? "Generating…" : "Generate Reply"}
                </button>
              )}
              {error ? <span className="inline-flex items-center gap-1 text-[11px] text-rose-600"><X size={12} /> {error}</span>
                : sent ? <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600"><Check size={12} /> {isForward ? "Forwarded" : "Reply sent"}</span>
                : <span className="text-[11px] text-slate-400 hidden sm:inline">⌘/Ctrl + Enter to send</span>}
            </div>
            <div className="relative">
              <div className="flex items-stretch shadow-sm rounded-lg overflow-hidden">
                <button onClick={send} disabled={empty || sending} className="inline-flex items-center gap-2 px-5 py-2 h-9 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 transition-colors">
                  {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {isForward ? "Forward" : "Send Now"}
                </button>
                {onSchedule && !isForward && (
                  <button onClick={() => setScheduleOpen((v) => !v)} disabled={empty} title="Schedule send" className="inline-flex items-center justify-center px-3 h-9 text-white bg-[#5800DD] hover:bg-[#4a00bb] border-l border-white/20 disabled:opacity-50 transition-colors">
                    <CalendarClock size={16} />
                  </button>
                )}
              </div>
              {scheduleOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setScheduleOpen(false)} />
                  <div className="absolute z-50 right-0 bottom-full mb-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-3">
                    <p className="text-[12.5px] font-bold text-slate-800 mb-2">Schedule send</p>
                    <div className="space-y-2">
                      <label className="block text-[11px] font-medium text-slate-500">Date
                        <input type="date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                      </label>
                      <label className="block text-[11px] font-medium text-slate-500">Time
                        <input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                      </label>
                      <label className="block text-[11px] font-medium text-slate-500">Timezone
                        <select value={schedTz} onChange={(e) => setSchedTz(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] bg-white">
                          {[schedTz, ...TIMEZONES.filter((t) => t !== schedTz)].map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                        </select>
                      </label>
                      <button onClick={scheduleSend} disabled={scheduling || !schedDate} className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] rounded-lg hover:bg-[#5800DD] disabled:opacity-50">
                        {scheduling ? <Loader2 size={13} className="animate-spin" /> : <CalendarClock size={13} />} Schedule send
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
