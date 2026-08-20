"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Loader2, Check, AlertTriangle, KeyRound, Mail, User as UserIcon, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

// Everyone's own account settings.
//
// Not an admin screen: nothing here reaches another account. The security section is the
// point of it — two-step verification used to be hard-wired on for staff and off for
// clients, with no way to change either.

type Security = {
  email: string;
  name: string;
  role: string;
  twoFactorEnabled: boolean;
  twoFactorExplicit: boolean;
  twoFactorDefault: boolean;
  lastLoginAt: string | null;
};

function Section({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <header className="px-6 py-4 border-b border-slate-100">
        <h2 className="text-[15px] font-bold text-slate-900">{title}</h2>
        <p className="text-[12.5px] text-slate-500 mt-0.5">{subtitle}</p>
      </header>
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

function Field({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 grid place-items-center shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
        <p className="text-[13.5px] text-slate-800 truncate">{value || "—"}</p>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { user, hydrated } = useAuth();
  const [sec, setSec] = useState<Security | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const [pwOpen, setPwOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwDone, setPwDone] = useState("");

  const nextTooShort = next.length > 0 && next.length < 6;
  const mismatch = confirm.length > 0 && next !== confirm;
  const sameAsCurrent = next.length > 0 && next === current;
  const canSubmitPw = !!current && next.length >= 6 && next === confirm && !sameAsCurrent;

  function resetPw() {
    setCurrent(""); setNext(""); setConfirm("");
    setPwError(""); setShowPw(false);
  }

  async function changePassword() {
    if (!user?.email || !canSubmitPw) return;
    setPwSaving(true); setPwError(""); setPwDone("");
    try {
      const r = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, currentPassword: current, newPassword: next }),
      });
      const j = await r.json();
      if (!r.ok) { setPwError(j.error || "Couldn't change your password"); return; }
      resetPw();
      setPwOpen(false);
      setPwDone("Password changed. Use the new one next time you sign in.");
      window.setTimeout(() => setPwDone(""), 6000);
    } catch { setPwError("Network error"); } finally { setPwSaving(false); }
  }

  const load = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/account/security?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load your settings"); return; }
      setSec(j);
      setError("");
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [user?.email]);

  useEffect(() => { if (hydrated) void load(); }, [hydrated, load]);

  async function toggleTwoFactor(next: boolean) {
    if (!user?.email || !sec) return;
    setSaving(true); setError(""); setSaved("");
    // Optimistic: the switch is the thing being manipulated, so it has to move with the
    // pointer. Rolled back below if the write fails.
    const prev = sec;
    setSec({ ...sec, twoFactorEnabled: next, twoFactorExplicit: true });
    try {
      const r = await fetch("/api/account/security", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, twoFactorEnabled: next }),
      });
      const j = await r.json();
      if (!r.ok) { setSec(prev); setError(j.error || "Couldn't save that"); return; }
      setSaved(next ? "Two-step verification is on." : "Two-step verification is off.");
      window.setTimeout(() => setSaved(""), 4000);
    } catch { setSec(prev); setError("Network error"); } finally { setSaving(false); }
  }

  if (!hydrated || loading) {
    return (
      <div className="p-8 max-w-3xl mx-auto space-y-4">
        <div className="skln h-7 w-40 rounded" />
        <div className="skln h-32 rounded-2xl" />
        <div className="skln h-40 rounded-2xl" />
      </div>
    );
  }

  const on = !!sec?.twoFactorEnabled;

  return (
    <div className="p-6 lg:p-8 max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-slate-900">Settings</h1>
        <p className="text-[13px] text-slate-500 mt-0.5">Your account and how you sign in to it.</p>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-[13px]">
          <AlertTriangle size={15} className="shrink-0" /> {error}
        </div>
      )}

      <Section title="Account" subtitle="Who you are signed in as.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field icon={<UserIcon size={16} />} label="Name" value={sec?.name || user?.name || ""} />
          <Field icon={<Mail size={16} />} label="Email" value={sec?.email || user?.email || ""} />
        </div>
      </Section>

      <Section title="Security" subtitle="Two-step verification adds an emailed code after your password.">
        <div className="flex items-start justify-between gap-5 flex-wrap">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${on ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400"}`}>
              <ShieldCheck size={19} />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-bold text-slate-900">Two-step verification</p>
              <p className="text-[12.5px] text-slate-500 mt-0.5 leading-relaxed max-w-md">
                {on
                  ? "After your password, we email a 6-digit code and ask for it before signing you in."
                  : "Your password alone signs you in. Anyone who learns it can reach your account."}
              </p>
              {sec && !sec.twoFactorExplicit && (
                <p className="text-[11.5px] text-slate-400 mt-1.5">
                  This is the default for your account type — you haven&apos;t changed it yet.
                </p>
              )}
            </div>
          </div>

          <button
            role="switch"
            aria-checked={on}
            aria-label="Two-step verification"
            disabled={saving}
            onClick={() => void toggleTwoFactor(!on)}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-60 ${on ? "bg-[#C94C1E]" : "bg-slate-300"}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
          </button>
        </div>

        {saved && (
          <p className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-600">
            <Check size={14} /> {saved}
          </p>
        )}

        {!on && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>With this off, your password is the only thing protecting the client data in this account. Turn it back on if you sign in from shared or unfamiliar devices.</span>
          </div>
        )}

        <div className="mt-5 pt-5 border-t border-slate-100">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 grid place-items-center shrink-0"><KeyRound size={16} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-slate-800">Password</p>
              <p className="text-[12px] text-slate-500">
                {pwOpen ? "Enter your current password, then the new one twice." : "Change the password you sign in with."}
              </p>
            </div>
            <button
              onClick={() => { setPwOpen((v) => !v); resetPw(); }}
              className="shrink-0 px-3 py-1.5 text-[12.5px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#FDDECB] rounded-lg"
            >
              {pwOpen ? "Cancel" : "Change password"}
            </button>
          </div>

          {pwDone && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-600">
              <Check size={14} /> {pwDone}
            </p>
          )}

          {pwOpen && (
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-[12px] font-medium text-slate-700 mb-1.5">Current password</label>
                <div className="relative">
                  <input
                    type={showPw ? "text" : "password"}
                    value={current}
                    onChange={(e) => { setCurrent(e.target.value); setPwError(""); }}
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-11 border border-slate-200 rounded-xl text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
                  />
                  <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-slate-700 mb-1.5">New password</label>
                  <input
                    type={showPw ? "text" : "password"}
                    value={next}
                    onChange={(e) => { setNext(e.target.value); setPwError(""); }}
                    placeholder="Min 6 characters"
                    autoComplete="new-password"
                    className={`w-full px-3.5 py-2.5 border rounded-xl text-[13.5px] focus:outline-none focus:ring-2 ${nextTooShort || sameAsCurrent ? "border-red-300 focus:border-red-400 focus:ring-red-100" : "border-slate-200 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"}`}
                  />
                  {nextTooShort && <p className="text-[11px] text-red-600 mt-1">At least 6 characters.</p>}
                  {sameAsCurrent && <p className="text-[11px] text-red-600 mt-1">Must differ from your current password.</p>}
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-slate-700 mb-1.5">Confirm new password</label>
                  <input
                    type={showPw ? "text" : "password"}
                    value={confirm}
                    onChange={(e) => { setConfirm(e.target.value); setPwError(""); }}
                    placeholder="Re-enter it"
                    autoComplete="new-password"
                    className={`w-full px-3.5 py-2.5 border rounded-xl text-[13.5px] focus:outline-none focus:ring-2 ${mismatch ? "border-red-300 focus:border-red-400 focus:ring-red-100" : "border-slate-200 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"}`}
                  />
                  {mismatch && <p className="text-[11px] text-red-600 mt-1">These don&apos;t match.</p>}
                </div>
              </div>

              {pwError && (
                <p className="inline-flex items-center gap-1.5 text-[12.5px] text-red-600">
                  <AlertTriangle size={14} className="shrink-0" /> {pwError}
                </p>
              )}

              <p className="text-[11.5px] text-slate-400">
                Changing your password signs out any older access link you were sent.
              </p>

              <button
                onClick={() => void changePassword()}
                disabled={!canSubmitPw || pwSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-200 disabled:text-slate-400 rounded-xl"
              >
                {pwSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Update password
              </button>
            </div>
          )}

          {saving && <Loader2 size={15} className="animate-spin text-slate-400 mt-3" />}
        </div>
      </Section>
    </div>
  );
}
