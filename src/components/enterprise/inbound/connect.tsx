"use client";

import { useState } from "react";
import { Code2, Globe, Plus, Webhook } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Empty, ErrorBox, Input, Label, Modal, Note, Select, StatusBadge, TextArea, ago } from "@/components/enterprise/inbound/ui";
import { WEBHOOK_PLATFORMS } from "@/components/enterprise/inbound/platforms";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

export type SourceRow = {
  id: string; kind: "snippet" | "webhook"; name: string; platform: string; key: string; status: string; allowedOrigins: string[]; forms: string[];
  fieldMap: Record<string, string>; seenFields: string[]; profileId: string; profileName: string; lastPingAt: string | null; lastPingOrigin: string;
  lastEventAt: string | null; lastError: string; lastErrorAt: string | null; events: number; failures: number; lastPayload: { fields?: Record<string, string>; form?: string; page?: string; at?: string; test?: boolean } | null;
  createdAt: string; snippet: string; scriptUrl: string; hookUrl: string;
};
type Resp = { sources: SourceRow[]; profiles: Array<{ id: string; name: string; status: string }> };

export function NewSource({ ctx, open, onClose, profiles }: { ctx: InCtx; open: boolean; onClose: () => void; profiles: Resp["profiles"] }) {
  const post = usePost(ctx.actor);
  const [kind, setKind] = useState<"snippet" | "webhook" | "">("");
  const [name, setName] = useState("");
  const [domains, setDomains] = useState("");
  const [forms, setForms] = useState("");
  const [platform, setPlatform] = useState("");
  const [profileId, setProfileId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const reset = () => { setKind(""); setName(""); setDomains(""); setForms(""); setPlatform(""); setProfileId(""); setErr(""); };
  const close = () => { reset(); onClose(); };
  const create = async () => {
    setErr("");
    if (!name.trim()) { setErr("Enter a name for this source, such as Website contact form."); return; }
    if (kind === "snippet" && !domains.trim()) { setErr("Enter your website domain, such as acme.com."); return; }
    setBusy(true);
    const r = await post<{ id?: string }>("createSource", { kind, name, allowedOrigins: domains, forms, platform, profileId });
    setBusy(false);
    if (r.error || !r.id) { setErr(r.error || "Couldn't create the source. Try again."); return; }
    ctx.say(true, "Lead source created. Follow the steps to finish connecting it.");
    reset(); onClose();
    ctx.refresh();
    ctx.go("connect", { source: r.id });
  };
  return (
    <Modal open={open} onClose={close} width={720} title="Connect a lead source" subtitle="Choose how your website form will send enquiries to Harvin. You can add more sources later."
      footer={kind ? <><Btn onClick={() => setKind("")}>Back</Btn><Btn variant="primary" busy={busy} onClick={create}>Create and continue</Btn></> : undefined}>
      {!kind ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button type="button" onClick={() => setKind("snippet")} className="text-left rounded-2xl border border-slate-200 p-5 hover:border-[#8B2E3A] hover:bg-[#FAEFF1]/40 transition-colors">
            <span className="w-11 h-11 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center"><Code2 size={20} /></span>
            <p className="mt-3 text-[15px] font-bold text-slate-900">Option A · Install the Harvin snippet</p>
            <p className="mt-1 text-[12.5px] text-slate-500 leading-relaxed">Paste one line into your website&apos;s &lt;head&gt;, like an analytics tag. It captures submissions from the forms you choose. Recommended for most websites.</p>
            <p className="mt-3 text-[11.5px] font-semibold text-emerald-700">About 5 minutes · No developer needed</p>
          </button>
          <button type="button" onClick={() => setKind("webhook")} className="text-left rounded-2xl border border-slate-200 p-5 hover:border-[#8B2E3A] hover:bg-[#FAEFF1]/40 transition-colors">
            <span className="w-11 h-11 rounded-xl bg-slate-900 text-white grid place-items-center"><Webhook size={20} /></span>
            <p className="mt-3 text-[15px] font-bold text-slate-900">Option B · Connect an existing form</p>
            <p className="mt-1 text-[12.5px] text-slate-500 leading-relaxed">Your form tool (Typeform, Webflow, HubSpot, Google Forms, Zapier…) sends each submission to a private Harvin webhook URL. No script required on your site.</p>
            <p className="mt-3 text-[11.5px] font-semibold text-slate-600">Works with any tool that can send a webhook</p>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {err && <ErrorBox>{err}</ErrorBox>}
          <label className="block"><Label required>Name</Label><Input value={name} onChange={setName} placeholder={kind === "snippet" ? "Website contact form" : "Typeform: Book a demo"} autoFocus /></label>
          {kind === "snippet" ? (
            <>
              <label className="block"><Label required hint="The snippet only accepts submissions from these domains and their subdomains.">Website domains</Label><Input value={domains} onChange={setDomains} placeholder="acme.com, www.acme.com" /></label>
              <label className="block"><Label hint="Leave empty to capture every form on those pages. Otherwise, list the form IDs or names to capture, one per line. Exclude search and login forms.">Forms to capture</Label>
                <TextArea rows={3} value={forms} onChange={setForms} placeholder={"contact-form\ndemo-request"} mono /></label>
              <Note>Password, card, bank, OTP and ID number fields are never captured, regardless of these settings.</Note>
            </>
          ) : (
            <label className="block"><Label>Form tool</Label><Select value={platform} onChange={setPlatform} placeholder="Choose your form tool" options={WEBHOOK_PLATFORMS.map((p) => ({ value: p.key, label: p.label }))} /></label>
          )}
          <label className="block"><Label hint="Leave empty to use the most recently activated profile.">Qualification profile</Label>
            <Select value={profileId} onChange={setProfileId} placeholder="Use the active profile" options={profiles.map((p) => ({ value: p.id, label: `${p.name}${p.status !== "active" ? ` (${p.status})` : ""}` }))} /></label>
        </div>
      )}
    </Modal>
  );
}

