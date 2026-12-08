"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Eye, Globe, Loader2, MapPin, Pencil, Upload } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { useAuth } from "@/lib/auth-context";
import { Dropdown, ErrorText, inputCls } from "@/components/enterprise/sdr/meetings/ui";
import { COUNTRY_CODES, DATE_FORMAT_OPTIONS, LANGUAGE_OPTIONS, TIMEZONE_OPTIONS } from "@/lib/enterprise/sdr-demo-profile";
import { squareDataUrl, type ProfileData } from "@/components/enterprise/sdr/profile/profile-types";

type Draft = { name: string; phone: string; phoneCountry: string; timezone: string; jobTitle: string; location: string; about: string };

const ABOUT_MAX = 300;

function draftOf(p: ProfileData): Draft {
  return { name: p.name, phone: p.phone, phoneCountry: p.phoneCountry || "+91", timezone: p.timezone || guessTimezone(), jobTitle: p.jobTitle, location: p.location, about: p.about };
}

function guessTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === "Asia/Kolkata" || zone === "Asia/Calcutta") return TIMEZONE_OPTIONS[0];
  } catch { }
  return "";
}

export function BigAvatar({ name, url, size }: { name: string; url?: string; size: number }) {
  if (url) return <img src={url} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  const init = name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "?";
  return <span className="rounded-full bg-[#E5487A] text-white font-semibold grid place-items-center shrink-0" style={{ width: size, height: size, fontSize: size * 0.34 }}>{init}</span>;
}

function Label({ children, optional }: { children: React.ReactNode; optional?: boolean }) {
  return <span className="block text-[14px] font-semibold text-slate-800 mb-2">{children}{optional && <span className="font-normal text-slate-500"> (optional)</span>}</span>;
}

