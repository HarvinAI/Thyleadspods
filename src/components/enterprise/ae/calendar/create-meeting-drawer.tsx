"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { CloseButton, ErrorText, FieldLabel, Portal, inputCls } from "@/components/enterprise/sdr/meetings/ui";
import { aeSend, useAeActor } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";

const AE_TYPES = ["Discovery Call", "Product Demo", "Technical Discussion", "Proposal Review", "Negotiation", "Follow-up", "Client Check-in"];
const INTERNAL_TYPES = ["Internal Sync", "Pipeline Review", "Deal Strategy", "Team Meeting", "1:1"];
const STAGES: Array<[string, string]> = [
  ["discovery", "Discovery"], ["qualification", "Qualification"], ["evaluation", "Evaluation"], ["solutioning", "Solutioning"],
  ["proposal", "Proposal"], ["negotiation", "Negotiation"],
];
const PLATFORMS = ["Google Meet", "Zoom", "Microsoft Teams", "Phone", "In person"];
const DURATIONS = [15, 30, 45, 60, 90, 120];

export type DrawerKind = "ae" | "internal";

type Form = {
  kind: DrawerKind; title: string; meetingType: string; stage: string; date: string; time: string; durationMin: number;
  platform: string; link: string; company: string; domain: string; contactName: string; contactTitle: string;
  contactEmail: string; contactPhone: string; attendees: string; notes: string;
};

