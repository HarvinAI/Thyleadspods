"use client";

import { useRef, useState, type ReactNode } from "react";
import { Loader2, Mail, Phone } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Modal, LinkedInGlyph } from "@/components/enterprise/sdr/campaigns/campaign-ui";

export type TemplateChannel = "email" | "linkedin" | "call";
export type TemplateDraft = {
  id?: string;
  projectId: string;
  name: string;
  channel: TemplateChannel;
  category: string;
  persona: string;
  segment: string;
  subject: string;
  text: string;
  status: "active" | "draft";
};

export const CATEGORIES = ["Introduction", "Follow up", "Re-engagement", "Meeting request", "Nurture", "Breakup"];
const TOKENS = ["{{first_name}}", "{{last_name}}", "{{company_name}}", "{{title}}", "%sender-name%", "{{sl_time_of_day}}", "{{sl_day_of_week}}"];

const input = "w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10";

export default function TemplateEditor({ initial, projects, title, saveLabel, onClose, onSave }: {
  initial: TemplateDraft;
  projects: Array<{ id: string; name: string }>;
  title: string;
  saveLabel: string;
  onClose: () => void;
  onSave: (d: TemplateDraft) => Promise<string | null>;
}) {
  const [d, setD] = useState<TemplateDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const set = <K extends keyof TemplateDraft>(k: K, v: TemplateDraft[K]) => setD((p) => ({ ...p, [k]: v }));

  function insert(token: string) {
    const el = bodyRef.current;
    if (!el) { set("text", `${d.text}${token}`); return; }
    const start = el.selectionStart ?? d.text.length;
    const end = el.selectionEnd ?? d.text.length;
    const next = `${d.text.slice(0, start)}${token}${d.text.slice(end)}`;
    set("text", next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  }

  async function save() {
    if (!d.name.trim()) { setErr("Give the template a name."); return; }
    if (!d.text.trim()) { setErr(d.channel === "call" ? "Add the call script." : "Add the message body."); return; }
    setSaving(true);
    setErr("");
    const e = await onSave({ ...d, name: d.name.trim() });
    setSaving(false);
    if (e) setErr(e);
  }

  const channels: Array<{ key: TemplateChannel; label: string; icon: ReactNode }> = [
    { key: "email", label: "Email", icon: <Mail size={15} /> },
    { key: "linkedin", label: "LinkedIn", icon: <LinkedInGlyph size={16} rounded="rounded" /> },
    { key: "call", label: "Cold Call", icon: <Phone size={15} /> },
  ];

  return (
    <Modal title={title} subtitle="Templates you save here are shared with your workspace." onClose={onClose} width="max-w-2xl">
      <div className="space-y-4">
        <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 gap-4">
          <label className="block @min-[620px]:col-span-2">
            <span className="text-[12.5px] font-semibold text-slate-700">Template name</span>
            <input autoFocus value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Intro – SaaS Founder (Seed)" className={cx(input, "mt-1")} />
          </label>
          <div className="@min-[620px]:col-span-2">
            <span className="text-[12.5px] font-semibold text-slate-700">Channel</span>
            <div className="mt-1 inline-flex flex-wrap rounded-xl border border-slate-200 p-1 bg-white gap-1">
              {channels.map((c) => (
                <button key={c.key} type="button" onClick={() => set("channel", c.key)}
                  className={cx("inline-flex items-center gap-2 h-8 px-3 rounded-lg text-[13px] font-semibold", d.channel === c.key ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-600 hover:bg-slate-50")}>
                  {c.icon}{c.label}
                </button>
              ))}
            </div>
          </div>
          {projects.length > 1 && !d.id && (
            <label className="block">
              <span className="text-[12.5px] font-semibold text-slate-700">Workspace</span>
              <select value={d.projectId} onChange={(e) => set("projectId", e.target.value)} className={cx(input, "mt-1")}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-[12.5px] font-semibold text-slate-700">Category</span>
            <select value={d.category} onChange={(e) => set("category", e.target.value)} className={cx(input, "mt-1")}>
              <option value="">Detect automatically</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[12.5px] font-semibold text-slate-700">Persona</span>
            <input value={d.persona} onChange={(e) => set("persona", e.target.value)} placeholder="e.g. Founder, VP Sales" className={cx(input, "mt-1")} />
          </label>
          <label className="block">
            <span className="text-[12.5px] font-semibold text-slate-700">Segment</span>
            <input value={d.segment} onChange={(e) => set("segment", e.target.value)} placeholder="e.g. SaaS, Mid-market" className={cx(input, "mt-1")} />
          </label>
        </div>
        {d.channel === "email" && (
          <label className="block">
            <span className="text-[12.5px] font-semibold text-slate-700">Subject</span>
            <input value={d.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Quick question about {{company_name}}" className={cx(input, "mt-1")} />
          </label>
        )}
        <div>
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <span className="text-[12.5px] font-semibold text-slate-700">{d.channel === "call" ? "Call script" : "Message"}</span>
            <div className="flex flex-wrap gap-1.5">
              {TOKENS.map((t) => (
                <button key={t} type="button" onClick={() => insert(t)} className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11.5px] font-mono text-slate-600 hover:border-[#C94C1E] hover:text-[#C94C1E]">{t}</button>
              ))}
            </div>
          </div>
          <textarea ref={bodyRef} value={d.text} onChange={(e) => set("text", e.target.value)} rows={9}
            placeholder={d.channel === "call" ? "Hi, this is %sender-name% from …" : "Hi {{first_name}},\n\n…"}
            className="mt-1.5 w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 resize-y" />
          {d.channel === "linkedin" && <p className={cx("text-[11.5px] mt-1", d.text.length > 300 ? "text-amber-600" : "text-slate-400")}>{d.text.length} characters · connection notes are limited to 300</p>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-semibold text-slate-700 mr-1">Status</span>
          {(["active", "draft"] as const).map((s) => (
            <button key={s} type="button" onClick={() => set("status", s)}
              className={cx("h-8 px-3 rounded-lg border text-[12.5px] font-semibold", d.status === s ? "border-[#C94C1E] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
              {s === "active" ? "Active" : "Draft"}
            </button>
          ))}
        </div>
        {err && <p className="text-[13px] text-rose-600">{err}</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={saving}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-70">
            {saving && <Loader2 size={15} className="animate-spin" />}{saveLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
