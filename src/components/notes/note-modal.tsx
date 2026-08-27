"use client";

import { ReactNode, useEffect } from "react";
import { Loader2, Plus } from "lucide-react";

/**
 * The one way a note is written anywhere in the product.
 *
 * There used to be four: the meeting follow-up modal, a cramped one-line input in the call
 * log, the wrap-up prompt after a call, and a bare textarea on the account page. Same act,
 * four different shapes — so people learned one of them and were surprised by the rest.
 * This is the meeting-details modal, which was the best of the four, made reusable.
 *
 * The parts that vary are slots, not variants: `above` carries whatever extra the caller
 * needs to collect alongside the words (a rating, a client), `meta` carries the small
 * control that belongs next to the character count (the meeting/call kind). Everything
 * else — the size of the box, the shortcut, the wording of the buttons — is fixed on
 * purpose, because those are the parts that make it feel like the same thing twice.
 *
 * Colour comes from `--primary` rather than a literal, so the modal takes the palette of
 * whichever deployment it renders in instead of carrying one branch's brand into another.
 */
export function NoteModal({
  title,
  subtitle,
  value,
  onChange,
  onSave,
  onClose,
  onClear,
  saving = false,
  canSave = true,
  disabledHint,
  placeholder = "e.g. Sent the pricing deck. They want a security review before signing — follow up Thursday.",
  above,
  meta,
  hint,
  saveLabel = "Save note",
  cancelLabel = "Cancel",
  clearLabel = "Clear note",
}: {
  title: string;
  /** One line under the title saying what this note is attached to. */
  subtitle?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onClose: () => void;
  /** Given only when there is an existing note to remove. */
  onClear?: () => void;
  saving?: boolean;
  /** False while a required field alongside the note is still empty. */
  canSave?: boolean;
  disabledHint?: string;
  placeholder?: string;
  /** Extra fields collected with the note — a rating, a client picker. */
  above?: ReactNode;
  /** Small control shown beside the character count. */
  meta?: ReactNode;
  /** Small print in the footer, left of the buttons. */
  hint?: ReactNode;
  saveLabel?: string;
  cancelLabel?: string;
  clearLabel?: string;
}) {
  // Escape closes from anywhere in the modal, not only from inside the textarea — the
  // rating stars and the client select are focusable too, and a modal you can get stuck
  // in is worse than one that never opened.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function submit() {
    if (saving || !canSave) return;
    onSave();
  }

  return (
    <>
      <div className="fixed inset-0 z-[90] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[91] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-slate-100">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>}
        </div>

        <div className="px-6 py-4">
          {above && <div className="mb-4 space-y-4">{above}</div>}

          <textarea
            autoFocus
            rows={7}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
            }}
            placeholder={placeholder}
            className="w-full px-3.5 py-3 border border-slate-200 rounded-xl text-[13.5px] leading-relaxed text-slate-900 resize-y focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 focus:border-[var(--primary)]"
          />

          <div className="flex items-center justify-between mt-2 gap-3 flex-wrap">
            {meta}
            <span className="text-[11px] text-slate-400">{value.trim().length} characters · ⌘↵ to save</span>
            {onClear && (
              <button onClick={onClear} className="text-[11.5px] font-semibold text-rose-500 hover:text-rose-700">
                {clearLabel}
              </button>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center gap-2">
          {hint && <p className="text-[11.5px] text-slate-400 mr-auto">{hint}</p>}
          <button
            onClick={onClose}
            className={`${hint ? "" : "ml-auto "}px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg`}
          >
            {cancelLabel}
          </button>
          <button
            onClick={submit}
            disabled={saving || !canSave}
            title={!canSave ? disabledHint : undefined}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[var(--primary)] hover:brightness-90 rounded-lg disabled:opacity-40 transition"
          >
            {saving && <Loader2 size={13} className="animate-spin" />} {saveLabel}
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * The other half of the pair: how a saved note reads in a table cell, and how an empty one
 * invites the first word. Kept here beside the modal so the two cannot drift apart.
 */
export function NoteTrigger({
  value,
  at,
  by,
  kind,
  badges,
  canEdit,
  onOpen,
  emptyLabel = "Add note",
  emptyTitle = "Add a note",
  className = "w-full",
}: {
  value?: string;
  at?: string;
  by?: string;
  /** Chip label. "call" and "meeting" are coloured; anything else reads as a plain note. */
  kind?: string;
  /** Extra small print on the footer row — a star rating, for instance. */
  badges?: ReactNode;
  canEdit: boolean;
  onOpen: () => void;
  emptyLabel?: string;
  emptyTitle?: string;
  className?: string;
}) {
  const empty = !value && !badges;

  if (empty) {
    return canEdit ? (
      <button
        onClick={onOpen}
        title={emptyTitle}
        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-400 hover:text-[var(--primary)] transition-colors"
      >
        <Plus size={12} /> {emptyLabel}
      </button>
    ) : <span className="text-slate-300">—</span>;
  }

  return (
    <button
      onClick={canEdit ? onOpen : undefined}
      title={value}
      className={`${className} text-left group/note ${canEdit ? "cursor-pointer" : "cursor-default"}`}
    >
      {/* Two-line preview, so one long note cannot make its row tower over the rest.
          Written as an explicit clamp rather than the utility class because the height
          of every row in the table depends on it holding. */}
      {value && (
        <span
          className="block text-[12.5px] leading-snug text-slate-700 overflow-hidden group-hover/note:text-[var(--primary)] transition-colors"
          style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}
        >
          {value}
        </span>
      )}
      <span className="mt-1 flex items-center gap-1.5 flex-wrap">
        {kind && (
          <span className={`inline-flex items-center px-1.5 py-px rounded text-[9.5px] font-bold uppercase tracking-wider ${
            kind === "call" ? "bg-sky-50 text-sky-700"
              : kind === "meeting" ? "bg-violet-50 text-violet-700"
              : "bg-slate-100 text-slate-600"
          }`}>
            {kind === "call" ? "Call" : kind === "meeting" ? "Meeting" : kind}
          </span>
        )}
        {badges}
        {(by || at) && (
          <span className="text-[10.5px] text-slate-400 truncate">
            {by}{by && noteStamp(at) ? " · " : ""}{noteStamp(at)}
          </span>
        )}
      </span>
    </button>
  );
}

/** "14 Aug" — the short form every note footer uses. Empty when the date is missing or junk. */
export function noteStamp(at?: string): string {
  if (!at) return "";
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
}