function Row({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 @min-[420px]:grid-cols-2 gap-3">{children}</div>;
}

function Select({ value, onChange, options, id }: { value: string; onChange: (v: string) => void; options: Array<[string, string]>; id?: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputCls, "border-slate-200 pr-8")}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export default function CreateMeetingDrawer({ kind, date, onClose, onCreated }: {
  kind: DrawerKind; date: string; onClose: () => void; onCreated: (m: AeMeeting | null) => void;
}) {
  const actor = useAeActor();
  const [form, setForm] = useState<Form>({
    kind, title: "", meetingType: kind === "internal" ? INTERNAL_TYPES[0] : AE_TYPES[1], stage: kind === "internal" ? "" : "evaluation",
    date, time: "10:00", durationMin: 30, platform: "Google Meet", link: "", company: "", domain: "",
    contactName: "", contactTitle: "", contactEmail: "", contactPhone: "", attendees: "", notes: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const switchKind = (k: DrawerKind) => setForm((f) => ({
    ...f, kind: k,
    meetingType: k === "internal" ? INTERNAL_TYPES[0] : AE_TYPES[1],
    stage: k === "internal" ? "" : f.stage || "evaluation",
  }));

  async function submit() {
    const e: Record<string, string> = {};
    if (!form.title.trim()) e.title = "Enter a meeting title";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) e.date = "Select a date";
    if (!/^\d{2}:\d{2}$/.test(form.time)) e.time = "Select a start time";
    if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) e.contactEmail = "Enter a valid email address";
    setErrors(e);
    if (Object.keys(e).length) return;
    const startAt = new Date(`${form.date}T${form.time}:00`).getTime();
    if (!Number.isFinite(startAt)) { setErrors({ date: "Enter a valid date" }); return; }
    setSaving(true); setApiError("");
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
    const res = await aeSend<{ meeting?: AeMeeting }>("/api/ae/meetings", "POST", actor, {
      kind: form.kind, title: form.title.trim(), meetingType: form.meetingType, stage: form.kind === "ae" ? form.stage : "",
      startAt, durationMin: form.durationMin, tz, platform: form.platform, link: form.link.trim(),
      company: form.company.trim(), domain: form.domain.trim(), contactName: form.contactName.trim(), contactTitle: form.contactTitle.trim(),
      contactEmail: form.contactEmail.trim(), contactPhone: form.contactPhone.trim(), attendees: form.attendees.trim(), notes: form.notes.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      setApiError(res.error);
      if ((res.data as { conflict?: boolean }).conflict) setErrors({ time: "Choose a different time" });
      return;
    }
    onCreated(res.data.meeting || null);
  }

  const types = form.kind === "internal" ? INTERNAL_TYPES : AE_TYPES;
  return (
    <Portal>
      <div className="fixed inset-0 z-[90] bg-slate-900/40 backdrop-blur-[1px]" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label="Create meeting"
        className="@container fixed right-0 top-0 bottom-0 z-[91] w-full max-w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900">Create meeting</h2>
            <p className="text-[13px] text-slate-500 mt-0.5">The meeting is added to your calendar.</p>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div className="inline-flex p-1 rounded-xl border border-slate-200 bg-slate-50">
            {(["ae", "internal"] as DrawerKind[]).map((k) => (
              <button key={k} type="button" onClick={() => switchKind(k)}
                className={cx("px-4 py-1.5 rounded-lg text-[13px] font-semibold", form.kind === k ? "bg-white text-[var(--select)] shadow-sm" : "text-slate-600 hover:text-slate-900")}>
                {k === "ae" ? "Prospect or client meeting" : "Internal meeting"}
              </button>
            ))}
          </div>
          <div>
            <FieldLabel required htmlFor="aem-title">Title</FieldLabel>
            <input id="aem-title" value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus
              placeholder={form.kind === "internal" ? "e.g. Pipeline review with sales lead" : "e.g. Globex demo call"}
              className={cx(inputCls, errors.title ? "border-rose-400" : "border-slate-200")} />
            <ErrorText>{errors.title}</ErrorText>
          </div>
          <Row>
            <div>
              <FieldLabel htmlFor="aem-type">Meeting type</FieldLabel>
              <Select id="aem-type" value={form.meetingType} onChange={(v) => set("meetingType", v)} options={types.map((t) => [t, t])} />
            </div>
            {form.kind === "ae" && (
              <div>
                <FieldLabel htmlFor="aem-stage">Deal stage</FieldLabel>
                <Select id="aem-stage" value={form.stage} onChange={(v) => set("stage", v)} options={STAGES} />
              </div>
            )}
          </Row>
          <div className="grid grid-cols-1 @min-[420px]:grid-cols-3 gap-3">
            <div>
              <FieldLabel required htmlFor="aem-date">Date</FieldLabel>
              <input id="aem-date" type="date" value={form.date} onChange={(e) => set("date", e.target.value)}
                className={cx(inputCls, errors.date ? "border-rose-400" : "border-slate-200")} />
              <ErrorText>{errors.date}</ErrorText>
            </div>
            <div>
              <FieldLabel required htmlFor="aem-time">Start time</FieldLabel>
              <input id="aem-time" type="time" value={form.time} onChange={(e) => set("time", e.target.value)}
                className={cx(inputCls, errors.time ? "border-rose-400" : "border-slate-200")} />
              <ErrorText>{errors.time}</ErrorText>
            </div>
            <div>
              <FieldLabel htmlFor="aem-dur">Duration</FieldLabel>
              <Select id="aem-dur" value={String(form.durationMin)} onChange={(v) => set("durationMin", Number(v))}
                options={DURATIONS.map((d) => [String(d), d < 60 ? `${d} min` : `${d / 60} hr${d > 60 ? "s" : ""}`])} />
            </div>
          </div>
          <Row>
            <div>
              <FieldLabel htmlFor="aem-plat">Platform</FieldLabel>
              <Select id="aem-plat" value={form.platform} onChange={(v) => set("platform", v)} options={PLATFORMS.map((p) => [p, p])} />
            </div>
            <div>
              <FieldLabel optional htmlFor="aem-link">Meeting link</FieldLabel>
              <input id="aem-link" value={form.link} onChange={(e) => set("link", e.target.value)}
                placeholder={form.platform === "Google Meet" ? "Created automatically if left blank" : "https://…"} className={cx(inputCls, "border-slate-200")} />
            </div>
          </Row>
          {form.kind === "ae" ? (
            <>
              <p className="text-[12px] font-bold uppercase tracking-wider text-slate-400 pt-1">Account & contact</p>
              <Row>
                <div>
                  <FieldLabel optional htmlFor="aem-co">Company</FieldLabel>
                  <input id="aem-co" value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Globex Corp" className={cx(inputCls, "border-slate-200")} />
                </div>
                <div>
                  <FieldLabel optional htmlFor="aem-dom">Website or domain</FieldLabel>
                  <input id="aem-dom" value={form.domain} onChange={(e) => set("domain", e.target.value)} placeholder="globex.com" className={cx(inputCls, "border-slate-200")} />
                </div>
              </Row>
              <Row>
                <div>
                  <FieldLabel optional htmlFor="aem-cn">Contact name</FieldLabel>
                  <input id="aem-cn" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} className={cx(inputCls, "border-slate-200")} />
                </div>
                <div>
                  <FieldLabel optional htmlFor="aem-ct">Contact title</FieldLabel>
                  <input id="aem-ct" value={form.contactTitle} onChange={(e) => set("contactTitle", e.target.value)} className={cx(inputCls, "border-slate-200")} />
                </div>
              </Row>
              <Row>
                <div>
                  <FieldLabel optional htmlFor="aem-ce">Contact email</FieldLabel>
                  <input id="aem-ce" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)}
                    className={cx(inputCls, errors.contactEmail ? "border-rose-400" : "border-slate-200")} />
                  <ErrorText>{errors.contactEmail}</ErrorText>
                </div>
                <div>
                  <FieldLabel optional htmlFor="aem-cp">Contact phone</FieldLabel>
                  <input id="aem-cp" value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} className={cx(inputCls, "border-slate-200")} />
                </div>
              </Row>
            </>
          ) : (
            <div>
              <FieldLabel optional htmlFor="aem-att">Attendees or team</FieldLabel>
              <input id="aem-att" value={form.attendees} onChange={(e) => set("attendees", e.target.value)} placeholder="e.g. Product team, sales lead" className={cx(inputCls, "border-slate-200")} />
            </div>
          )}
          {form.kind === "ae" && (
            <div>
              <FieldLabel optional htmlFor="aem-att2">Other attendees</FieldLabel>
              <input id="aem-att2" value={form.attendees} onChange={(e) => set("attendees", e.target.value)} placeholder="Names or emails" className={cx(inputCls, "border-slate-200")} />
            </div>
          )}
          <div>
            <FieldLabel optional htmlFor="aem-notes">Notes</FieldLabel>
            <textarea id="aem-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
          </div>
          {apiError && <p className="text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">{apiError}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={saving}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-60 text-white text-[13.5px] font-semibold shadow-sm">
            {saving && <Loader2 size={15} className="animate-spin" />} Create meeting
          </button>
        </div>
      </aside>
    </Portal>
  );
}