export default function PersonalTab({ profile, actor, readOnly, onSaved, toast }: {
  profile: ProfileData; actor: string; readOnly: boolean; onSaved: (p: Partial<ProfileData>) => void; toast: (k: "ok" | "err", t: string) => void;
}) {
  const { user, setUser } = useAuth();
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [prefs, setPrefs] = useState({ language: profile.language, dateFormat: profile.dateFormat });
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setPrefs({ language: profile.language, dateFormat: profile.dateFormat }); }, [profile.language, profile.dateFormat]);

  const base = useMemo(() => draftOf(profile), [profile]);
  const dirty = (Object.keys(draft) as Array<keyof Draft>).some((k) => (draft[k] || "") !== (base[k] || ""));

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  async function patch(body: Record<string, unknown>): Promise<boolean> {
    try {
      const r = await fetch("/api/sdr/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast("err", j.error || "Couldn't save your changes. Try again."); return false; }
      return true;
    } catch {
      toast("err", "Network error. Nothing was saved.");
      return false;
    }
  }

  async function save() {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!draft.name.trim()) e.name = "Enter your full name";
    if (draft.phone.trim() && !/^[0-9 ()-]{4,20}$/.test(draft.phone.trim())) e.phone = "Use digits only. Spaces and dashes are allowed.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    const body = { ...draft, name: draft.name.trim(), phone: draft.phone.trim(), jobTitle: draft.jobTitle.trim(), location: draft.location.trim(), about: draft.about.trim() };
    const ok = await patch(body);
    setSaving(false);
    if (!ok) return;
    onSaved(body);
    if (user && !readOnly && body.name !== user.name && user.email.toLowerCase() === profile.email.toLowerCase()) setUser({ ...user, name: body.name });
    toast("ok", "Profile saved.");
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) { toast("err", "Choose a JPG or PNG image."); return; }
    if (file.size > 2 * 1024 * 1024) { toast("err", "That image is larger than 2 MB."); return; }
    setPhotoBusy(true);
    try {
      const url = await squareDataUrl(file);
      if (await patch({ avatarUrl: url })) {
        onSaved({ avatarUrl: url });
        if (user && user.email.toLowerCase() === profile.email.toLowerCase()) setUser({ ...user, avatarUrl: url });
        toast("ok", "Profile photo updated.");
      }
    } catch {
      toast("err", "Couldn't read that image. Try another file.");
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    if (await patch({ avatarUrl: "" })) {
      onSaved({ avatarUrl: "" });
      if (user && user.email.toLowerCase() === profile.email.toLowerCase()) setUser({ ...user, avatarUrl: "" });
      toast("ok", "Profile photo removed.");
    }
    setPhotoBusy(false);
  }

  async function savePref(key: "language" | "dateFormat", value: string) {
    if (readOnly) { toast("err", "Only the SDR can change these preferences."); return; }
    const prev = prefs[key];
    setPrefs((p) => ({ ...p, [key]: value }));
    if (await patch({ [key]: value })) { onSaved({ [key]: value }); toast("ok", "Preferences saved."); }
    else setPrefs((p) => ({ ...p, [key]: prev }));
  }

  const previewName = draft.name.trim() || profile.email;
  const country = COUNTRY_CODES.find((c) => c.code === draft.phoneCountry) || COUNTRY_CODES[0];
  const tzOptions = Array.from(new Set([...(draft.timezone ? [draft.timezone] : []), ...TIMEZONE_OPTIONS]));
  const card = "bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";

  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-5 items-start">
      <section className={cx(card, "px-7 py-6")}>
        <h2 className="text-[22px] font-bold text-slate-900">Personal information</h2>
        <p className="text-[14.5px] text-slate-500 mt-1">Update your details and how you appear in Harvin.</p>

        <div className="mt-6">
          <Label>Profile photo</Label>
          <div className="flex items-center gap-5">
            <BigAvatar name={previewName} url={profile.avatarUrl} size={80} />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" disabled={photoBusy || readOnly} onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
                  {photoBusy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}Change Photo
                </button>
                {profile.avatarUrl && !readOnly && (
                  <button type="button" disabled={photoBusy} onClick={removePhoto} className="h-10 px-3 rounded-xl text-[13.5px] font-semibold text-slate-500 hover:text-rose-600">Remove</button>
                )}
              </div>
              <p className="text-[12.5px] text-slate-500 mt-1.5">JPG or PNG, up to 2 MB</p>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            </div>
          </div>
        </div>

        <div className="@container mt-6 grid grid-cols-1 @min-[560px]:grid-cols-2 gap-x-6 gap-y-5">
          <label className="block">
            <Label>Full name</Label>
            <input ref={nameRef} value={draft.name} disabled={readOnly} onChange={(e) => set("name", e.target.value.slice(0, 80))}
              className={cx(inputCls, errors.name ? "border-rose-400" : "border-slate-200")} />
            <ErrorText>{errors.name}</ErrorText>
          </label>
          <label className="block">
            <Label>Email address</Label>
            <input value={profile.email} readOnly disabled className={cx(inputCls, "border-slate-200")} title="Your sign-in email can't be changed here" />
          </label>
          <div>
            <Label>Role</Label>
            <div className={cx(inputCls, "border-slate-200 bg-slate-50 text-slate-600 flex items-center")} title="Your role is set by your workspace admin">SDR</div>
          </div>
          <div>
            <Label>Phone number</Label>
            <div className="flex gap-2">
              <Dropdown value={draft.phoneCountry} onChange={(v) => set("phoneCountry", v)} className="w-[118px] shrink-0"
                options={COUNTRY_CODES.map((c) => ({ value: c.code, label: `${c.flag} ${c.code}` }))}
                render={(v) => { const c = COUNTRY_CODES.find((x) => x.code === v) || country; return <span title={c.name}>{c.flag} {c.code}</span>; }} />
              <input value={draft.phone} disabled={readOnly} onChange={(e) => set("phone", e.target.value.slice(0, 20))} placeholder="98765 43210" inputMode="tel"
                className={cx(inputCls, "min-w-0", errors.phone ? "border-rose-400" : "border-slate-200")} />
            </div>
            <ErrorText>{errors.phone}</ErrorText>
          </div>
          <div>
            <Label>Time zone</Label>
            <Dropdown value={draft.timezone} onChange={(v) => set("timezone", v)} options={tzOptions.map((t) => ({ value: t, label: t }))} placeholder="Select your time zone" />
          </div>
          <label className="block">
            <Label optional>Job title</Label>
            <input value={draft.jobTitle} disabled={readOnly} onChange={(e) => set("jobTitle", e.target.value.slice(0, 80))} placeholder="Sales Development Representative"
              className={cx(inputCls, "border-slate-200")} />
          </label>
          <label className="block">
            <Label>Location</Label>
            <input value={draft.location} disabled={readOnly} onChange={(e) => set("location", e.target.value.slice(0, 80))} placeholder="City, Country"
              className={cx(inputCls, "border-slate-200")} />
          </label>
        </div>

        <label className="block mt-5">
          <Label optional>About me</Label>
          <textarea value={draft.about} disabled={readOnly} rows={3} maxLength={ABOUT_MAX} onChange={(e) => set("about", e.target.value.slice(0, ABOUT_MAX))}
            placeholder="A line or two about you and what you focus on"
            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] resize-y disabled:bg-slate-50" />
          <span className="block text-right text-[12px] text-slate-500">{draft.about.length}/{ABOUT_MAX}</span>
        </label>

        <div className="mt-2 flex items-center gap-3">
          <button type="button" onClick={save} disabled={!dirty || saving || readOnly}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] shadow-sm disabled:bg-[#EFA88A] disabled:shadow-none disabled:cursor-not-allowed">
            {saving && <Loader2 size={16} className="animate-spin" />}Save Changes
          </button>
          {dirty && !saving && <button type="button" onClick={() => { setDraft(base); setErrors({}); }} className="h-11 px-4 rounded-xl text-[13.5px] font-semibold text-slate-500 hover:text-slate-800">Discard</button>}
          {readOnly && <span className="text-[12.5px] text-slate-500">You&apos;re viewing this SDR&apos;s workspace, so profile editing is turned off.</span>}
        </div>
      </section>

      <div className="space-y-5 min-w-0">
        <section className={cx(card, "px-6 py-6")}>
          <h2 className="text-[20px] font-bold text-slate-900">Profile preview</h2>
          <p className="text-[13.5px] text-slate-500 mt-1 flex items-center gap-1.5"><Eye size={15} />This is how your team sees you in Harvin.</p>
          <div className="@container mt-4 rounded-2xl border border-slate-200 bg-slate-50/40 p-5">
            <div className="flex items-start gap-4">
              <span className="hidden @min-[300px]:block"><BigAvatar name={previewName} url={profile.avatarUrl} size={80} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[18px] font-bold text-slate-900 truncate">{previewName}</p>
                    <p className="text-[14px] text-slate-600 truncate">{draft.jobTitle.trim() || "Sales Development Representative"}</p>
                  </div>
                  <button type="button" disabled={readOnly} onClick={() => { nameRef.current?.focus(); nameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0 disabled:opacity-50">
                    <Pencil size={14} />Edit
                  </button>
                </div>
                {draft.location.trim() && <p className="mt-1.5 text-[13.5px] text-slate-600 flex items-center gap-1.5"><MapPin size={14} className="text-slate-500" />{draft.location.trim()}</p>}
                <p className={cx("mt-3 text-[13.5px] leading-relaxed break-words", draft.about.trim() ? "text-slate-500" : "text-slate-400 italic")}>
                  {draft.about.trim() || "Add a short bio so your AEs know who they're working with."}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className={cx(card, "px-6 py-6")}>
          <h2 className="text-[20px] font-bold text-slate-900">Preferences</h2>
          <p className="text-[13.5px] text-slate-500 mt-1">Choose your language and date format.</p>
          <div className="@container mt-5 space-y-4">
            <div className="grid grid-cols-1 @min-[380px]:grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
              <span className="flex items-center gap-3 text-[14px] font-medium text-slate-800">
                <span className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-600"><Globe size={17} /></span>Language
              </span>
              <Dropdown value={prefs.language} onChange={(v) => void savePref("language", v)} options={LANGUAGE_OPTIONS.map((l) => ({ value: l, label: l }))} />
            </div>
            <div className="grid grid-cols-1 @min-[380px]:grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
              <span className="flex items-center gap-3 text-[14px] font-medium text-slate-800">
                <span className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-600"><CalendarDays size={17} /></span>Date format
              </span>
              <Dropdown value={prefs.dateFormat} onChange={(v) => void savePref("dateFormat", v)} options={DATE_FORMAT_OPTIONS.map((d) => ({ value: d.key, label: d.label }))} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
