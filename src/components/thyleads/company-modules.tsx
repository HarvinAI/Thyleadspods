"use client";

import { useState } from "react";
import { Check, LayoutGrid, Loader2 } from "lucide-react";
import { MODULES, TARGET_FEATURES, type CompanyModules } from "@/lib/enterprise/modules";

export default function CompanyModulesCard({ actor, companyId, value, onSaved }: { actor: string; companyId: string; value: CompanyModules | undefined; onSaved: (m: CompanyModules) => void }) {
  const [draft, setDraft] = useState<CompanyModules | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!value) return null;
  const cur = draft || value;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(value);

  async function save() {
    if (!draft) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/admin/company-modules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, companyId, modules: draft }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error || "Could not save"); return; }
    onSaved(j.modules as CompanyModules);
    setDraft(null);
  }

  const toggle = (key: keyof Omit<CompanyModules, "target_features" | "all_tabs">) => {
    const next = { ...cur, [key]: !cur[key] };
    if (key === "target_list" && next.target_list && !cur.target_list) next.target_features = Object.fromEntries(TARGET_FEATURES.map((f) => [f.key, true])) as CompanyModules["target_features"];
    setDraft(next);
  };

  return (
    <div className="mt-3 rounded-lg border border-slate-200 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-slate-700 flex items-center gap-1.5"><LayoutGrid size={13} className="text-[#8B2E3A]" /> Modules</p>
        {dirty && (
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => { setDraft(null); setErr(""); }} className="h-7 px-2 rounded-md text-[11.5px] font-semibold text-slate-500 hover:bg-slate-50">Reset</button>
            <button type="button" disabled={busy} onClick={() => void save()} className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-[11.5px] font-semibold disabled:opacity-40 inline-flex items-center gap-1">{busy && <Loader2 size={11} className="animate-spin" />}Save</button>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {MODULES.map((m) => {
          const on = cur[m.key];
          return (
            <button key={m.key} type="button" aria-pressed={on} onClick={() => toggle(m.key)}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11.5px] font-semibold ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"}`}>
              <span className={`w-4 h-4 rounded grid place-items-center text-[10px] ${on ? "bg-white/15" : "bg-slate-100"}`}>{m.number}</span>{m.label}
            </button>
          );
        })}
      </div>
      {cur.target_list && (
        <div className="mt-2 rounded-md bg-slate-50 px-2.5 py-2">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-400">Target List includes</p>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
            {TARGET_FEATURES.map((f) => {
              const on = cur.target_features[f.key];
              return (
                <label key={f.key} className="flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
                  <span className={`w-3.5 h-3.5 rounded border grid place-items-center ${on ? "bg-slate-900 border-slate-900 text-white" : "border-slate-300 bg-white"}`}>{on && <Check size={10} />}</span>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => setDraft({ ...cur, target_features: { ...cur.target_features, [f.key]: !on } })} />
                  {f.label}
                </label>
              );
            })}
          </div>
        </div>
      )}
      <label className="mt-2 flex items-start gap-2 rounded-md border border-slate-200 px-2.5 py-2 cursor-pointer">
        <span className={`mt-0.5 w-3.5 h-3.5 shrink-0 rounded border grid place-items-center ${cur.all_tabs ? "bg-slate-900 border-slate-900 text-white" : "border-slate-300 bg-white"}`}>{cur.all_tabs && <Check size={10} />}</span>
        <input type="checkbox" className="sr-only" checked={cur.all_tabs} onChange={() => setDraft({ ...cur, all_tabs: !cur.all_tabs })} />
        <span className="text-[12px] text-slate-700"><span className="font-semibold">Show all tabs</span><span className="block text-[11px] text-slate-400">Off: the team sees only Data Building, Target List, Team Settings and Account &amp; Billing.</span></span>
      </label>
      <p className="mt-1.5 text-[11px] text-slate-400">Team Settings and Account &amp; Billing are always on.</p>
      {err && <p className="mt-1 text-[11.5px] text-rose-600">{err}</p>}
    </div>
  );
}
