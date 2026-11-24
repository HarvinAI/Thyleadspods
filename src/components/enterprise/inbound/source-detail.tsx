"use client";

import { useState, type ReactNode } from "react";
import { Activity, ArrowLeft, CheckCircle2, ChevronDown, KeyRound, Pause, Play, Search, Send, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { Breadcrumb, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Code, Confirm, CopyBtn, ErrorBox, Input, Label, Note, Select, StatusBadge, TextArea, ago, inputCls, stamp } from "@/components/enterprise/inbound/ui";
import { EvaluationView, RoutingView } from "@/components/enterprise/inbound/results";
import { SAMPLE_PAYLOAD, SNIPPET_GUIDES, WEBHOOK_PLATFORMS } from "@/components/enterprise/inbound/platforms";
import type { SourceRow } from "@/components/enterprise/inbound/connect";
import { HARVIN_TARGETS } from "@/lib/enterprise/inbound/fields";
import type { Evaluation } from "@/lib/enterprise/inbound/qualify";
import type { RouteResult } from "@/lib/enterprise/inbound/route";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type Recent = { id: string; name: string; email: string; company: string; status: string; assignedName: string; inQueue: boolean; test: boolean; createdAt: string; error: string };
type Resp = { source: SourceRow & { effectiveMap: Record<string, string> }; profiles: Array<{ id: string; name: string; status: string }>; recent: Recent[] };
type Preview = { fields: Record<string, string>; dropped: string[]; map: Record<string, string>; lead: Record<string, string>; custom: Record<string, string> };
type TestResult = { ok: boolean; id: string; status: string; error?: string; evaluation?: Evaluation | null; routing?: RouteResult | null; lead?: Record<string, string>; custom?: Record<string, string>; dropped?: string[] };

const TARGETS = [
  { value: "", label: "Don't import" },
  ...HARVIN_TARGETS.map((t) => ({ value: t.key, label: t.label })),
  { value: "first_name", label: "First name" },
  { value: "last_name", label: "Last name" },
];

function StepHead({ n, title, done, sub }: { n: number; title: string; done?: boolean; sub?: string }) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <span className={cx("w-7 h-7 rounded-full grid place-items-center text-[12.5px] font-bold shrink-0", done ? "bg-emerald-500 text-white" : "bg-slate-900 text-white")}>{done ? <CheckCircle2 size={15} /> : n}</span>
      <div><h3 className="text-[15px] font-bold text-slate-900">{title}</h3>{sub && <p className="text-[12.5px] text-slate-500">{sub}</p>}</div>
    </div>
  );
}

function Fold({ title, children, open: initial = false }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="rounded-xl border border-slate-200">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-[13px] font-semibold text-slate-800">{title}<ChevronDown size={15} className={cx("text-slate-400 transition-transform", open && "rotate-180")} /></button>
      {open && <div className="px-4 pb-4 text-[12.5px] text-slate-600 leading-relaxed">{children}</div>}
    </div>
  );
}

