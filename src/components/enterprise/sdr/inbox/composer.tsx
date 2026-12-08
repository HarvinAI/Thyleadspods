"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold, CalendarClock, ChevronDown, Eraser, Image as ImageIcon, Italic, Link2, List, Loader2, MoreHorizontal,
  Paperclip, PenLine, Send, Smile, Sparkles, Type, Underline, X, Archive,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { SDR_EMOJIS } from "@/lib/enterprise/sdr-demo-inbox";
import { MenuItem, Popover, escapeHtml, type ToastFn } from "./parts";

export type ComposerAttachment = { name: string; type: string; dataBase64: string; size: number };
export type ComposerTemplate = { id: string; name: string; subject: string; body: string };

const MAX_FILE = 5 * 1024 * 1024;

function tomorrowNine(): Date {
  const d = new Date(Date.now() + 86_400_000);
  d.setHours(9, 0, 0, 0);
  return d;
}

export function Composer({
  tabs, tab, onTab, placeholder, templates, signature, toast, onSend, onSchedule, onSendArchive, onGenerate, imageTool, resetKey, recipients,
}: {
  tabs: Array<{ key: string; label: string }>;
  tab: string;
  onTab: (k: string) => void;
  placeholder: string;
  templates?: ComposerTemplate[];
  signature?: string;
  toast: ToastFn;
  onSend: (html: string, attachments: ComposerAttachment[]) => Promise<void>;
  onSchedule?: (html: string, at: Date, attachments: ComposerAttachment[]) => Promise<void>;
  onSendArchive?: (html: string, attachments: ComposerAttachment[]) => Promise<void>;
  onGenerate?: () => Promise<string>;
  imageTool?: boolean;
  resetKey?: string;
  recipients?: string;
}) {
  const ed = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);
  const savedRange = useRef<Range | null>(null);
  const [empty, setEmpty] = useState(true);
  const [fmt, setFmt] = useState(false);
  const [atts, setAtts] = useState<ComposerAttachment[]>([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "send" | "ai">("");

  useEffect(() => {
    if (ed.current) ed.current.innerHTML = "";
    setEmpty(true);
    setAtts([]);
  }, [resetKey]);

  const sync = () => setEmpty(!(ed.current?.textContent || "").trim() && !ed.current?.querySelector("img"));

  const remember = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && ed.current?.contains(sel.anchorNode)) savedRange.current = sel.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    ed.current?.focus();
    const sel = window.getSelection();
    if (savedRange.current && sel) { sel.removeAllRanges(); sel.addRange(savedRange.current); }
  };
  const exec = (cmd: string, arg?: string) => {
    restore();
    document.execCommand(cmd, false, arg);
    remember();
    sync();
  };
  const insertHtml = (html: string) => exec("insertHTML", html);

  const readFile = (f: File) => new Promise<ComposerAttachment | null>((resolve) => {
    if (f.size > MAX_FILE) { toast(`${f.name} is larger than 5 MB`, "warn"); resolve(null); return; }
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result || "");
      resolve({ name: f.name, type: f.type || "application/octet-stream", dataBase64: s.split(",")[1] || "", size: f.size });
    };
    r.onerror = () => resolve(null);
    r.readAsDataURL(f);
  });

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const got = (await Promise.all(Array.from(list).map(readFile))).filter((x): x is ComposerAttachment => !!x);
    if (got.length) setAtts((p) => [...p, ...got].slice(0, 8));
  }

  async function addImages(list: FileList | null) {
    if (!list) return;
    for (const f of Array.from(list)) {
      if (f.size > MAX_FILE) { toast(`${f.name} is larger than 5 MB`, "warn"); continue; }
      const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.readAsDataURL(f); });
      insertHtml(`<img src="${url}" alt="${escapeHtml(f.name)}" style="max-width:100%;height:auto" />`);
    }
  }

  const html = () => (ed.current?.innerHTML || "").trim();

  async function run(kind: "send" | "schedule" | "archive") {
    const body = html();
    if (!(ed.current?.textContent || "").trim() && !ed.current?.querySelector("img")) { toast("Write a message before sending", "warn"); return; }
    setBusy("send");
    try {
      if (kind === "schedule" && onSchedule) await onSchedule(body, tomorrowNine(), atts);
      else if (kind === "archive" && onSendArchive) await onSendArchive(body, atts);
      else await onSend(body, atts);
      if (ed.current) ed.current.innerHTML = "";
      setAtts([]);
      setEmpty(true);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send your message. Try again.", "err");
    } finally {
      setBusy("");
    }
  }

  async function generate() {
    if (!onGenerate) return;
    setBusy("ai");
    try {
      const out = await onGenerate();
      if (!out) { toast("Couldn't generate a draft. Try again.", "warn"); return; }
      if (ed.current) { ed.current.innerHTML = out; sync(); }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't draft a reply. Try again.", "err");
    } finally {
      setBusy("");
    }
  }

  const toolBtn = "w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center gap-1 px-3 border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t.key} type="button" onClick={() => onTab(t.key)}
            className={cx("relative px-5 py-3 text-[14px] font-semibold", tab === t.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {t.label}
            {tab === t.key && <span className="absolute left-0 right-0 -top-px h-[2px] bg-[#8B2E3A] rounded" />}
          </button>
        ))}
        {recipients && <span className="ml-auto pl-3 text-[12px] text-slate-400 truncate max-w-[55%]" title={recipients}>To: {recipients}</span>}
      </div>
      {fmt && (
        <div className="flex items-center gap-1 px-3 pt-2">
          <button type="button" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("bold")} className={toolBtn}><Bold size={15} /></button>
          <button type="button" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("italic")} className={toolBtn}><Italic size={15} /></button>
          <button type="button" title="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("underline")} className={toolBtn}><Underline size={15} /></button>
          <button type="button" title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("insertUnorderedList")} className={toolBtn}><List size={15} /></button>
          <button type="button" title="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("removeFormat")} className={toolBtn}><Eraser size={15} /></button>
        </div>
      )}
      <div className="relative">
        {empty && <span className="pointer-events-none absolute left-4 top-3 text-[14px] text-slate-400">{placeholder}</span>}
        <div
          ref={ed}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline
          aria-label={placeholder}
          onInput={() => { sync(); remember(); }}
          onKeyUp={remember}
          onMouseUp={remember}
          onBlur={remember}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void run("send"); } }}
          className="min-h-[64px] max-h-[220px] overflow-y-auto px-4 py-3 text-[14px] leading-relaxed text-slate-800 focus:outline-none [&_a]:text-[#8B2E3A] [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_p]:my-1"
        />
      </div>
      {atts.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-2">
          {atts.map((a, i) => (
            <span key={`${a.name}-${i}`} className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-slate-100 text-[12px] text-slate-700">
              <Paperclip size={12} className="text-slate-400" />
              <span className="max-w-[160px] truncate">{a.name}</span>
              <span className="text-slate-400">{Math.max(1, Math.round(a.size / 1024))} KB</span>
              <button type="button" onClick={() => setAtts((p) => p.filter((_, j) => j !== i))} className="p-0.5 rounded hover:bg-slate-200" aria-label={`Remove ${a.name}`}><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3">
        <div className="flex items-center gap-0.5">
          <button type="button" title="Formatting" onClick={() => setFmt((v) => !v)} className={cx(toolBtn, fmt && "bg-slate-100 text-slate-900")}><Type size={17} /></button>
          <button type="button" title="Attach files" onClick={() => fileRef.current?.click()} className={toolBtn}><Paperclip size={17} /></button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
          <div className="relative">
            <button type="button" title="Insert link" onMouseDown={remember} onClick={() => setLinkOpen((v) => !v)} className={toolBtn}><Link2 size={17} /></button>
            <Popover open={linkOpen} onClose={() => setLinkOpen(false)} className="bottom-10 mb-1 w-72 p-2">
              <form onSubmit={(e) => {
                e.preventDefault();
                const url = linkUrl.trim();
                if (!url) return;
                const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
                const sel = savedRange.current && !savedRange.current.collapsed;
                if (sel) exec("createLink", href);
                else insertHtml(`<a href="${escapeHtml(href)}">${escapeHtml(url)}</a>&nbsp;`);
                setLinkUrl("");
                setLinkOpen(false);
              }} className="flex items-center gap-1.5">
                <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="Paste or type a URL"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:border-[#8B2E3A]" />
                <button type="submit" className="h-9 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold">Add</button>
              </form>
            </Popover>
          </div>
          <div className="relative">
            <button type="button" title="Emoji" onMouseDown={remember} onClick={() => setEmojiOpen((v) => !v)} className={toolBtn}><Smile size={17} /></button>
            <Popover open={emojiOpen} onClose={() => setEmojiOpen(false)} className="bottom-10 mb-1 w-56 p-2">
              <div className="grid grid-cols-8 gap-0.5">
                {SDR_EMOJIS.map((em) => (
                  <button key={em} type="button" onClick={() => { insertHtml(em); setEmojiOpen(false); }} className="h-7 rounded-md hover:bg-slate-100 text-[16px]">{em}</button>
                ))}
              </div>
            </Popover>
          </div>
          {imageTool && (
            <>
              <button type="button" title="Insert image" onMouseDown={remember} onClick={() => imgRef.current?.click()} className={toolBtn}><ImageIcon size={17} /></button>
              <input ref={imgRef} type="file" accept="image/*" hidden onChange={(e) => { void addImages(e.target.files); e.target.value = ""; }} />
            </>
          )}
          {onGenerate && (
            <button type="button" title="Draft a reply with AI" onClick={() => void generate()} disabled={busy === "ai"} className={toolBtn}>
              {busy === "ai" ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
            </button>
          )}
          <div className="relative">
            <button type="button" title="More options" onMouseDown={remember} onClick={() => setMoreOpen((v) => !v)} className={toolBtn}><MoreHorizontal size={17} /></button>
            <Popover open={moreOpen} onClose={() => setMoreOpen(false)} className="bottom-10 mb-1 w-60">
              {signature && <MenuItem icon={PenLine} label="Insert signature" onClick={() => { insertHtml(`<br>${escapeHtml(signature).replace(/\n/g, "<br>")}`); setMoreOpen(false); }} />}
              {onSchedule && <MenuItem icon={CalendarClock} label="Schedule for tomorrow at 9:00 AM" onClick={() => { setMoreOpen(false); void run("schedule"); }} />}
              <MenuItem icon={Eraser} label="Discard draft" danger onClick={() => { if (ed.current) ed.current.innerHTML = ""; setAtts([]); setEmpty(true); setMoreOpen(false); }} />
            </Popover>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <button type="button" onMouseDown={remember} onClick={() => setTplOpen((v) => !v)}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50">
              Insert template <ChevronDown size={14} />
            </button>
            <Popover open={tplOpen} onClose={() => setTplOpen(false)} align="right" className="bottom-12 mb-1 w-72 max-h-72 overflow-y-auto">
              {(templates || []).length === 0 ? (
                <p className="px-3 py-2.5 text-[12.5px] text-slate-500">No templates yet. Create one in <a href="/templates" className="text-[#8B2E3A] font-semibold hover:underline">Templates</a>.</p>
              ) : (templates || []).map((t) => (
                <button key={t.id} type="button" onClick={() => { insertHtml(t.body || escapeHtml(t.subject)); setTplOpen(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50">
                  <span className="block text-[13px] font-semibold text-slate-800 truncate">{t.name}</span>
                  {t.subject && <span className="block text-[11.5px] text-slate-500 truncate">{t.subject}</span>}
                </button>
              ))}
            </Popover>
          </div>
          <div className="relative inline-flex rounded-xl overflow-visible">
            <button type="button" onClick={() => void run("send")} disabled={busy === "send"}
              className="inline-flex items-center gap-2 h-10 pl-6 pr-5 rounded-l-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14px] font-semibold disabled:opacity-60">
              {busy === "send" ? <Loader2 size={15} className="animate-spin" /> : null}Send
            </button>
            <button type="button" onClick={() => setSendOpen((v) => !v)} aria-label="More send options"
              className="h-10 px-2.5 rounded-r-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white border-l border-white/30"><ChevronDown size={15} /></button>
            <Popover open={sendOpen} onClose={() => setSendOpen(false)} align="right" className="bottom-12 mb-1 w-64">
              <MenuItem icon={Send} label="Send now" hint="⌘ Enter" onClick={() => { setSendOpen(false); void run("send"); }} />
              {onSchedule && <MenuItem icon={CalendarClock} label="Send tomorrow at 9:00 AM" onClick={() => { setSendOpen(false); void run("schedule"); }} />}
              {onSendArchive && <MenuItem icon={Archive} label="Send and archive" onClick={() => { setSendOpen(false); void run("archive"); }} />}
            </Popover>
          </div>
        </div>
      </div>
    </div>
  );
}
