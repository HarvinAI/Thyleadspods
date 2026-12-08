"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2, CheckCircle2, ClipboardCopy, CreditCard, Eye, EyeOff, KeyRound, Loader2, LogOut, Phone, PhoneCall,
  ShieldCheck, Users, Info, Megaphone, CalendarDays,
} from "lucide-react";
import { Badge, DemoNote, cx } from "@/components/enterprise/head/kit";
import { useAuth } from "@/lib/auth-context";
import { inputCls } from "@/components/enterprise/sdr/meetings/ui";
import { DEMO_SDR_LINKEDIN, DEMO_SDR_NUMBERS } from "@/lib/enterprise/sdr-demo-profile";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { niceDate, type CompanyData, type ProfileData } from "@/components/enterprise/sdr/profile/profile-types";

export function LinkedinMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.75h4v11H3v-11zm6.5 0h3.8v1.6h.05c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.78 2.65 4.78 6.1v5.35h-4v-4.74c0-1.13-.02-2.59-1.58-2.59-1.58 0-1.82 1.23-1.82 2.5v4.83h-4v-11z" />
    </svg>
  );
}

const card = "bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";

function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <h2 className="text-[20px] font-bold text-slate-900">{title}</h2>
      <p className="text-[14px] text-slate-500 mt-1">{sub}</p>
    </>
  );
}

async function copy(text: string, toast: (k: "ok" | "err", t: string) => void, what: string) {
  try { await navigator.clipboard.writeText(text); toast("ok", `${what} copied`); } catch { toast("err", "Couldn't copy. Your browser blocked clipboard access."); }
}

