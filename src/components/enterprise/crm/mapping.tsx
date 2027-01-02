"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight, ArrowRight, Loader2 } from "lucide-react";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { Btn } from "@/components/enterprise/data-building/shared";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { cx } from "@/components/enterprise/head/kit";
import { crmFields, crmPost, type FieldObject } from "@/components/enterprise/crm/api";
import { PROVIDER_LABEL, type Provider } from "@/lib/crm/types";

const TABS: Record<FieldObject["object"], string> = { company: "Companies", contact: "Contacts", lead: "Leads" };

export function MappingModal({ actor, provider, onClose, onSaved }: { actor: string; provider: Provider; onClose: () => void; onSaved: (message: string) => void }) {
  const [objects, setObjects] = useState<FieldObject[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [tab, setTab] = useState<FieldObject["object"]>("company");
  const [changed, setChanged] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = PROVIDER_LABEL[provider];

  useEffect(() => {
    let live = true;
    void crmFields(actor, provider).then((r) => {
      if (!live) return;
      if (r.ok) { setObjects(r.data.objects); setCanCreate(r.data.canCreate); } else { setError(r.error); setObjects([]); }
    });
    return () => { live = false; };
  }, [actor, provider]);

  const cur = objects?.find((o) => o.object === tab);
  const set = (key: string, value: string) => {
    setObjects((all) => (all || []).map((o) => (o.object === tab ? { ...o, map: { ...o.map, [key]: value } } : o)));
    setChanged((c) => (c.includes(tab) ? c : [...c, tab]));
  };
  const save = async () => {
    setBusy(true); setError("");
    for (const o of (objects || []).filter((x) => changed.includes(x.object))) {
      const r = await crmPost(actor, { action: "mapping", provider, object: o.object, map: o.map });
      if (!r.ok) { setError(r.error); setTab(o.object); setBusy(false); return; }
    }
    setBusy(false);
    onSaved("Field mapping saved. The next sync uses it.");
  };

  return (
    <Modal title={`${label} field mapping`} subtitle="Choose which CRM field each Harvin field goes to and comes from." onClose={onClose} width={680}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => void save()} disabled={!changed.length} busy={busy}>Save mapping</Btn></>}>
      {error && <p role="alert" className="mb-3 text-[13px] text-red-700">{error}</p>}
      {objects === null && <div className="py-12 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" aria-label="Loading fields" /></div>}
      {!!objects?.length && (
        <div role="tablist" className="inline-flex rounded-lg border border-slate-200 p-0.5 mb-4">
          {objects.map((o) => <button key={o.object} type="button" role="tab" aria-selected={tab === o.object} onClick={() => setTab(o.object)} className={cx("h-8 px-3.5 rounded-md text-[13px] font-medium", tab === o.object ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-900")}>{TABS[o.object]}</button>)}
        </div>
      )}
      {cur && (
        <div className="space-y-2">
          {cur.keys.map((k) => {
            const value = cur.map[k.key] || "", field = cur.fields.find((f) => f.name === value);
            return (
              <div key={`${tab}-${k.key}`} className="grid grid-cols-[1fr_20px_1.3fr] items-center gap-3">
                <span className="text-[13.5px] text-slate-800">{k.label}</span>
                <span className="text-slate-400" title={k.oneWay ? "Harvin to CRM only" : "Both ways"}>{k.oneWay ? <ArrowRight size={14} /> : <ArrowLeftRight size={14} />}</span>
                {cur.locked.includes(k.key)
                  ? <span className="h-9 px-3 flex items-center rounded-lg bg-slate-50 text-[13px] text-slate-500" title="Harvin needs this field to match records">{field?.label || value}</span>
                  : <Dropdown value={value} onChange={(v) => set(k.key, v)} ariaLabel={`${label} field for ${k.label}`} searchable
                      options={[{ value: "", label: "Don't sync" }, ...(canCreate && (value === "+new" || ["score", "reason", "list", "technologies", "category", "business_type", "funding_stage", "mau", "store_count", "linkedin_url"].includes(k.key)) ? [{ value: "+new", label: `Create a field in ${label}` }] : []), ...(value && value !== "+new" && !field ? [{ value, label: value }] : []), ...cur.fields.map((f) => ({ value: f.name, label: f.label }))]} />}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
