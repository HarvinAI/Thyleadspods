"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3, Calendar, CalendarDays, CheckCircle2, CircleCheck, CreditCard, Eye, EyeOff, FileText, Lock, Mail, MapPin,
  Pencil, Receipt, Settings, ShieldCheck, Trash2, Upload, User, ExternalLink,
} from "lucide-react";
import { Avatar, Badge, Button, Card, Page, PageHeader, cx } from "@/components/enterprise/head/kit";
import { useAuth } from "@/lib/auth-context";
import { DEMO_BILLING, DEMO_PROFILE } from "@/lib/enterprise/head-demo-ops";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";

type Tab = "personal" | "billing" | "security";
type Profile = { name: string; phone: string; jobTitle: string; department: string; location: string; linkedin: string; timezone: string; about: string };
type Self = { id: string; createdAt?: string; verified?: boolean };

const TIMEZONES = [
  "(GMT+05:30) India Standard Time", "(GMT+00:00) Greenwich Mean Time", "(GMT+01:00) Central European Time",
  "(GMT+04:00) Gulf Standard Time", "(GMT+08:00) Singapore Time", "(GMT-05:00) Eastern Time", "(GMT-08:00) Pacific Time",
];

function storeKey(email: string): string { return `harvin_profile_${email.toLowerCase()}`; }

function niceDate(iso: string | undefined, opts: Intl.DateTimeFormatOptions): string {
  const d = iso ? new Date(iso) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", opts) : "";
}

async function squareDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-[13.5px] font-semibold text-slate-700 mb-1.5">{label}</span>{children}</label>;
}

const inputCls = "w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] disabled:bg-slate-50 disabled:text-slate-500";

function BigAvatar({ name, url, size }: { name: string; url?: string; size: number }) {
  if (url) return <img src={url} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  return <span className="rounded-full bg-violet-100 text-violet-700 font-bold grid place-items-center shrink-0" style={{ width: size, height: size, fontSize: size * 0.32 }}>
    {name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
  </span>;
}

function PasswordInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cx(inputCls, "pr-11")} />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
    </div>
  );
}

