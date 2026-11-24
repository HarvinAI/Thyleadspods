"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Building2, CalendarDays, ChevronsRight, Loader2, Mail, MapPin, Phone, Plus, Tag, UserRound, Users, X,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { useAeActor, aeSend, fmtDate, fmtTime } from "@/components/enterprise/ae/ae-ui";
import { Initials, LinkedInGlyph, type ToastFn } from "@/components/enterprise/sdr/inbox/parts";

export type ContactProbe = { email?: string; name?: string; linkedin?: string; company?: string; headline?: string; avatar?: string };

type Ctx = {
  key: string;
  known: boolean;
  contact: { name: string; title: string; company: string; domain: string; email: string; phone: string; linkedin: string; industry: string; location: string; opportunityId: string };
  meetings: Array<{ key: string; title: string; startAt: number; status: string }>;
  tags: string[];
  notes: Array<{ id: string; byName: string; text: string; at: number }>;
};

const TAG_TONES = ["bg-orange-50 text-orange-700 border-orange-200", "bg-blue-50 text-blue-700 border-blue-200", "bg-emerald-50 text-emerald-700 border-emerald-200", "bg-violet-50 text-violet-700 border-violet-200", "bg-rose-50 text-rose-700 border-rose-200"];

function linkedinHref(u: string): string {
  if (!u) return "";
  return /^https?:\/\//.test(u) ? u : `https://${u.replace(/^\/+/, "")}`;
}

