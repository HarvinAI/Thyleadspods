"use client";

import { useState } from "react";
import { X, AlertTriangle } from "lucide-react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailChipInput({ value, onChange, placeholder, autoFocus, disabled }: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  function addOne(raw: string) {
    const cleaned = raw.trim().toLowerCase().replace(/[,;\s]+$/g, "");
    if (!cleaned) return false;
    if (!EMAIL_RE.test(cleaned)) {
      setError(`Not a valid email: ${cleaned}`);
      return false;
    }
    if (value.includes(cleaned)) {
      setError(`Already added: ${cleaned}`);
      return false;
    }
    onChange([...value, cleaned]);
    setError("");
    return true;
  }

  function addMany(raw: string) {
    const parts = raw.split(/[,;\s\n]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    if (parts.length === 0) return;
    const next = [...value];
    const skipped: string[] = [];
    for (const p of parts) {
      if (!EMAIL_RE.test(p) || next.includes(p)) { skipped.push(p); continue; }
      next.push(p);
    }
    if (next.length > value.length) onChange(next);
    if (skipped.length > 0) setError(`Skipped ${skipped.length}: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? "…" : ""}`);
    else setError("");
    setDraft("");
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === "," || e.key === ";" || (e.key === " " && draft.includes("@"))) {
      e.preventDefault();
      if (addOne(draft)) setDraft("");
    } else if (e.key === "Backspace" && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (/[,;\s\n]/.test(text) || text.split("@").length > 2) {
      e.preventDefault();
      addMany(text);
    }
  }

  function onBlur() {
    if (draft.trim()) {
      if (addOne(draft)) setDraft("");
    }
  }

  return (
    <div>
      <div
        className={`min-h-[44px] flex flex-wrap items-center gap-1.5 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg transition-colors ${disabled ? "opacity-60" : "focus-within:border-[#C94C1E] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#C94C1E]/15"}`}
      >
        {value.map((email) => (
          <span
            key={email}
            className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-[#FEF3EE] text-[#C94C1E] text-[12px] font-semibold border border-[#C94C1E]/30"
            title={email}
          >
            {email}
            <button
              type="button"
              onClick={() => onChange(value.filter((e) => e !== email))}
              disabled={disabled}
              className="hover:bg-[#C94C1E] hover:text-white rounded p-0.5 transition-colors disabled:opacity-40"
              aria-label={`Remove ${email}`}
            >
              <X size={10} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setError(""); }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          onPaste={onPaste}
          placeholder={value.length === 0 ? placeholder : ""}
          autoFocus={autoFocus}
          disabled={disabled}
          type="email"
          className="flex-1 min-w-[160px] bg-transparent border-0 outline-none text-[13px] px-1 py-1 text-slate-900 placeholder:text-slate-400 disabled:bg-transparent"
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 min-h-[18px]">
        {error ? (
          <p className="text-[11px] text-rose-600 flex items-center gap-1">
            <AlertTriangle size={10} /> {error}
          </p>
        ) : (
          <p className="text-[10.5px] text-slate-500">
            Press <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 text-[9.5px] font-mono">Enter</kbd> or <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 text-[9.5px] font-mono">,</kbd> to add. Paste a comma/space-separated list to add multiple.
          </p>
        )}
        <span className="text-[10.5px] text-slate-400 tabular-nums shrink-0">{value.length} recipient{value.length === 1 ? "" : "s"}</span>
      </div>
    </div>
  );
}
