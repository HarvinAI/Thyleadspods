"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft, Building2, CalendarDays, Check, ExternalLink, FileText, Flag, Link2, Lightbulb, Mail,
  MoreHorizontal, Pencil, Plus, Users, Coins, Activity as ActivityIcon, Phone,
} from "lucide-react";
import { Avatar, Badge, cx } from "@/components/enterprise/head/kit";
import {
  CompanyLogo, OutcomeBadge, StageBadge, STAGE_TEXT, aeSend, ago, fmtDate, fmtRange, inrFull, useAeActor, useAeData,
} from "@/components/enterprise/ae/ae-ui";
import type { OppPerson } from "@/lib/enterprise/ae-opportunities";
import { Btn, Field, Modal, Toast, inputCls, useToast } from "./parts";
import { DealRoomTab } from "./deal-room";
import { CONTACT_ROLES, ROLE_TONE, type Opp, type OppDetailResponse } from "./types";

const TABS = [
  { k: "overview", t: "Overview" }, { k: "meetings", t: "Meetings" }, { k: "stakeholders", t: "Stakeholders" },
  { k: "dealroom", t: "Deal room" }, { k: "activity", t: "Activity" },
];

function Linkedin({ size = 14 }: { size?: number }) {
  return <span className="inline-grid place-items-center rounded-[3px] bg-[#0A66C2] text-white font-bold leading-none" style={{ width: size, height: size, fontSize: size * 0.62 }}>in</span>;
}

