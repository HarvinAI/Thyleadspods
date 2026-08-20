"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Loader2, Check, AlertTriangle, KeyRound, Mail, User as UserIcon } from "lucide-react";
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

        <div className="mt-5 pt-5 border-t border-slate-100 flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 grid place-items-center shrink-0"><KeyRound size={16} /></span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-slate-800">Password</p>
            <p className="text-[12px] text-slate-500">Use &ldquo;Forgot password&rdquo; on the sign-in screen to set a new one.</p>
          </div>
          {saving && <Loader2 size={15} className="animate-spin text-slate-400 ml-auto" />}
        </div>
      </Section>
    </div>
  );
}
