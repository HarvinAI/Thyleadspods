"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { cx } from "@/components/enterprise/head/kit";

type Hit = { name: string; domain: string; industry: string; country: string; employees: number | null };

const looksLikeDomain = (q: string) => /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(q.trim());
const domainOf = (q: string) => q.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];

export default function CompanySearch({ actor, value, onPick, onClear }: { actor: string; value: { domain: string; name: string } | null; onPick: (c: { domain: string; name: string }) => void; onClear: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let live = true;
    const t = window.setTimeout(() => {
      setBusy(true);
      fetch(`/api/data-building/lookalike?${new URLSearchParams({ actor, q: term })}`, { cache: "no-store" })
        .then((r) => r.json()).then((j: { hits?: Hit[] }) => { if (live) { setHits((j.hits || []).slice(0, 8)); setCursor(0); } })
        .catch(() => { if (live) setHits([]); }).finally(() => { if (live) setBusy(false); });
    }, 220);
    return () => { live = false; window.clearTimeout(t); };
  }, [actor, q]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  const pick = (c: { domain: string; name: string }) => { onPick(c); setQ(""); setOpen(false); setHits([]); };
  const submit = () => {
    const h = hits[cursor];
    if (h) pick({ domain: h.domain, name: h.name });
    else if (looksLikeDomain(q)) pick({ domain: domainOf(q), name: domainOf(q) });
  };

  if (value) {
    return (
      <div>
        <p className="mb-2 text-[13px] font-medium text-slate-800">Find a similar company</p>
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--primary)]/40 bg-[var(--primary)]/[0.04] px-3 py-2">
          <span className="theme-static shrink-0 grid place-items-center w-7 h-7 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={value.domain} company={value.name} size={22} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[13px] text-slate-900">{value.name || value.domain}</span><span className="block truncate text-[11.5px] text-slate-500">{value.domain}</span></span>
          <button type="button" onClick={onClear} aria-label="Clear company" className="grid place-items-center w-6 h-6 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-800"><X size={13} /></button>
        </div>
      </div>
    );
  }

  return (
    <div>
    <div ref={box} className="relative">
      <p className="mb-2 text-[13px] font-medium text-slate-800">Find a similar company</p>
      <div className={cx("flex items-center gap-2 h-9 rounded-lg border bg-white px-2.5", open ? "border-slate-400" : "border-slate-200")}>
        <Search size={14} className="text-slate-400 shrink-0" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); submit(); }
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Company name or website" aria-label="Find a similar company by name or website"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none" />
        {busy && q.trim().length >= 2 && <Loader2 size={13} className="animate-spin text-slate-400" />}
      </div>
      {open && q.trim().length >= 2 && (
        <ul className="absolute left-0 right-0 top-full mt-1 z-30 max-h-[320px] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl py-1" role="listbox">
          {hits.map((h, i) => (
            <li key={h.domain || h.name}>
              <button type="button" role="option" aria-selected={i === cursor} onMouseEnter={() => setCursor(i)} onClick={() => pick({ domain: h.domain, name: h.name })}
                className={cx("w-full flex items-center gap-2.5 px-3 py-2 text-left", i === cursor ? "bg-slate-50" : "")}>
                <span className="theme-static shrink-0 grid place-items-center w-7 h-7 rounded-md bg-white border border-slate-200"><CompanyAvatar domain={h.domain} company={h.name} size={20} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] text-slate-900">{h.name || h.domain}</span><span className="block truncate text-[11.5px] text-slate-400">{[h.domain, h.industry, h.country].filter(Boolean).join(" · ")}</span></span>
              </button>
            </li>
          ))}
          {!busy && hits.length === 0 && (
            looksLikeDomain(q)
              ? <li><button type="button" onClick={submit} className="w-full px-3 py-2 text-left text-[12.5px] text-slate-600 hover:bg-slate-50">Look up <b className="text-slate-900">{domainOf(q)}</b></button></li>
              : <li className="px-3 py-2 text-[12.5px] text-slate-500">No company by that name. Try its website.</li>
          )}
        </ul>
      )}
    </div>
      <p className="mt-1.5 text-[11.5px] text-slate-500">See its details and companies like it.</p>
    </div>
  );
}
