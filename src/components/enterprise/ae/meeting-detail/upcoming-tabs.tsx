"use client";

import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangle, Building2, ChevronRight, CircleHelp, ExternalLink, FileText, Globe, Layers, Lightbulb, Mail,
  MapPin, MessageSquareQuote, Newspaper, NotebookPen, Phone, Share2, Sparkles, Target, TrendingUp, UserRound, Users, Zap,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { CompanyLogo, fmtDate } from "@/components/enterprise/ae/ae-ui";
import { AiStatus, BetaBadge, Btn, Bubble, Bullets, Linkedin, Modal, Panel, RegenButton, copyText, useAi } from "./parts";
import { briefText, type Ctx } from "./meeting-detail";
import type { BriefAi, DetailData, PersonAi, TalkingAi } from "./types";

function accountHref(d: DetailData): string {
  const domain = d.account?.domain || d.meeting.domain;
  return domain ? `/ae/accounts/${encodeURIComponent(domain)}` : "";
}

function signalsHref(d: DetailData): string {
  const domain = d.account?.domain || d.meeting.domain;
  const company = d.account?.company || d.meeting.company;
  const q = new URLSearchParams();
  if (domain) q.set("domain", domain);
  if (company) q.set("company", company);
  return `/ae/signals?${q.toString()}`;
}

function websiteUrl(raw: string): string {
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function linkedinUrl(raw: string): string {
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
}

function notesLines(text: string): string[] {
  return String(text || "").split(/\n|(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.replace(/^[-•*\d.)\s]+/, "").trim()).filter((s) => s.length > 3).slice(0, 6);
}

function useBrief(ctx: Ctx) {
  return useAi<BriefAi>(ctx.d.meeting.key, "brief", ctx.d.ai.brief, { auto: true, enabled: ctx.d.aiLive, onResult: (r) => ctx.remember("brief", r) });
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_1fr] gap-3 py-2.5 border-t border-slate-100 first:border-t-0 text-[13.5px]">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-900 font-medium min-w-0 break-words">{children || <span className="text-slate-400 font-normal">—</span>}</span>
    </div>
  );
}

function PersonAbout({ ctx, open }: { ctx: Ctx; open: boolean }) {
  const p = ctx.d.prospect;
  const ai = useAi<PersonAi>(ctx.d.meeting.key, "person", ctx.d.ai.person, { auto: open, enabled: ctx.d.aiLive, onResult: (r) => ctx.remember("person", r) });
  if (!open) return null;
  const first = (p.name || "this person").split(" ")[0];
  return (
    <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-bold text-slate-900 flex items-center gap-1.5"><Sparkles size={14} className="text-violet-600" /> About {first}</p>
        {ai.data && <RegenButton ai={ai} />}
      </div>
      {(p.headline || p.summary) && (
        <p className="mt-2 text-[13px] text-slate-700 whitespace-pre-wrap">{[p.headline, p.summary].filter(Boolean).join("\n\n")}</p>
      )}
      {ai.data ? (
        <div className="mt-2 space-y-2">
          {ai.data.about && <p className="text-[13px] text-slate-700 leading-relaxed">{ai.data.about}</p>}
          {!!ai.data.angles?.length && (
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Conversation angles</p>
              <Bullets items={ai.data.angles} color="bg-violet-500" />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2">
          {ctx.d.aiLive
            ? <AiStatus ai={ai} label="Summarise this person" />
            : <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace, so only the profile fields on record are shown.</p>}
        </div>
      )}
      {!!p.attributes.length && (
        <details className="mt-3">
          <summary className="text-[12px] font-semibold text-slate-600 cursor-pointer">Profile fields on record ({p.attributes.length})</summary>
          <dl className="mt-2 grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            {p.attributes.map((a) => (
              <div key={a.label} className="contents"><dt className="text-slate-500 truncate">{a.label}</dt><dd className="text-slate-800 break-words">{a.value}</dd></div>
            ))}
          </dl>
        </details>
      )}
      <p className="mt-3 text-[11px] text-slate-400">Harvin doesn&apos;t read LinkedIn posts — this uses the profile and outreach data we hold.</p>
    </div>
  );
}

