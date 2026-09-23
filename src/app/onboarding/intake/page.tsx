"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, Loader2, ArrowLeft, ShieldAlert, FileText, ClipboardCheck, Send, CheckCircle2, Mail, Clock, Download } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useData } from "@/lib/data-context";
import IntakeForm, { emptyAnswers, useIntakeDocuments, type IntakeAnswers } from "@/components/onboarding/intake-form";
import EmailChipInput from "@/components/onboarding/email-chip-input";
import ClientOnboardingTab from "@/components/client/client-onboarding-tab";

type IntakeStatus = "draft" | "sent" | "in_progress" | "submitted";

type IntakeListRow = {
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
  createdAt: string | null;
  updatedAt: string | null;
};

export default function IntakeV13Page() {
  const { user } = useAuth();
  const router = useRouter();
  const { projects } = useData();
  const [intakes, setIntakes] = useState<IntakeListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newProjectId, setNewProjectId] = useState("");
  const [newClientName, setNewClientName] = useState("");
  const [newNotificationEmails, setNewNotificationEmails] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendDialog, setSendDialog] = useState<{ row: IntakeListRow; emails: string[] } | null>(null);

  const isAdmin = user?.role === "superadmin" || user?.role === "admin";
  const isSuperadmin = user?.role === "superadmin";
  const actor = user?.email || "";

  const projectOptions = useMemo(() => {
    const taken = new Set(intakes.map((i) => i.projectId).filter(Boolean));
    return projects.map((p) => ({
      id: p.id,
      label: `${p.clientName}${p.clientId ? ` · ${p.clientId}` : ""}`,
      hasIntake: taken.has(p.id),
    }));
  }, [projects, intakes]);

  useEffect(() => {
    if (!newProjectId) return;
    const proj = projects.find((p) => p.id === newProjectId);
    if (proj && !newClientName) setNewClientName(proj.clientName || "");
  }, [newProjectId, projects, newClientName]);

  const fetchList = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/onboarding/intake?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load intakes"); return; }
      setIntakes(json.intakes || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => { void fetchList(); }, [fetchList]);

  async function createIntake() {
    if (!newClientName.trim() && !newProjectId) return;
    setCreating(true);
    try {
      const res = await fetch("/api/onboarding/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor,
          clientName: newClientName.trim(),
          projectId: newProjectId || undefined,
          notificationEmails: newNotificationEmails.length > 0 ? newNotificationEmails : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Create failed"); return; }
      setNewClientName("");
      setNewProjectId("");
      setNewNotificationEmails([]);
      await fetchList();
      setOpenId(json.id);
    } finally {
      setCreating(false);
    }
  }

  function openSendDialog(row: IntakeListRow) {
    setSendDialog({ row, emails: [] });
  }

  async function confirmSend() {
    if (!sendDialog || sendDialog.emails.length === 0) return;
    const { row, emails } = sendDialog;
    setSendingId(row.id);
    try {
      const res = await fetch(`/api/onboarding/intake/${row.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, notificationEmails: emails }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Send failed"); return; }
      const recipients = (json.recipients || []).join(", ");
      const credsLine = json.portalEmail && json.portalPassword
        ? `\n\nPortal credentials (also included in the email):\n• Username: ${json.portalEmail}\n• Password: ${json.portalPassword}\n\nSaving the password rotates it — share these now if needed.`
        : "";
      alert(`Onboarding form emailed to: ${recipients}${credsLine}`);
      setSendDialog(null);
      await fetchList();
    } finally {
      setSendingId(null);
    }
  }

  async function deleteIntake(id: string, name: string) {
    if (!confirm(`Delete intake for "${name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/onboarding/intake/${id}?actor=${encodeURIComponent(actor)}`, { method: "DELETE" });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Delete failed"); return; }
    await fetchList();
  }

  if (!user) return null;
  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-8 text-center max-w-md">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 mx-auto flex items-center justify-center">
            <ShieldAlert size={22} className="text-amber-700" />
          </div>
          <h1 className="text-base font-bold text-slate-900 mt-3">Admins only</h1>
          <p className="text-xs text-slate-600 mt-1.5">
            The intake form is restricted to admins and superadmins.
          </p>
        </div>
      </div>
    );
  }

  if (openId) {
    const openIntake = intakes.find((i) => i.id === openId);
    const openProjectId = openIntake?.projectId || "";
    const openClientName = openIntake?.clientName || "";
    return (
      <div className="min-h-screen bg-[#F8F8F7]">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center gap-3">
            <button onClick={() => { setOpenId(null); void fetchList(); }} className="p-1.5 rounded text-slate-400 hover:bg-slate-100" title="Back to list">
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-[15px] font-bold text-slate-900 truncate">{openClientName || "Onboarding"}</h1>
              <p className="text-[11px] text-slate-500 mt-0.5">Onboarding form &amp; project documents</p>
            </div>
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-6 py-6">
          <ClientOnboardingTab
            projectId={openProjectId}
            clientName={openClientName}
            actorEmail={actor}
            intakeStatus={openIntake?.status || null}
            formContent={<IntakeEditor id={openId} actor={actor} onBack={() => { setOpenId(null); void fetchList(); }} embedded />}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F8F7]">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button onClick={() => router.push("/")} className="p-1.5 rounded text-slate-400 hover:bg-slate-100" title="Back to dashboard">
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Client onboarding</h1>
              <p className="text-xs text-slate-500 mt-0.5">Comprehensive intake form for the ingestion engine</p>
            </div>
          </div>
          {/*
            Every form with its answers, as one file. A normal link rather than a fetch:
            the route answers with an attachment, so the browser saves it without the
            page having to hold megabytes of JSON in memory first.
          */}
          <a
            href={`/api/onboarding/intake/export?actor=${encodeURIComponent(user?.email || "")}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shrink-0"
            title={`Download all ${intakes.length} onboarding form${intakes.length === 1 ? "" : "s"} with their answers as JSON`}
          >
            <Download size={13} /> Download JSON
          </a>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-800 mb-1">Start a new intake</h2>
          <p className="text-[11.5px] text-slate-500 mb-4">Pick a client project, then add the email address(es) you want notified when the form is sent. Recipients are entered fresh each time — nothing is auto-remembered.</p>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">Client project</label>
              <select
                value={newProjectId}
                onChange={(e) => setNewProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]"
              >
                <option value="">— Pick a client project —</option>
                {projectOptions.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.hasIntake}>
                    {p.label}{p.hasIntake ? " (has intake)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">Client name</label>
              <input
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Auto-filled from the project; override if needed"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
              />
            </div>
          </div>
          <div className="mb-4">
            <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">Notification emails</label>
            <EmailChipInput
              value={newNotificationEmails}
              onChange={setNewNotificationEmails}
              placeholder="Add email addresses to notify…"
            />
          </div>
          <div className="flex items-center justify-end">
            <button
              onClick={createIntake}
              disabled={(!newClientName.trim() && !newProjectId) || creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors disabled:opacity-50"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Create intake
            </button>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">All intakes</h2>
            <p className="text-[11px] text-slate-500">{intakes.length} total</p>
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-slate-400">
              <Loader2 size={14} className="animate-spin mr-2" /> Loading…
            </div>
          ) : error ? (
            <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
          ) : intakes.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-400">
              <FileText size={24} className="text-slate-300 mx-auto mb-2" />
              No intakes yet. Create one above.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {intakes.map((row) => {
                const statusStyle = STATUS_STYLES[row.status];
                const canSend = row.status !== "submitted";
                return (
                <li key={row.id} className="px-5 py-3 flex items-center gap-4 hover:bg-slate-50/40 transition-colors">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${statusStyle.iconBg}`}>
                    <statusStyle.Icon size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[14px] font-semibold text-slate-900 truncate">{row.clientName}</p>
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${statusStyle.badge}`}>{statusStyle.label}</span>
                      {row.notificationEmailsAtSend.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500" title={row.notificationEmailsAtSend.join(", ")}>
                          <Mail size={10} /> {row.notificationEmailsAtSend.length} recipient{row.notificationEmailsAtSend.length === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {row.status === "submitted" ? (
                        <>
                          {row.submittedBy && <>Submitted by {row.submittedBy} · </>}
                          {row.submittedAt ? new Date(row.submittedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}
                        </>
                      ) : row.status === "in_progress" ? (
                        <>
                          <Clock size={10} className="inline mr-1 -mt-0.5" />
                          Client started filling
                          {row.clientLastEditedAt ? ` · last edit ${new Date(row.clientLastEditedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
                        </>
                      ) : row.status === "sent" ? (
                        <>
                          Sent {row.formSentAt ? new Date(row.formSentAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}
                          {row.formSentBy && <> by {row.formSentBy}</>} · waiting on client
                        </>
                      ) : (
                        <>
                          {row.createdBy && <>Started by {row.createdBy} · </>}
                          {row.updatedAt ? `last edited ${new Date(row.updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => setOpenId(row.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                      title={row.status === "submitted" ? "View read-only" : "Open intake"}
                    >
                      {row.status === "submitted" ? <FileText size={11} /> : <Pencil size={11} />}
                      {row.status === "submitted" ? "View" : "Open"}
                    </button>
                    {isSuperadmin && (
                      <button
                        onClick={() => openSendDialog(row)}
                        disabled={!canSend || sendingId === row.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-md disabled:opacity-50"
                        title={canSend ? "Email the form notification to the client (superadmin only)" : "Already submitted"}
                      >
                        {sendingId === row.id ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
                        {row.status === "sent" || row.status === "in_progress" ? "Resend" : "Send"}
                      </button>
                    )}
                    <button
                      onClick={() => deleteIntake(row.id, row.clientName)}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Delete intake"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              ); })}
            </ul>
          )}
        </section>
      </main>

      {sendDialog && (
        <SendIntakeDialog
          clientName={sendDialog.row.clientName}
          isResend={sendDialog.row.status === "sent" || sendDialog.row.status === "in_progress"}
          emails={sendDialog.emails}
          onChangeEmails={(emails) => setSendDialog((prev) => prev ? { ...prev, emails } : prev)}
          onClose={() => setSendDialog(null)}
          onConfirm={confirmSend}
          sending={sendingId === sendDialog.row.id}
        />
      )}
    </div>
  );
}

function SendIntakeDialog({ clientName, isResend, emails, onChangeEmails, onClose, onConfirm, sending }: {
  clientName: string;
  isResend: boolean;
  emails: string[];
  onChangeEmails: (next: string[]) => void;
  onClose: () => void;
  onConfirm: () => void;
  sending: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden border border-slate-200" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center shrink-0">
              <Send size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900 tracking-tight">{isResend ? "Resend" : "Send"} onboarding form</h2>
              <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">{clientName}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-md hover:bg-slate-100 transition-colors" aria-label="Close">
            <Send size={0} />
            <span aria-hidden>✕</span>
          </button>
        </div>
        <div className="px-6 py-5">
          <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">Notification emails</label>
          <EmailChipInput value={emails} onChange={onChangeEmails} placeholder="Add email addresses to notify…" autoFocus />
          <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
            The email will include the onboarding form link <strong>plus</strong> freshly minted portal credentials.
            Each send rotates the password, so existing credentials become invalid.
          </p>
        </div>
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
          <button
            onClick={onConfirm}
            disabled={emails.length === 0 || sending}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg shadow-sm"
          >
            {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            {isResend ? "Resend" : "Send"} to {emails.length || "…"}
          </button>
        </div>
      </div>
    </div>
  );
}

function IntakeEditor({ id, actor, onBack, embedded }: { id: string; actor: string; onBack: () => void; embedded?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [clientName, setClientName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [status, setStatus] = useState<"draft" | "submitted">("draft");
  const [answers, setAnswers] = useState<IntakeAnswers>(() => emptyAnswers());
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true); setError("");
      try {
        const res = await fetch(`/api/onboarding/intake/${id}?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(json.error || "Failed to load"); return; }
        setClientName(json.clientName || "");
        setProjectId(json.projectId || "");
        setStatus(json.status || "draft");
        setAnswers({ ...emptyAnswers(), ...(json.answers || {}) });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, actor]);

  async function save(action: "save" | "submit") {
    if (action === "save") setSaving(true);
    if (action === "submit") setSubmitting(true);
    try {
      const res = await fetch(`/api/onboarding/intake/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, clientName, answers, action }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Save failed"); return; }
      if (action === "submit") setStatus("submitted");
      setSavedFlash(action === "submit" ? "Submitted ✓" : "Saved");
      setTimeout(() => setSavedFlash(""), 2000);
    } finally {
      setSaving(false);
      setSubmitting(false);
    }
  }

  const isSubmitted = status === "submitted";
  const docUploads = useIntakeDocuments(projectId, actor);

  const editorBody = loading ? (
    <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center text-sm text-slate-400">
      <Loader2 size={14} className="animate-spin inline mr-2" /> Loading intake…
    </div>
  ) : error ? (
    <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
  ) : (
    <IntakeForm
      clientName={clientName}
      onClientNameChange={setClientName}
      answers={answers}
      onChange={setAnswers}
      disabled={isSubmitted}
      uploads={docUploads}
    />
  );

  if (embedded) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[14px] font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck size={14} className="text-[#C94C1E]" /> Onboarding form
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isSubmitted ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><CheckCircle2 size={10} /> Submitted</span>
              ) : (
                <span className="text-amber-700 font-semibold">Draft</span>
              )}
              <span className="mx-1.5 text-slate-300">·</span>
              Section A kickoff, B by Day 5, C by Day 10
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {savedFlash && <span className="text-[11px] font-semibold text-emerald-700">{savedFlash}</span>}
            <button
              onClick={() => save("save")}
              disabled={saving || isSubmitted}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : null}
              Save draft
            </button>
            <button
              onClick={() => {
                if (isSubmitted) return;
                if (!confirm("Submit this intake? You can still edit after submitting but it's marked as complete for the ingestion engine.")) return;
                void save("submit");
              }}
              disabled={submitting || isSubmitted}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-50"
            >
              {submitting ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
              {isSubmitted ? "Submitted" : "Submit"}
            </button>
          </div>
        </div>
        <div className="p-5">{editorBody}</div>
      </section>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F8F7]">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button onClick={onBack} className="p-1.5 rounded text-slate-400 hover:bg-slate-100 shrink-0" title="Back to list">
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <h1 className="text-[16px] font-bold text-slate-900 truncate">{clientName || "Untitled"}Onboarding form</h1>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isSubmitted ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><CheckCircle2 size={10} /> Submitted</span>
                ) : (
                  <span className="text-amber-700 font-semibold">Draft</span>
                )}
                <span className="mx-1.5 text-slate-300">·</span>
                Three sections at kickoff, with deadlines at Day 5 (B) and Day 10 (C)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {savedFlash && <span className="text-[11px] font-semibold text-emerald-700">{savedFlash}</span>}
            <button
              onClick={() => save("save")}
              disabled={saving || isSubmitted}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : null}
              Save draft
            </button>
            <button
              onClick={() => {
                if (isSubmitted) return;
                if (!confirm("Submit this intake? You can still edit after submitting but it's marked as complete for the ingestion engine.")) return;
                void save("submit");
              }}
              disabled={submitting || isSubmitted}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-50"
            >
              {submitting ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
              {isSubmitted ? "Submitted" : "Submit"}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-6">{editorBody}</main>
    </div>
  );
}

type StatusStyle = {
  label: string;
  badge: string;
  iconBg: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
};

const STATUS_STYLES: Record<IntakeStatus, StatusStyle> = {
  draft: {
    label: "Draft",
    badge: "bg-slate-100 text-slate-700",
    iconBg: "bg-slate-100 text-slate-600",
    Icon: ClipboardCheck,
  },
  sent: {
    label: "Sent",
    badge: "bg-[#FEF3EE] text-[#832F13]",
    iconBg: "bg-[#FEF3EE] text-[#C94C1E]",
    Icon: Send,
  },
  in_progress: {
    label: "In progress",
    badge: "bg-amber-50 text-amber-700",
    iconBg: "bg-amber-50 text-amber-700",
    Icon: Clock,
  },
  submitted: {
    label: "Submitted",
    badge: "bg-emerald-50 text-emerald-700",
    iconBg: "bg-emerald-50 text-emerald-700",
    Icon: CheckCircle2,
  },
};

