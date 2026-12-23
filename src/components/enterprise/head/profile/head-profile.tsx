"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Eye, EyeOff, ExternalLink, Upload } from "lucide-react";
import { Page, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { useAuth } from "@/lib/auth-context";
import { useSearchParams } from "next/navigation";
import { DEMO_PROFILE } from "@/lib/enterprise/head-demo-ops";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import AccountBilling from "@/components/enterprise/billing/account-billing";

type Tab = "personal" | "billing" | "security";
type Profile = {
  phone: string; jobTitle: string; department: string; location: string; linkedinUrl: string; timezone: string; about: string;
  team: string; managerName: string; employeeId: string; workAddress: string;
};
type Self = { id: string; createdAt?: string; verified?: boolean };
type Loaded = { entRole: string; createdAt: string; teammates: string[] };

const EMPTY_PROFILE: Profile = { phone: "", jobTitle: "", department: "", location: "", linkedinUrl: "", timezone: "", about: "", team: "", managerName: "", employeeId: "", workAddress: "" };
const SAMPLE_PROFILE: Profile = {
  phone: DEMO_PROFILE.phone, jobTitle: DEMO_PROFILE.jobTitle, department: DEMO_PROFILE.department, location: DEMO_PROFILE.location,
  linkedinUrl: DEMO_PROFILE.linkedin, timezone: DEMO_PROFILE.timezone, about: DEMO_PROFILE.about, team: DEMO_PROFILE.team,
  managerName: `${DEMO_PROFILE.manager.name} · ${DEMO_PROFILE.manager.title}`, employeeId: DEMO_PROFILE.employeeId, workAddress: DEMO_PROFILE.workAddress.join(", "),
};
const KEYS = Object.keys(EMPTY_PROFILE) as Array<keyof Profile>;
const ROLE_NAMES: Record<string, string> = { ent_admin: "Admin", sdr: "Member", ae: "Account Executive" };

const TIMEZONES = [
  "(GMT+05:30) India Standard Time", "(GMT+00:00) Greenwich Mean Time", "(GMT+01:00) Central European Time",
  "(GMT+04:00) Gulf Standard Time", "(GMT+08:00) Singapore Time", "(GMT-05:00) Eastern Time", "(GMT-08:00) Pacific Time",
];

function storeKey(email: string): string { return `harvin_profile_${email.toLowerCase()}`; }

function guessTimezone(): string {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    return /Kolkata|Calcutta/.test(z) ? TIMEZONES[0] : z;
  } catch { return ""; }
}

function browserDraft(email: string): Partial<Profile> {
  try {
    const raw = JSON.parse(localStorage.getItem(storeKey(email)) || "{}") as Record<string, unknown>;
    const old: Record<string, unknown> = { ...raw, linkedinUrl: raw.linkedin };
    const out: Partial<Profile> = {};
    for (const k of KEYS) {
      const v = old[k];
      if (k !== "timezone" && typeof v === "string" && v.trim() && v !== SAMPLE_PROFILE[k]) out[k] = v;
    }
    return out;
  } catch { return {}; }
}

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

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-slate-700 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block mt-1.5 text-[12px] text-slate-500">{hint}</span>}
    </label>
  );
}

const inputCls = "w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[var(--focus)] focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-slate-50 disabled:text-slate-500";
const btnCls = "inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primaryCls = "inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-[13px] font-semibold text-white hover:bg-[#7A2833] disabled:opacity-50";

function Section({ title, description, children, last }: { title: string; description?: string; children: React.ReactNode; last?: boolean }) {
  return (
    <section className={cx("grid grid-cols-1 @min-[900px]:grid-cols-[280px_minmax(0,1fr)] gap-x-10 gap-y-4 px-7 py-7", !last && "border-b border-slate-200")}>
      <div>
        <h3 className="text-[14.5px] font-semibold text-slate-900">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{description}</p>}
      </div>
      <div className="min-w-0 max-w-[720px]">{children}</div>
    </section>
  );
}

