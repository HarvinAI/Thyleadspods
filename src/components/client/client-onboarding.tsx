"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, Save, CheckCircle2, ClipboardCheck, Clock, Mail, AlertTriangle, Plus, RefreshCw, X, Download } from "lucide-react";
import IntakeForm, { emptyAnswers, useIntakeDocuments, type IntakeAnswers } from "@/components/onboarding/intake-form";
import { intakeToCsv } from "@/lib/onboarding/intake-csv";
import EmailChipInput from "@/components/onboarding/email-chip-input";

type IntakeStatus = "draft" | "sent" | "in_progress" | "submitted";

type IntakeRow = {
  id: string;
  clientName: string;
  projectId: string;
  status: IntakeStatus;
  createdBy: string;
  submittedBy: string;
  submittedAt: string | null;
  formSentAt: string | null;
  formSentBy: string;
  notificationEmailsAtSend: string[];
  clientLastViewedAt: string | null;
  clientLastEditedAt: string | null;
  answers: Record<string, unknown>;
  updatedAt: string | null;
};

type ProjectMeta = {
  id: string;
  clientName: string;
  assignedMembers: string[];
};

export default function ClientOnboarding({ projectId, clientName, actorEmail, canEdit }: {
  projectId: string;
  clientName: string;
  actorEmail: string;
  canEdit: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [intake, setIntake] = useState<IntakeRow | null>(null);
  const [project, setProject] = useState<ProjectMeta | null>(null);
  const [answers, setAnswers] = useState<IntakeAnswers>(() => emptyAnswers());
  const [draftClientName, setDraftClientName] = useState(clientName);
  const docUploads = useIntakeDocuments(projectId, actorEmail);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState("");
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [sendDialogEmails, setSendDialogEmails] = useState<string[]>([]);

  const fetchData = useCallback(async () => {
    if (!actorEmail) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/onboarding/intake/by-project?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load onboarding intake"); return; }
      setProject(json.project || null);
      setIntake(json.intake || null);
      if (json.intake) {
        setDraftClientName(json.intake.clientName || clientName);
        setAnswers({ ...emptyAnswers(), ...(json.intake.answers || {}) });
      } else {
        setDraftClientName(clientName);
        setAnswers(emptyAnswers());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId, actorEmail, clientName]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  async function createIntake() {
    if (!canEdit) return;
    setCreating(true);
    try {
      const res = await fetch("/api/onboarding/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, clientName: draftClientName.trim() || clientName }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Create failed"); return; }
      await fetchData();
      setFlash("Intake created");
      setTimeout(() => setFlash(""), 2000);
    } finally {
      setCreating(false);
    }
  }

  async function save(action: "save" | "submit") {
    if (!intake || !canEdit) return;
    if (action === "save") setSaving(true);
    if (action === "submit") setSubmitting(true);
    try {
      const res = await fetch(`/api/onboarding/intake/${intake.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, clientName: draftClientName, answers, action }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Save failed"); return; }
      setFlash(action === "submit" ? "Submitted ✓" : "Saved");
      setTimeout(() => setFlash(""), 2000);
      await fetchData();
    } finally {
      setSaving(false);
      setSubmitting(false);
    }
  }

  function openSendDialog() {
    if (!intake || !canEdit) return;
    setSendDialogEmails([]);
    setSendDialogOpen(true);
  }

  async function confirmSend() {
    if (!intake || !canEdit || sendDialogEmails.length === 0) return;
    setSending(true);
    try {
      const res = await fetch(`/api/onboarding/intake/${intake.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, notificationEmails: sendDialogEmails }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Send failed"); return; }
      if (json.portalEmail && json.portalPassword) {
        alert(`Onboarding form emailed to: ${(json.recipients || []).join(", ")}\n\nPortal credentials (also in the email):\n• Username: ${json.portalEmail}\n• Password: ${json.portalPassword}\n\nThis password was freshly generated — share it now if you need to.`);
      }
      setFlash(`Sent to ${(json.recipients || []).join(", ")}`);
      setTimeout(() => setFlash(""), 3500);
      setSendDialogOpen(false);
      setSendDialogEmails([]);
      await fetchData();
    } finally {
      setSending(false);
    }
  }

  /**
   * The form as a spreadsheet, for the person who has to turn it into search terms.
   *
   * Built from what is already on screen rather than fetched again: the answers here are
   * the ones being looked at, including any admin edits not yet saved, and downloading a
   * different version of the form than the one in front of you is its own small betrayal.
   */
  function downloadCsv() {
    const name = draftClientName || clientName || "client";
    const csv = intakeToCsv(answers, name);
    // A BOM, or Excel opens a UTF-8 CSV as mojibake — client names and quotes are exactly
    // where that shows up.
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}_onboarding_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !intake) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center text-sm text-slate-400">
        <Loader2 size={14} className="animate-spin mr-2" /> Loading onboarding…
      </section>
    );
  }

  if (error) {
    return (
      <section className="bg-white border border-rose-200 rounded-xl p-6 text-sm text-rose-700">
        <AlertTriangle size={14} className="inline mr-1.5 -mt-0.5" />
        {error}
      </section>
    );
  }

  if (!intake) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10">
        <div className="flex flex-col items-center text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-xl bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center mb-4">
            <ClipboardCheck size={22} />
          </div>
          <h2 className="text-base font-semibold text-slate-800">No onboarding intake yet</h2>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            Create the onboarding intake for <span className="font-semibold text-slate-700">{clientName}</span>.
            You&apos;ll then be able to send the form to their notification email(s).
          </p>
          {canEdit ? (
            <button
              onClick={createIntake}
              disabled={creating}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50"
            >
              {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              Create intake
            </button>
          ) : (
            <p className="text-[11px] text-amber-700 mt-3">Only admins/superadmins can create the intake.</p>
          )}
        </div>
      </section>
    );
  }

  const isSubmitted = intake.status === "submitted";
  const lifecycle = STATUS_STYLES[intake.status];

  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <header className="px-5 py-4 border-b border-slate-200 bg-slate-50/40 rounded-t-xl flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${lifecycle.iconBg}`}>
            <lifecycle.Icon size={16} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-[14px] font-semibold text-slate-800">Onboarding form</h2>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${lifecycle.badge}`}>{lifecycle.label}</span>
              {intake.notificationEmailsAtSend.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500" title={intake.notificationEmailsAtSend.join(", ")}>
                  <Mail size={10} /> {intake.notificationEmailsAtSend.length} recipient{intake.notificationEmailsAtSend.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {intake.status === "submitted" ? (
                <>Submitted by {intake.submittedBy || "client"} · {intake.submittedAt ? new Date(intake.submittedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}</>
              ) : intake.status === "in_progress" ? (
                <>Client started filling{intake.clientLastEditedAt ? ` · last edit ${new Date(intake.clientLastEditedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}</>
              ) : intake.status === "sent" ? (
                <>Sent {intake.formSentAt ? new Date(intake.formSentAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}{intake.formSentBy ? ` by ${intake.formSentBy}` : ""} · waiting on client</>
              ) : (
                <>Draft · not yet sent</>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {flash && <span className="text-[11px] font-semibold text-emerald-700">{flash}</span>}
          <button onClick={fetchData} disabled={loading} title="Refresh — see latest client edits" className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg disabled:opacity-60">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
          {/* Outside the canEdit block on purpose: reading the form back is what everybody
              researching this client needs, and none of them are editing it. */}
          <button
            onClick={downloadCsv}
            title="Download every question and answer as a CSV"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            <Download size={12} /> CSV
          </button>
          {canEdit && (
            <>
              <button
                onClick={openSendDialog}
                disabled={sending || isSubmitted}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50"
                title={isSubmitted ? "Already submitted" : "Email the form link to the client"}
              >
                {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                {intake.status === "sent" || intake.status === "in_progress" ? "Resend" : "Send"}
              </button>
              <button
                onClick={() => save("save")}
                disabled={saving || isSubmitted}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                title="Save admin-side edits"
              >
                {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                Save draft
              </button>
            </>
          )}
        </div>
      </header>

      <div className="px-5 py-5">
        {!canEdit && (
          <div className="mb-5 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11.5px] text-slate-600 flex items-center gap-1.5">
            <ClipboardCheck size={12} className="text-slate-500" />
            Read-only view. Editing and sending are restricted to admins/superadmins.
          </div>
        )}
        <IntakeForm
          clientName={draftClientName}
          onClientNameChange={setDraftClientName}
          answers={answers}
          onChange={setAnswers}
          disabled={!canEdit || isSubmitted}
          uploads={docUploads}
        />
      </div>

      {sendDialogOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center px-4" onClick={() => setSendDialogOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden border border-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center shrink-0">
                  <Send size={17} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold text-slate-900 tracking-tight">{intake.status === "sent" || intake.status === "in_progress" ? "Resend" : "Send"} onboarding form</h2>
                  <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">{intake.clientName}</p>
                </div>
              </div>
              <button onClick={() => setSendDialogOpen(false)} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-md hover:bg-slate-100" aria-label="Close">
                <X size={15} />
              </button>
            </div>
            <div className="px-6 py-5">
              <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">Notification emails</label>
              <EmailChipInput value={sendDialogEmails} onChange={setSendDialogEmails} placeholder="Add email addresses to notify…" autoFocus />
              <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
                The email includes the onboarding form link <strong>plus</strong> freshly minted portal credentials. Each send rotates the password.
              </p>
            </div>
            <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
              <button onClick={() => setSendDialogOpen(false)} className="px-3.5 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
              <button
                onClick={confirmSend}
                disabled={sendDialogEmails.length === 0 || sending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg shadow-sm"
              >
                {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                {intake.status === "sent" || intake.status === "in_progress" ? "Resend" : "Send"} to {sendDialogEmails.length || "…"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

type StatusStyle = {
  label: string;
  badge: string;
  iconBg: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
};

const STATUS_STYLES: Record<IntakeStatus, StatusStyle> = {
  draft: { label: "Draft", badge: "bg-slate-100 text-slate-700", iconBg: "bg-slate-100 text-slate-600", Icon: ClipboardCheck },
  sent: { label: "Sent", badge: "bg-violet-50 text-violet-700", iconBg: "bg-violet-50 text-[#6800FF]", Icon: Send },
  in_progress: { label: "In progress", badge: "bg-amber-50 text-amber-700", iconBg: "bg-amber-50 text-amber-700", Icon: Clock },
  submitted: { label: "Submitted", badge: "bg-emerald-50 text-emerald-700", iconBg: "bg-emerald-50 text-emerald-700", Icon: CheckCircle2 },
};
