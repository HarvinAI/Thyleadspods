"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Mail, Phone, UserSearch, Users } from "lucide-react";
import { Card } from "@/components/enterprise/head/kit";
import { LinkedInLink, PersonAvatar } from "@/components/enterprise/data-building/shared";
import { WatchAdd } from "@/components/enterprise/data-building/watchlist-button";
import { RevealContact } from "@/components/enterprise/reveal-contact";
import EnrichPeopleModal, { type PeopleRequest } from "@/components/enterprise/sdr/watchlists/enrich-people-modal";
import { loadPeople, startPeopleSearch, type CompanyPeople, type FoundPerson } from "@/components/enterprise/data-building/explore/api";

const FIRST = 5;

function PersonRow({ actor, p, company, domain, employees }: { actor: string; p: FoundPerson; company: string; domain: string; employees: string }) {
  const contact = { name: p.name, title: p.title, linkedin: p.linkedin, company, domain, employeeCount: employees };
  return (
    <li className="flex items-start gap-3 py-3">
      <PersonAvatar photo={p.photo} name={p.name} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 min-w-0"><span className="truncate text-[13.5px] font-semibold text-slate-900">{p.name}</span>{p.linkedin && <LinkedInLink url={p.linkedin} label={`${p.name} on LinkedIn`} size={14} />}</p>
        <p className="truncate text-[12.5px] text-slate-500" title={p.title}>{p.title || "No title on record"}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-slate-700">
        {p.email ? <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 hover:text-slate-900 hover:underline"><Mail size={13} className="text-slate-400" />{p.email}</a> : <RevealContact kind="email" projectId={p.projectId} contact={contact} />}
        {p.phone ? <span className="inline-flex items-center gap-1.5 tabular-nums"><Phone size={13} className="text-slate-400" />{p.phone}</span> : <RevealContact kind="phone" projectId={p.projectId} contact={contact} />}
        </div>
      </div>
      <WatchAdd actor={actor} icon name={p.name} people={[{ name: p.name, title: p.title, company, companyDomain: domain, linkedin: p.linkedin, email: p.email, phone: p.phone, photo: p.photo }]} />
    </li>
  );
}

export default function CompanyPeopleCard({ actor, domain, name, employees }: { actor: string; domain: string; name: string; employees: string }) {
  const [data, setData] = useState<CompanyPeople | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastRun, setLastRun] = useState("");

  const load = useCallback(() => loadPeople(actor, domain).then((d) => { setFailed(!d); if (d) setData(d); }), [actor, domain]);
  useEffect(() => { void load(); }, [load]);
  const running = data?.running || null;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => void load(), 6000);
    return () => window.clearInterval(t);
  }, [running, load]);

  const submit = async (req: PeopleRequest) => {
    setBusy(true);
    setError("");
    const r = await startPeopleSearch(actor, [{ domain, name }], req);
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    setOpen(false);
    setLastRun(r.id);
    setData((d) => ({ people: d?.people || [], running: { id: r.id, name: `People at ${name}` } }));
  };

  const people = data?.people || [];
  const listId = running?.id || lastRun;
  return (
    <Card title={`People${people.length ? ` (${people.length})` : ""}`} icon={<Users size={17} className="text-[#8B2E3A]" />} action={
      <button type="button" onClick={() => { setError(""); setOpen(true); }} disabled={!!running}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--primary)] text-white text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-60">
        {running ? <Loader2 size={14} className="animate-spin" /> : <UserSearch size={14} />}{running ? "Finding people" : people.length ? "Find more people" : "Find people"}
      </button>
    }>
      {running && <p className="mb-2 text-[12.5px] text-slate-500">Searching {name}. People appear here as they&apos;re found.</p>}
      {!data && !failed && <div className="space-y-2" aria-busy>{[0, 1, 2].map((i) => <div key={i} className="h-10 rounded-lg skln" />)}</div>}
      {failed && !data && <p className="text-[13px] text-slate-500">Couldn&apos;t load people. <button type="button" onClick={() => void load()} className="font-semibold text-[#8B2E3A] hover:underline">Try again</button></p>}
      {data && people.length === 0 && !running && <p className="text-[13px] text-slate-500">{lastRun ? "Nobody matched those job titles. Try different titles." : "No people from this company in your workspace yet."}</p>}
      {people.length > 0 && <ul className="-my-1 divide-y divide-slate-100">{(all ? people : people.slice(0, FIRST)).map((p) => <PersonRow actor={actor} key={`${p.projectId}:${p.linkedin || p.name}`} p={p} company={name} domain={domain} employees={employees} />)}</ul>}
      {(people.length > FIRST || listId) && (
        <div className="mt-3 flex items-center gap-4 text-[12.5px] font-semibold text-[#8B2E3A]">
          {people.length > FIRST && <button type="button" onClick={() => setAll(!all)} className="hover:underline">{all ? "Show fewer" : `View all ${people.length} people`}</button>}
          {listId && <Link href={`/data-building/lists?list=${encodeURIComponent(listId)}`} className="hover:underline">Open the list</Link>}
        </div>
      )}
      {open && <EnrichPeopleModal actor={actor} count={1} selectedOnly={false} companyName={name} error={error} busy={busy} onClose={() => setOpen(false)} onSubmit={(req) => void submit(req)} />}
    </Card>
  );
}