export default function HeadProfile() {
  const { user, setUser } = useAuth();
  const email = user?.email || "";
  const [tab, setTab] = useState<Tab>("personal");
  const [editing, setEditing] = useState(false);
  const [self, setSelf] = useState<Self | null>(null);
  const [twoFa, setTwoFa] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [usageTab, setUsageTab] = useState<"phone" | "mailboxes">("phone");
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [manage2fa, setManage2fa] = useState(false);

  const demo = isDemoCompanyUser(user);
  const defaults: Profile = useMemo(() => demo ? {
    name: user?.name || "", phone: DEMO_PROFILE.phone, jobTitle: DEMO_PROFILE.jobTitle, department: DEMO_PROFILE.department,
    location: DEMO_PROFILE.location, linkedin: DEMO_PROFILE.linkedin, timezone: DEMO_PROFILE.timezone, about: DEMO_PROFILE.about,
  } : {
    name: user?.name || "", phone: "", jobTitle: "Head of SDR", department: "", location: "", linkedin: "",
    timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })(), about: "",
  }, [user?.name, demo]);
  const [profile, setProfile] = useState<Profile>(defaults);

  useEffect(() => {
    if (!email) return;
    try {
      const raw = localStorage.getItem(storeKey(email));
      setProfile(raw ? { ...defaults, ...JSON.parse(raw), name: user?.name || defaults.name } : defaults);
    } catch { setProfile(defaults); }
  }, [email, defaults, user?.name]);

  const flash = (kind: "ok" | "err", text: string) => { setMsg({ kind, text }); setTimeout(() => setMsg(null), 3500); };

  const loadSelf = useCallback(async () => {
    if (!email) return;
    try {
      const [u, s] = await Promise.all([
        fetch(`/api/users?actor=${encodeURIComponent(email)}`, { cache: "no-store" }),
        fetch(`/api/account/security?actor=${encodeURIComponent(email)}`, { cache: "no-store" }),
      ]);
      const uj = await u.json().catch(() => ({}));
      const sj = await s.json().catch(() => ({}));
      const me = (uj.users || []).find((m: { email?: string }) => (m.email || "").toLowerCase() === email.toLowerCase());
      if (me) setSelf({ id: me.id, createdAt: me.createdAt, verified: me.verified });
      if (s.ok) setTwoFa(!!sj.twoFactorEnabled);
    } catch { }
  }, [email]);
  useEffect(() => { void loadSelf(); }, [loadSelf]);

  async function savePhoto(url: string) {
    if (!self?.id || !user) { flash("err", "Could not find your account to update"); return; }
    const r = await fetch("/api/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: email, id: self.id, avatarUrl: url }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { flash("err", j.error || "Could not save that photo"); return; }
    setUser({ ...user, avatarUrl: url });
    flash("ok", url ? "Profile photo updated" : "Profile photo removed");
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { flash("err", "That image is larger than 2MB"); return; }
    try { await savePhoto(await squareDataUrl(file)); } catch { flash("err", "Couldn't read that image"); }
  }

  function saveProfile() {
    try { localStorage.setItem(storeKey(email), JSON.stringify({ ...profile, name: undefined })); } catch { }
    setEditing(false);
    flash("ok", "Profile saved");
  }

  const rules = [
    { label: "At least 8 characters", ok: pw.next.length >= 8 },
    { label: "One uppercase letter (A–Z)", ok: /[A-Z]/.test(pw.next) },
    { label: "One lowercase letter (a–z)", ok: /[a-z]/.test(pw.next) },
    { label: "One number (0–9)", ok: /\d/.test(pw.next) },
    { label: "One special character (!@#$%)", ok: /[^A-Za-z0-9]/.test(pw.next) },
  ];

  async function changePassword() {
    if (!rules.every((r) => r.ok)) { flash("err", "The new password doesn't meet every requirement yet"); return; }
    if (pw.next !== pw.confirm) { flash("err", "The two new passwords don't match"); return; }
    setPwBusy(true);
    try {
      const r = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, currentPassword: pw.current, newPassword: pw.next }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash("err", j.error || "Could not update your password");
      else { flash("ok", "Password updated"); setPw({ current: "", next: "", confirm: "" }); }
    } catch { flash("err", "Network error"); } finally { setPwBusy(false); }
  }

  async function setTwoFactor(on: boolean) {
    const r = await fetch("/api/account/security", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: email, twoFactorEnabled: on }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { flash("err", j.error || "Could not change two-factor authentication"); return; }
    setTwoFa(on);
    setManage2fa(false);
    flash("ok", on ? "Two-factor authentication enabled" : "Two-factor authentication turned off");
  }

  const joinedAt = self?.createdAt || (demo ? DEMO_PROFILE.joined : "");
  const joined = joinedAt ? niceDate(joinedAt, { month: "short", year: "numeric" }) : "—";
  const joinedLong = joinedAt ? niceDate(joinedAt, { month: "long", day: "numeric", year: "numeric" }) : "—";
  const companyName = user?.company?.name || "";
  const verified = self?.verified ?? true;
  const name = user?.name || profile.name || email;

  const TABS: Array<{ key: Tab; label: string; icon: typeof User }> = [
    { key: "personal", label: "Personal Information", icon: User },
    { key: "billing", label: "Account & Billing", icon: CreditCard },
    { key: "security", label: "Security", icon: Lock },
  ];

  return (
    <Page>
      <PageHeader icon={User} title="My Profile" subtitle="Manage your personal information, account settings and preferences." />

      {msg && (
        <div className={cx("fixed bottom-6 right-6 z-[90] rounded-xl px-4 py-3 text-[13.5px] shadow-lg border", msg.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-700")}>{msg.text}</div>
      )}

      <section className="bg-white rounded-2xl border border-slate-200/80 px-8 py-7 mb-5 flex items-center gap-8 flex-wrap">
        <BigAvatar name={name} url={user?.avatarUrl} size={116} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-[30px] font-bold text-slate-900 tracking-tight">{name}</h2>
            <Badge tone="purple">{profile.jobTitle || "Head of SDR"}</Badge>
          </div>
          <div className="mt-3 flex items-center gap-6 flex-wrap text-[14px] text-slate-600">
            <span className="inline-flex items-center gap-2"><Mail size={16} className="text-slate-500" />{email}</span>
            <span className="inline-flex items-center gap-2"><MapPin size={16} className="text-slate-500" />{profile.location}</span>
            {joined && <span className="inline-flex items-center gap-2"><CalendarDays size={16} className="text-slate-500" />Joined {joined}</span>}
          </div>
        </div>
        <Button icon={Pencil} onClick={() => { setTab("personal"); setEditing(true); }}>Edit Profile</Button>
      </section>

      <div className="flex items-center border-b border-slate-200 mb-5 bg-white rounded-t-2xl px-6">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            className={cx("relative inline-flex items-center gap-2.5 px-10 py-4 text-[15px] font-semibold", tab === t.key ? "text-[#C94C1E]" : "text-slate-600 hover:text-slate-900")}>
            <t.icon size={18} />{t.label}
            {tab === t.key && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#C94C1E]" />}
          </button>
        ))}
      </div>

      {tab === "personal" && (
        <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1fr_440px] gap-5">
          <Card title={<span className="text-[20px]">Personal Information</span>} subtitle="Your basic details and contact information."
            action={editing
              ? <div className="flex gap-2"><Button onClick={() => { setEditing(false); setProfile(defaults); }}>Cancel</Button><Button variant="primary" onClick={saveProfile}>Save</Button></div>
              : <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}>
            <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 gap-x-6 gap-y-5 pt-2">
              <Field label="Full Name"><input className={inputCls} value={name} disabled /></Field>
              <Field label="Email Address"><input className={inputCls} value={email} disabled /></Field>
              <Field label="Phone Number">
                <div className="relative"><span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px]">🇮🇳</span>
                  <input className={cx(inputCls, "pl-11")} value={profile.phone} disabled={!editing} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></div>
              </Field>
              <Field label="Job Title"><input className={inputCls} value={profile.jobTitle} disabled={!editing} onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })} /></Field>
              <Field label="Department"><input className={inputCls} value={profile.department} disabled={!editing} onChange={(e) => setProfile({ ...profile, department: e.target.value })} /></Field>
              <Field label="Location">
                <div className="relative"><MapPin size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input className={cx(inputCls, "pl-10")} value={profile.location} disabled={!editing} onChange={(e) => setProfile({ ...profile, location: e.target.value })} /></div>
              </Field>
              <Field label="LinkedIn Profile">
                <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded bg-[#0A66C2] text-white text-[11px] font-bold grid place-items-center">in</span>
                  <input className={cx(inputCls, "pl-10 pr-10")} value={profile.linkedin} disabled={!editing} onChange={(e) => setProfile({ ...profile, linkedin: e.target.value })} />
                  {profile.linkedin && <a href={profile.linkedin} target="_blank" rel="noreferrer" className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500"><ExternalLink size={16} /></a>}</div>
              </Field>
              <Field label="Timezone">
                <select className={inputCls} value={profile.timezone} disabled={!editing} onChange={(e) => setProfile({ ...profile, timezone: e.target.value })}>
                  {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </Field>
              <div className="@min-[620px]:col-span-2">
                <Field label="About Me">
                  <textarea value={profile.about} maxLength={300} disabled={!editing} onChange={(e) => setProfile({ ...profile, about: e.target.value })}
                    className="w-full min-h-[130px] px-3.5 py-3 rounded-xl border border-slate-200 text-[14px] text-slate-800 focus:outline-none focus:border-[#C94C1E] disabled:bg-slate-50 disabled:text-slate-600" />
                </Field>
                <p className="text-right text-[12.5px] text-slate-500 mt-1">{profile.about.length}/300</p>
              </div>
            </div>
          </Card>

          <div className="space-y-5">
            <Card title={<span className="text-[18px]">Profile Photo</span>} subtitle="Update your profile picture.">
              <div className="flex items-center gap-6 pt-2">
                <BigAvatar name={name} url={user?.avatarUrl} size={120} />
                <div className="space-y-3">
                  <Button icon={Upload} onClick={() => fileRef.current?.click()}>Upload New Photo</Button>
                  <p className="text-[12.5px] text-slate-500">JPG, PNG or GIF. Max size 2MB.</p>
                  <Button icon={Trash2} className="text-rose-600 border-rose-200 hover:bg-rose-50" onClick={() => void savePhoto("")}>Remove Photo</Button>
                  <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                </div>
              </div>
            </Card>
            <Card title={<span className="text-[18px]">Professional Details</span>} subtitle="Additional information about your role.">
              <div className="space-y-4 pt-1">
                <div className="flex items-center gap-4">
                  <span className="w-32 text-[13px] text-slate-600">Reporting Manager</span>
                  {demo ? (
                    <>
                      <span className="flex-1 inline-flex items-center gap-3"><Avatar name={DEMO_PROFILE.manager.name} size={38} /><span><span className="block text-[14px] font-medium text-slate-800">{DEMO_PROFILE.manager.name}</span><span className="block text-[12px] text-slate-500">{DEMO_PROFILE.manager.title}</span></span></span>
                      <button type="button" className="w-10 h-10 rounded-xl border border-slate-200 grid place-items-center text-slate-600"><Mail size={16} /></button>
                    </>
                  ) : (
                    <span className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 text-[13.5px] text-slate-400">Not set</span>
                  )}
                </div>
                {[["Team", demo ? DEMO_PROFILE.team : companyName || "—"], ["Employee ID\n(if applicable)", demo ? DEMO_PROFILE.employeeId : "—"]].map(([k, v]) => (
                  <div key={k} className="flex items-center gap-4"><span className="w-32 text-[13px] text-slate-600 whitespace-pre-line">{k}</span><span className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 text-[13.5px] text-slate-700">{v}</span></div>
                ))}
                <div className="flex items-start gap-4"><span className="w-32 text-[13px] text-slate-600 pt-2.5">Work Address</span><span className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 text-[13.5px] text-slate-700 leading-relaxed">{demo ? DEMO_PROFILE.workAddress.map((l) => <span key={l} className="block">{l}</span>) : <span className="text-slate-400">Not set</span>}</span></div>
              </div>
            </Card>
            <Card>
              <div className="flex items-center gap-4">
                <span className="w-12 h-12 rounded-xl bg-slate-100 grid place-items-center text-slate-600"><Calendar size={22} /></span>
                <div className="flex-1"><p className="text-[15px] font-semibold text-slate-900">Account Created</p><p className="text-[13px] text-slate-500">You joined Harvin on {joinedLong}.</p></div>
                <Badge tone="green">Active</Badge>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "billing" && !demo && (
        <div>
          <h3 className="text-[24px] font-bold text-slate-900">Account &amp; Billing</h3>
          <p className="text-[14px] text-slate-500 mb-5">Manage your Harvin subscription, usage and billing details.</p>
          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
            <Card title="Harvin Subscription" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Receipt size={17} /></span>}>
              <div className="rounded-xl border border-slate-200 p-5">
                <p className="text-[13px] text-slate-500">Workspace</p>
                <p className="text-[22px] font-bold text-slate-900 mt-1">{companyName || "Your company"}</p>
                <p className="text-[13px] text-slate-500 mt-2">Plan, seats and invoices are managed by the Harvin team. Write to support@harvin.ai for changes.</p>
              </div>
            </Card>
            <Card title="Usage & Add-ons" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><BarChart3 size={17} /></span>}>
              <p className="text-[13.5px] text-slate-600 mb-4">See the phone numbers and mailboxes connected to your workspace.</p>
              <div className="flex gap-3 flex-wrap"><Button icon={Settings} href="/dialer">Manage Phone Numbers</Button><Button icon={Settings} href="/mailboxes">Manage Mailboxes</Button></div>
            </Card>
            <Card title="Billing History" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><FileText size={17} /></span>}>
              <p className="py-6 text-center text-[13px] text-slate-400">No invoices yet.</p>
            </Card>
            <Card title="Payment Method" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><CreditCard size={17} /></span>}>
              <p className="py-6 text-center text-[13px] text-slate-400">No payment method on file.</p>
            </Card>
          </div>
        </div>
      )}

      {tab === "billing" && demo && (
        <div>
          <h3 className="text-[24px] font-bold text-slate-900">Account &amp; Billing</h3>
          <p className="text-[14px] text-slate-500 mb-5">Manage your Harvin subscription, usage and billing details.</p>
          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.45fr_1fr] gap-5">
            <Card title="Harvin Subscription" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Receipt size={17} /></span>}>
              <div className="grid grid-cols-1 @min-[820px]:grid-cols-[1.3fr_1fr] gap-5">
                <div className="rounded-xl border border-slate-200 p-5">
                  <div className="flex items-start justify-between"><div><p className="text-[13px] text-slate-500">Current Plan</p><p className="text-[24px] font-bold text-slate-900 mt-1">{DEMO_BILLING.plan}</p><p className="text-[13px] text-slate-500 mt-1">{DEMO_BILLING.blurb}</p></div><Badge tone="green">Active</Badge></div>
                  <div className="grid grid-cols-3 gap-3 border-t border-slate-100 mt-5 pt-4">
                    {[[DEMO_BILLING.price, "Plan cost"], [DEMO_BILLING.cycle, "Billing cycle"], [DEMO_BILLING.nextBilling, "Next billing date"]].map(([v, k]) => (
                      <div key={k}><p className="text-[15px] font-semibold text-slate-900">{v}</p><p className="text-[12.5px] text-slate-500">{k}</p></div>
                    ))}
                  </div>
                  <div className="flex gap-3 mt-5"><Button variant="primary" icon={Settings}>Manage Subscription</Button><Button icon={FileText}>View Invoices</Button></div>
                </div>
                <div className="rounded-xl bg-slate-50 p-5">
                  <p className="text-[14px] font-semibold text-slate-900 mb-3">Plan includes</p>
                  <ul className="space-y-2.5">{DEMO_BILLING.includes.map((f) => <li key={f} className="flex items-center gap-2.5 text-[13.5px] text-slate-700"><CheckCircle2 size={16} className="text-emerald-500" />{f}</li>)}</ul>
                  <button type="button" className="mt-4 text-[13.5px] font-semibold text-blue-600">View all features →</button>
                </div>
              </div>
            </Card>
            <Card title="Usage & Add-ons" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><BarChart3 size={17} /></span>}>
              <div className="inline-flex rounded-xl border border-slate-200 p-1 mb-4">
                {(["phone", "mailboxes"] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setUsageTab(k)} className={cx("px-5 py-2 rounded-lg text-[13.5px] font-semibold", usageTab === k ? "bg-[#FEF3EE] text-[#C94C1E] border-b-2 border-[#C94C1E]" : "text-slate-600")}>
                    {k === "phone" ? "Phone Numbers" : "Mailboxes"}
                  </button>
                ))}
              </div>
              {(() => {
                const u = usageTab === "phone" ? DEMO_BILLING.phone : DEMO_BILLING.mailboxes;
                const noun = usageTab === "phone" ? "Phone Numbers" : "Mailboxes";
                return (
                  <>
                    <div className="grid grid-cols-2 border-b border-slate-100 pb-4">
                      <div><p className="text-[13px] text-slate-500">{noun} Purchased</p><p className="text-[26px] font-bold text-slate-900">{u.purchased}</p></div>
                      <div className="border-l border-slate-100 pl-5"><p className="text-[13px] text-slate-500">Active {usageTab === "phone" ? "Numbers" : "Mailboxes"}</p><p className="text-[26px] font-bold text-slate-900 inline-flex items-center gap-3">{u.active}<Badge tone="green">{u.available} available</Badge></p></div>
                    </div>
                    <div className="grid grid-cols-3 gap-3 pt-4">
                      {[[usageTab === "phone" ? "Calling credits included" : "Sending included", u.credits], ["Used this month", u.used], [usageTab === "phone" ? "Additional numbers" : "Additional mailboxes", u.extra]].map(([k, v]) => (
                        <div key={k}><p className="text-[12.5px] text-slate-500">{k}</p><p className="text-[14px] font-semibold text-slate-900 mt-1">{v}</p></div>
                      ))}
                    </div>
                    <Button icon={Settings} className="mt-5" href={usageTab === "phone" ? "/dialer" : "/mailboxes"}>Manage {noun}</Button>
                  </>
                );
              })()}
            </Card>
            <Card title="Billing History" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><FileText size={17} /></span>} action={<button type="button" className="text-[13.5px] font-semibold text-blue-600">View All →</button>}>
              <table className="w-full text-[13.5px]">
                <thead><tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50"><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Description</th><th className="px-3 py-2.5">Amount</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Invoice</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {DEMO_BILLING.history.map((h) => (
                    <tr key={h.date}><td className="px-3 py-3">{h.date}</td><td className="px-3 py-3">{h.desc}</td><td className="px-3 py-3">{h.amount}</td><td className="px-3 py-3"><Badge tone="green">Paid</Badge></td><td className="px-3 py-3"><button type="button" className="text-blue-600 underline underline-offset-2">View</button></td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="Payment Method" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><CreditCard size={17} /></span>}>
              <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
                <span className="w-16 h-12 rounded-xl bg-slate-100 grid place-items-center"><span className="flex -space-x-2"><span className="w-6 h-6 rounded-full bg-[#EB001B]" /><span className="w-6 h-6 rounded-full bg-[#F79E1B] opacity-90" /></span></span>
                <div className="flex-1"><p className="text-[16px] font-semibold text-slate-900">•••• {DEMO_BILLING.card.last4}</p><p className="text-[13px] text-slate-500">Expires {DEMO_BILLING.card.expires}</p></div>
                <Button>Update</Button>
              </div>
              <div className="flex items-start gap-4 pt-4">
                <MapPin size={20} className="text-slate-500 mt-0.5" />
                <div className="flex-1"><p className="text-[14px] font-semibold text-slate-900">Billing Address</p><p className="text-[13.5px] text-slate-600 leading-relaxed">{name}<br />{DEMO_BILLING.address.map((l) => <span key={l} className="block">{l}</span>)}</p></div>
                <Button>Edit</Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "security" && (
        <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.5fr_1fr] gap-5 items-start">
          <div className="space-y-5">
            <Card>
              <div className="flex items-start gap-4 mb-5">
                <span className="w-12 h-12 rounded-xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Lock size={21} /></span>
                <div><p className="text-[18px] font-bold text-slate-900">Change Password</p><p className="text-[13.5px] text-slate-500">Update your password to keep your account secure.</p></div>
              </div>
              <div className="grid grid-cols-1 @min-[820px]:grid-cols-[1.4fr_1fr] gap-6">
                <div className="space-y-4">
                  <Field label="Current Password"><PasswordInput value={pw.current} onChange={(v) => setPw({ ...pw, current: v })} placeholder="Enter current password" /></Field>
                  <Field label="New Password"><PasswordInput value={pw.next} onChange={(v) => setPw({ ...pw, next: v })} placeholder="Enter new password" /></Field>
                  <Field label="Confirm New Password"><PasswordInput value={pw.confirm} onChange={(v) => setPw({ ...pw, confirm: v })} placeholder="Confirm new password" /></Field>
                  <Button variant="primary" onClick={() => void changePassword()}>{pwBusy ? "Updating…" : "Update Password"}</Button>
                </div>
                <div className="rounded-xl bg-slate-50 p-5 h-fit">
                  <p className="text-[14px] font-semibold text-slate-900 mb-3">Password Requirements</p>
                  <ul className="space-y-3">{rules.map((r) => (
                    <li key={r.label} className={cx("flex items-center gap-2.5 text-[13.5px]", r.ok ? "text-emerald-700" : "text-slate-600")}><CircleCheck size={17} className={r.ok ? "text-emerald-500" : "text-slate-400"} />{r.label}</li>
                  ))}</ul>
                </div>
              </div>
            </Card>
            <Card>
              <div className="flex items-start gap-4">
                <span className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 grid place-items-center"><Mail size={21} /></span>
                <div className="flex-1">
                  <p className="text-[18px] font-bold text-slate-900">Email Verification</p>
                  <p className="text-[13.5px] text-slate-500">{verified ? "Your email address is verified." : "Your email address isn't verified yet."}</p>
                  <div className="mt-4 flex items-center gap-3"><span className="text-[15px] font-semibold text-slate-900">{email}</span>{verified ? <Badge tone="green"><CheckCircle2 size={13} /> Verified</Badge> : <Badge tone="amber">Pending</Badge>}</div>
                  {verified && joinedLong && <p className="text-[12.5px] text-slate-500 mt-1">Verified on {joinedLong}</p>}
                </div>
                <Button onClick={() => flash("ok", `Verification email sent to ${email}`)}>Resend Verification Email</Button>
              </div>
            </Card>
            <Card>
              <div className="flex items-center gap-4">
                <span className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 grid place-items-center"><Trash2 size={21} /></span>
                <div className="flex-1"><p className="text-[18px] font-bold text-slate-900">Delete Account</p><p className="text-[13.5px] text-slate-500">Permanently delete your account and all associated data. This action cannot be undone.</p></div>
                <button type="button" onClick={() => setConfirmDelete(true)} className="h-11 px-6 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-[14px] font-semibold">Delete Account</button>
              </div>
              {confirmDelete && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-[13.5px] text-rose-800 flex items-center gap-3">
                  <span className="flex-1">You are this workspace&apos;s Head of SDR. Make someone else Head of SDR in Team Settings first, then ask them to remove your account.</span>
                  <Button onClick={() => setConfirmDelete(false)}>Got it</Button>
                </div>
              )}
            </Card>
          </div>
          <Card>
            <div className="flex items-start gap-4">
              <span className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center"><ShieldCheck size={22} /></span>
              <div><p className="text-[18px] font-bold text-slate-900">Two-Factor Authentication (2FA)</p><p className="text-[13.5px] text-slate-500">Add an extra layer of security to your account.</p></div>
            </div>
            <div className="mt-6 flex items-center gap-4">
              <span className={cx("w-3 h-3 rounded-full", twoFa ? "bg-emerald-500" : "bg-slate-300")} />
              <div className="flex-1"><p className={cx("text-[16px] font-semibold", twoFa ? "text-emerald-600" : "text-slate-600")}>{twoFa === null ? "Checking…" : twoFa ? "Enabled" : "Disabled"}</p><p className="text-[13px] text-slate-500">{twoFa ? "Your account is protected with 2FA." : "Sign-in only asks for your password."}</p></div>
              <Button onClick={() => setManage2fa((m) => !m)}>Manage 2FA</Button>
            </div>
            {manage2fa && twoFa !== null && (
              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-[13.5px] text-slate-700">
                <p>{twoFa ? "Turning this off means signing in only asks for your password." : "When on, every sign-in also asks for a code we email to you."}</p>
                <div className="mt-3 flex gap-2"><Button variant="primary" onClick={() => void setTwoFactor(!twoFa)}>{twoFa ? "Turn off 2FA" : "Turn on 2FA"}</Button><Button onClick={() => setManage2fa(false)}>Cancel</Button></div>
              </div>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
