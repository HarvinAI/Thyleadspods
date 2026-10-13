"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { CloseButton, FieldLabel, Modal, inputCls } from "@/components/enterprise/sdr/meetings/ui";
import { OUTCOME_TEXT, fmtDate, fmtRange } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";
import { OUTCOME_KEYS, outcomePill } from "@/components/enterprise/ae/meetings/outcome-select";

export default function FeedbackEdit({ meeting, reasons, onClose, onSave }: {
  meeting: AeMeeting; reasons: string[]; onClose: () => void;
  onSave: (v: { outcome: string; feedback: string; disqualReason: string }) => Promise<string>;
}) {
  const [outcome, setOutcome] = useState(meeting.outcome);
  const [feedback, setFeedback] = useState(meeting.feedback);
  const [reason, setReason] = useState(meeting.disqualReason);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const needsReason = outcome === "disqualified" || outcome === "not_qualified";

  async function save() {
    if (needsReason && !reason) { setErr("Pick a reason so your SDR knows why it didn't qualify."); return; }
    setSaving(true); setErr("");
    const problem = await onSave({ outcome, feedback: feedback.trim(), disqualReason: needsReason ? reason : "" });
    setSaving(false);
    if (problem) setErr(problem);
  }

  return (
    <Modal onClose={onClose} width={560} label="Edit feedback">
      <div className="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold text-slate-900">Meeting feedback</h2>
          <p className="text-[13px] text-slate-500 mt-0.5 truncate">
            {meeting.company || meeting.title} · {fmtDate(meeting.startAt)} · {fmtRange(meeting.startAt, meeting.durationMin)} · booked by {meeting.bookedByName}
          </p>
        </div>
        <CloseButton onClick={onClose} />
      </div>
      <div className="px-6 py-5 space-y-5">
        <div>
          <FieldLabel required>Meeting outcome</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {OUTCOME_KEYS.map((k) => (
              <button key={k} type="button" onClick={() => setOutcome(k as AeMeeting["outcome"])}
                className={cx("h-9 px-3.5 rounded-lg border text-[13px] font-semibold transition-colors", outcome === k ? outcomePill(k) : "bg-white border-slate-200 text-slate-600 hover:border-slate-300")}>
                {OUTCOME_TEXT[k]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="fb-text">Feedback / comments</FieldLabel>
          <textarea id="fb-text" value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={4}
            placeholder="What went well, what didn't, and what the SDR should know for next time…"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10" />
        </div>
        {needsReason && (
          <div>
            <FieldLabel required htmlFor="fb-reason">Reason</FieldLabel>
            <select id="fb-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, "border-slate-200")}>
              <option value="">Select a reason</option>
              {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        )}
        {err && <p className="text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">{err}</p>}
      </div>
      <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
        <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={saving || !outcome}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-60 text-white text-[13.5px] font-semibold shadow-sm">
          {saving && <Loader2 size={15} className="animate-spin" />} Save feedback
        </button>
      </div>
    </Modal>
  );
}