function SdrModal({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const s = ctx.d.sdr;
  if (!s) return null;
  const booked = [ctx.d.meeting, ...ctx.d.previousMeetings].filter((m) => m.bookedByEmail === s.email).length;
  return (
    <Modal title="SDR profile" onClose={onClose}
      footer={<><Btn onClick={async () => ctx.flash(await copyText(s.email) ? "Email copied" : "Couldn't copy")}>Copy email</Btn><a href={`mailto:${s.email}?subject=${encodeURIComponent(ctx.d.meeting.title)}`} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-semibold bg-[#C94C1E] hover:bg-[#A93D18] text-white"><Mail size={15} /> Email {s.name.split(" ")[0]}</a></>}>
      <div className="flex items-center gap-4">
        <Bubble name={s.name} size={56} tone="violet" />
        <div className="min-w-0">
          <p className="text-[16px] font-bold text-slate-900">{s.name}</p>
          <p className="text-[13px] text-slate-500">{s.title}</p>
          <p className="text-[13px] text-slate-600 mt-0.5">{s.email}</p>
        </div>
      </div>
      <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-[13px] text-slate-700">
        Booked {booked} meeting{booked === 1 ? "" : "s"} with {ctx.d.account?.company || ctx.d.meeting.company || "this account"} for you.
      </div>
    </Modal>
  );
}

function ShareModal({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const text = briefText(ctx.d);
  const subject = `Meeting brief: ${ctx.d.meeting.title}`;
  return (
    <Modal title="Share meeting brief" subtitle="Copy it, or open it in your email client." onClose={onClose} wide
      footer={<>
        <Btn onClick={async () => { ctx.flash(await copyText(text) ? "Brief copied" : "Couldn't copy"); }}>Copy</Btn>
        <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px] font-semibold bg-[#C94C1E] hover:bg-[#A93D18] text-white"><Mail size={15} /> Email brief</a>
      </>}>
      <pre className="whitespace-pre-wrap text-[13px] text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-4 max-h-[50vh] overflow-auto font-sans">{text}</pre>
    </Modal>
  );
}

export function Participants({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const people = [
    d.prospect.name ? { name: d.prospect.name, role: d.prospect.title || "Prospect", note: "Primary", tone: "violet" as const } : null,
    { name: d.me.name, role: d.me.title || "Account Executive", note: "", tone: "pink" as const },
    d.sdr ? { name: d.sdr.name, role: "SDR", note: "Booked Meeting", tone: "blue" as const } : null,
  ].filter(Boolean) as Array<{ name: string; role: string; note: string; tone: "violet" | "pink" | "blue" }>;
  const extra = d.meeting.attendees ? d.meeting.attendees.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean) : [];
  return (
    <Panel icon={<Users size={18} />} tone="slate" title="Meeting Participants">
      <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-x-4 gap-y-4">
        {people.map((p) => (
          <div key={`${p.name}-${p.role}`} className="flex items-center gap-3 min-w-0">
            <Bubble name={p.name} size={40} tone={p.tone} />
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-slate-900 truncate">{p.name}</p>
              <p className="text-[12px] text-slate-500 truncate">{p.role}{p.note ? <span className="text-slate-400"> ({p.note})</span> : null}</p>
            </div>
          </div>
        ))}
        {extra.map((e) => (
          <div key={e} className="flex items-center gap-3 min-w-0">
            <Bubble name={e} size={40} tone="green" />
            <p className="text-[13px] text-slate-700 truncate">{e}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function OverviewTab({ ctx, onTab }: { ctx: Ctx; onTab: (t: string) => void }) {
  const d = ctx.d;
  const p = d.prospect;
  const a = d.account;
  const brief = useBrief(ctx);
  const [about, setAbout] = useState(false);
  const [sdrOpen, setSdrOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const acctHref = accountHref(d);
  const pains = brief.data?.painPoints?.length ? brief.data.painPoints : notesLines(d.meeting.sdrNotes);
  const whyFallback = d.signals.length
    ? `Account signals: ${d.signals.map((s) => s.evidence || s.label).slice(0, 3).join("; ")}.`
    : d.meeting.channel || d.meeting.campaign ? `Booked from ${[d.meeting.channel, d.meeting.campaign].filter(Boolean).join(" · ")}.` : "";

  const quick = [
    d.sdr ? { icon: <UserRound size={17} />, label: `View SDR Profile (${d.sdr.name})`, onClick: () => setSdrOpen(true), chevron: true } : null,
    { icon: <ExternalLink size={17} />, label: "Open in CRM", href: acctHref, chevron: false },
    { icon: <Building2 size={17} />, label: "View Account Details", href: acctHref, chevron: true },
    { icon: <NotebookPen size={17} />, label: "Add Notes", onClick: ctx.openNote, chevron: false },
    { icon: <Share2 size={17} />, label: "Share Meeting Brief", onClick: () => setShareOpen(true), chevron: false },
  ].filter(Boolean) as Array<{ icon: React.ReactNode; label: string; href?: string; onClick?: () => void; chevron: boolean }>;

  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1fr_1.05fr_1.15fr] gap-5 items-start">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-slate-900">Prospect Details</h3>
          <button type="button" onClick={() => onTab("prospect")} className="text-[12.5px] font-semibold text-blue-600 hover:text-blue-700">More</button>
        </div>
        <div className="mt-4 flex items-center gap-4">
          <Bubble name={p.name || d.meeting.company} size={68} tone="violet" />
          <div className="min-w-0">
            <p className="text-[19px] font-bold text-slate-900 truncate">{p.name || "Unknown contact"}</p>
            <p className="text-[14px] text-slate-600 truncate">{p.title || "—"}</p>
          </div>
        </div>
        <p className="mt-4 flex items-center gap-2.5 text-[15px] font-semibold text-slate-800"><Building2 size={17} className="text-slate-400" /> {a?.company || d.meeting.company || "—"}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13.5px]">
          {p.linkedin
            ? <a href={linkedinUrl(p.linkedin)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-blue-600 hover:underline"><Linkedin size={16} /> LinkedIn</a>
            : <span className="inline-flex items-center gap-1.5 text-slate-400" title="No LinkedIn profile on record"><Linkedin size={16} /> LinkedIn</span>}
          <button type="button" onClick={() => setAbout((v) => !v)} className="inline-flex items-center gap-1.5 font-semibold text-blue-600 hover:underline">
            <ExternalLink size={15} /> {about ? "Hide Details" : "View Details"}
          </button>
        </div>
        <PersonAbout ctx={ctx} open={about} />
        <div className="mt-4 border-t border-slate-100 pt-1">
          <Row label="Company">{a?.company || d.meeting.company}</Row>
          <Row label="Industry">{a?.industry || d.meeting.industry}</Row>
          <Row label="Company Size">{a?.size}</Row>
          <Row label="Location">{a?.location || p.location}</Row>
          <Row label="Website">{a?.website ? <a href={websiteUrl(a.website)} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{a.website.replace(/^https?:\/\//, "")}</a> : ""}</Row>
        </div>
      </section>

      <div className="space-y-5">
        <Panel icon={<Zap size={18} />} tone="violet" title="Why Now?">
          {brief.data?.whyNow
            ? <p className="text-[13.5px] text-slate-700 leading-relaxed">{brief.data.whyNow}</p>
            : brief.loading
              ? <AiStatus ai={brief} />
              : whyFallback
                ? <p className="text-[13.5px] text-slate-700 leading-relaxed">{whyFallback}</p>
                : d.aiLive ? <AiStatus ai={brief} label="Work out why now" /> : <p className="text-[13px] text-slate-400">No trigger recorded for this meeting yet.</p>}
        </Panel>
        <Panel icon={<Target size={18} />} tone="red" title={d.sdr ? "Key Pain Points (from SDR)" : "Key Pain Points"}>
          {brief.loading && !pains.length ? <AiStatus ai={brief} /> : <Bullets items={pains} color="bg-rose-500" empty="The SDR didn't record pain points for this meeting." />}
        </Panel>
        <Participants ctx={ctx} />
      </div>

      <div className="space-y-5">
        <Panel icon={<Sparkles size={18} />} tone="green" title="AI Meeting Brief" badge={<BetaBadge />} className="bg-gradient-to-br from-emerald-50/60 to-white"
          action={brief.data ? <RegenButton ai={brief} /> : undefined}>
          {brief.data?.brief
            ? <p className="text-[13.5px] text-slate-700 leading-relaxed">{brief.data.brief}</p>
            : d.aiLive ? <AiStatus ai={brief} label="Generate brief" /> : <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace yet.</p>}
        </Panel>
        <Panel icon={<FileText size={18} />} tone="blue" title="Quick Actions">
          <div className="space-y-2.5">
            {quick.map((q) => {
              const cls = "w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-200 text-[14px] text-slate-800 hover:bg-slate-50 hover:border-slate-300 transition-colors text-left";
              const inner = (<><span className="text-slate-500">{q.icon}</span><span className="flex-1 truncate">{q.label}</span>{q.chevron ? <ChevronRight size={16} className="text-slate-400" /> : <ExternalLink size={14} className="text-slate-300" />}</>);
              if (q.href !== undefined) {
                return q.href
                  ? <Link key={q.label} href={q.href} className={cls}>{inner}</Link>
                  : <span key={q.label} className={cx(cls, "opacity-50 cursor-not-allowed")} title="No company domain on this meeting">{inner}</span>;
              }
              return <button key={q.label} type="button" onClick={q.onClick} className={cls}>{inner}</button>;
            })}
          </div>
        </Panel>
      </div>

      {sdrOpen && <SdrModal ctx={ctx} onClose={() => setSdrOpen(false)} />}
      {shareOpen && <ShareModal ctx={ctx} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

function newsDate(s: string): string {
  const t = Date.parse(s);
  return Number.isFinite(t) ? fmtDate(t) : s;
}

export function ProspectAccountTab({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const p = d.prospect;
  const a = d.account;
  const brief = useBrief(ctx);
  const acctHref = accountHref(d);
  const reasons = brief.data?.accountReasons?.length
    ? brief.data.accountReasons
    : [
      a?.industry && a?.size ? `${a.industry} company with ${a.size} employees` : "",
      ...d.signals.map((s) => `${s.label}${s.evidence ? `: ${s.evidence}` : ""}`),
      a?.inCampaign ? "Engaged through an active outreach campaign" : "",
    ].filter(Boolean).slice(0, 4);
  const acctSignals = [
    ...d.signals.map((s) => ({ text: s.evidence ? `${s.label} — ${s.evidence}` : `${s.label} signal detected`, on: true })),
    ...(brief.data?.accountSignals || []).map((t) => ({ text: t, on: true })),
    d.meeting.opportunityId ? { text: "Opportunity already exists in Harvin", on: true } : { text: "No opportunity created yet", on: false },
  ].slice(0, 6);
  const first = (p.name || "").split(" ")[0] || "them";
  const [about, setAbout] = useState(false);

  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-3 gap-5 items-start">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <h3 className="text-[17px] font-bold text-slate-900">Prospect Details</h3>
        <div className="mt-4 flex items-start gap-4">
          <Bubble name={p.name || "?"} size={62} tone="violet" />
          <div className="min-w-0 flex-1">
            <p className="text-[18px] font-bold text-slate-900 flex items-center gap-2 truncate">
              {p.name || "Unknown contact"}
              {p.linkedin && <a href={linkedinUrl(p.linkedin)} target="_blank" rel="noopener noreferrer" title="LinkedIn profile" className="text-blue-600"><Linkedin size={16} /></a>}
            </p>
            <p className="text-[13.5px] text-slate-600">{p.title || "—"}</p>
            <span className="mt-1.5 inline-block px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-violet-50 text-violet-700">Primary Contact</span>
          </div>
          {acctHref && (
            <Link href={acctHref} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-[12.5px] font-semibold text-blue-600 hover:bg-slate-50">
              <ExternalLink size={14} /> View in CRM
            </Link>
          )}
        </div>
        <div className="mt-5 space-y-3 text-[13.5px]">
          {p.email && <a href={`mailto:${p.email}`} className="flex items-center gap-3 text-blue-600 hover:underline break-all"><Mail size={17} className="text-slate-400 shrink-0" /> {p.email}</a>}
          {p.phone && <a href={`tel:${p.phone}`} className="flex items-center gap-3 text-slate-800"><Phone size={17} className="text-slate-400 shrink-0" /> {p.phone}</a>}
          {p.title && <p className="flex items-center gap-3 text-slate-800"><Building2 size={17} className="text-slate-400 shrink-0" /> {p.title}</p>}
          {p.location && <p className="flex items-center gap-3 text-slate-800"><MapPin size={17} className="text-slate-400 shrink-0" /> {p.location}</p>}
        </div>
        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-[14.5px] font-bold text-slate-900">About {first}</p>
            <button type="button" onClick={() => setAbout((v) => !v)} className="text-[12.5px] font-semibold text-blue-600 hover:underline">{about ? "Hide" : "Generate profile"}</button>
          </div>
          {!about && (
            <p className="mt-1.5 text-[13.5px] text-slate-600 leading-relaxed">
              {d.ai.person?.about || p.headline || p.summary || `${p.name || "This contact"}${p.title ? ` is ${p.title}` : ""}${a?.company ? ` at ${a.company}` : ""}.`}
            </p>
          )}
          <PersonAbout ctx={ctx} open={about} />
        </div>
        {!!p.tags.length && (
          <div className="mt-4 flex flex-wrap gap-2">
            {p.tags.map((t) => (
              <span key={t} className={cx("px-3 py-1.5 rounded-lg text-[12.5px] font-semibold", t === "Engaged" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700")}>{t}</span>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <h3 className="text-[17px] font-bold text-slate-900">Account Details</h3>
        <div className="mt-4 flex items-start gap-4">
          <CompanyLogo name={a?.company || d.meeting.company} domain={a?.domain || d.meeting.domain} size={62} />
          <div className="min-w-0 flex-1">
            <p className="text-[18px] font-bold text-slate-900 truncate">{a?.company || d.meeting.company || "Unknown account"}</p>
            <p className="text-[13px] text-slate-500 truncate">{[a?.industry || d.meeting.industry, a?.departments].filter(Boolean).join(" • ") || "—"}</p>
          </div>
          {acctHref && (
            <Link href={acctHref} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-[12.5px] font-semibold text-blue-600 hover:bg-slate-50">
              <ExternalLink size={14} /> View Account
            </Link>
          )}
        </div>
        <div className="mt-5 space-y-3 text-[13.5px] text-slate-800">
          {a?.website && <a href={websiteUrl(a.website)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-blue-600 hover:underline"><Globe size={17} className="text-slate-400 shrink-0" /> {a.website.replace(/^https?:\/\//, "")}</a>}
          {a?.size && <p className="flex items-center gap-3"><Users size={17} className="text-slate-400 shrink-0" /> {a.size}</p>}
          {(a?.industry || d.meeting.industry) && <p className="flex items-center gap-3"><Layers size={17} className="text-slate-400 shrink-0" /> {a?.industry || d.meeting.industry}</p>}
          {a?.location && <p className="flex items-center gap-3"><MapPin size={17} className="text-slate-400 shrink-0" /> {a.location}</p>}
          {a?.revenue && <p className="flex items-center gap-3"><TrendingUp size={17} className="text-slate-400 shrink-0" /> {a.revenue}</p>}
          {a?.description && <p className="flex items-start gap-3 leading-relaxed"><FileText size={17} className="text-slate-400 shrink-0 mt-0.5" /> <span>{a.description}</span></p>}
          {!a && <p className="text-[13px] text-slate-400">This company isn&apos;t in your accounts database yet.</p>}
        </div>
        <div className="mt-5 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
          <p className="flex items-center gap-2 text-[14px] font-bold text-slate-900"><Target size={17} className="text-emerald-600" /> Why This Account Matters</p>
          <div className="mt-3">
            {brief.loading && !reasons.length ? <AiStatus ai={brief} /> : <Bullets items={reasons} color="bg-slate-700" empty="Not enough account data yet to say." />}
          </div>
        </div>
      </section>

      <div className="space-y-5">
        <Panel icon={<Newspaper size={18} />} tone="violet" title="Recent Company News"
          action={<Link href={signalsHref(d)} className="inline-flex px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">View All</Link>}>
          {d.news.length ? (
            <ul className="divide-y divide-slate-100">
              {d.news.slice(0, 4).map((n) => (
                <li key={n.url || n.title} className="py-2.5 flex items-start gap-3 text-[13px]">
                  <span className="w-24 shrink-0 text-slate-500">{newsDate(n.publishedAt)}</span>
                  <span className="flex-1 text-slate-800">{n.title}</span>
                  {n.url && <a href={n.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 shrink-0" aria-label="Open article"><ExternalLink size={15} /></a>}
                </li>
              ))}
            </ul>
          ) : <p className="text-[13px] text-slate-400">No news collected for this company yet.</p>}
        </Panel>

        {!!d.tech.length && (
          <Panel icon={<Layers size={18} />} tone="green" title="Technology Stack (Detected)"
            action={acctHref ? <Link href={acctHref} className="inline-flex px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-blue-600 hover:bg-slate-50">View in CRM</Link> : undefined}>
            <div className="grid grid-cols-4 @min-[1400px]:grid-cols-5 gap-3">
              {d.tech.slice(0, 10).map((t) => (
                <div key={t.name} className="flex flex-col items-center gap-1.5 text-center" title={t.category}>
                  {t.icon
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={t.icon} alt="" width={32} height={32} className="w-8 h-8 object-contain" />
                    : <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 text-[13px] font-bold flex items-center justify-center">{t.name.charAt(0)}</span>}
                  <span className="text-[11.5px] text-slate-600 leading-tight line-clamp-2">{t.name}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}

        <Panel icon={<TrendingUp size={18} />} tone="blue" title="Account Signals"
          action={d.techUpdatedAt ? <span className="text-[11.5px] text-slate-400">Tech scanned {fmtDate(d.techUpdatedAt)}</span> : undefined}>
          <ul className="space-y-2.5">
            {acctSignals.map((s) => (
              <li key={s.text} className="flex items-start gap-2.5 text-[13.5px] text-slate-700">
                <span className={cx("mt-0.5 w-4 h-4 rounded-full border-2 shrink-0", s.on ? "border-emerald-500" : "border-slate-300 bg-slate-200")} />
                <span>{s.text}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

export function TalkingPointsTab({ ctx }: { ctx: Ctx }) {
  const d = ctx.d;
  const ai = useAi<TalkingAi>(d.meeting.key, "talking", d.ai.talking, { auto: true, enabled: d.aiLive, onResult: (r) => ctx.remember("talking", r) });
  const t = ai.data;
  const waiting = (
    <div className="py-1">{d.aiLive ? <AiStatus ai={ai} label="Generate talking points" /> : <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace yet.</p>}</div>
  );
  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[1.25fr_1fr_1fr] gap-5 items-start">
      <div className="@min-[1100px]:col-span-2 grid grid-cols-1 @min-[900px]:grid-cols-[1.1fr_1fr] gap-5">
        <Panel icon={<Sparkles size={18} />} tone="violet" title="Recommended Talking Points (AI)" className="bg-gradient-to-br from-violet-50/50 to-white"
          action={t ? <RegenButton ai={ai} /> : undefined}>
          <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">Based on SDR discovery, account context and recent interactions.</p>
          {t ? <Bullets items={t.talkingPoints || []} color="bg-violet-600" /> : waiting}
        </Panel>
        <Panel icon={<AlertTriangle size={18} />} tone="red" title="Potential Objections (Be Prepared)" className="bg-gradient-to-br from-rose-50/50 to-white">
          {t ? <Bullets items={t.objections || []} color="bg-rose-500" /> : waiting}
        </Panel>
        <Panel icon={<CircleHelp size={18} />} tone="violet" title="Sample Discovery Questions">
          <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">Use these to uncover deeper insights during the meeting.</p>
          {t ? <Bullets items={t.questions || []} color="bg-violet-600" /> : waiting}
        </Panel>
        <Panel icon={<Lightbulb size={18} />} tone="green" title="Key Value Points to Highlight" className="bg-gradient-to-br from-emerald-50/40 to-white">
          <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">Topics most relevant to this prospect.</p>
          {t ? <Bullets items={t.valuePoints || []} color="bg-emerald-500" /> : waiting}
        </Panel>
      </div>
      <div className="space-y-5">
        <Panel icon={<MessageSquareQuote size={18} />} tone="blue" title="Suggested Messaging" className="bg-gradient-to-br from-blue-50/50 to-white">
          <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">Angles to tailor your conversation.</p>
          {t ? (
            <div className="space-y-2.5">
              {(t.messaging || []).map((m) => (
                <button key={m} type="button" title="Copy" onClick={async () => ctx.flash(await copyText(m) ? "Copied" : "Couldn't copy")}
                  className="w-full text-left px-4 py-3 rounded-xl bg-white border border-slate-200 text-[13px] text-slate-700 hover:border-slate-300">
                  &ldquo;{m.replace(/^["“]|["”]$/g, "")}&rdquo;
                </button>
              ))}
              {!(t.messaging || []).length && <p className="text-[13px] text-slate-400">No suggestions.</p>}
            </div>
          ) : waiting}
        </Panel>
        {!!d.documents.length && (
          <Panel icon={<FileText size={18} />} tone="amber" title="Reference Material">
            <p className="-mt-1 mb-3 text-[12.5px] text-slate-500">Resources to share during or after the meeting.</p>
            <ul className="space-y-2">
              {d.documents.map((doc) => (
                <li key={doc.id}>
                  <a href={withBase(`/api/portal/documents/${encodeURIComponent(doc.id)}`)} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-[13.5px] text-slate-800">
                    <FileText size={17} className="text-rose-500 shrink-0" />
                    <span className="flex-1 truncate">{doc.name}</span>
                    <ExternalLink size={15} className="text-slate-400" />
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
