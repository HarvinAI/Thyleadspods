"use client";

import { useEffect, useState } from "react";
import { Briefcase, Building2, CalendarDays, CircleCheck, CircleDashed, Mail, MapPin, Phone, Tag, UserRound, X } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { cx } from "@/components/enterprise/head/kit";
import { LinkedInLink, PersonAvatar } from "@/components/enterprise/data-building/shared";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import { personOf, type Lead } from "@/components/enterprise/data-building/db-leads";
import { WatchAdd } from "@/components/enterprise/data-building/watchlist-button";
import { fmtDate, loadReveals, type Reveal } from "@/components/enterprise/data-building/explore/api";

function Line({ icon: Icon, label, children }: { icon: typeof Mail; label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[18px_120px_minmax(0,1fr)] items-start gap-2 py-2 border-b border-slate-100 last:border-b-0">
      <Icon size={14} className="mt-0.5 text-slate-400" />
      <span className="text-[12.5px] text-slate-500">{label}</span>
      <div className="min-w-0 text-[13px] text-slate-900 break-words">{children}</div>
    </div>
  );
}

const none = <span className="text-slate-400">Not available</span>;

function ContactState({ found, label }: { found: boolean; label: string }) {
  return found
    ? <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-700"><CircleCheck size={12} />{label} found</span>
    : <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-400"><CircleDashed size={12} />Not extracted yet</span>;
}

export default function PersonPanel({ actor, lead, onClose, onOpenCompany }: { actor: string; lead: Lead; onClose: () => void; onOpenCompany: (c: { domain: string; name: string }) => void }) {
  const who = `${lead.projectId}:${lead.id}`;
  const [loaded, setLoaded] = useState<{ who: string; reveals: Reveal[] } | null>(null);
  useEffect(() => {
    let live = true;
    void loadReveals(actor, { name: lead.name, linkedin: lead.linkedin, domain: lead.accountDomain, email: lead.email }).then((r) => { if (live) setLoaded({ who, reveals: r }); });
    return () => { live = false; };
  }, [actor, who, lead.name, lead.linkedin, lead.accountDomain, lead.email]);
  const reveals = loaded && loaded.who === who ? loaded.reveals : null;
  const contact = { name: lead.name, title: lead.title, linkedin: lead.linkedin, company: lead.accountName, domain: lead.accountDomain, employeeCount: lead.employees };
  const emailReveal = reveals?.find((r) => r.kind === "email");
  const phoneReveal = reveals?.find((r) => r.kind === "phone");

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="flex items-start gap-4 px-5 py-4 border-b border-slate-200">
        <PersonAvatar photo={lead.photo} name={lead.name} size={52} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><h2 className="text-[18px] leading-tight font-semibold text-slate-900 truncate">{lead.name || "Unknown"}</h2><LinkedInLink url={lead.linkedin} label={`${lead.name} on LinkedIn`} /></div>
          <p className="mt-0.5 text-[13px] text-slate-600 truncate">{lead.title || "No title on record"}</p>
          {lead.accountDomain && (
            <button type="button" onClick={() => onOpenCompany({ domain: lead.accountDomain, name: lead.accountName })} className="mt-2 inline-flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1 text-[12.5px] text-slate-700 hover:border-slate-300 hover:text-slate-900">
              <span className="theme-static grid place-items-center w-5 h-5 rounded bg-white"><CompanyAvatar domain={lead.accountDomain} company={lead.accountName} size={16} /></span>
              {lead.accountName || lead.accountDomain}
            </button>
          )}
        </div>
        <WatchAdd key={who} actor={actor} people={[personOf(lead)]} name={lead.name || "this person"} />
        <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X size={16} /></button>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        <section>
          <h3 className="mb-1 text-[13px] font-semibold text-slate-900">Contact</h3>
          <Line icon={Mail} label="Email">
            {lead.email ? <><span className="block">{lead.email}</span><ContactState found label="Email" /></> : <><RevealContact kind="email" projectId={lead.projectId} contact={contact} /><span className="block mt-1"><ContactState found={false} label="Email" /></span></>}
          </Line>
          <Line icon={Phone} label="Phone">
            {lead.phone ? <><span className="block tabular-nums">{lead.phone}</span><ContactState found label="Phone" /></> : <><RevealContact kind="phone" projectId={lead.projectId} contact={contact} /><span className="block mt-1"><ContactState found={false} label="Phone" /></span></>}
          </Line>
          <Line icon={MapPin} label="Location">{lead.location || none}</Line>
        </section>

        <section>
          <h3 className="mb-1 text-[13px] font-semibold text-slate-900">Role</h3>
          <Line icon={Briefcase} label="Job title">{lead.title || none}</Line>
          <Line icon={Building2} label="Works at">{lead.accountName || lead.accountDomain || none}{lead.accountDomain && <span className="block text-[11.5px] text-slate-400">{lead.accountDomain}</span>}</Line>
          <Line icon={Tag} label="Industry">{lead.industry || none}</Line>
          <Line icon={UserRound} label="Company size">{lead.employees ? `${lead.employees} employees` : none}</Line>
        </section>

        <section>
          <h3 className="mb-1 text-[13px] font-semibold text-slate-900">Where this lead came from</h3>
          <Line icon={Tag} label="Source">{lead.source || none}</Line>
          <Line icon={UserRound} label="Owner">{lead.owner || none}</Line>
          <Line icon={CalendarDays} label="Added">{fmtDate(lead.addedAt) || none}</Line>
          <Line icon={CircleCheck} label="Lead status">{lead.status ? <>{lead.status}{lead.statusAt && <span className="block text-[11.5px] text-slate-400">since {fmtDate(lead.statusAt)}</span>}</> : none}</Line>
          <Line icon={Mail} label="Email extracted">{emailReveal ? <>{emailReveal.status === "revealed" ? "Found" : emailReveal.status.replace("_", " ")} {emailReveal.by && <>by {emailReveal.by}</>}<span className="block text-[11.5px] text-slate-400">{fmtDate(emailReveal.at)}</span></> : reveals ? (lead.email ? "Came with the lead" : "Not yet") : "…"}</Line>
          <Line icon={Phone} label="Phone extracted">{phoneReveal ? <>{phoneReveal.status === "revealed" ? "Found" : phoneReveal.status.replace("_", " ")} {phoneReveal.by && <>by {phoneReveal.by}</>}<span className="block text-[11.5px] text-slate-400">{fmtDate(phoneReveal.at)}</span></> : reveals ? (lead.phone ? "Came with the lead" : "Not yet") : "…"}</Line>
        </section>

        {reveals && reveals.length > 0 && (
          <section>
            <h3 className="mb-2 text-[13px] font-semibold text-slate-900">Extraction history</h3>
            <ol className="space-y-2">
              {reveals.map((r, i) => (
                <li key={i} className="flex items-start gap-2.5 text-[12.5px]">
                  <span className={cx("mt-1 w-2 h-2 rounded-full shrink-0", r.status === "revealed" ? "bg-emerald-500" : "bg-slate-300")} />
                  <span className="min-w-0"><span className="text-slate-900">{r.kind === "email" ? "Email" : "Phone"} {r.status === "revealed" ? "found" : r.status.replace("_", " ")}</span>{r.by && <span className="text-slate-500"> · {r.by}</span>}<span className="block text-[11.5px] text-slate-400">{fmtDate(r.at)}</span></span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
