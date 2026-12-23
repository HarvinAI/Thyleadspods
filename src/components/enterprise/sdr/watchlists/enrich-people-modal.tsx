"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Users, X } from "lucide-react";
import { Btn, TagInput } from "@/components/enterprise/data-building/shared";
import { TitlesField } from "@/components/enterprise/data-building/icp-form";
import { PeoplePerCompany, peopleCap } from "@/components/enterprise/data-building/people-per-company";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";
import { DEFAULT_TITLES } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, FREE_LEADS_PER_COMPANY, creditsLabel, peopleCredits } from "@/lib/enterprise/pricing";

export type PeopleRequest = { titles: string[]; leadLocations: string[]; leadsPerAccount: number };

export default function EnrichPeopleModal({ actor, count, selectedOnly, companyName, place = " in this watchlist", error, busy, onClose, onSubmit }: {
  actor: string; count: number; selectedOnly: boolean; companyName?: string; place?: string; error?: string; busy: boolean; onClose: () => void; onSubmit: (req: PeopleRequest) => void;
}) {
  const company = useCompanyContext(actor);
  const free = !!company.plan.free;
  const [titles, setTitles] = useState<string[]>(DEFAULT_TITLES);
  const [per, setPer] = useState(Math.min(peopleCap(false), 3));
  const [places, setPlaces] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const perShown = Math.min(per, peopleCap(free));
  const submit = () => {
    if (titles.length === 0) { setErr("Add at least one job title."); return; }
    onSubmit({ titles, leadsPerAccount: perShown, leadLocations: places.map(countryCode).filter(Boolean) });
  };
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-slate-900/40 backdrop-blur-[2px] grid place-items-center p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-label="Enrich people" className="w-full max-w-[620px] max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-900">Enrich people</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">{companyName ? <>Who Harvin should find at {companyName}.</> : <>Who Harvin should find at the {count.toLocaleString()} {selectedOnly ? "selected " : ""}compan{count === 1 ? "y" : "ies"}{place}.</>}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </header>
        <div className="px-6 py-5 space-y-5">
          <div>
            <p className="text-[13.5px] font-semibold text-slate-800 mb-1.5">Job titles, in search order</p>
            <TitlesField value={titles} onChange={(v) => { setTitles(v); setErr(""); }} error={err} />
            <p className="text-[12px] text-slate-500 mt-1.5">If a title isn&apos;t found at a company, Harvin finds the closest equivalent role.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-[13.5px] font-semibold text-slate-800">People per company</span>
              <PeoplePerCompany value={perShown} onChange={setPer} free={free} className="mt-1.5 h-10 w-full px-3 rounded-lg border border-slate-300 text-[14px]" />
              {free && <span className="block text-[12px] text-slate-500 mt-1">Up to {FREE_LEADS_PER_COMPANY} on the Free plan. Upgrade for up to 10.</span>}
            </label>
            <div>
              <span className="text-[13.5px] font-semibold text-slate-800">People location</span>
              <div className="mt-1.5"><TagInput value={places} onChange={setPlaces} options={COUNTRIES.map((c) => c.name)} placeholder="Anywhere" addLabel="Add country" /></div>
            </div>
          </div>
        </div>
        {error && <p role="alert" className="mx-6 mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">{error}</p>}
        <footer className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-100">
          <span className="text-[12.5px] text-slate-500">Up to {(count * perShown).toLocaleString()} people · up to {creditsLabel(peopleCredits(count))} ({creditsLabel(CREDIT_RATES.peoplePerCompany)} per company where people are found)</span>
          <div className="flex gap-2">
            <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
            <Btn variant="primary" onClick={submit} busy={busy} icon={<Users size={15} />}>Find people</Btn>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