export function BillingTab({ company, profile, toast }: { company: CompanyData; profile: ProfileData; toast: (k: "ok" | "err", t: string) => void }) {
  const seats = company.seats || 0;
  const used = company.seatsUsed || 0;
  const pct = seats ? Math.min(100, Math.round((used / seats) * 100)) : 0;
  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 items-start">
      <section className={cx(card, "px-7 py-6")}>
        <Head title="Billing and subscription" sub="Your workspace plan. Billing is managed by your workspace admin." />
        <div className="mt-5 rounded-2xl border border-[#F2D6DA] bg-gradient-to-br from-[#FAEFF1] to-white p-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-12 h-12 rounded-xl bg-[#8B2E3A] text-white grid place-items-center shrink-0"><CreditCard size={22} /></span>
              <div className="min-w-0">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-[#8B2E3A]">Current plan</p>
                <p className="text-[22px] font-bold text-slate-900 truncate">{company.plan || "Enterprise"}</p>
                <p className="text-[13.5px] text-slate-600 truncate">{company.name || "Your company"} workspace</p>
              </div>
            </div>
            <Badge tone="green" dot>Active</Badge>
          </div>
          <div className="mt-6">
            <div className="flex items-center justify-between text-[13.5px]">
              <span className="font-semibold text-slate-800">Seats in use</span>
              <span className="text-slate-600 tabular-nums">{seats ? `${used} of ${seats}` : used}</span>
            </div>
            {seats > 0 && (
              <div className="mt-2 h-2.5 rounded-full bg-white border border-slate-200 overflow-hidden">
                <div className="h-full rounded-full bg-[#8B2E3A]" style={{ width: `${pct}%` }} />
              </div>
            )}
            <p className="mt-2 text-[12.5px] text-slate-500">Admins and SDRs use a seat. Account executives ({company.aes}) don&apos;t.</p>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-1 @min-[620px]:grid-cols-3 gap-3">
          {[
            { k: "Your seat", v: "SDR", icon: Users },
            { k: "Member since", v: niceDate(profile.createdAt) || "—", icon: CalendarDays },
            { k: "Workspace since", v: niceDate(company.since) || "—", icon: Building2 },
          ].map((r) => (
            <div key={r.k} className="rounded-xl border border-slate-200 px-4 py-3">
              <dt className="text-[12px] text-slate-500 flex items-center gap-1.5"><r.icon size={13} />{r.k}</dt>
              <dd className="text-[15px] font-semibold text-slate-900 mt-0.5">{r.v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={cx(card, "px-6 py-6")}>
        <h3 className="text-[17px] font-bold text-slate-900">Need a change?</h3>
        <p className="text-[13.5px] text-slate-500 mt-1 leading-relaxed">Plans, seats, invoices and payment methods are managed by your workspace admin. Contact them to change your subscription.</p>
        {company.admin ? (
          <div className="mt-4 rounded-xl border border-slate-200 p-4">
            <p className="text-[12px] text-slate-500">Workspace admin</p>
            <p className="text-[15px] font-semibold text-slate-900 mt-0.5 truncate">{company.admin.name}</p>
            <p className="text-[13px] text-slate-600 break-all">{company.admin.email}</p>
            <button type="button" onClick={() => copy(company.admin!.email, toast, "Admin email")}
              className="mt-3 inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
              <ClipboardCopy size={14} />Copy email
            </button>
          </div>
        ) : (
          <p className="mt-4 text-[13px] text-slate-500">No workspace admin is listed yet.</p>
        )}
      </section>
    </div>
  );
}

function PasswordInput({ value, onChange, placeholder, auto }: { value: string; onChange: (v: string) => void; placeholder: string; auto: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? "text" : "password"} value={value} autoComplete={auto} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className={cx(inputCls, "pr-11 border-slate-200")} />
      <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}

export function SecurityTab({ profile, actor, readOnly, toast }: { profile: ProfileData; actor: string; readOnly: boolean; toast: (k: "ok" | "err", t: string) => void }) {
  const { logout } = useAuth();
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [twoFa, setTwoFa] = useState<boolean | null>(null);
  const [twoBusy, setTwoBusy] = useState(false);
  const [lastLogin, setLastLogin] = useState<string | null>(profile.lastLoginAt);

  useEffect(() => {
    if (!actor || readOnly) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/account/security?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (live && r.ok) { setTwoFa(!!j.twoFactorEnabled); if (j.lastLoginAt) setLastLogin(j.lastLoginAt); }
      } catch { }
    })();
    return () => { live = false; };
  }, [actor, readOnly]);

  const rules = [
    { label: "At least 8 characters", ok: pw.next.length >= 8 },
    { label: "An uppercase and a lowercase letter", ok: /[A-Z]/.test(pw.next) && /[a-z]/.test(pw.next) },
    { label: "A number", ok: /\d/.test(pw.next) },
  ];

  async function change() {
    if (!pw.current) { toast("err", "Enter your current password."); return; }
    if (!rules.every((r) => r.ok)) { toast("err", "Your new password doesn't meet all the requirements yet."); return; }
    if (pw.next !== pw.confirm) { toast("err", "The new passwords don't match."); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: profile.email, currentPassword: pw.current, newPassword: pw.next }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast("err", j.error || "Couldn't update your password. Try again.");
      else { toast("ok", "Password updated."); setPw({ current: "", next: "", confirm: "" }); }
    } catch { toast("err", "Network error. Your password wasn't changed."); } finally { setBusy(false); }
  }

  async function toggle2fa() {
    if (twoFa === null) return;
    setTwoBusy(true);
    try {
      const r = await fetch("/api/account/security", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, twoFactorEnabled: !twoFa }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast("err", j.error || "Couldn't update two-factor authentication. Try again.");
      else { setTwoFa(!twoFa); toast("ok", !twoFa ? "Two-factor authentication is on." : "Two-factor authentication is off."); }
    } catch { toast("err", "Network error. Try again."); } finally { setTwoBusy(false); }
  }

  const provider = profile.google ? "Google" : profile.microsoft ? "Microsoft" : "";

  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 items-start">
      <section className={cx(card, "px-7 py-6")}>
        <Head title="Password" sub="Keep your account secure with a strong password." />
        {readOnly ? (
          <p className="mt-5 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-[13.5px] text-slate-600">You&apos;re viewing this SDR&apos;s workspace. Only they can change their password.</p>
        ) : profile.hasPassword ? (
          <div className="@container mt-5 max-w-[560px] space-y-4">
            <label className="block"><span className="block text-[13.5px] font-semibold text-slate-800 mb-1.5">Current password</span>
              <PasswordInput value={pw.current} onChange={(v) => setPw((p) => ({ ...p, current: v }))} placeholder="Enter current password" auto="current-password" /></label>
            <div className="grid grid-cols-1 @min-[520px]:grid-cols-2 gap-4">
              <label className="block"><span className="block text-[13.5px] font-semibold text-slate-800 mb-1.5">New password</span>
                <PasswordInput value={pw.next} onChange={(v) => setPw((p) => ({ ...p, next: v }))} placeholder="New password" auto="new-password" /></label>
              <label className="block"><span className="block text-[13.5px] font-semibold text-slate-800 mb-1.5">Confirm new password</span>
                <PasswordInput value={pw.confirm} onChange={(v) => setPw((p) => ({ ...p, confirm: v }))} placeholder="Repeat new password" auto="new-password" /></label>
            </div>
            <ul className="space-y-1">
              {rules.map((r) => (
                <li key={r.label} className={cx("flex items-center gap-2 text-[12.5px]", r.ok ? "text-emerald-600" : "text-slate-500")}>
                  <CheckCircle2 size={14} className={r.ok ? "text-emerald-500" : "text-slate-300"} />{r.label}
                </li>
              ))}
            </ul>
            <button type="button" onClick={change} disabled={busy}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] disabled:opacity-70">
              {busy && <Loader2 size={16} className="animate-spin" />}Update Password
            </button>
          </div>
        ) : (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-4">
            <KeyRound size={20} className="text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-[14px] font-semibold text-slate-900">{provider ? `Signed in with ${provider}` : "No password set"}</p>
              <p className="text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                {provider ? `Your account uses ${provider} sign-in, so there's no Harvin password to change. Manage your password and security in your ${provider} account.`
                  : "You sign in with a link or single sign-on. To set one, use Forgot password on the sign-in page."}
              </p>
            </div>
          </div>
        )}
      </section>

      <div className="space-y-5 min-w-0">
        <section className={cx(card, "px-6 py-6")}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-bold text-slate-900 flex items-center gap-2"><ShieldCheck size={18} className="text-emerald-600" />Two-factor authentication</h3>
              <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">Require a one-time code by email when you sign in with a password.</p>
            </div>
            <button type="button" role="switch" aria-checked={!!twoFa} disabled={readOnly || twoFa === null || twoBusy} onClick={toggle2fa}
              className={cx("relative w-11 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50", twoFa ? "bg-emerald-500" : "bg-slate-300")}>
              <span className={cx("absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all", twoFa ? "left-[22px]" : "left-0.5")} />
            </button>
          </div>
        </section>
        <section className={cx(card, "px-6 py-6")}>
          <h3 className="text-[17px] font-bold text-slate-900">Sign-in activity</h3>
          <p className="text-[13px] text-slate-500 mt-1">Last sign-in: <span className="font-semibold text-slate-700">{niceDate(lastLogin, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) || "—"}</span></p>
          <p className="text-[12.5px] text-slate-500 mt-2 leading-relaxed">Harvin keeps you signed in on this browser. Signing out clears your session here.</p>
          <button type="button" onClick={logout} className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-rose-200 text-[13.5px] font-semibold text-rose-600 hover:bg-rose-50">
            <LogOut size={15} />Sign out
          </button>
        </section>
      </div>
    </div>
  );
}

