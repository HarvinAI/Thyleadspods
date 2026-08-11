"use client";

import { useState, useEffect, useCallback } from "react";
import { KeyRound, Send, Loader2, X, Check, Copy, Trash2, RefreshCw, Search, ShieldOff, Mail, Clock, AlertTriangle } from "lucide-react";
import EmailChipInput from "@/components/onboarding/email-chip-input";
import { useAuth } from "@/lib/auth-context";

type SentEntry = {
  projectId: string;
  clientName: string;
  portalEmail: string;
  lastSentAt: string | null;
  lastSentTo: string[];
  lastSentBy: string;
  hasPortalUser: boolean;
  history: Array<{ sentAt: string | null; recipients: string[]; sentBy: string }>;
};

type PendingEntry = {
  projectId: string;
  clientName: string;
  hasPortalUser: boolean;
  portalEmail: string;
};

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const date = new Date(d);
  return date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

// Every distinct address that has ever been sent this client's portal access.
function allRecipientsOf(s: SentEntry): string[] {
  const set = new Set<string>();
  (s.history || []).forEach((h) => (h.recipients || []).forEach((r) => r && set.add(r.toLowerCase())));
  (s.lastSentTo || []).forEach((r) => r && set.add(r.toLowerCase()));
  return Array.from(set);
}

