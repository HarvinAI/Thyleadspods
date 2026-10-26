"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Label, Section } from "@/components/enterprise/data-building/icp-form";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type CompanyCtx = {
  overview: string; products: string; won: string; lost: string; clients: string; dnc: string;
  leadTargets: string; topTitles: string; seniority: string; leadRegions: string; leadAvoid: string; pitch: string;
};
export const EMPTY_CTX: CompanyCtx = { overview: "", products: "", won: "", lost: "", clients: "", dnc: "", leadTargets: "", topTitles: "", seniority: "", leadRegions: "", leadAvoid: "", pitch: "" };
const SENIORITY = ["Founder / Owner", "C-Level", "VP", "Head", "Director", "Manager", "Individual contributor"];
export type CtxResp = { context: Partial<CompanyCtx>; company: { name: string; domain: string }; projects: Array<{ id: string; clientName: string }>; head: boolean };

export function useCompanyContext(actor: string, version = 0) {
  const [data, setData] = useState<CtxResp | null>(null);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/data-building/builds?view=context&actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => r.json()).then((j: CtxResp) => { if (!off) setData(j); }).catch(() => null);
    return () => { off = true; };
  }, [actor, version]);
  const context: CompanyCtx = { ...EMPTY_CTX, ...(Object.fromEntries(Object.entries(data?.context || {}).filter(([k]) => k in EMPTY_CTX)) as Partial<CompanyCtx>) };
  return { data, context, ready: !!data, filled: !!context.overview.trim() };
}

function Area({ label, hint, value, onChange, placeholder, rows = 3, required, error }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder: string; rows?: number; required?: boolean; error?: string }) {
  return (
    <div>
      <Label required={required} hint={hint}>{label}</Label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder}
        className={cx("w-full px-3.5 py-2.5 rounded-lg border bg-white text-[14px] resize-y focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/5", error ? "border-rose-300" : "border-slate-300")} />
      {error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}
    </div>
  );
}

export function CompanyFields({ value, onChange, companyName, error }: { value: CompanyCtx; onChange: (v: CompanyCtx) => void; companyName?: string; error?: string }) {
  const set = (k: keyof CompanyCtx) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-5">
      <Section title="About your company" sub={`This is about your own business${companyName ? ` (${companyName})` : ""}, not the companies you want to sell to.`}>
        <div className="space-y-5">
          <Area required label="What does your company do?" hint="Your products or services in a sentence or two." value={value.overview} onChange={set("overview")} error={error}
            placeholder="We run an outbound sales platform that books meetings for B2B teams." />
          <Area label="What do you sell, and to whom?" value={value.products} onChange={set("products")} rows={2}
            placeholder="Managed SDR service and a TAL builder for mid-market SaaS and fintech companies." />
        </div>
      </Section>
      <Section title="People you target" sub="Who you reach out to and who responds. Harvin uses this to pick the right people at every company.">
        <div className="space-y-5">
          <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
            <Area label="Who do you usually reach out to?" hint="Roles, functions or departments." value={value.leadTargets} onChange={set("leadTargets")}
              placeholder="Heads of Sales and Marketing, Founders at early-stage companies, RevOps leaders" />
            <Area label="Which titles reply or book meetings most?" hint="Your best-performing titles, most responsive first." value={value.topTitles} onChange={set("topTitles")}
              placeholder={"VP Sales\nHead of Growth\nFounder"} />
          </div>
          <div>
            <Label hint="Pick every level you sell to.">Seniority you target</Label>
            <div className="flex flex-wrap gap-2">
              {SENIORITY.map((lvl) => {
                const list = value.seniority.split(",").map((x) => x.trim()).filter(Boolean);
                const on = list.includes(lvl);
                return (
                  <button key={lvl} type="button" aria-pressed={on} onClick={() => onChange({ ...value, seniority: (on ? list.filter((x) => x !== lvl) : [...list, lvl]).join(", ") })}
                    className={cx("h-9 px-3.5 rounded-lg border text-[13px] font-medium", on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}>{lvl}</button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
            <Area label="Where are they based?" hint="Countries or regions." value={value.leadRegions} onChange={set("leadRegions")} rows={2} placeholder="India, United States, Singapore" />
            <Area label="Who should Harvin avoid?" hint="Titles or roles that never convert." value={value.leadAvoid} onChange={set("leadAvoid")} rows={2} placeholder="Interns, recruiters, junior engineers" />
          </div>
          <Area label="What gets them to reply?" hint="Pain points, offers or messages that work best." value={value.pitch} onChange={set("pitch")} rows={2}
            placeholder="Pipeline coverage before quarter-end; booking 15+ meetings a month without hiring SDRs" />
        </div>
      </Section>
      <Section title="Deal history" sub="Helps Harvin recognise good and bad fits.">
        <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
          <Area label="Deals won" hint="Customers you converted and what they have in common." value={value.won} onChange={set("won")} placeholder="Razorpay, Chargebee: Series B+ SaaS with 200–2,000 staff." />
          <Area label="Deals lost" hint="Companies that didn't convert, and why." value={value.lost} onChange={set("lost")} placeholder="Startups under 20 people; too small for outbound." />
        </div>
      </Section>
      <Section title="Exclusions" sub="These companies are never recommended. One per line or comma separated; names or domains.">
        <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
          <Area label="Current clients" value={value.clients} onChange={set("clients")} rows={4} placeholder={"acme.com\nGlobex"} />
          <Area label="Do Not Contact" value={value.dnc} onChange={set("dnc")} rows={4} placeholder={"competitor.com\nOldPartner Inc"} />
        </div>
      </Section>
    </div>
  );
}

export default function CompanyProfile({ ctx, first, embedded, onDone, onBack }: { ctx: Ctx; first?: boolean; embedded?: boolean; onDone: () => void; onBack: () => void }) {
  const { data, context, ready } = useCompanyContext(ctx.actor);
  const [draft, setDraft] = useState<CompanyCtx | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (ready && !draft) setDraft(context);

  async function save() {
    if (!draft) return;
    if (!draft.overview.trim()) { setError("Tell us what your company does."); return; }
    setBusy(true);
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "saveContext", context: draft }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { ctx.say(false, j.error || "Could not save your customer profile."); return; }
    ctx.say(true, "Customer profile saved.");
    onDone();
  }

  return (
    <div className="max-w-[1180px]">
      {!embedded && (
        <>
          <div className="flex items-center justify-between gap-4 mb-3">
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Data Building</button>
            <HeadCorner />
          </div>
          <h1 className="text-[26px] leading-tight font-semibold text-slate-900">{first ? "First, tell Harvin about your company" : "Customer profile"}</h1>
        </>
      )}
      <p className={cx("text-[14px] text-slate-500 mb-6", !embedded && "mt-1")}>{first ? "You fill this in once. Harvin uses it for every list, and it stays saved until you change it." : "Your business and the people you sell to. Harvin uses this for every list it builds; changes apply to new lists."}</p>
      {!draft ? <div className="h-96 rounded-xl bg-slate-100 animate-pulse" /> : (
        <>
          <CompanyFields value={draft} onChange={(v) => { setDraft(v); if (v.overview.trim()) setError(""); }} companyName={data?.company.name} error={error} />
          <Footer>
            {embedded ? <span /> : <button type="button" onClick={onBack} className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>}
            <button type="button" onClick={() => void save()} disabled={busy}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800 disabled:opacity-60">
              {busy && <Loader2 size={15} className="animate-spin" />}{first ? "Save and continue" : "Save customer profile"}
            </button>
          </Footer>
        </>
      )}
    </div>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3.5">{children}</div>;
}