export default function Connect({ ctx, start }: { ctx: InCtx; start: string }) {
  const { data, error, loading } = useInbound<Resp>(ctx.actor, { view: "sources" }, ctx.version);
  const [open, setOpen] = useState(start === "1");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-slate-900">Lead sources</h2>
          <p className="text-[13px] text-slate-500">Where your enquiries come from. Each source has its own key, field mapping and health status.</p>
        </div>
        <Btn variant="primary" icon={Plus} onClick={() => setOpen(true)}>Connect a lead source</Btn>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && !data ? <PageLoader variant="cards" /> : !data?.sources.length ? (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <Empty icon={Globe} title="Connect your first website form" body="Install the Harvin snippet on your site, or send submissions from your existing form tool to a Harvin webhook. New enquiries are qualified and routed automatically."
            action={<Btn variant="primary" icon={Plus} onClick={() => setOpen(true)}>Connect a lead source</Btn>} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
          {data.sources.map((s) => {
            const failing = s.lastErrorAt && (!s.lastEventAt || s.lastErrorAt > s.lastEventAt);
            return (
              <button key={s.id} type="button" onClick={() => ctx.go("connect", { source: s.id })} className="text-left bg-white rounded-2xl border border-slate-200/80 p-5 hover:border-slate-300 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <span className={cx("w-10 h-10 rounded-xl grid place-items-center", s.kind === "snippet" ? "bg-[#FAEFF1] text-[var(--select)]" : "bg-slate-900 text-white")}>{s.kind === "snippet" ? <Code2 size={18} /> : <Webhook size={18} />}</span>
                  <StatusBadge status={failing && s.status !== "paused" ? "failed" : s.status} label={failing && s.status !== "paused" ? "Errors" : undefined} />
                </div>
                <p className="mt-3 text-[15px] font-bold text-slate-900">{s.name}</p>
                <p className="text-[12.5px] text-slate-500">{s.kind === "snippet" ? `Snippet · ${s.allowedOrigins.join(", ")}` : `Webhook · ${WEBHOOK_PLATFORMS.find((p) => p.key === s.platform)?.label || "Custom"}`}</p>
                <div className="mt-4 grid grid-cols-3 gap-2 text-[12px]">
                  <div><span className="block text-slate-400">Received</span><span className="block font-bold text-slate-800 tabular-nums">{s.events}</span></div>
                  <div><span className="block text-slate-400">Failures</span><span className={cx("block font-bold tabular-nums", s.failures ? "text-rose-600" : "text-slate-800")}>{s.failures}</span></div>
                  <div><span className="block text-slate-400">Last event</span><span className="block font-bold text-slate-800">{ago(s.lastEventAt)}</span></div>
                </div>
                {failing && s.lastError && <p className="mt-3 text-[12px] text-rose-600 line-clamp-2">{s.lastError}</p>}
              </button>
            );
          })}
        </div>
      )}
      <NewSource ctx={ctx} open={open} onClose={() => setOpen(false)} profiles={data?.profiles || []} />
    </div>
  );
}