export default function ContactPanel({ probe, toast, variant = "email" }: { probe: ContactProbe | null; toast: ToastFn; variant?: "email" | "linkedin" }) {
  const actor = useAeActor();
  const [got, setGot] = useState<{ sig: string; ctx: Ctx | null } | null>(null);
  const [tagOpen, setTagOpen] = useState(false);
  const [tag, setTag] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const pEmail = probe?.email || "";
  const pName = probe?.name || "";
  const pLinkedin = probe?.linkedin || "";
  const pCompany = probe?.company || "";
  const sig = probe ? `${pEmail}|${pLinkedin}|${pName}|${pCompany}` : "";
  useEffect(() => {
    if (!actor || !sig) return;
    let off = false;
    const q = new URLSearchParams({ actor });
    if (pEmail) q.set("email", pEmail);
    if (pName) q.set("name", pName);
    if (pLinkedin) q.set("linkedin", pLinkedin);
    if (pCompany) q.set("company", pCompany);
    fetch(`/api/ae/inbox/context?${q}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off) setGot({ sig, ctx: j }); })
      .catch(() => { if (!off) setGot({ sig, ctx: null }); });
    return () => { off = true; };
  }, [actor, sig, pEmail, pName, pLinkedin, pCompany]);
  const ctx = got?.sig === sig ? got.ctx : null;
  const loading = got?.sig !== sig;
  const setCtx = (fn: (c: Ctx | null) => Ctx | null) => setGot((g) => (g ? { ...g, ctx: fn(g.ctx) } : g));

  if (!probe) return null;

  async function act(body: Record<string, unknown>, okMsg: string) {
    if (!ctx?.key) { toast("Add an email or profile to this contact before saving", "warn"); return false; }
    setBusy(true);
    const r = await aeSend<{ tags: string[]; notes: Ctx["notes"] }>("/api/ae/inbox/context", "POST", actor, { key: ctx.key, name: ctx.contact.name, ...body });
    setBusy(false);
    if (!r.ok) { toast(r.error, "err"); return false; }
    setCtx((c) => (c ? { ...c, tags: r.data.tags, notes: r.data.notes } : c));
    toast(okMsg);
    return true;
  }

  const c = ctx?.contact;
  const name = c?.name || probe.name || probe.email || "Contact";
  const title = c?.title || probe.headline || "";
  const company = c?.company || probe.company || "";
  const linkedin = c?.linkedin || probe.linkedin || "";

  return (
    <div className="flex flex-col gap-4 min-h-0 overflow-y-auto bg-white rounded-2xl border border-slate-200/80 p-5">
      <div className="flex items-start gap-3">
        {probe.avatar ? <img src={probe.avatar} alt="" className="w-14 h-14 rounded-full object-cover shrink-0" /> : <Initials name={name} size={56} />}
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold text-slate-900 truncate">{name}</p>
          {title && <p className="text-[13px] text-slate-500 leading-snug">{title}</p>}
          {company && variant === "email" && <p className="text-[13px] text-slate-500">{company}</p>}
          {variant === "linkedin" && company && !title.includes(company) && <p className="text-[13px] text-slate-500">{company}</p>}
        </div>
        {linkedin && <a href={linkedinHref(linkedin)} target="_blank" rel="noopener noreferrer" title="Open LinkedIn profile"><LinkedInGlyph size={22} /></a>}
      </div>
      {variant === "linkedin" ? (
        linkedin ? (
          <a href={linkedinHref(linkedin)} target="_blank" rel="noopener noreferrer" className="self-start inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#FEF3EE] text-[#C94C1E] text-[13.5px] font-semibold hover:bg-[#FCE5D8]">View profile ↗</a>
        ) : null
      ) : c?.domain ? (
        <Link href={`/ae/accounts/${encodeURIComponent(c.domain)}`} className="self-start inline-flex items-center h-10 px-5 rounded-xl border border-slate-200 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50">View in CRM</Link>
      ) : null}

      {loading && !ctx ? <Loader2 size={18} className="animate-spin text-slate-300 mx-auto" /> : (
        <>
          <section>
            <h3 className="text-[14px] font-bold text-slate-900 mb-2">{variant === "linkedin" ? "About" : "Contact information"}</h3>
            <ul className="space-y-2 text-[13px] text-slate-600">
              {variant === "linkedin" && title && <li className="flex items-center gap-2.5"><UserRound size={15} className="text-slate-400 shrink-0" />{c?.title || title}</li>}
              {variant === "email" && (c?.email || probe.email) && <li className="flex items-center gap-2.5"><Mail size={15} className="text-slate-400 shrink-0" /><span className="truncate">{c?.email || probe.email}</span></li>}
              {c?.phone && <li className="flex items-center gap-2.5"><Phone size={15} className="text-slate-400 shrink-0" />{c.phone}</li>}
              {c?.location && <li className="flex items-center gap-2.5"><MapPin size={15} className="text-slate-400 shrink-0" />{c.location}</li>}
              {company && <li className="flex items-center gap-2.5"><Building2 size={15} className="text-slate-400 shrink-0" />{company}</li>}
              {linkedin && <li className="flex items-center gap-2.5"><Users size={15} className="text-slate-400 shrink-0" /><a href={linkedinHref(linkedin)} target="_blank" rel="noopener noreferrer" className="truncate hover:text-[#C94C1E]">{linkedin.replace(/^https?:\/\/(www\.)?/, "")}</a></li>}
              {c?.industry && <li className="flex items-center gap-2.5"><Tag size={15} className="text-slate-400 shrink-0" />{c.industry}</li>}
              {!c?.phone && !c?.location && !company && !linkedin && !(c?.email || probe.email) && <li className="text-slate-400">No contact details yet.</li>}
            </ul>
          </section>

          {variant === "linkedin" && <NotesBlock ctx={ctx} noteOpen={noteOpen} setNoteOpen={setNoteOpen} note={note} setNote={setNote} busy={busy} onAdd={async () => { if (await act({ action: "note", text: note }, "Note added")) { setNote(""); setNoteOpen(false); } }} />}
          {variant === "linkedin" && <TagsBlock ctx={ctx} tagOpen={tagOpen} setTagOpen={setTagOpen} tag={tag} setTag={setTag} busy={busy} onAdd={async () => { if (await act({ action: "tag-add", tag }, "Tag added")) { setTag(""); setTagOpen(false); } }} onRemove={(t) => void act({ action: "tag-remove", tag: t }, "Tag removed")} />}

          <section>
            <h3 className="text-[14px] font-bold text-slate-900 mb-2">Related</h3>
            {c?.domain || company ? (
              <Link href={c?.domain ? `/ae/accounts/${encodeURIComponent(c.domain)}` : "/ae/meetings"} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50">
                <span className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 grid place-items-center"><Building2 size={18} /></span>
                <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-slate-900 truncate">{company || c?.domain}</span><span className="block text-[12px] text-slate-500">Account</span></span>
                <ChevronsRight size={18} className="text-indigo-500" />
              </Link>
            ) : <p className="text-[12.5px] text-slate-400">No account linked to this contact.</p>}
          </section>

          <section>
            <h3 className="text-[14px] font-bold text-slate-900 mb-2">Recent meetings</h3>
            {ctx?.meetings.length ? (
              <ul className="space-y-2">
                {ctx.meetings.map((m) => (
                  <li key={m.key}>
                    <Link href={`/ae/meetings/${encodeURIComponent(m.key)}`} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50">
                      <CalendarDays size={18} className="text-slate-500 shrink-0" />
                      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-slate-900 truncate">{m.title}</span><span className="block text-[12px] text-slate-500">{fmtDate(m.startAt)} · {fmtTime(m.startAt)}</span></span>
                      <span className="text-[12.5px] font-semibold text-[#2563EB]">View</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-3 p-3 rounded-xl border border-slate-200">
                <CalendarDays size={18} className="text-slate-400" />
                <span className="text-[13px] text-slate-600">No meetings yet<br /><Link href="/ae?create=1" className="text-[#2563EB] font-semibold">Schedule a meeting</Link></span>
              </div>
            )}
          </section>

          {variant === "email" && <TagsBlock ctx={ctx} tagOpen={tagOpen} setTagOpen={setTagOpen} tag={tag} setTag={setTag} busy={busy} onAdd={async () => { if (await act({ action: "tag-add", tag }, "Tag added")) { setTag(""); setTagOpen(false); } }} onRemove={(t) => void act({ action: "tag-remove", tag: t }, "Tag removed")} />}
          {variant === "email" && <NotesBlock ctx={ctx} noteOpen={noteOpen} setNoteOpen={setNoteOpen} note={note} setNote={setNote} busy={busy} onAdd={async () => { if (await act({ action: "note", text: note }, "Note added")) { setNote(""); setNoteOpen(false); } }} />}
        </>
      )}
    </div>
  );
}

function TagsBlock({ ctx, tagOpen, setTagOpen, tag, setTag, busy, onAdd, onRemove }: {
  ctx: Ctx | null; tagOpen: boolean; setTagOpen: (v: boolean) => void; tag: string; setTag: (v: string) => void; busy: boolean; onAdd: () => void; onRemove: (t: string) => void;
}) {
  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[14px] font-bold text-slate-900">Tags</h3>
        <button type="button" onClick={() => setTagOpen(!tagOpen)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#2563EB]"><Plus size={13} /> Add tag</button>
      </div>
      {tagOpen && (
        <form onSubmit={(e) => { e.preventDefault(); onAdd(); }} className="flex gap-2 mb-2">
          <input autoFocus value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. High priority" maxLength={40}
            className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:border-[#C94C1E]/60" />
          <button type="submit" disabled={busy || !tag.trim()} className="h-9 px-3 rounded-lg bg-[#C94C1E] text-white text-[12.5px] font-semibold disabled:opacity-50">Add</button>
        </form>
      )}
      {ctx?.tags.length ? (
        <div className="flex flex-wrap gap-2">
          {ctx.tags.map((t, i) => (
            <span key={t} className={cx("group inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[12.5px] font-medium", TAG_TONES[i % TAG_TONES.length])}>
              {t}
              <button type="button" onClick={() => onRemove(t)} className="opacity-50 hover:opacity-100" aria-label={`Remove ${t}`}><X size={12} /></button>
            </span>
          ))}
        </div>
      ) : !tagOpen ? <p className="text-[12.5px] text-slate-400">No tags yet.</p> : null}
    </section>
  );
}

function NotesBlock({ ctx, noteOpen, setNoteOpen, note, setNote, busy, onAdd }: {
  ctx: Ctx | null; noteOpen: boolean; setNoteOpen: (v: boolean) => void; note: string; setNote: (v: string) => void; busy: boolean; onAdd: () => void;
}) {
  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[14px] font-bold text-slate-900">Notes</h3>
        <button type="button" onClick={() => setNoteOpen(!noteOpen)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#2563EB]"><Plus size={13} /> Add note</button>
      </div>
      {noteOpen && (
        <div className="mb-2">
          <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Add what you learned about this contact"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] resize-none focus:outline-none focus:border-[#C94C1E]/60" />
          <div className="flex justify-end gap-2 mt-1.5">
            <button type="button" onClick={() => setNoteOpen(false)} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="button" onClick={onAdd} disabled={busy || !note.trim()} className="h-8 px-3 rounded-lg bg-[#C94C1E] text-white text-[12.5px] font-semibold disabled:opacity-50">Save note</button>
          </div>
        </div>
      )}
      {ctx?.notes.length ? (
        <ul className="space-y-2">
          {ctx.notes.slice(0, 4).map((n) => (
            <li key={n.id} className="border-l-[3px] border-[#C94C1E] bg-slate-50 rounded-r-lg px-3 py-2.5">
              <p className="text-[13px] text-slate-700 leading-snug whitespace-pre-wrap">{n.text}</p>
              <p className="mt-1 text-[11.5px] text-slate-400">{fmtDate(n.at)} · by {n.byName}</p>
            </li>
          ))}
        </ul>
      ) : !noteOpen ? <p className="text-[12.5px] text-slate-400">No notes yet.</p> : null}
    </section>
  );
}