function ManagerInput({ value, onChange, people, disabled }: { value: string; onChange: (v: string) => void; people: string[]; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const hits = people.filter((p) => p.toLowerCase() !== q && p.toLowerCase().includes(q)).slice(0, 8);
  return (
    <div className="relative">
      <input className={inputCls} value={value} maxLength={120} disabled={disabled} placeholder="Pick a teammate or type a name" autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
      {open && hits.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {hits.map((p, i) => (
            <button key={`${p}-${i}`} type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); onChange(p); setOpen(false); }}
              className="block w-full truncate px-3 py-2 text-left text-[13.5px] text-slate-800 hover:bg-slate-50">{p}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function BigAvatar({ name, url, size }: { name: string; url?: string; size: number }) {
  if (url) return <img src={url} alt="" width={size} height={size} className="rounded-full object-cover shrink-0 border border-slate-200" style={{ width: size, height: size }} />;
  return <span className="rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold grid place-items-center shrink-0" style={{ width: size, height: size, fontSize: size * 0.34 }}>
    {name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
  </span>;
}

function PasswordInput({ value, onChange, placeholder, autoComplete }: { value: string; onChange: (v: string) => void; placeholder: string; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? "text" : "password"} value={value} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cx(inputCls, "pr-10")} />
      <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    </div>
  );
}

export default function HeadProfile() {
  const { user, setUser } = useAuth();
  const email = user?.email || "";
  const viewing = !!user?.impersonating;
  const shown = (viewing && user?.viewedEmail) || email;
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (["personal", "billing", "security"].includes(params.get("tab") || "") ? params.get("tab") as Tab : "personal"));
  const [self, setSelf] = useState<Self | null>(null);
  const [twoFa, setTwoFa] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const demo = isDemoCompanyUser(user);
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [saved, setSaved] = useState<Profile>(EMPTY_PROFILE);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!email) return;
    setLoadFailed(false);
    try {
      const r = await fetch(`/api/enterprise/profile?actor=${encodeURIComponent(email)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.profile) { setLoadFailed(true); return; }
      const base = { ...EMPTY_PROFILE };
      for (const k of KEYS) base[k] = String(j.profile[k] || (demo ? SAMPLE_PROFILE[k] : ""));
      base.timezone = base.timezone || (viewing ? "" : guessTimezone());
      const draft = viewing ? {} : browserDraft(shown);
      const next = { ...base };
      for (const k of KEYS) if (!base[k] && draft[k]) next[k] = draft[k] as string;
      setSaved(base); setProfile(next);
      setLoaded({ entRole: String(j.entRole || ""), createdAt: String(j.createdAt || ""), teammates: Array.isArray(j.teammates) ? j.teammates : [] });
    } catch { setLoadFailed(true); }
  }, [email, shown, viewing, demo]);
  useEffect(() => { void loadProfile(); }, [loadProfile]);

  const flash = (kind: "ok" | "err", text: string) => { setMsg({ kind, text }); setTimeout(() => setMsg(null), 3500); };

  const loadSelf = useCallback(async () => {
    if (!email) return;
    try {
      const [u, s] = await Promise.all([
        fetch(`/api/users?actor=${encodeURIComponent(email)}`, { cache: "no-store" }),
        viewing ? Promise.resolve(new Response("{}")) : fetch(`/api/account/security?actor=${encodeURIComponent(email)}`, { cache: "no-store" }),
      ]);
      const uj = await u.json().catch(() => ({}));
      const sj = await s.json().catch(() => ({}));
      const me = (uj.users || []).find((m: { email?: string }) => (m.email || "").toLowerCase() === shown.toLowerCase());
      if (me) setSelf({ id: me.id, createdAt: me.createdAt, verified: me.verified });
      if (s.ok && !viewing) setTwoFa(!!sj.twoFactorEnabled);
    } catch { }
  }, [email, shown, viewing]);
  useEffect(() => { void loadSelf(); }, [loadSelf]);

  async function savePhoto(url: string) {
    if (!self?.id || !user) { flash("err", "Couldn't find your account. Refresh and try again."); return; }
    const r = await fetch("/api/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: email, id: self.id, avatarUrl: url }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { flash("err", j.error || "Couldn't save this photo. Try again."); return; }
    setUser({ ...user, avatarUrl: url });
    flash("ok", url ? "Profile photo updated." : "Profile photo removed.");
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { flash("err", "This image is larger than 2 MB. Choose a smaller file."); return; }
    try { await savePhoto(await squareDataUrl(file)); } catch { flash("err", "Couldn't read this image. Try another file."); }
  }

  async function saveProfile() {
    const sent = profile;
    const changes = Object.fromEntries(KEYS.filter((k) => sent[k] !== saved[k]).map((k) => [k, sent[k]]));
    setSaving(true);
    try {
      const r = await fetch("/api/enterprise/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: email, ...changes }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash("err", j.error || "Couldn't save your profile. Try again."); return; }
      const next = { ...sent, ...j.profile } as Profile;
      setSaved(next); setProfile(next);
      try { localStorage.removeItem(storeKey(shown)); } catch { }
      flash("ok", "Profile saved.");
    } catch { flash("err", "Couldn't connect. Nothing was saved."); } finally { setSaving(false); }
  }

  function discard() {
    try { localStorage.removeItem(storeKey(shown)); } catch { }
    setProfile(saved);
  }

  const rules = [
    { label: "At least 8 characters", ok: pw.next.length >= 8 },
    { label: "One uppercase letter (A–Z)", ok: /[A-Z]/.test(pw.next) },
    { label: "One lowercase letter (a–z)", ok: /[a-z]/.test(pw.next) },
    { label: "One number (0–9)", ok: /\d/.test(pw.next) },
    { label: "One special character (!@#$%)", ok: /[^A-Za-z0-9]/.test(pw.next) },
  ];

  async function changePassword() {
    if (viewing) { flash("err", "You're viewing this workspace as another user. Only they can change their password."); return; }
    if (!rules.every((r) => r.ok)) { flash("err", "Your new password doesn't meet all requirements."); return; }
    if (pw.next !== pw.confirm) { flash("err", "The new passwords don't match."); return; }
    setPwBusy(true);
    try {
      const r = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, currentPassword: pw.current, newPassword: pw.next }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash("err", j.error || "Couldn't update your password. Try again.");
      else { flash("ok", "Password updated."); setPw({ current: "", next: "", confirm: "" }); }
    } catch { flash("err", "Couldn't connect. Try again."); } finally { setPwBusy(false); }
  }

  async function setTwoFactor(on: boolean) {
    if (viewing) { flash("err", "You're viewing this workspace as another user. Only they can change their 2FA settings."); return; }
    setTwoFaBusy(true);
    try {
      const r = await fetch("/api/account/security", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: email, twoFactorEnabled: on }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash("err", j.error || "Couldn't update two-step sign-in. Try again."); return; }
      setTwoFa(on);
      flash("ok", on ? "Two-step sign-in is on." : "Two-step sign-in is off.");
    } catch { flash("err", "Couldn't connect. Try again."); } finally { setTwoFaBusy(false); }
  }

  const joinedAt = loaded?.createdAt || self?.createdAt || "";
  const joinedLong = joinedAt ? niceDate(joinedAt, { month: "long", day: "numeric", year: "numeric" }) : "";
  const locked = !loaded || viewing || saving;
  const verified = self?.verified ?? true;
  const name = user?.name || shown;
  const dirty = KEYS.some((k) => profile[k] !== saved[k]);
  const set = (k: keyof Profile) => (e: { target: { value: string } }) => setProfile({ ...profile, [k]: e.target.value });

  const TABS: Array<{ key: Tab; label: string }> = [
    { key: "personal", label: "General" },
    { key: "billing", label: "Account & billing" },
    { key: "security", label: "Security" },
  ];

  return (
    <Page>
      <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Profile</h1>
        <HeadCorner />
      </div>

      <div role="tablist" className="flex items-end gap-6 border-b border-slate-200 mb-5">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={cx("relative pb-2.5 text-[14px] font-medium transition-colors", tab === t.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {t.label}
            {tab === t.key && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full bg-[var(--select)]" />}
          </button>
        ))}
      </div>

      {msg && (
        <div role="status" className="fixed bottom-6 right-6 z-[90] inline-flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-[13px] text-slate-800 shadow-lg">
          <span className={cx("w-1.5 h-1.5 rounded-full", msg.kind === "ok" ? "bg-emerald-500" : "bg-rose-500")} />{msg.text}
        </div>
      )}

      {tab === "personal" && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <Section title="Profile photo" description="Shown to your team across Harvin.">
            <div className="flex items-center gap-5">
              <BigAvatar name={name} url={user?.avatarUrl} size={64} />
              <div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => fileRef.current?.click()} className={btnCls}><Upload size={15} />Upload photo</button>
                  {user?.avatarUrl && <button type="button" onClick={() => void savePhoto("")} className="h-9 px-3 rounded-lg text-[13px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-50">Remove</button>}
                </div>
                <p className="mt-2 text-[12px] text-slate-500">JPG, PNG or GIF. Maximum 2 MB.</p>
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </Section>

          {loadFailed && (
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-7 py-3.5 text-[13px] text-slate-700">
              <span>Couldn&apos;t load your saved details.</span>
              <button type="button" onClick={() => void loadProfile()} className={btnCls}>Try again</button>
            </div>
          )}

          <Section title="Personal information" description="Your name and email come from your sign-in and can't be changed here.">
            <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 gap-x-5 gap-y-4">
              <Field label="Full name"><input className={inputCls} value={name} disabled /></Field>
              <Field label="Email address"><input className={inputCls} value={shown} disabled /></Field>
              <Field label="Phone number"><input className={inputCls} value={profile.phone} onChange={set("phone")} disabled={locked} maxLength={30} placeholder="+91 98765 43210" inputMode="tel" autoComplete="tel" /></Field>
              <Field label="Job title"><input className={inputCls} value={profile.jobTitle} onChange={set("jobTitle")} disabled={locked} maxLength={80} placeholder="e.g. Head of Sales" /></Field>
              <Field label="Department"><input className={inputCls} value={profile.department} onChange={set("department")} disabled={locked} maxLength={80} placeholder="e.g. Sales" /></Field>
              <Field label="Location"><input className={inputCls} value={profile.location} onChange={set("location")} disabled={locked} maxLength={80} placeholder="e.g. Bengaluru, India" /></Field>
              <Field label="LinkedIn profile">
                <div className="relative">
                  <input className={cx(inputCls, profile.linkedinUrl && "pr-9")} value={profile.linkedinUrl} onChange={set("linkedinUrl")} disabled={locked} maxLength={200} placeholder="linkedin.com/in/your-name" />
                  {/^https?:\/\//.test(profile.linkedinUrl) && <a href={profile.linkedinUrl} target="_blank" rel="noreferrer" aria-label="Open LinkedIn profile" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"><ExternalLink size={15} /></a>}
                </div>
              </Field>
              <Field label="Time zone">
                <select className={inputCls} value={profile.timezone} onChange={set("timezone")} disabled={locked}>
                  {!TIMEZONES.includes(profile.timezone) && profile.timezone && <option value={profile.timezone}>{profile.timezone}</option>}
                  {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </Field>
              <div className="@min-[620px]:col-span-2">
                <Field label="About">
                  <textarea value={profile.about} maxLength={300} onChange={set("about")} disabled={locked} placeholder="A short note about you and your role"
                    className="w-full min-h-[96px] px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[var(--focus)] focus:ring-2 focus:ring-[var(--focus-ring)]" />
                </Field>
                <p className="text-right text-[12px] text-slate-400 mt-1 tabular-nums">{profile.about.length}/300</p>
              </div>
            </div>
          </Section>

          <Section title="Workspace" description="Your team and where you work. Your role and join date can't be changed here." last>
            <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 gap-x-5 gap-y-4">
              <Field label="Team"><input className={inputCls} value={profile.team} onChange={set("team")} disabled={locked} maxLength={80} placeholder="e.g. Enterprise sales" /></Field>
              <Field label="Reporting manager"><ManagerInput value={profile.managerName} onChange={(v) => setProfile((p) => ({ ...p, managerName: v }))} people={loaded?.teammates || []} disabled={locked} /></Field>
              <Field label="Employee ID"><input className={inputCls} value={profile.employeeId} onChange={set("employeeId")} disabled={locked} maxLength={40} placeholder="e.g. EMP-001" /></Field>
              <Field label="Work address"><input className={inputCls} value={profile.workAddress} onChange={set("workAddress")} disabled={locked} maxLength={200} placeholder="e.g. Office, street, city" /></Field>
              <Field label="Role"><input className={inputCls} value={loaded ? ROLE_NAMES[loaded.entRole] || "Member" : ""} disabled /></Field>
              <Field label="Member since"><input className={inputCls} value={joinedLong} disabled /></Field>
            </div>
          </Section>

          {dirty && (
            <div className="sticky bottom-0 flex items-center justify-end gap-2 rounded-b-xl border-t border-slate-200 bg-white px-7 py-3.5">
              <span className="mr-auto text-[12.5px] text-slate-500">You have unsaved changes.</span>
              <button type="button" onClick={discard} disabled={saving} className={btnCls}>Discard</button>
              <button type="button" onClick={() => void saveProfile()} disabled={saving} className={primaryCls}>{saving ? "Saving…" : "Save changes"}</button>
            </div>
          )}
        </div>
      )}

      {tab === "billing" && <AccountBilling actor={email} fallbackName={user?.name || ""} initialView={params.get("view") === "plans" ? "plans" : "overview"} />}

      {tab === "security" && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <Section title="Password" description="Use a password you don't use anywhere else.">
            <div className="grid grid-cols-1 @min-[760px]:grid-cols-[minmax(0,1fr)_240px] gap-6">
              <div className="space-y-4">
                <Field label="Current password"><PasswordInput value={pw.current} onChange={(v) => setPw({ ...pw, current: v })} placeholder="Current password" autoComplete="current-password" /></Field>
                <Field label="New password"><PasswordInput value={pw.next} onChange={(v) => setPw({ ...pw, next: v })} placeholder="New password" autoComplete="new-password" /></Field>
                <Field label="Confirm new password"><PasswordInput value={pw.confirm} onChange={(v) => setPw({ ...pw, confirm: v })} placeholder="Repeat new password" autoComplete="new-password" /></Field>
                {pw.confirm && pw.next !== pw.confirm && <p className="text-[12.5px] text-rose-600">The new passwords don&apos;t match.</p>}
                <button type="button" disabled={pwBusy || !pw.current || !pw.next} onClick={() => void changePassword()} className={primaryCls}>{pwBusy ? "Updating…" : "Update password"}</button>
              </div>
              <div>
                <p className="text-[12.5px] font-medium text-slate-700 mb-2.5">Your new password needs</p>
                <ul className="space-y-2">{rules.map((r) => (
                  <li key={r.label} className={cx("flex items-center gap-2 text-[12.5px]", r.ok ? "text-slate-800" : "text-slate-500")}>
                    <Check size={14} className={r.ok ? "text-slate-800" : "text-slate-300"} />{r.label}
                  </li>
                ))}</ul>
              </div>
            </div>
          </Section>

          <Section title="Two-step sign-in" description="Ask for a code sent to your email each time you sign in.">
            <div className="flex items-center justify-between gap-6 rounded-lg border border-slate-200 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-slate-900">{viewing ? "Only this user can see this setting" : twoFa === null ? "Checking…" : twoFa ? "On" : "Off"}</p>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{twoFa ? "Signing in needs your password and a code from your email." : "Signing in needs only your password."}</p>
              </div>
              {!viewing && twoFa !== null && (
                <button type="button" role="switch" aria-checked={twoFa} aria-label="Two-step sign-in" disabled={twoFaBusy} onClick={() => void setTwoFactor(!twoFa)}
                  className={cx("relative w-10 h-[22px] shrink-0 rounded-full transition-colors disabled:opacity-50", twoFa ? "bg-[var(--select-fill)] ring-1 ring-[var(--select-border)]" : "bg-slate-200")}>
                  <span className={cx("absolute top-[3px] w-4 h-4 rounded-full bg-white shadow transition-all", twoFa ? "left-[21px]" : "left-[3px]")} />
                </button>
              )}
            </div>
          </Section>

          <Section title="Email address" description="Where we send sign-in codes and account notices.">
            <div className="flex items-center justify-between gap-6 rounded-lg border border-slate-200 px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-slate-900 truncate">{shown}</p>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{verified ? (joinedAt ? `Verified · ${joinedLong}` : "Verified") : "Not verified yet"}</p>
              </div>
              <span className="inline-flex items-center h-6 px-2 rounded-md border border-slate-200 text-[12px] font-medium text-slate-600">{verified ? "Verified" : "Pending"}</span>
            </div>
          </Section>

          <Section title="Delete account" description="Remove your access to this workspace." last>
            <div className="flex items-center justify-between gap-6">
              <p className="text-[13px] text-slate-600">Deleting your account removes your sign-in. Lists and data you created stay with your team.</p>
              <button type="button" onClick={() => setConfirmDelete(true)} className="shrink-0 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-rose-600 hover:bg-rose-50 hover:border-rose-200">Delete account</button>
            </div>
            {confirmDelete && (
              <div className="mt-4 flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-700">
                <span className="flex-1">You can&apos;t delete your own account. Ask another admin to remove you in Users and teams. If you&apos;re the only admin, invite another admin first.</span>
                <button type="button" onClick={() => setConfirmDelete(false)} className={btnCls}>Got it</button>
              </div>
            )}
          </Section>
        </div>
      )}
    </Page>
  );
}