export default function SourceDetail({ ctx, id }: { ctx: InCtx; id: string }) {
  const [v, setV] = useState(0);
  const { data, error } = useInbound<Resp>(ctx.actor, { view: "source", id }, ctx.version + v);
  const post = usePost(ctx.actor);
  const [guide, setGuide] = useState("html");
  const [platform, setPlatform] = useState("");
  const [verifyUrl, setVerifyUrl] = useState("");
  const [verify, setVerify] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [map, setMap] = useState<Record<string, string> | null>(null);
  const [payload, setPayload] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "rotate" | null>(null);
  const [settings, setSettings] = useState<{ name: string; origins: string; forms: string; profileId: string } | null>(null);

  if (error) return <ErrorBox>{error}</ErrorBox>;
  const s = data?.source;
  if (!s) return <PageLoader />;
  const reload = () => { setV((x) => x + 1); ctx.refresh(); };
  const fields = Array.from(new Set([...s.seenFields, ...Object.keys(preview?.fields || {})]));
  const effective: Record<string, string> = { ...s.effectiveMap, ...(preview?.map || {}), ...(map || {}) };
  const mapDirty = !!map && Object.keys(map).length > 0;
  const targets = Object.values(effective).filter((t) => t && !t.startsWith("custom:"));
  const dupTargets = targets.filter((t, i) => targets.indexOf(t) !== i);
  const hasContact = targets.some((t) => t === "email" || t === "phone");
  const failing = s.lastErrorAt && (!s.lastEventAt || s.lastErrorAt > s.lastEventAt);
  const pf = WEBHOOK_PLATFORMS.find((p) => p.key === (platform || s.platform)) || WEBHOOK_PLATFORMS[WEBHOOK_PLATFORMS.length - 1];
  const payloadText = payload || (s.lastPayload?.fields ? JSON.stringify(s.lastPayload.fields, null, 2) : SAMPLE_PAYLOAD);

  const act = async (action: string, body: Record<string, unknown>, ok: string) => {
    setBusy(action);
    const r = await post(action, { id, ...body });
    setBusy("");
    ctx.say(!r.error, r.error || ok);
    if (!r.error) reload();
    return !r.error;
  };
  const doVerify = async () => {
    setBusy("verify"); setVerify(null);
    const r = await post<{ ok: boolean; message: string }>("verifySource", { id, url: verifyUrl });
    setBusy("");
    if (r.error) { setVerify({ ok: false, message: r.error }); return; }
    setVerify({ ok: r.ok, message: r.message });
    reload();
  };
  const doPreview = async () => {
    setBusy("preview");
    const r = await post<Preview>("previewMapping", { id, payload: payloadText, fieldMap: map || {} });
    setBusy("");
    if (r.error) { ctx.say(false, r.error); return; }
    setPreview(r); setTest(null);
  };
  const doTest = async () => {
    setBusy("test");
    if (mapDirty) await post("updateSource", { id, fieldMap: { ...s.fieldMap, ...map } });
    const r = await post<TestResult>("testSubmission", { id, payload: payloadText });
    setBusy("");
    if (r.error && !r.id) { ctx.say(false, r.error); return; }
    setTest(r); setMap(null); setPreview(null);
    reload();
  };
  const saveMap = async () => {
    if (!hasContact) { ctx.say(false, "Map at least one field to Email or Phone so Harvin can create the lead."); return; }
    if (dupTargets.length) { ctx.say(false, `Two fields are mapped to the same Harvin field. Choose a different field for one of them.`); return; }
    if (await act("updateSource", { fieldMap: Object.fromEntries(fields.map((f) => [f, effective[f] || ""])) }, "Field mapping saved")) setMap(null);
  };

  return (
    <div className="pt-4">
      <Breadcrumb items={[{ label: "Inbound", href: "/inbound" }, { label: "Lead sources", href: "/inbound?tab=connect" }, { label: s.name }]} />
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back" onClick={() => ctx.go("connect")} className="mt-1 w-9 h-9 rounded-xl border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ArrowLeft size={16} /></button>
          <div>
            <div className="flex items-center gap-2.5"><h1 className="text-[24px] font-semibold text-slate-900">{s.name}</h1><StatusBadge status={failing && s.status !== "paused" ? "failed" : s.status} label={failing && s.status !== "paused" ? "Errors" : undefined} /></div>
            <p className="text-[13.5px] text-slate-500 mt-0.5">{s.kind === "snippet" ? "Option A · Harvin snippet" : `Option B · Webhook${s.platform ? ` from ${WEBHOOK_PLATFORMS.find((p) => p.key === s.platform)?.label}` : ""}`} · Qualified with {s.profileName || "the active profile"}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn icon={s.status === "paused" ? Play : Pause} busy={busy === "updateSource" && !settings && !mapDirty} onClick={() => act("updateSource", { paused: s.status !== "paused" }, s.status === "paused" ? "Source resumed. New submissions will be processed." : "Source paused. Submissions are ignored until you resume it.")}>{s.status === "paused" ? "Resume" : "Pause"}</Btn>
          <Btn icon={KeyRound} onClick={() => setConfirm("rotate")}>New key</Btn>
          <Btn variant="danger" icon={Trash2} onClick={() => setConfirm("delete")}>Disconnect</Btn>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {[
          { l: "Status", v: s.status === "connected" ? "Connected" : s.status === "paused" ? "Paused" : s.status === "failed" ? "Failed" : "Pending", tone: s.status === "connected" ? "text-emerald-700" : s.status === "pending" ? "text-amber-700" : "text-slate-800" },
          { l: "Last event", v: ago(s.lastEventAt) },
          { l: s.kind === "snippet" ? "Snippet last seen" : "Submissions", v: s.kind === "snippet" ? ago(s.lastPingAt) : String(s.events) },
          { l: "Received", v: String(s.events) },
          { l: "Failures", v: String(s.failures), tone: s.failures ? "text-rose-600" : "" },
        ].map((k) => (
          <div key={k.l} className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3"><span className="block text-[12px] font-semibold text-slate-500">{k.l}</span><span className={cx("block text-[18px] font-bold mt-0.5", k.tone || "text-slate-900")}>{k.v}</span></div>
        ))}
      </div>
      {failing && s.lastError && <div className="mb-5"><ErrorBox><b>Last error · {stamp(s.lastErrorAt)}:</b> {s.lastError}</ErrorBox></div>}

      <div className="grid grid-cols-1 2xl:grid-cols-[1fr_420px] gap-5 items-start">
        <div className="space-y-5">
          {s.kind === "snippet" ? (
            <>
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <StepHead n={1} title="Copy your snippet" sub="This snippet is unique to this source. Use it on one website only." done={!!s.lastPingAt} />
                <Code label="Harvin snippet" copy>{s.snippet}</Code>
              </section>

              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <StepHead n={2} title="Paste it into your website's <head>" sub="Select your platform for step-by-step instructions." done={!!s.lastPingAt} />
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {SNIPPET_GUIDES.map((g) => <button key={g.key} type="button" onClick={() => setGuide(g.key)} className={cx("px-3 h-8 rounded-lg text-[12.5px] font-semibold border", guide === g.key ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-300")}>{g.label}</button>)}
                </div>
                <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-slate-700">{(SNIPPET_GUIDES.find((g) => g.key === guide) || SNIPPET_GUIDES[0]).steps.map((x) => <li key={x}>{x}</li>)}</ol>
                {guide === "react" && <div className="mt-3"><Code label="Next.js (app/layout.tsx)" copy>{`import Script from "next/script";\n\n<Script src="${s.scriptUrl}" strategy="afterInteractive" />`}</Code></div>}
              </section>

              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <StepHead n={3} title="Verify the installation" done={s.status === "connected"} sub="We load your page to find the snippet and check whether it has reported in from a visitor's browser." />
                <div className="flex flex-wrap gap-2">
                  <input value={verifyUrl} onChange={(e) => setVerifyUrl(e.target.value)} placeholder={`https://${s.allowedOrigins[0] || "your-site.com"}/contact`} className={cx(inputCls, "flex-1 min-w-[240px]")} aria-label="Page address" />
                  <Btn variant="primary" icon={ShieldCheck} busy={busy === "verify"} onClick={doVerify}>Verify installation</Btn>
                </div>
                {verify && (
                  <div className={cx("mt-3 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px]", verify.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>
                    {verify.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <XCircle size={16} className="mt-0.5 shrink-0" />}<span>{verify.message}</span>
                  </div>
                )}
                {s.lastPingAt && !verify && <p className="mt-3 text-[12.5px] text-emerald-700">Snippet last reported in from {s.lastPingOrigin || "your site"} {ago(s.lastPingAt)}.</p>}
                <div className="mt-4 space-y-2">
                  <Fold title="Troubleshoot verification">
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Make sure the site is <b>published</b>. Webflow, Wix and Squarespace only run custom code on the live site.</li>
                      <li>Clear your caching plugin or CDN cache, then reload the page.</li>
                      <li>The page must be on one of the allowed domains: <b>{s.allowedOrigins.join(", ")}</b>. You can add more under Settings.</li>
                      <li>If you use Google Tag Manager, publish the container. The verifier may not see scripts added by Tag Manager, but the “reported in” check will once a visitor loads the page.</li>
                      <li>Ad blockers and strict Content-Security-Policy headers can block third-party scripts. Allow <code className="font-mono">{new URL(s.scriptUrl).host}</code> in script-src and connect-src.</li>
                      <li>Still having trouble? Use Option B and connect your form tool&apos;s webhook instead.</li>
                    </ul>
                  </Fold>
                  <Fold title="Advanced: forms that don't use a <form> element">
                    <p className="mb-2">The snippet listens for the browser&apos;s submit event. If your form sends data another way, call this function after a successful submission:</p>
                    <Code copy>{`window.HarvinInbound && window.HarvinInbound.track({\n  name: "Priya Raman",\n  email: "priya@acme.com",\n  company: "Acme"\n}, "contact-form", true);`}</Code>
                    <p className="mt-2">Add <code className="font-mono">data-hv-ignore</code> to any form or field Harvin should never read.</p>
                  </Fold>
                  <Fold title="What the snippet collects">
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Only submissions from {s.forms.length ? <>these forms: <b>{s.forms.join(", ")}</b></> : "forms on the allowed domains (limit this under Settings)"}.</li>
                      <li>Never: password, card, CVV, bank, OTP, Aadhaar/PAN/SSN, CAPTCHA or security token fields, or anything that looks like a card number.</li>
                      <li>A consent checkbox (named consent, gdpr, agree, opt-in or marketing) is recorded with the enquiry.</li>
                      <li>Each submission has a unique ID, so retries never create duplicate enquiries. Failed sends are retried from the visitor&apos;s browser up to 5 times.</li>
                      <li>Everything is sent over HTTPS.</li>
                    </ul>
                  </Fold>
                </div>
              </section>
            </>
          ) : (
            <>
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <StepHead n={1} title="Copy your webhook URL" sub="Anyone with this URL can send enquiries to this source, so keep it private. If it's exposed, issue a new key." done={s.events > 0} />
                <div className="flex flex-wrap gap-2 items-center">
                  <input readOnly value={s.hookUrl} className={cx(inputCls, "flex-1 min-w-[260px] font-mono text-[12.5px] bg-slate-50")} aria-label="Webhook URL" onFocus={(e) => e.target.select()} />
                  <CopyBtn text={s.hookUrl} label="Copy URL" size="md" variant="primary" />
                </div>
                <p className="mt-2 text-[12px] text-slate-500">Accepts POST with JSON, form-encoded or multipart bodies up to 256 KB. Typeform and Webflow payloads are unpacked automatically.</p>
              </section>
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <StepHead n={2} title="Add it to your form tool" done={s.events > 0} />
                <Select className="max-w-sm mb-4" value={platform || s.platform} onChange={setPlatform} placeholder="Choose your form tool" options={WEBHOOK_PLATFORMS.map((p) => ({ value: p.key, label: p.label }))} />
                <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-slate-700">{pf.steps.map((x) => <li key={x}>{x}</li>)}</ol>
                {pf.code && <div className="mt-3"><Code label={pf.codeLabel} copy>{pf.code(s.hookUrl)}</Code></div>}
              </section>
            </>
          )}

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <StepHead n={s.kind === "snippet" ? 4 : 3} title="Map fields and send a test" done={fields.length > 0 && hasContact} sub="Paste a sample submission or submit your live form once, then map each field to a Harvin lead field." />
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div>
                <Label hint="JSON, or one key=value per line. Defaults to the last payload received.">Sample submission</Label>
                <TextArea rows={12} mono value={payloadText} onChange={(x) => { setPayload(x); setPreview(null); setTest(null); }} />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Btn icon={Search} busy={busy === "preview"} onClick={doPreview}>Preview mapping</Btn>
                  <Btn variant="primary" icon={Send} busy={busy === "test"} onClick={doTest}>Send test submission</Btn>
                </div>
                <p className="mt-2 text-[12px] text-slate-500">Test submissions run the full pipeline (store, map, qualify and route) as a simulation. They&apos;re never assigned or counted, and no one is notified.</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5"><Label>Field mapping</Label>{mapDirty && <span className="text-[12px] font-medium text-amber-700">Unsaved</span>}</div>
                {fields.length === 0 ? <Note>No fields yet. Click Preview mapping or submit your form once to see its fields here.</Note> : (
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
                    {fields.map((f) => {
                      const t = effective[f] || "";
                      const custom = t.startsWith("custom:");
                      const dup = t && !custom && dupTargets.includes(t);
                      return (
                        <div key={f} className="grid grid-cols-[1fr_1fr] gap-2 items-center px-3 py-2">
                          <span className="min-w-0"><span className="block font-mono text-[12px] text-slate-700 truncate" title={f}>{f}</span>{(preview?.fields[f] || s.lastPayload?.fields?.[f]) && <span className="block text-[11px] text-slate-400 truncate">{preview?.fields[f] || s.lastPayload?.fields?.[f]}</span>}</span>
                          <select value={custom ? "custom" : t} onChange={(e) => setMap({ ...(map || {}), [f]: e.target.value === "custom" ? `custom:${f.split(".").pop()}` : e.target.value })}
                            className={cx("h-9 px-2 rounded-lg border text-[12.5px] bg-white", dup ? "border-rose-300 text-rose-700" : "border-slate-200", !t && "text-slate-400")}>
                            {TARGETS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            <option value="custom">Keep as custom field</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}
                {fields.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {!hasContact && <p className="text-[12px] font-medium text-rose-600">Map a field to Email or Phone so Harvin can create the lead.</p>}
                    {dupTargets.length > 0 && <p className="text-[12px] font-medium text-rose-600">Two fields are mapped to {Array.from(new Set(dupTargets)).join(", ")}.</p>}
                    <div className="flex gap-2">{mapDirty && <Btn size="sm" onClick={() => setMap(null)}>Discard</Btn>}<Btn size="sm" variant="primary" disabled={!mapDirty && Object.keys(s.fieldMap).length > 0} busy={busy === "updateSource"} onClick={saveMap}>Save mapping</Btn></div>
                  </div>
                )}
              </div>
            </div>

            {(preview || test) && (
              <div className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Mapped lead preview</p>
                  <dl className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-[12.5px]">
                    {Object.entries((test?.lead || preview?.lead) || {}).filter(([, x]) => x).map(([k, x]) => <div key={k} className="grid grid-cols-[130px_1fr] px-3 py-1.5"><dt className="text-slate-400 capitalize">{k}</dt><dd className="text-slate-800 break-words">{x}</dd></div>)}
                    {Object.entries((test?.custom || preview?.custom) || {}).map(([k, x]) => <div key={k} className="grid grid-cols-[130px_1fr] px-3 py-1.5"><dt className="text-slate-400">{k} <span className="text-[10px] uppercase">custom</span></dt><dd className="text-slate-800 break-words">{x}</dd></div>)}
                  </dl>
                  {((test?.dropped || preview?.dropped) || []).length > 0 && <p className="mt-2 text-[12px] text-slate-500">Not stored (sensitive): {(test?.dropped || preview?.dropped || []).join(", ")}</p>}
                </div>
                {test && (
                  <div className="space-y-4">
                    <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400">Test result</p>
                    {test.error && <ErrorBox>{test.error}</ErrorBox>}
                    {test.evaluation ? <EvaluationView ev={test.evaluation} /> : !test.error && <Note tone="amber">No qualification profile is active. Live enquiries from this source will wait for manual review.</Note>}
                    {test.routing && <RoutingView r={test.routing} simulated />}
                    <Btn size="sm" variant="ghost" onClick={() => ctx.go("enquiries", { enquiry: test.id })}>View full timeline</Btn>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3">
            <div className="flex items-center justify-between"><h3 className="text-[15px] font-bold text-slate-900">Settings</h3>{!settings && <Btn size="sm" onClick={() => setSettings({ name: s.name, origins: s.allowedOrigins.join("\n"), forms: s.forms.join("\n"), profileId: s.profileId })}>Edit</Btn>}</div>
            {settings ? (
              <div className="space-y-3">
                <label className="block"><Label>Name</Label><Input value={settings.name} onChange={(x) => setSettings({ ...settings, name: x })} /></label>
                {s.kind === "snippet" && <label className="block"><Label hint="Submissions from any other site are rejected.">Allowed domains</Label><TextArea rows={2} mono value={settings.origins} onChange={(x) => setSettings({ ...settings, origins: x })} /></label>}
                {s.kind === "snippet" && <label className="block"><Label hint="Form ID or name attributes, one per line. Leave empty to capture every form on the allowed domains.">Forms to capture</Label><TextArea rows={3} mono value={settings.forms} onChange={(x) => setSettings({ ...settings, forms: x })} placeholder="contact-form" /></label>}
                <label className="block"><Label>Qualification profile</Label><Select value={settings.profileId} onChange={(x) => setSettings({ ...settings, profileId: x })} placeholder="Use the active profile" options={data.profiles.map((p) => ({ value: p.id, label: `${p.name}${p.status !== "active" ? ` (${p.status})` : ""}` }))} /></label>
                <div className="flex gap-2 justify-end"><Btn size="sm" onClick={() => setSettings(null)}>Cancel</Btn>
                  <Btn size="sm" variant="primary" busy={busy === "updateSource"} onClick={async () => { if (await act("updateSource", { name: settings.name, profileId: settings.profileId, ...(s.kind === "snippet" ? { allowedOrigins: settings.origins, forms: settings.forms } : {}) }, "Settings saved")) setSettings(null); }}>Save</Btn></div>
              </div>
            ) : (
              <dl className="text-[12.5px] space-y-2">
                {s.kind === "snippet" && <div><dt className="text-slate-400">Allowed domains</dt><dd className="text-slate-800">{s.allowedOrigins.join(", ")}</dd></div>}
                {s.kind === "snippet" && <div><dt className="text-slate-400">Forms captured</dt><dd className="text-slate-800">{s.forms.length ? s.forms.join(", ") : "Every form on those domains"}</dd></div>}
                <div><dt className="text-slate-400">Qualification profile</dt><dd className="text-slate-800">{s.profileName || "The active profile"}{s.profileId && !data.profiles.some((p) => p.id === s.profileId && p.status === "active") ? <span className="text-amber-700"> · Inactive, so the active profile is used</span> : null}</dd></div>
                <div><dt className="text-slate-400">Site key</dt><dd className="font-mono text-slate-800 break-all">{s.key.slice(0, 14)}…</dd></div>
                <div><dt className="text-slate-400">Connected</dt><dd className="text-slate-800">{stamp(s.createdAt)}</dd></div>
              </dl>
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80">
            <div className="flex items-center justify-between px-5 pt-4 pb-2"><h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><Activity size={15} className="text-[#C94C1E]" />Recent submissions</h3><Btn size="sm" variant="ghost" onClick={() => ctx.go("enquiries", { src: s.id })}>View all</Btn></div>
            {data.recent.length === 0 ? <p className="px-5 pb-5 text-[12.5px] text-slate-500">No submissions received yet.</p> : (
              <ul className="divide-y divide-slate-100">
                {data.recent.map((r) => (
                  <li key={r.id}><button type="button" onClick={() => ctx.go("enquiries", { enquiry: r.id })} className="w-full flex items-center justify-between gap-2 px-5 py-2.5 text-left hover:bg-slate-50">
                    <span className="min-w-0"><span className="block text-[13px] font-semibold text-slate-800 truncate">{r.name || r.email || "Unnamed"}{r.test && <span className="ml-1.5 text-[10px] font-bold uppercase text-sky-600">Test</span>}</span><span className="block text-[11.5px] text-slate-500 truncate">{r.error || r.assignedName || (r.inQueue ? "Manager queue" : r.company) || ago(r.createdAt)}</span></span>
                    <StatusBadge status={r.status} />
                  </button></li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <Confirm open={confirm === "rotate"} busy={busy === "rotateKey"} onClose={() => setConfirm(null)} tone="danger" title="Issue a new key?" confirm="Issue new key"
        body={<>The current {s.kind === "snippet" ? "snippet" : "webhook URL"} stops working <b>immediately</b>. Replace it on {s.kind === "snippet" ? "your website" : "your form tool"} with the new one.</>}
        onConfirm={async () => { await act("rotateKey", {}, "New key issued. Update your website or form tool now."); setConfirm(null); }} />
      <Confirm open={confirm === "delete"} busy={busy === "deleteSource"} onClose={() => setConfirm(null)} tone="danger" title={`Disconnect "${s.name}"?`} confirm="Disconnect"
        body="Harvin will reject new submissions from this source immediately. Existing enquiries and their assignments are kept."
        onConfirm={async () => { if (await act("deleteSource", {}, "Source disconnected")) { setConfirm(null); ctx.go("connect"); } }} />
    </div>
  );
}