export default function SendPortalCredentials() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"send" | "sent" | "pending">("sent");
  const [sent, setSent] = useState<SentEntry[]>([]);
  const [pending, setPending] = useState<PendingEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");

  const [projectId, setProjectId] = useState("");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [result, setResult] = useState<{ portalEmail: string; portalPassword: string; recipients: string[]; clientName: string } | null>(null);
  const [copied, setCopied] = useState<"email" | "password" | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<{ projectId: string; clientName: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const isSuperadmin = user?.role === "superadmin" || user?.role === "admin";

  const fetchList = useCallback(async () => {
    if (!user?.email) return;
    setRefreshing(true);
    try {
      const res = await fetch(`/api/admin/portal-credentials?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setSent(json.sent || []);
        setPending(json.pending || []);
      }
    } catch { /* ignore */ }
    finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => {
    if (!open || !isSuperadmin) return;
    setLoading(true);
    fetchList();
  }, [open, isSuperadmin, fetchList]);

  if (!isSuperadmin) return null;

  function resetForm() {
    setProjectId("");
    setRecipients([]);
    setError("");
    setResult(null);
    setCopied(null);
  }

  function close() {
    setOpen(false);
    resetForm();
    setFlash("");
    setConfirmRevoke(null);
  }

  async function handleSend(targetProjectId?: string, targetRecipients?: string[]) {
    const pid = targetProjectId || projectId;
    const rcpts = targetRecipients || recipients;
    if (!pid || rcpts.length === 0 || !user?.email) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/admin/send-portal-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, projectId: pid, recipients: rcpts }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to send credentials");
      } else {
        const clientName = [...sent, ...pending].find((p) => p.projectId === pid)?.clientName || "";
        setResult({ portalEmail: json.portalEmail, portalPassword: json.portalPassword, recipients: json.recipients || rcpts, clientName });
        await fetchList();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setSending(false);
    }
  }

  async function handleRevoke(targetProjectId: string, purgeUser: boolean) {
    if (!user?.email) return;
    setRemoving(true);
    try {
      const qs = new URLSearchParams({ actor: user.email });
      if (purgeUser) qs.set("purgeUser", "1");
      const res = await fetch(`/api/admin/portal-credentials/${encodeURIComponent(targetProjectId)}?${qs.toString()}`, { method: "DELETE" });
      const json = await res.json();
      if (res.ok) {
        setFlash(purgeUser ? "Portal user removed and history cleared." : "Send history cleared.");
        setTimeout(() => setFlash(""), 3000);
        setConfirmRevoke(null);
        await fetchList();
      } else {
        setError(json.error || "Failed to remove");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setRemoving(false);
    }
  }

  async function copyText(text: string, which: "email" | "password") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* ignore */ }
  }

  const filteredSent = sent.filter((s) => !search || s.clientName.toLowerCase().includes(search.toLowerCase()) || s.portalEmail.toLowerCase().includes(search.toLowerCase()));
  const filteredPending = pending.filter((p) => !search || p.clientName.toLowerCase().includes(search.toLowerCase()));

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-sm font-semibold rounded-xl shadow-sm transition-colors"
        title="Manage portal access for clients"
      >
        <KeyRound size={14} />
        Portal Access
        {pending.length > 0 && (
          <span className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold bg-white text-[#C94C1E] rounded-full">
            {pending.length}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={close} />
          <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-6 pt-5 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center">
                  <KeyRound size={17} />
                </span>
                <div>
                  <h2 className="text-[15px] font-bold text-slate-900 tracking-tight">Portal access</h2>
                  <p className="text-[11px] text-slate-500">Invite a client to the platform — send, resend, and revoke portal credentials.</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={fetchList}
                  disabled={refreshing}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-[#C94C1E] hover:bg-[#FEF3EE] transition-colors disabled:opacity-50"
                  title="Refresh"
                >
                  <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
                </button>
                <button onClick={close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="px-6 pt-3 border-b border-slate-100 flex items-center gap-1">
              {([
                { id: "sent", label: "Sent", count: sent.length },
                { id: "pending", label: "Pending", count: pending.length },
                { id: "send", label: "New send", count: null },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  onClick={() => { setTab(t.id); resetForm(); }}
                  className={`relative px-3 py-2 text-[12.5px] font-semibold transition-colors ${
                    tab === t.id ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {t.label}
                  {typeof t.count === "number" && (
                    <span className={`ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full ${
                      tab === t.id ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-600"
                    }`}>
                      {t.count}
                    </span>
                  )}
                  {tab === t.id && <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-[#C94C1E]" />}
                </button>
              ))}
            </div>

            {flash && (
              <div className="mx-6 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700 flex items-center gap-2">
                <Check size={13} /> {flash}
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {tab !== "send" && (
                <div className="px-6 py-4">
                  <div className="relative mb-3">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search by client or email…"
                      className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
                    />
                  </div>

                  {loading ? (
                    <div className="py-10 flex items-center justify-center text-slate-400">
                      <Loader2 size={18} className="animate-spin" />
                    </div>
                  ) : tab === "sent" ? (
                    filteredSent.length === 0 ? (
                      <div className="py-10 text-center text-[12.5px] text-slate-400">
                        {search ? "No matches." : "No credentials sent yet."}
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {filteredSent.map((s) => (
                          <li key={s.projectId} className="rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-slate-300 transition-colors">
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-[13.5px] font-bold text-slate-900 truncate">{s.clientName || "Untitled client"}</p>
                                  {!s.hasPortalUser && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-rose-50 text-rose-700 border border-rose-200">
                                      <ShieldOff size={9} /> Revoked
                                    </span>
                                  )}
                                </div>
                                {s.portalEmail && <p className="text-[11.5px] font-mono text-slate-500 mt-0.5 truncate">{s.portalEmail}</p>}
                                <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-500 flex-wrap">
                                  <span className="inline-flex items-center gap-1"><Clock size={10} /> {fmtDate(s.lastSentAt)}</span>
                                  {s.lastSentBy && <span className="text-slate-400">by {s.lastSentBy}</span>}
                                  {s.history.length > 1 && (
                                    <span className="text-slate-400">· {s.history.length} sends total</span>
                                  )}
                                </div>
                                {(() => {
                                  const recips = allRecipientsOf(s);
                                  if (recips.length === 0) return null;
                                  return (
                                    <div className="mt-2">
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1"><Mail size={9} /> Access sent to</p>
                                      <div className="flex flex-wrap gap-1">
                                        {recips.map((r) => (
                                          <span key={r} className="inline-flex items-center px-2 py-0.5 text-[10.5px] font-medium text-slate-700 bg-slate-100 rounded-full">{r}</span>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() => { setTab("send"); setProjectId(s.projectId); setRecipients(s.lastSentTo); }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#e2d0ff] rounded-lg transition-colors"
                                  title="Resend the existing credentials"
                                >
                                  <Send size={11} /> Resend
                                </button>
                                <button
                                  onClick={() => setConfirmRevoke({ projectId: s.projectId, clientName: s.clientName })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                  title="Revoke access or clear history"
                                >
                                  <Trash2 size={11} /> Manage
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    filteredPending.length === 0 ? (
                      <div className="py-10 text-center text-[12.5px] text-slate-400">
                        {search ? "No matches." : "Every client has been sent credentials. 🎉"}
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {filteredPending.map((p) => (
                          <li key={p.projectId} className="rounded-xl border border-amber-200 bg-amber-50/40 px-4 py-3">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="min-w-0 flex-1">
                                <p className="text-[13.5px] font-bold text-slate-900 truncate">{p.clientName || "Untitled client"}</p>
                                <p className="text-[11px] text-amber-700 mt-0.5">No credentials sent yet</p>
                              </div>
                              <button
                                onClick={() => { setTab("send"); setProjectId(p.projectId); setRecipients([]); }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors"
                              >
                                <Send size={11} /> Send now
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )
                  )}
                </div>
              )}

              {tab === "send" && !result && (
                <div className="px-6 py-5 space-y-4">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 block">Client</label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
                    >
                      <option value="">Select a client…</option>
                      <optgroup label="Pending (no credentials sent)">
                        {pending.map((p) => (
                          <option key={p.projectId} value={p.projectId}>{p.clientName}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Already sent (reuses existing password)">
                        {sent.map((s) => (
                          <option key={s.projectId} value={s.projectId}>{s.clientName}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {(() => {
                    const existing = sent.find((s) => s.projectId === projectId);
                    const recips = existing ? allRecipientsOf(existing) : [];
                    if (recips.length === 0) return null;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1"><Mail size={10} /> Already has access</p>
                        <div className="flex flex-wrap gap-1">
                          {recips.map((r) => (
                            <span key={r} className="inline-flex items-center px-2 py-0.5 text-[10.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-full">{r}</span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 block">Send to</label>
                    <EmailChipInput value={recipients} onChange={setRecipients} placeholder="Add email addresses…" autoFocus disabled={sending} />
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      The same portal password is reused, so everyone who already has access keeps working. Anyone listed here gets the username, password, and portal link.
                    </p>
                  </div>

                  {error && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center gap-2">
                      <AlertTriangle size={13} /> {error}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      onClick={() => { setTab(sent.length > 0 ? "sent" : "pending"); resetForm(); }}
                      className="px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => handleSend()}
                      disabled={!projectId || recipients.length === 0 || sending}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                      Send to {recipients.length || "…"}
                    </button>
                  </div>
                </div>
              )}

              {tab === "send" && result && (
                <div className="px-6 py-5 space-y-4">
                  <div className="flex items-center gap-2 text-emerald-700">
                    <span className="w-7 h-7 rounded-full bg-emerald-50 flex items-center justify-center">
                      <Check size={15} />
                    </span>
                    <p className="text-sm font-semibold">Credentials emailed to {result.recipients.join(", ")}.</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{result.clientName || "Portal"} login (also in the email)</p>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10.5px] text-slate-500">Username</p>
                        <p className="text-[13px] font-mono text-slate-900 truncate">{result.portalEmail}</p>
                      </div>
                      <button onClick={() => copyText(result.portalEmail, "email")} className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-[#C94C1E] bg-white border border-slate-200 rounded-md transition-colors">
                        {copied === "email" ? <Check size={11} /> : <Copy size={11} />}
                        {copied === "email" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10.5px] text-slate-500">Password</p>
                        <p className="text-[13px] font-mono text-slate-900 truncate">{result.portalPassword}</p>
                      </div>
                      <button onClick={() => copyText(result.portalPassword, "password")} className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-[#C94C1E] bg-white border border-slate-200 rounded-md transition-colors">
                        {copied === "password" ? <Check size={11} /> : <Copy size={11} />}
                        {copied === "password" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      This is the client&apos;s shared portal password — copy it now if you need to share it manually.
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button onClick={resetForm} className="px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
                      Send to another client
                    </button>
                    <button onClick={() => { resetForm(); setTab("sent"); }} className="px-4 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-sm font-semibold rounded-lg transition-colors">
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {confirmRevoke && (
            <>
              <div className="fixed inset-0 z-[60] bg-black/40" onClick={() => setConfirmRevoke(null)} />
              <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-5">
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle size={17} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-bold text-slate-900">Manage {confirmRevoke.clientName || "client"}</h3>
                    <p className="text-[12px] text-slate-500 mt-0.5">Pick what you want to remove. This cannot be undone.</p>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  <button
                    disabled={removing}
                    onClick={() => handleRevoke(confirmRevoke.projectId, false)}
                    className="w-full text-left rounded-xl border border-slate-200 hover:border-slate-300 bg-white px-3 py-2.5 transition-colors disabled:opacity-50"
                  >
                    <p className="text-[12.5px] font-semibold text-slate-800">Clear send history only</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Removes the audit log. The client can still log in with their existing password.</p>
                  </button>
                  <button
                    disabled={removing}
                    onClick={() => handleRevoke(confirmRevoke.projectId, true)}
                    className="w-full text-left rounded-xl border border-rose-200 hover:border-rose-300 bg-rose-50/40 px-3 py-2.5 transition-colors disabled:opacity-50"
                  >
                    <p className="text-[12.5px] font-semibold text-rose-700 inline-flex items-center gap-1.5"><ShieldOff size={12} /> Revoke access & clear history</p>
                    <p className="text-[11px] text-rose-600/80 mt-0.5">Deletes the portal user too. The client will no longer be able to log in.</p>
                  </button>
                </div>
                <div className="mt-4 flex items-center justify-end">
                  <button
                    onClick={() => setConfirmRevoke(null)}
                    disabled={removing}
                    className="px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