type DialerNum = { virtual_number_id: string; name?: string; number?: string; country_code?: string; location?: string; region?: string; lineType?: string; status?: string };

export function NumbersTab({ actor, toast }: { actor: string; toast: (k: "ok" | "err", t: string) => void }) {
  const demo = isDemoCompanyUser(useAuth().user);
  const [nums, setNums] = useState<DialerNum[] | null>(null);
  useEffect(() => {
    if (!actor) return;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12_000);
    (async () => {
      try {
        const r = await fetch(`/api/dialer/numbers?actor=${encodeURIComponent(actor)}`, { cache: "no-store", signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        setNums(r.ok && Array.isArray(j.numbers) ? j.numbers : []);
      } catch { setNums([]); } finally { clearTimeout(t); }
    })();
    return () => { clearTimeout(t); ctl.abort(); };
  }, [actor]);

  const real = (nums || []).length > 0;
  const rows = real
    ? (nums || []).map((n) => ({
      key: n.virtual_number_id, number: `${n.country_code ? `+${String(n.country_code).replace(/^\+/, "")} ` : ""}${n.number || ""}`.trim(),
      label: n.name || "Dialer number", location: [n.location, n.region].filter(Boolean).join(", ") || "—", type: n.lineType || "—", status: n.status || "Active", calls: null as number | null,
    }))
    : DEMO_SDR_NUMBERS.map((n) => ({ key: n.number, number: n.number, label: n.label, location: n.location, type: n.type, status: n.status, calls: n.calls as number | null }));

  return (
    <section className={cx(card, "px-7 py-6")}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0"><Head title="My numbers" sub="The phone numbers you use to call prospects from the Dialer." /></div>
        <Link href="/dialer" className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E]"><PhoneCall size={15} />Open dialer</Link>
      </div>
      {nums === null ? (
        <div className="mt-5 space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 rounded-lg bg-slate-100 animate-pulse" />)}</div>
      ) : !real && !demo ? (
        <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">No dialer number assigned yet</p>
          <p className="mt-1 text-[13px] text-slate-500">Ask your admin to assign you a number. It will then appear here and in the Dialer.</p>
        </div>
      ) : (
        <>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-[13.5px] min-w-[640px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-500 bg-slate-50/70">
                  <th className="px-3 py-3 font-semibold rounded-l-lg">Number</th>
                  <th className="px-3 py-3 font-semibold">Label</th>
                  <th className="px-3 py-3 font-semibold">Location</th>
                  <th className="px-3 py-3 font-semibold">Type</th>
                  {!real && <th className="px-3 py-3 font-semibold">Calls (30d)</th>}
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold rounded-r-lg w-12"><span className="sr-only">Copy</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td className="px-3 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-2.5 font-semibold text-slate-900"><span className="w-8 h-8 rounded-lg bg-orange-50 text-orange-500 grid place-items-center"><Phone size={15} /></span>{r.number}</span></td>
                    <td className="px-3 py-3 text-slate-700">{r.label}</td>
                    <td className="px-3 py-3 text-slate-600">{r.location}</td>
                    <td className="px-3 py-3 text-slate-600">{r.type}</td>
                    {!real && <td className="px-3 py-3 text-slate-700 tabular-nums">{r.calls}</td>}
                    <td className="px-3 py-3"><Badge tone={r.status === "Active" ? "green" : "slate"} dot>{r.status}</Badge></td>
                    <td className="px-2 py-3"><button type="button" aria-label="Copy number" onClick={() => copy(r.number, toast, "Number")} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><ClipboardCopy size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!real && <DemoNote>These are sample numbers. No dialer number is assigned to you yet, so ask your admin to assign one.</DemoNote>}
        </>
      )}
    </section>
  );
}

