"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Loader2, Plus, Trash2, ShieldCheck, Clock, X, AlertTriangle, Plug, Zap } from "lucide-react";

type Row = {
  id: string;
  fromEmail: string;
  fromName: string;
  ownerEmail: string;
  verified: boolean;
  isPrimary: boolean;
  createdAt: string | null;
  connected: boolean;
  platformError: string;
};

type Preset = { label: string; smtpHost: string; smtpPort: number; smtpPortType: "TLS" | "SSL"; imapHost: string; imapPort: number; needsAppPassword?: boolean; help?: string };

/**
 * The addresses a company sends from.
 *
 * Attaching one is two steps because an address is not a sender until somebody proves they
 * can read its mail — so a code goes to the address itself, and the row stays pending until
 * that code comes back. Which is also why this is not the invite flow: adding a sender must
 * not create a person, a login or a seat.
 */
export function EnterpriseMailboxes({ actorEmail }: { actorEmail: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [canAdd, setCanAdd] = useState(false);
  const [showsOwner, setShowsOwner] = useState(false);
  // Which providers the SERVER says it can finish a consent for. Never assumed here: a
  // button that starts a real sign-in and cannot finish leaves the grant given and the
  // mailbox still dead.
  const [signIn, setSignIn] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"idle" | "sent">("idle");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState("");
  // The address being connected to the sending platform, and what it needs to get there.
  const [connecting, setConnecting] = useState<Row | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [pw, setPw] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [imapHost, setImapHost] = useState("");

  const load = useCallback(async () => {
    if (!actorEmail) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok) { setRows(j.mailboxes || []); setCanAdd(!!j.canAdd); setShowsOwner(!!j.showsOwner); setSignIn(Array.isArray(j.signIn) ? j.signIn : []); }
    } catch { /* the list simply stays as it was */ }
    finally { setLoading(false); }
  }, [actorEmail]);

  useEffect(() => { void load(); }, [load]);

  /**
   * Report what happened on the way back from the provider.
   *
   * The consent round-trip leaves and re-enters the app, so the outcome arrives in the URL
   * rather than in a response. Read once and stripped from the address bar, so a refresh
   * does not keep re-announcing a connection made minutes ago.
   */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const outcome = q.get("mailbox");
    if (!outcome) return;
    const detail = q.get("detail") || "";
    if (outcome === "connected") setFlash(detail || "Mailbox connected.");
    else setErr(detail || "Could not connect that mailbox.");
    q.delete("mailbox"); q.delete("detail");
    const rest = q.toString();
    window.history.replaceState({}, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, []);

  /**
   * Hand the SDR to the provider to grant access.
   *
   * A full-page redirect rather than a popup: consent screens routinely refuse to render
   * in a popup opened from a nested context, and the failure is a blank window with no
   * error. The callback brings them back to this screen with the outcome.
   */
  async function startOAuth(provider: string) {
    setBusy(true); setErr(""); setFlash("");
    try {
      const r = await fetch(`/api/enterprise/mailboxes/oauth/${provider}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, fromEmail: email.trim(), fromName: name.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) { setErr(j.error || "Could not start sign-in"); return; }
      window.location.href = j.url;
    } catch {
      setErr("Could not reach the server");
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/enterprise/mailboxes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, fromEmail: email.trim(), fromName: name.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "Could not send the code"); return; }
      setStage("sent");
      setFlash(`We sent a 6-digit code to ${email.trim()}.`);
    } catch { setErr("Network error"); }
    finally { setBusy(false); }
  }

  async function confirm() {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/enterprise/mailboxes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, fromEmail: email.trim(), code: code.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "That code is not right"); return; }
      setAdding(false); setStage("idle"); setEmail(""); setName(""); setCode(""); setFlash("");
      await load();
    } catch { setErr("Network error"); }
    finally { setBusy(false); }
  }

  async function remove(row: Row) {
    if (!confirmRemoval(row)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actorEmail)}&id=${encodeURIComponent(row.id)}`, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Could not remove that address");
      else await load();
    } catch { setErr("Network error"); }
    finally { setBusy(false); }
  }

  function confirmRemoval(row: Row) {
    return window.confirm(`Stop sending from ${row.fromEmail}?\n\nIt is removed from this workspace only — the mailbox itself is untouched.`);
  }

  async function openConnect(row: Row) {
    setConnecting(row); setPw(""); setErr(""); setFlash("");
    try {
      const r = await fetch(`/api/enterprise/mailboxes/connect?actor=${encodeURIComponent(actorEmail)}&email=${encodeURIComponent(row.fromEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (j.preset) { setPreset(j.preset); setSmtpHost(j.preset.smtpHost || ""); setImapHost(j.preset.imapHost || ""); }
    } catch { /* the fields simply start empty */ }
  }

  async function doConnect() {
    if (!connecting) return;
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/enterprise/mailboxes/connect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail, id: connecting.id, password: pw,
          smtpHost, imapHost,
          smtpPort: preset?.smtpPort, imapPort: preset?.imapPort, smtpPortType: preset?.smtpPortType,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "Could not connect that mailbox"); return; }
      setConnecting(null); setPw("");
      await load();
    } catch { setErr("Network error"); }
    finally { setBusy(false); }
  }

  const verified = rows.filter((r) => r.verified).length;
  const live = rows.filter((r) => r.connected).length;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm">
      <header className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[var(--primary-light)] text-[var(--primary)] grid place-items-center"><Mail size={16} /></span>
          <div>
            <h3 className="text-[15px] font-bold text-slate-900">Sending Addresses</h3>
            <p className="text-[11.5px] text-slate-500">
              {loading ? "Loading…" : `${live} sending${verified > live ? ` · ${verified - live} verified, not connected` : ""}${rows.length > verified ? ` · ${rows.length - verified} awaiting code` : ""}`}
              {showsOwner ? " · across the team" : ""}
            </p>
          </div>
        </div>
        {canAdd && !adding && (
          <button
            onClick={() => { setAdding(true); setErr(""); setFlash(""); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-lg transition-opacity"
          >
            <Plus size={13} /> Add an address
          </button>
        )}
      </header>

      {adding && (
        <div className="px-5 py-4 bg-slate-50/70 border-b border-slate-100">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[12.5px] font-semibold text-slate-700">
              {stage === "idle" ? "Which address will you send from?" : "Enter the code we sent"}
            </p>
            <button onClick={() => { setAdding(false); setStage("idle"); setErr(""); setFlash(""); }} className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} /></button>
          </div>

          {stage === "idle" ? (
            <div className="flex items-end gap-2 flex-wrap">
              <div className="min-w-[220px] flex-1">
                <label className="text-[11px] font-medium text-slate-600">Email address</label>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="priya@yourcompany.com" type="email"
                  className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[13px] font-mono focus:outline-none focus:border-[var(--primary)]" />
              </div>
              <div className="min-w-[160px] flex-1">
                <label className="text-[11px] font-medium text-slate-600">From name <span className="text-slate-400">(optional)</span></label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Priya Sharma"
                  className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[var(--primary)]" />
              </div>
              {/*
                Two ways in, and both stay.
                Signing in is better where we have an app for the provider — nobody types a
                password and nothing of theirs is stored. But a mailbox on a provider we
                have no app for still has to be connectable, so the code-and-App-Password
                route is the fallback rather than the loser.
              */}
              {signIn.map((p) => (
                <button key={p} onClick={() => void startOAuth(p)} disabled={busy || !email.trim()}
                  title={`Grant access by signing in to ${p === "microsoft" ? "Microsoft" : "Google"} — no App Password needed`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-lg disabled:opacity-40">
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                  Sign in with {p === "microsoft" ? "Microsoft" : "Google"}
                </button>
              ))}
              <button onClick={() => void sendCode()} disabled={busy || !email.trim()}
                title="Verify by emailed code, then connect with SMTP details and an App Password"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px] font-semibold rounded-lg disabled:opacity-40 ${
                  signIn.length
                    ? "text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
                    : "text-white bg-[var(--primary)] hover:opacity-90"
                }`}>
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
                {signIn.length ? "Use SMTP instead" : "Send code"}
              </button>
            </div>
          ) : (
            <div className="flex items-end gap-2 flex-wrap">
              <div className="min-w-[160px]">
                <label className="text-[11px] font-medium text-slate-600">6-digit code</label>
                <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="000000"
                  className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[15px] font-mono tracking-[0.3em] focus:outline-none focus:border-[var(--primary)]" />
              </div>
              <button onClick={() => void confirm()} disabled={busy || code.length !== 6}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-lg disabled:opacity-40">
                {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />} Connect
              </button>
              <button onClick={() => { setStage("idle"); setCode(""); setErr(""); }} className="px-3 py-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-800">
                Use a different address
              </button>
            </div>
          )}

          {flash && !err && <p className="text-[11.5px] text-slate-500 mt-2">{flash}</p>}
          {err && (
            <p className="text-[11.5px] text-rose-600 mt-2 inline-flex items-center gap-1.5">
              <AlertTriangle size={12} /> {err}
            </p>
          )}
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="p-5 space-y-3"><div className="skln h-10 rounded-lg" /><div className="skln h-10 rounded-lg" /></div>
      ) : rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-[12.5px] text-slate-400">
          No sending addresses yet. Add one and we&apos;ll send it a code to confirm you can read its mail.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((m) => (
            <li key={m.id} className="px-5 py-3 flex items-center gap-3">
              <span className={`w-8 h-8 rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${
                m.verified ? "bg-[var(--primary-light)] text-[var(--primary)]" : "bg-amber-50 text-amber-700"
              }`}>
                {(m.fromName || m.fromEmail).charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-900 truncate">
                  {m.fromName || m.fromEmail}
                  {m.isPrimary && <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">their own login</span>}
                </p>
                <p className="text-[11.5px] text-slate-500 truncate font-mono">
                  {m.fromEmail}
                  {showsOwner && m.ownerEmail && m.ownerEmail !== m.fromEmail ? (
                    <span className="font-sans"> · added by {m.ownerEmail}</span>
                  ) : null}
                </p>
              </div>
              {!m.verified ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 rounded px-1.5 py-0.5 shrink-0">
                  <Clock size={10} /> Awaiting code
                </span>
              ) : m.connected ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 rounded px-1.5 py-0.5 shrink-0" title="Registered with the sending platform — campaigns can send from this address">
                  <Zap size={10} /> Sending
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 bg-slate-100 rounded px-1.5 py-0.5 shrink-0" title="You own this address, but the platform cannot send from it yet">
                    <ShieldCheck size={10} /> Verified
                  </span>
                  {canAdd && (
                    <button
                      onClick={() => void openConnect(m)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-md shrink-0"
                    >
                      <Plug size={11} /> Connect
                    </button>
                  )}
                </>
              )}
              {m.platformError && !m.connected && (
                <span title={m.platformError} className="text-[10px] text-rose-600 shrink-0 max-w-[160px] truncate">{m.platformError}</span>
              )}
              {canAdd && !m.isPrimary && (
                <button onClick={() => void remove(m)} disabled={busy}
                  title={`Remove ${m.fromEmail}`}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-rose-600 hover:bg-rose-50 shrink-0 disabled:opacity-40">
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {connecting && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/40" onClick={() => setConnecting(null)} />
          <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-[15px] font-bold text-slate-900">Connect for sending</h4>
                <p className="text-[11.5px] text-slate-500 mt-0.5 font-mono">{connecting.fromEmail}</p>
              </div>
              <button onClick={() => setConnecting(null)} className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={15} /></button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <p className="text-[12px] text-slate-600">
                The sending platform signs in to this mailbox to send, so it needs the password.
                {preset?.label ? <> We recognised <span className="font-semibold">{preset.label}</span> and filled in the servers.</> : null}
              </p>
              {preset?.needsAppPassword && preset.help && (
                <p className="text-[11.5px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{preset.help}</p>
              )}

              <div>
                <label className="text-[11px] font-medium text-slate-600">Mailbox password</label>
                <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off"
                  placeholder={preset?.needsAppPassword ? "App password" : "Password"}
                  className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[var(--primary)]" />
                <p className="text-[10.5px] text-slate-400 mt-1">Passed straight to the sending platform and never stored here.</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-slate-600">SMTP host</label>
                  <input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.example.com"
                    className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[12.5px] font-mono focus:outline-none focus:border-[var(--primary)]" />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">IMAP host</label>
                  <input value={imapHost} onChange={(e) => setImapHost(e.target.value)} placeholder="imap.example.com"
                    className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[12.5px] font-mono focus:outline-none focus:border-[var(--primary)]" />
                </div>
              </div>
              {preset && (
                <p className="text-[10.5px] text-slate-400">
                  Ports {preset.smtpPort} ({preset.smtpPortType}) for sending, {preset.imapPort} for reading replies.
                </p>
              )}
              {err && <p className="text-[11.5px] text-rose-600 inline-flex items-start gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {err}</p>}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button onClick={() => setConnecting(null)} className="px-3.5 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-200/60 rounded-lg">Cancel</button>
              <button onClick={() => void doConnect()} disabled={busy || !pw || !smtpHost || !imapHost}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-lg disabled:opacity-40">
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Plug size={13} />} Connect
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