function Box({ title, icon, action, children, className }: { title: ReactNode; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0", className)}>
      <header className="flex items-center justify-between gap-3 mb-3.5">
        <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2.5">{icon}{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}

function EditBtn({ onClick, label = "Edit" }: { onClick: () => void; label?: string }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-blue-600 hover:text-blue-700"><Pencil size={13} /> {label}</button>;
}

function websiteOf(o: Opp): string {
  const w = o.website || (o.domain ? `https://${o.domain}` : "");
  return w && !/^https?:\/\//.test(w) ? `https://${w}` : w;
}

function ContactModal({ initial, onClose, onSave }: { initial?: OppPerson; onClose: () => void; onSave: (c: OppPerson) => Promise<boolean> }) {
  const [c, setC] = useState<OppPerson>(initial || { name: "", title: "", email: "", phone: "", linkedin: "", role: "" });
  const [busy, setBusy] = useState(false);
  const up = (k: keyof OppPerson) => (e: { target: { value: string } }) => setC((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Modal title={initial ? "Edit contact" : "Add contact"} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary disabled={busy || !(c.name.trim() || c.email.trim())} onClick={async () => { setBusy(true); const ok = await onSave(c); setBusy(false); if (ok) onClose(); }}>{busy ? "Saving…" : "Save contact"}</Btn></>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name"><input className={inputCls} value={c.name} onChange={up("name")} autoFocus /></Field>
        <Field label="Title"><input className={inputCls} value={c.title} onChange={up("title")} /></Field>
        <Field label="Email"><input className={inputCls} value={c.email} onChange={up("email")} /></Field>
        <Field label="Phone"><input className={inputCls} value={c.phone} onChange={up("phone")} /></Field>
        <Field label="LinkedIn URL"><input className={inputCls} value={c.linkedin} onChange={up("linkedin")} /></Field>
        <Field label="Role in the deal">
          <select className={inputCls} value={c.role} onChange={up("role")}>
            <option value="">—</option>
            {CONTACT_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

function ContactMenu({ onRole, onEdit, onRemove }: { onRole: (r: string) => void; onEdit: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            <p className="px-3.5 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Set role</p>
            {CONTACT_ROLES.map((r) => <button key={r} type="button" onClick={() => { setOpen(false); onRole(r); }} className="w-full text-left px-3.5 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">{r}</button>)}
            <div className="my-1 border-t border-slate-100" />
            <button type="button" onClick={() => { setOpen(false); onEdit(); }} className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">Edit details</button>
            <button type="button" onClick={() => { setOpen(false); onRemove(); }} className="w-full text-left px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50">Remove</button>
          </div>
        </>
      )}
    </div>
  );
}

function TeamModal({ opp, onClose, onSave }: { opp: Opp; onClose: () => void; onSave: (team: Opp["team"]) => Promise<boolean> }) {
  const [team, setTeam] = useState(opp.team.length ? opp.team : [{ email: "", name: "", title: "", label: "Owner" }]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Opp["team"][number], v: string) => setTeam((t) => t.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  return (
    <Modal title="Edit opportunity team" onClose={onClose} width={680}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary disabled={busy} onClick={async () => { setBusy(true); const ok = await onSave(team.filter((m) => m.name.trim() || m.email.trim())); setBusy(false); if (ok) onClose(); }}>{busy ? "Saving…" : "Save team"}</Btn></>}>
      <div className="space-y-2">
        {team.map((m, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_130px_auto] gap-2">
            <input className={inputCls} placeholder="Name" value={m.name} onChange={(e) => set(i, "name", e.target.value)} />
            <input className={inputCls} placeholder="Email" value={m.email} onChange={(e) => set(i, "email", e.target.value)} />
            <input className={inputCls} placeholder="Title" value={m.title} onChange={(e) => set(i, "title", e.target.value)} />
            <select className={inputCls} value={m.label} onChange={(e) => set(i, "label", e.target.value)}>
              {["Owner", "Assigned", "Supporting", "Executive Sponsor"].map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <button type="button" onClick={() => setTeam((t) => t.filter((_, j) => j !== i))} className="w-10 h-10 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50">×</button>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setTeam((t) => [...t, { email: "", name: "", title: "", label: "Supporting" }])} className="mt-3 text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">+ Add team member</button>
    </Modal>
  );
}

function AccountModal({ opp, onClose, onSave }: { opp: Opp; onClose: () => void; onSave: (v: Record<string, string>) => Promise<boolean> }) {
  const [v, setV] = useState({ company: opp.company, domain: opp.domain, industry: opp.industry, companySize: opp.companySize, location: opp.location, website: opp.website, name: opp.name });
  const [busy, setBusy] = useState(false);
  const up = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Modal title="Edit account information" onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary disabled={busy} onClick={async () => { setBusy(true); const ok = await onSave(v); setBusy(false); if (ok) onClose(); }}>{busy ? "Saving…" : "Save"}</Btn></>}>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2"><Field label="Opportunity name"><input className={inputCls} value={v.name} onChange={up("name")} /></Field></div>
        <Field label="Account name"><input className={inputCls} value={v.company} onChange={up("company")} /></Field>
        <Field label="Domain"><input className={inputCls} value={v.domain} onChange={up("domain")} /></Field>
        <Field label="Industry"><input className={inputCls} value={v.industry} onChange={up("industry")} /></Field>
        <Field label="Company size"><input className={inputCls} value={v.companySize} onChange={up("companySize")} placeholder="500–1,000" /></Field>
        <Field label="Location"><input className={inputCls} value={v.location} onChange={up("location")} /></Field>
        <Field label="Website"><input className={inputCls} value={v.website} onChange={up("website")} /></Field>
      </div>
    </Modal>
  );
}

function Stat({ icon, tone, label, children }: { icon: ReactNode; tone: string; label: string; children: ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-start gap-3.5 min-w-0">
      <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0", tone)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] text-slate-500 mb-1">{label}</p>
        {children}
      </div>
    </div>
  );
}

export default function OpportunityDetail({ id }: { id: string }) {
  const actor = useAeActor();
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, loading, setData } = useAeData<OppDetailResponse>(`/api/ae/opportunities?id=${encodeURIComponent(id)}`);
  const [tab, setTab] = useState(params?.get("tab") || "overview");
  const [toast, flash] = useToast();
  const [contactEdit, setContactEdit] = useState<{ index: number; c?: OppPerson } | null>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [descEdit, setDescEdit] = useState<string | null>(null);
  const [painEdit, setPainEdit] = useState<string | null>(null);
  const [amountEdit, setAmountEdit] = useState<string | null>(null);
  const [closeEdit, setCloseEdit] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [allNotes, setAllNotes] = useState(false);
  const [allContacts, setAllContacts] = useState(false);
  const [busy, setBusy] = useState(false);

  const opp = data?.opportunity;
  const meetings = useMemo(() => data?.meetings || [], [data]);
  const [now] = useState(() => Date.now());
  const nextMeeting = useMemo(() => meetings.filter((m) => m.status === "upcoming" && m.startAt > now).sort((a, b) => a.startAt - b.startAt)[0], [meetings, now]);

  const apply = (o: Opp) => setData((d) => (d ? { ...d, opportunity: o } : d));

  async function patch(body: Record<string, unknown>, msg = ""): Promise<boolean> {
    setBusy(true);
    const r = await aeSend<{ opportunity: Opp }>("/api/ae/opportunities", "PATCH", actor, { id, ...body });
    setBusy(false);
    if (!r.ok || !r.data.opportunity) { flash(r.error || "Couldn't save your changes. Try again."); return false; }
    apply(r.data.opportunity);
    if (msg) flash(msg);
    return true;
  }

  if (loading) return <p className="px-8 py-16 text-center text-[13px] text-slate-400">Loading opportunity…</p>;
  if (error || !opp) {
    return (
      <div className="px-8 py-16 text-center">
        <p className="text-[14px] text-rose-600">{error || "This opportunity couldn't be found."}</p>
        <Link href="/ae/opportunities" className="mt-3 inline-block text-[13px] font-semibold text-[#8B2E3A]">Back to opportunities</Link>
      </div>
    );
  }

  const site = websiteOf(opp);
  const sortedNotes = [...opp.notes].sort((a, b) => b.at - a.at);
  const shownContacts = allContacts ? opp.contacts : opp.contacts.slice(0, 3);
  const linkedinCompany = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(opp.company)}`;

  const updateContacts = (contacts: OppPerson[], msg: string) => patch({ action: "update", contacts }, msg);

  return (
    <div className="px-8 pt-4 pb-10 @container">
      <Link href="/ae/opportunities" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-4"><ArrowLeft size={16} /> Back to opportunities</Link>
      <div className="flex items-start gap-4 mb-5 flex-wrap">
        <CompanyLogo name={opp.company} domain={opp.domain} size={68} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[30px] font-bold text-slate-900 tracking-tight leading-tight truncate">{opp.company}</h1>
            {site && <a href={site} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700" title={site}><ExternalLink size={20} /></a>}
          </div>
          <div className="mt-1.5 flex items-center gap-3 flex-wrap text-[14.5px] text-slate-600">
            <span>{opp.name}</span>
            <StageBadge stage={opp.stage} />
            {opp.amount > 0 && <span className="font-bold text-slate-900">{inrFull(opp.amount)}</span>}
            {opp.closeDate && <span className="text-slate-500">Close date: <span className="font-semibold text-slate-800">{fmtDate(Date.parse(opp.closeDate))}</span></span>}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 px-5 mb-5 flex items-center gap-8 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.k} type="button" onClick={() => { setTab(t.k); router.replace(`/ae/opportunities/${id}${t.k === "overview" ? "" : `?tab=${t.k}`}`); }}
            className={cx("relative py-3.5 text-[14px] font-semibold whitespace-nowrap", tab === t.k ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
            {t.t}{t.k === "stakeholders" && opp.contacts.length ? ` (${opp.contacts.length})` : ""}{t.k === "meetings" && meetings.length ? ` (${meetings.length})` : ""}
            {tab === t.k && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#8B2E3A] rounded" />}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-5 @min-[1100px]:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5 min-w-0">
            <div className="grid grid-cols-2 @min-[900px]:grid-cols-4 gap-4">
              <Stat icon={<Flag size={19} />} tone="bg-amber-50 text-amber-600" label="Stage">
                <select value={opp.stage} disabled={busy} onChange={(e) => void patch({ action: "update", stage: e.target.value }, `Stage set to ${STAGE_TEXT[e.target.value]}`)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-800">
                  {(data?.stages || []).map((s) => <option key={s} value={s}>{STAGE_TEXT[s] || s}</option>)}
                </select>
              </Stat>
              <Stat icon={<Coins size={19} />} tone="bg-orange-50 text-orange-500" label="Amount">
                {amountEdit === null ? (
                  <button type="button" onClick={() => setAmountEdit(String(opp.amount || ""))} className="group text-left">
                    <span className="text-[19px] font-bold text-slate-900">{inrFull(opp.amount)}</span>
                    <Pencil size={12} className="inline ml-1.5 text-slate-300 group-hover:text-slate-500" />
                  </button>
                ) : (
                  <form onSubmit={async (e) => { e.preventDefault(); if (await patch({ action: "update", amount: Number(amountEdit.replace(/[^\d.]/g, "")) || 0 }, "Amount updated")) setAmountEdit(null); }} className="flex gap-1.5">
                    <input autoFocus value={amountEdit} onChange={(e) => setAmountEdit(e.target.value)} onBlur={() => setTimeout(() => setAmountEdit(null), 150)} inputMode="numeric" className="w-full h-9 px-2 rounded-lg border border-slate-200 text-[13.5px]" />
                    <button type="submit" className="w-9 h-9 rounded-lg bg-[#8B2E3A] text-white grid place-items-center shrink-0"><Check size={15} /></button>
                  </form>
                )}
              </Stat>
              <Stat icon={<CalendarDays size={19} />} tone="bg-blue-50 text-blue-600" label="Close date">
                {closeEdit === null ? (
                  <button type="button" onClick={() => setCloseEdit(opp.closeDate)} className="group text-left">
                    <span className="text-[19px] font-bold text-slate-900">{opp.closeDate ? fmtDate(Date.parse(opp.closeDate)) : "Set date"}</span>
                    <Pencil size={12} className="inline ml-1.5 text-slate-300 group-hover:text-slate-500" />
                  </button>
                ) : (
                  <input type="date" autoFocus value={closeEdit} onChange={async (e) => { const v = e.target.value; setCloseEdit(v); if (await patch({ action: "update", closeDate: v }, "Close date updated")) setCloseEdit(null); }}
                    onBlur={() => setTimeout(() => setCloseEdit(null), 200)} className="w-full h-9 px-2 rounded-lg border border-slate-200 text-[13.5px]" />
                )}
              </Stat>
              <Stat icon={<CalendarDays size={19} />} tone="bg-sky-50 text-sky-600" label="Next meeting">
                {nextMeeting ? (
                  <Link href={`/ae/meetings/${encodeURIComponent(nextMeeting.key)}`} className="block hover:text-[#8B2E3A]">
                    <span className="block text-[17px] font-bold text-slate-900">{fmtDate(nextMeeting.startAt)}</span>
                    <span className="block text-[12.5px] text-slate-500 truncate">{nextMeeting.meetingType || nextMeeting.title}</span>
                  </Link>
                ) : (
                  <Link href="/ae" className="block">
                    <span className="block text-[14px] font-semibold text-slate-500">None scheduled</span>
                    <span className="block text-[12.5px] text-[#8B2E3A] font-semibold">Open calendar →</span>
                  </Link>
                )}
              </Stat>
            </div>

            <div className="grid gap-5 @min-[900px]:grid-cols-2">
              <Box title="Account information" icon={<Building2 size={18} className="text-slate-600" />} action={<EditBtn onClick={() => setAcctOpen(true)} />}>
                <dl className="grid grid-cols-[130px_1fr] gap-y-3 text-[13.5px]">
                  <dt className="text-slate-500">Account name</dt><dd className="font-semibold text-slate-900">{opp.company}</dd>
                  <dt className="text-slate-500">Industry</dt><dd className="text-slate-800">{opp.industry || "—"}</dd>
                  <dt className="text-slate-500">Company size</dt><dd className="text-slate-800">{opp.companySize || "—"}</dd>
                  <dt className="text-slate-500">Location</dt><dd className="text-slate-800">{opp.location || "—"}</dd>
                  <dt className="text-slate-500">Website</dt>
                  <dd>{site ? <a href={site} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">{site.replace(/^https?:\/\//, "")} <ExternalLink size={12} /></a> : "—"}</dd>
                  <dt className="text-slate-500">Owner</dt><dd className="flex items-center gap-2"><Avatar name={opp.ownerName || opp.ownerEmail} size={24} /><span className="text-slate-800">{opp.ownerName}{opp.ownerEmail === data?.me.email ? " (You)" : ""}</span></dd>
                </dl>
              </Box>

              <Box title="Key contacts" icon={<Users size={18} className="text-slate-600" />}
                action={<button type="button" onClick={() => setContactEdit({ index: -1 })} className="inline-flex items-center gap-1 text-[13px] font-semibold text-blue-600 hover:text-blue-700"><Plus size={14} /> Add contact</button>}>
                {opp.contacts.length === 0 ? <p className="text-[13px] text-slate-500">No contacts yet. Add the people involved in this deal.</p> : (
                  <ul className="divide-y divide-slate-100">
                    {shownContacts.map((c, i) => (
                      <li key={`${c.email}-${i}`} className="py-2.5 flex items-center gap-3">
                        <Avatar name={c.name || c.email} size={40} />
                        <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-slate-900 truncate">{c.name || c.email}</span><span className="block text-[12px] text-slate-500 truncate">{c.title}</span></span>
                        {c.role && <Badge tone={ROLE_TONE[c.role] || "slate"}>{c.role}</Badge>}
                        <ContactMenu
                          onRole={(r) => void updateContacts(opp.contacts.map((x, j) => (j === i ? { ...x, role: r } : x)), `${c.name || "Contact"} marked as ${r}`)}
                          onEdit={() => setContactEdit({ index: i, c })}
                          onRemove={() => void updateContacts(opp.contacts.filter((_, j) => j !== i), "Contact removed")} />
                      </li>
                    ))}
                  </ul>
                )}
                {opp.contacts.length > 3 && (
                  <button type="button" onClick={() => setAllContacts((v) => !v)} className="mt-2 text-[13px] font-semibold text-blue-600 hover:text-blue-700">{allContacts ? "Show fewer" : `View all contacts (${opp.contacts.length})`}</button>
                )}
              </Box>

              <Box title="Opportunity description" icon={<FileText size={18} className="text-slate-600" />} action={descEdit === null ? <EditBtn onClick={() => setDescEdit(opp.description)} /> : undefined}>
                {descEdit === null ? (
                  <p className="text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-line">{opp.description || "No description yet."}</p>
                ) : (
                  <div>
                    <textarea autoFocus value={descEdit} onChange={(e) => setDescEdit(e.target.value)} className={cx(inputCls, "h-32 py-2 resize-y")} />
                    <div className="mt-2 flex justify-end gap-2"><Btn onClick={() => setDescEdit(null)}>Cancel</Btn><Btn primary disabled={busy} onClick={async () => { if (await patch({ action: "update", description: descEdit }, "Description saved")) setDescEdit(null); }}>Save</Btn></div>
                  </div>
                )}
              </Box>

              <Box title="Pain points from SDR discovery" icon={<Lightbulb size={18} className="text-slate-600" />} action={painEdit === null ? <EditBtn onClick={() => setPainEdit(opp.painPoints.join("\n"))} /> : undefined}>
                {painEdit === null ? (
                  opp.painPoints.length ? (
                    <ul className="space-y-1.5 text-[13.5px] text-slate-700">{opp.painPoints.map((p) => <li key={p} className="flex gap-2"><span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />{p}</li>)}</ul>
                  ) : <p className="text-[13px] text-slate-500">No pain points captured yet.</p>
                ) : (
                  <div>
                    <textarea autoFocus value={painEdit} onChange={(e) => setPainEdit(e.target.value)} placeholder="One pain point per line" className={cx(inputCls, "h-32 py-2 resize-y")} />
                    <div className="mt-2 flex justify-end gap-2"><Btn onClick={() => setPainEdit(null)}>Cancel</Btn><Btn primary disabled={busy} onClick={async () => { if (await patch({ action: "update", painPoints: painEdit.split("\n") }, "Pain points saved")) setPainEdit(null); }}>Save</Btn></div>
                  </div>
                )}
              </Box>
            </div>

            <Box title="Recent notes" icon={<FileText size={18} className="text-slate-600" />}
              action={opp.notes.length > 2 ? <button type="button" onClick={() => setAllNotes((v) => !v)} className="text-[13px] font-semibold text-blue-600">{allNotes ? "Show fewer" : "View all notes"}</button> : undefined}>
              <form onSubmit={async (e) => { e.preventDefault(); if (note.trim() && await patch({ action: "note", text: note.trim() }, "Note added")) setNote(""); }} className="flex items-center gap-2 mb-3">
                <Avatar name={data?.me.name || ""} size={34} />
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" className={cx(inputCls, "flex-1")} />
                <Btn primary type="submit" disabled={busy || !note.trim()}>Add note</Btn>
              </form>
              {sortedNotes.length === 0 ? <p className="text-[13px] text-slate-500">No notes yet.</p> : (
                <ul className="space-y-3">
                  {(allNotes ? sortedNotes : sortedNotes.slice(0, 2)).map((n) => (
                    <li key={n.id || n.at} className="flex items-start gap-3">
                      <Avatar name={n.byName || n.by} size={34} />
                      <div className="min-w-0">
                        <p className="text-[13px]"><span className="font-semibold text-slate-900">{n.byName || n.by}</span><span className="text-slate-400 ml-2">{new Date(n.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</span></p>
                        <p className="text-[13.5px] text-slate-700 whitespace-pre-line">{n.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Box>
          </div>

          <div className="space-y-5 min-w-0">
            <Box title="Opportunity team" icon={<Users size={18} className="text-slate-600" />} action={<EditBtn onClick={() => setTeamOpen(true)} />}>
              <ul className="space-y-3">
                {opp.team.map((m, i) => (
                  <li key={`${m.email}-${i}`} className="flex items-center gap-3">
                    <Avatar name={m.name || m.email} size={40} />
                    <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-slate-900 truncate">{m.name || m.email}</span><span className="block text-[12px] text-slate-500 truncate">{m.title}</span></span>
                    {m.label && <Badge tone={m.label === "Owner" ? "slate" : m.label === "Assigned" ? "green" : "slate"}>{m.label}</Badge>}
                  </li>
                ))}
                {opp.team.length === 0 && <li className="text-[13px] text-slate-500">No team members yet.</li>}
              </ul>
            </Box>
            <Box title="Quick links" icon={<Link2 size={18} className="text-slate-600" />}>
              <ul className="divide-y divide-slate-100 text-[13.5px]">
                <li>{opp.domain ? <Link href={`/ae/accounts/${encodeURIComponent(opp.domain)}`} className="flex items-center justify-between py-2.5 text-blue-600 hover:text-blue-700">View in CRM <ExternalLink size={14} /></Link>
                  : <span className="flex items-center justify-between py-2.5 text-slate-400" title="Add the account domain to open it in the CRM">View in CRM <ExternalLink size={14} /></span>}</li>
                <li><a href={linkedinCompany} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between py-2.5 text-blue-600 hover:text-blue-700">View account on LinkedIn <Linkedin size={14} /></a></li>
                <li>{opp.sourceMeetingKey ? <Link href={`/ae/meetings/${encodeURIComponent(opp.sourceMeetingKey)}?tab=interactions`} className="flex items-center justify-between py-2.5 text-blue-600 hover:text-blue-700">View SDR outreach <ExternalLink size={14} /></Link>
                  : <span className="flex items-center justify-between py-2.5 text-slate-400" title="This opportunity wasn't created from an SDR meeting">View SDR outreach <ExternalLink size={14} /></span>}</li>
              </ul>
            </Box>
          </div>
        </div>
      )}

      {tab === "meetings" && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          {meetings.length === 0 ? <p className="py-14 text-center text-[13px] text-slate-500">No meetings linked to this account yet.</p> : (
            <ul className="divide-y divide-slate-100">
              {[...meetings].sort((a, b) => b.startAt - a.startAt).map((m) => (
                <li key={m.key}>
                  <Link href={`/ae/meetings/${encodeURIComponent(m.key)}`} className="px-5 py-4 flex items-center gap-4 hover:bg-slate-50/70 flex-wrap">
                    <span className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 grid place-items-center shrink-0"><CalendarDays size={19} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold text-slate-900">{m.title}</span>
                      <span className="block text-[12.5px] text-slate-500">{fmtDate(m.startAt)} · {fmtRange(m.startAt, m.durationMin)} · {m.meetingType}{m.bookedByName ? ` · Booked by ${m.bookedByName} (${m.bookedByRole})` : ""}</span>
                    </span>
                    {m.status === "upcoming" ? <Badge tone="amber">Upcoming</Badge> : m.status === "cancelled" ? <Badge tone="slate">Cancelled</Badge> : <OutcomeBadge outcome={m.outcome} />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "stakeholders" && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <div className="px-5 py-4 flex items-center justify-between">
            <h3 className="text-[15.5px] font-bold text-slate-900">Stakeholders ({opp.contacts.length})</h3>
            <Btn primary onClick={() => setContactEdit({ index: -1 })}><Plus size={15} /> Add contact</Btn>
          </div>
          {opp.contacts.length === 0 ? <p className="pb-12 text-center text-[13px] text-slate-500">No stakeholders yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-[12px] text-slate-500 bg-slate-50/70 border-y border-slate-100">
                  {["Name", "Role", "Email", "Phone", "LinkedIn", ""].map((h) => <th key={h} className="px-5 py-2.5 font-semibold">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {opp.contacts.map((c, i) => (
                    <tr key={`${c.email}-${i}`}>
                      <td className="px-5 py-3"><span className="flex items-center gap-3"><Avatar name={c.name || c.email} size={34} /><span><span className="block font-semibold text-slate-900">{c.name || "—"}</span><span className="block text-[12px] text-slate-500">{c.title}</span></span></span></td>
                      <td className="px-5 py-3">{c.role ? <Badge tone={ROLE_TONE[c.role] || "slate"}>{c.role}</Badge> : <span className="text-slate-400">—</span>}</td>
                      <td className="px-5 py-3">{c.email ? <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 text-blue-600 hover:underline"><Mail size={13} />{c.email}</a> : "—"}</td>
                      <td className="px-5 py-3">{c.phone ? <span className="inline-flex items-center gap-1.5 text-slate-700"><Phone size={13} />{c.phone}</span> : "—"}</td>
                      <td className="px-5 py-3">{c.linkedin ? <a href={/^https?:/.test(c.linkedin) ? c.linkedin : `https://${c.linkedin}`} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1"><Linkedin size={13} /> Profile</a> : "—"}</td>
                      <td className="px-5 py-3 text-right">
                        <span className="inline-flex"><ContactMenu
                          onRole={(r) => void updateContacts(opp.contacts.map((x, j) => (j === i ? { ...x, role: r } : x)), `${c.name || "Contact"} marked as ${r}`)}
                          onEdit={() => setContactEdit({ index: i, c })}
                          onRemove={() => void updateContacts(opp.contacts.filter((_, j) => j !== i), "Contact removed")} /></span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "dealroom" && <DealRoomTab opp={opp} meetings={meetings} actor={actor} onChange={apply} flash={flash} />}

      {tab === "activity" && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
          {opp.activity.length === 0 ? <p className="py-10 text-center text-[13px] text-slate-500">No activity yet.</p> : (
            <ol className="relative border-l border-slate-200 ml-3 space-y-5">
              {[...opp.activity, ...(opp.dealRoom?.activity || [])].sort((a, b) => b.at - a.at).filter((a, i, arr) => arr.findIndex((x) => x.title === a.title && Math.abs(x.at - a.at) < 2000) === i).map((a) => (
                <li key={a.id || `${a.at}-${a.title}`} className="ml-6">
                  <span className="absolute -left-[13px] w-6 h-6 rounded-full bg-white border border-slate-200 grid place-items-center text-slate-500"><ActivityIcon size={12} /></span>
                  <p className="text-[13.5px] font-semibold text-slate-900">{a.title}</p>
                  {a.detail && <p className="text-[13px] text-slate-600">{a.detail}</p>}
                  <p className="text-[12px] text-slate-400 mt-0.5">{a.byName || a.by} · {a.source || "Harvin"} · {ago(a.at)}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {contactEdit && (
        <ContactModal initial={contactEdit.c} onClose={() => setContactEdit(null)} onSave={(c) => (contactEdit.index < 0
          ? patch({ action: "contact", contact: c }, "Contact added")
          : updateContacts(opp.contacts.map((x, j) => (j === contactEdit.index ? c : x)), "Contact updated"))} />
      )}
      {teamOpen && <TeamModal opp={opp} onClose={() => setTeamOpen(false)} onSave={(team) => patch({ action: "update", team }, "Team updated")} />}
      {acctOpen && <AccountModal opp={opp} onClose={() => setAcctOpen(false)} onSave={(v) => patch({ action: "update", ...v }, "Account information saved")} />}
      <Toast msg={toast} />
    </div>
  );
}