export function LinkedinTab({ company, toast }: { company: CompanyData; toast: (k: "ok" | "err", t: string) => void }) {
  const demo = isDemoCompanyUser(useAuth().user);
  return (
    <section className={cx(card, "px-7 py-6")}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0"><Head title="My LinkedIn accounts" sub="The LinkedIn profiles your outreach campaigns send from." /></div>
        <Link href="/campaigns?ch=linkedin" className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50"><Megaphone size={15} />LinkedIn campaigns</Link>
      </div>
      {!demo && (
        <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">No LinkedIn account linked yet</p>
          <p className="mt-1 text-[13px] text-slate-500">Once your admin connects a LinkedIn sender for you, it will appear here with its daily limits.</p>
        </div>
      )}
      <div className={cx("mt-5 grid grid-cols-1 @min-[820px]:grid-cols-2 gap-4", !demo && "hidden")}>
        {(demo ? DEMO_SDR_LINKEDIN : []).map((a) => (
          <div key={a.name} className="rounded-2xl border border-slate-200 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-xl bg-[#0A66C2] text-white grid place-items-center shrink-0"><LinkedinMark size={20} /></span>
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-slate-900 truncate">{a.name}</p>
                  <p className="text-[13px] text-slate-500 truncate">{a.headline}</p>
                </div>
              </div>
              <Badge tone={a.status === "Connected" ? "green" : "amber"} dot>{a.status}</Badge>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[["Invites / day", a.invitesPerDay], ["Campaigns", a.activeCampaigns], ["Acceptance", `${a.acceptance}%`]].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg bg-slate-50 py-2.5">
                  <dd className="text-[16px] font-bold text-slate-900">{v}</dd>
                  <dt className="text-[11.5px] text-slate-500">{k}</dt>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-blue-50 border border-blue-100 px-4 py-3 text-[13px] text-blue-800">
        <Info size={17} className="shrink-0 mt-px" />
        <span className="min-w-0">
          LinkedIn sender accounts are connected by your workspace admin{company.admin ? ` (${company.admin.email})` : ""}.
          {company.admin && <button type="button" onClick={() => copy(company.admin!.email, toast, "Admin email")} className="ml-1.5 font-semibold underline">Copy email</button>}
        </span>
      </div>
      {demo && <DemoNote>These are sample accounts. No LinkedIn sender is linked to your profile yet.</DemoNote>}
    </section>
  );
}
