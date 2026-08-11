"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Italic, Underline, List, ListOrdered, RemoveFormatting, Braces, ChevronDown } from "lucide-react";

export const TEMPLATE_VARIABLES: Array<{ token: string; label: string }> = [
  { token: "{{first_name}}", label: "First name" },
  { token: "{{last_name}}", label: "Last name" },
  { token: "{{full_name}}", label: "Full name" },
  { token: "{{email}}", label: "Email" },
  { token: "{{company_name}}", label: "Company name" },
  { token: "{{job_title}}", label: "Job title" },
  { token: "{{phone}}", label: "Phone" },
  { token: "{{website}}", label: "Website" },
  { token: "{{linkedin_url}}", label: "LinkedIn URL" },
  { token: "{{city}}", label: "City" },
  { token: "{{country}}", label: "Country" },
  { token: "{{industry}}", label: "Industry" },
  { token: "%sender-name%", label: "Your name (sender)" },
  { token: "{{sl_time_of_day}}", label: "Time of day" },
];

const SIZE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "Small", value: "2" },
  { label: "Normal", value: "3" },
  { label: "Large", value: "5" },
  { label: "X-Large", value: "6" },
];

function ToolBtn({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-[#C94C1E] transition-colors"
    >
      {children}
    </button>
  );
}

// Reusable rich-text email body editor: formatting toolbar (bold/italic/underline,
// text size, bullet + numbered lists) plus a Variables menu that inserts
// {{first_name}} etc. at the caret. Holds/returns HTML. Uncontrolled — it seeds
// the DOM on mount and only when syncKey changes (set the body programmatically),
// never per keystroke, so the caret never jumps.
export default function RichBody({ valueHtml, syncKey, onChange, placeholder, minHeightClass }: {
  valueHtml: string;
  syncKey: number;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [varsOpen, setVarsOpen] = useState(false);

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== valueHtml) ref.current.innerHTML = valueHtml || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  const sync = () => onChange(ref.current?.innerHTML || "");
  const exec = (cmd: string, val?: string) => { ref.current?.focus(); document.execCommand(cmd, false, val); sync(); };
  const insertText = (text: string) => { ref.current?.focus(); document.execCommand("insertText", false, text); sync(); };

  return (
    <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:border-[#C94C1E] focus-within:ring-2 focus-within:ring-[#C94C1E]/10">
      <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-slate-100 bg-slate-50/60 flex-wrap">
        <ToolBtn onClick={() => exec("bold")} title="Bold"><Bold size={15} /></ToolBtn>
        <ToolBtn onClick={() => exec("italic")} title="Italic"><Italic size={15} /></ToolBtn>
        <ToolBtn onClick={() => exec("underline")} title="Underline"><Underline size={15} /></ToolBtn>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <select
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => { if (e.target.value) { exec("fontSize", e.target.value); e.target.value = ""; } }}
          defaultValue=""
          title="Text size"
          className="h-7 text-[11.5px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-1.5 focus:outline-none focus:border-[#C94C1E] cursor-pointer"
        >
          <option value="" disabled>Size</option>
          {SIZE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <ToolBtn onClick={() => exec("insertUnorderedList")} title="Bullet list"><List size={15} /></ToolBtn>
        <ToolBtn onClick={() => exec("insertOrderedList")} title="Numbered list"><ListOrdered size={15} /></ToolBtn>
        <ToolBtn onClick={() => exec("removeFormat")} title="Clear formatting"><RemoveFormatting size={15} /></ToolBtn>
        <span className="w-px h-5 bg-slate-200 mx-1" />
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setVarsOpen((v) => !v)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11.5px] font-semibold text-[#C94C1E] hover:bg-[#FEF3EE] transition-colors"
            title="Insert a personalization variable"
          >
            <Braces size={13} /> Variables <ChevronDown size={12} />
          </button>
          {varsOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setVarsOpen(false)} />
              <div className="absolute z-20 mt-1 left-0 w-56 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { insertText(v.token); setVarsOpen(false); }}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <span className="text-[12px] text-slate-700">{v.label}</span>
                    <span className="text-[10.5px] font-mono text-[#C94C1E] bg-[#FEF3EE] rounded px-1.5 py-0.5 shrink-0">{v.token}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={sync}
        data-placeholder={placeholder || "Hi {{first_name}}, — write your email and use the toolbar to format it."}
        className={`reply-editor tpl-body-editor flex-1 overflow-y-auto px-3.5 py-3 text-[13.5px] leading-relaxed text-slate-800 focus:outline-none ${minHeightClass || "min-h-[260px]"}`}
      />
    </div>
  );
}
