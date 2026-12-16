"use client";

import { ProgressButton } from "@/components/ui/motion";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Briefcase, Building, Check, Globe, Loader2, Pencil, Plus, ShieldBan, Sparkles, Trash2, Trophy } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { SELLS_TO, sellsToList, sellsToOf } from "@/lib/enterprise/data-building-rules";

export type CompanyCtx = {
  overview: string; products: string; won: string; lost: string; clients: string; dnc: string;
  leadTargets: string; topTitles: string; seniority: string; leadRegions: string; leadAvoid: string; pitch: string; sellsTo: string;
};
export const EMPTY_CTX: CompanyCtx = { overview: "", products: "", won: "", lost: "", clients: "", dnc: "", leadTargets: "", topTitles: "", seniority: "", leadRegions: "", leadAvoid: "", pitch: "", sellsTo: "" };
const SCORED: Array<keyof CompanyCtx> = ["overview", "sellsTo", "products", "won", "lost"];
export type CompanyProfileRow = { id: string; own: boolean; name: string; domain: string; context: CompanyCtx; updatedAt: string | null; createdBy: string };
export type CtxResp = { context: Partial<CompanyCtx>; company: { name: string; domain: string }; projects: Array<{ id: string; clientName: string }>; head: boolean; profiles?: CompanyProfileRow[]; plan?: { free: boolean; tier?: string; name?: string; features?: string[]; profiles?: number | null; preview?: number; balance?: number; freeReveals?: number } };

const CTX_CACHE = new Map<string, CtxResp>();

export function useCompanyContext(actor: string, version = 0) {
  const [data, setData] = useState<CtxResp | null>(() => CTX_CACHE.get(actor) || null);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/data-building/builds?view=context&actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => r.json()).then((j: CtxResp) => { if (off) return; if (j && !(j as { error?: string }).error) CTX_CACHE.set(actor, j); setData(j); }).catch(() => null);
    return () => { off = true; };
  }, [actor, version]);
  const context: CompanyCtx = { ...EMPTY_CTX, ...(Object.fromEntries(Object.entries(data?.context || {}).filter(([k]) => k in EMPTY_CTX)) as Partial<CompanyCtx>) };
  return { data, context, ready: !!data, filled: !!context.overview.trim(), profiles: data?.profiles || [], plan: data?.plan || { free: false } };
}

const fieldCls = "w-full px-3.5 py-2.5 rounded-lg border bg-white text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/15 disabled:opacity-70";

function Field({ label, hint, required, error, children }: { label: string; hint?: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[13.5px] font-semibold text-slate-900">{label}{required && <span className="text-rose-500 ml-0.5">*</span>}</p>
      {hint && <p className="text-[12px] text-slate-500 mt-0.5">{hint}</p>}
      <div className="mt-2">{children}</div>
      {error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}
    </div>
  );
}

function Area({ label, hint, value, onChange, placeholder, rows = 3, required, error, disabled }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder: string; rows?: number; required?: boolean; error?: string; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint} required={required} error={error}>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder} disabled={disabled}
        className={cx(fieldCls, "resize-y leading-relaxed", error ? "border-rose-300" : "border-slate-200")} />
    </Field>
  );
}

export function SellsToPicker({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const cur = sellsToList(value);
  return (
    <div className="grid grid-cols-1 @min-[700px]:grid-cols-3 gap-2" role="group" aria-label="Who the customers are">
      {SELLS_TO.map((o) => {
        const on = cur.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(sellsToOf((on ? cur.filter((x) => x !== o.value) : [...cur, o.value]).join(",")))}
            className={cx("flex items-start gap-2.5 text-left rounded-lg border px-3.5 py-2.5 transition-colors disabled:opacity-60",
              on ? "border-[#8B2E3A] bg-[#8B2E3A]/[0.06] ring-2 ring-[#8B2E3A]/15" : "border-slate-200 bg-white hover:border-slate-300")}>
            <span className={cx("mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border", on ? "border-[#8B2E3A] bg-[#8B2E3A] text-white" : "border-slate-300 bg-white")}>{on && <Check size={11} strokeWidth={3} />}</span>
            <span className="min-w-0">
              <span className={cx("block text-[13.5px] font-semibold", on ? "text-[#8B2E3A]" : "text-slate-800")}>{o.label}</span>
              <span className="block text-[12px] text-slate-500 mt-0.5">{o.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const SELLS_TO_HINT = "Select every customer type you sell to. New lists include only companies with these business models, so if you sell to B2B companies, consumer apps are excluded.";

function Group({ title, sub, right, children }: { title: string; sub: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 @min-[980px]:grid-cols-[220px_minmax(0,1fr)] gap-x-8 gap-y-3 py-7 border-t border-slate-200 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-[17px] font-semibold tracking-tight text-slate-900">{title}</h3>
        <p className="text-[13px] leading-relaxed text-slate-500 mt-1">{sub}</p>
        {right && <div className="mt-3">{right}</div>}
      </div>
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">{children}</div>
    </section>
  );
}

export function CompanyFields({ value, onChange, companyName, error, sellsToError, own = true, disabled, fill, onAutofill }: { value: CompanyCtx; onChange: (v: CompanyCtx) => void; companyName?: string; error?: string; sellsToError?: string; own?: boolean; disabled?: boolean; fill?: Fill; onAutofill?: () => void }) {
  const set = (k: keyof CompanyCtx) => (v: string) => onChange({ ...value, [k]: v });
  const who = own ? "your company" : companyName || "this company";
  return (
    <div>
      <Group title="The business" sub={own ? `About your own business${companyName ? ` (${companyName})` : ""}, not the companies you sell to.` : `About ${who} itself, not the companies it sells to.`}
        right={onAutofill && fill ? <FillButton fill={fill} onClick={onAutofill} /> : undefined}>
        {fill && <FillNote fill={fill} />}
        <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
          <Area required label={`What does ${who} do?`} hint="Describe your core product or service in one or two sentences." value={value.overview} onChange={set("overview")} error={error} disabled={disabled}
            placeholder="We run an outbound sales platform that books meetings for B2B teams." />
          <Area label="What does it sell, and to whom?" hint="Your main offer and the buyers it serves." value={value.products} onChange={set("products")} rows={3} disabled={disabled}
            placeholder="Managed SDR service and a target account list builder for mid-market SaaS and fintech companies." />
        </div>
        <Field required label={`Business model: who are ${own ? "your" : "its"} customers? Select all that apply`} hint={SELLS_TO_HINT} error={sellsToError}>
          <SellsToPicker value={value.sellsTo} onChange={set("sellsTo")} disabled={disabled} />
        </Field>
      </Group>
      <Group title="Deal history" sub="Won and lost deals teach Harvin what a strong fit looks like.">
        <div className="grid grid-cols-1 @min-[1200px]:grid-cols-2 gap-5">
          <Area label="Deals won" hint="Customers converted and what they share." value={value.won} onChange={set("won")} disabled={disabled} placeholder="Acme, Globex: Series B+ SaaS with 200–2,000 employees." />
          <Area label="Deals lost" hint="Companies that didn't convert, and why." value={value.lost} onChange={set("lost")} disabled={disabled} placeholder="Startups under 20 people; too small for outbound." />
        </div>
      </Group>
      <Group title="Never recommend" sub="Companies that are always excluded from lists built for this profile. Add one domain per line.">
        <div className="grid grid-cols-1 @min-[1200px]:grid-cols-2 gap-5">
          <Area label="Active customers" hint="Domains only, one per line." value={value.clients} onChange={set("clients")} rows={4} placeholder={"acme.com\nglobex.com"} disabled={disabled} />
          <Area label="Do Not Contact" hint="Domains only, one per line." value={value.dnc} onChange={set("dnc")} rows={4} placeholder={"competitor.com\noldpartner.com"} disabled={disabled} />
        </div>
      </Group>
    </div>
  );
}

const filledOf = (c: CompanyCtx) => SCORED.filter((k) => c[k].trim()).length;

async function post(actor: string, body: Record<string, unknown>) {
  const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r?.ok, json: j as Record<string, unknown> };
}

type FieldDef = { k: keyof CompanyCtx; label: string; hint?: string; placeholder: string; rows?: number; kind?: "chips" | "list" | "choice"; full?: boolean };
type SectionDef = { key: string; title: string; sub: string; icon: LucideIcon; wide?: boolean; fields: FieldDef[] };

const SECTIONS: SectionDef[] = [
  { key: "business", title: "The business", sub: "What the company does, what it sells and who buys it", icon: Briefcase, wide: true, fields: [
    { k: "overview", label: "What it does", placeholder: "We run an outbound sales platform that books meetings for B2B teams.", rows: 3 },
    { k: "products", label: "What it sells, and to whom", placeholder: "Managed SDR service and a target account list builder for mid-market SaaS and fintech companies.", rows: 3 },
    { k: "sellsTo", label: "Business model (who its customers are)", hint: "Select all that apply. New lists include only these.", placeholder: "", kind: "choice", full: true },
  ] },
  { key: "deals", title: "Deal history", sub: "Won and lost deals that define a strong fit", icon: Trophy, fields: [
    { k: "won", label: "Deals won", hint: "Customers you closed and what they have in common.", placeholder: "Acme, Globex: Series B+ SaaS with 200–2,000 employees." },
    { k: "lost", label: "Deals lost", hint: "Companies that didn't close, and why.", placeholder: "Startups under 20 people; too small for outbound." },
  ] },
  { key: "never", title: "Never recommend", sub: "Companies always excluded from this profile's lists", icon: ShieldBan, fields: [
    { k: "clients", label: "Active customers", hint: "One company domain per line.", placeholder: "acme.com\nglobex.com", rows: 4, kind: "list" },
    { k: "dnc", label: "Do Not Contact", hint: "One company domain per line.", placeholder: "competitor.com\noldpartner.com", rows: 4, kind: "list" },
  ] },
];

const tokensOf = (s: string) => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

function ModelView({ value }: { value: string }) {
  const cur = sellsToList(value);
  if (cur.length === 0) {
    return (
      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
        <p className="text-[13.5px] text-amber-800"><span className="font-semibold">Not set yet.</span> Edit this section and select who the customers are, so new lists exclude the wrong kind of company.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="grid grid-cols-1 @min-[700px]:grid-cols-3 gap-2.5">
        {SELLS_TO.map((o) => {
          const on = cur.includes(o.value);
          return (
            <div key={o.value} className={cx("flex items-start gap-3 rounded-lg border px-4 py-3", on ? "border-[#8B2E3A]/40 bg-[#8B2E3A]/[0.05]" : "border-dashed border-slate-200 bg-slate-50/60")}>
              <span className={cx("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full", on ? "bg-[#8B2E3A] text-white" : "border border-slate-300 bg-white")}>{on && <Check size={12} strokeWidth={3} />}</span>
              <span className="min-w-0">
                <span className={cx("block text-[15px] font-semibold", on ? "text-slate-900" : "text-slate-400")}>{o.label}</span>
                <span className={cx("block text-[12.5px] mt-0.5 leading-snug", on ? "text-slate-600" : "text-slate-400")}>{o.hint}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 text-[12.5px] text-slate-500">New lists only include {cur.join(", ")} companies. Others are moved to Excluded.</p>
    </div>
  );
}

function ValueView({ f, value }: { f: FieldDef; value: string }) {
  if (f.kind === "choice") return <ModelView value={value} />;
  if (!value.trim()) return <p className="text-[14px] italic text-slate-400">Not added yet</p>;
  if (f.kind === "chips" || f.kind === "list") {
    const items = tokensOf(value);
    const shown = items.slice(0, f.kind === "list" ? 8 : 20);
    return (
      <div className="flex flex-wrap gap-1.5">
        {shown.map((x) => <span key={x} className="inline-flex items-center h-7 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700">{x}</span>)}
        {items.length > shown.length && <span className="inline-flex items-center h-6 px-2 text-[12.5px] text-slate-500">and {(items.length - shown.length).toLocaleString()} more</span>}
      </div>
    );
  }
  return <LongText value={value} />;
}

function LongText({ value }: { value: string }) {
  const [open, setOpen] = useState(false);
  const long = value.length > 360 || value.split("\n").length > 6;
  return (
    <div>
      <p className={cx("text-[14.5px] leading-[1.7] text-slate-800 whitespace-pre-line break-words", long && !open && "line-clamp-6")}>{value}</p>
      {long && <button type="button" onClick={() => setOpen(!open)} className="mt-1.5 text-[12.5px] font-medium text-[#8B2E3A] hover:underline">{open ? "Show less" : "Show more"}</button>}
    </div>
  );
}

function FieldEdit({ f, value, onChange, error }: { f: FieldDef; value: string; onChange: (v: string) => void; error?: string }) {
  if (f.kind === "choice") return <><SellsToPicker value={value} onChange={onChange} />{error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}</>;
  return (
    <>
      <GrowArea value={value} onChange={onChange} rows={Math.max(3, f.rows || 3)} placeholder={f.placeholder}
        className={cx(fieldCls, "resize-none overflow-hidden leading-relaxed", error ? "border-rose-300" : "border-slate-200")} />
      {error && <p className="text-[12.5px] text-rose-600 mt-1.5">{error}</p>}
    </>
  );
}

function GrowArea({ value, onChange, rows, placeholder, className }: { value: string; onChange: (v: string) => void; rows: number; placeholder: string; className: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 640)}px`;
    el.style.overflowY = el.scrollHeight + 2 > 640 ? "auto" : "hidden";
  }, [value]);
  return <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder} className={className} />;
}

function SectionCard({ s, value, editing, readOnly, busy, onEdit, onCancel, onSave, fill, onAutofill, prefill }: {
  s: SectionDef; value: CompanyCtx; editing: boolean; readOnly: boolean; busy: boolean;
  onEdit: () => void; onCancel: () => void; onSave: (v: CompanyCtx) => void;
  fill?: Fill; onAutofill?: () => Promise<Partial<CompanyCtx> | null>; prefill?: Partial<CompanyCtx> | null;
}) {
  const [draft, setDraft] = useState<CompanyCtx>({ ...value, ...(editing && prefill ? prefill : {}) });
  const [error, setError] = useState("");
  const Icon = s.icon;
  const filled = s.fields.filter((f) => value[f.k].trim()).length;
  return (
    <section className={cx("bg-white rounded-xl border transition-colors min-w-0", editing ? "border-[#8B2E3A]/50 ring-4 ring-[#8B2E3A]/[0.06]" : "border-slate-200")}>
      <header className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-slate-100">
        <span className="grid place-items-center w-10 h-10 rounded-xl bg-[#8B2E3A]/[0.08] text-[#8B2E3A] shrink-0"><Icon size={18} strokeWidth={1.9} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-semibold tracking-tight text-slate-900">{s.title}</h3>
          <p className="text-[13px] text-slate-500 truncate mt-0.5">{s.sub}</p>
        </div>
        {!editing && <span className="hidden @min-[560px]:inline text-[12px] text-slate-400 tabular-nums">{filled}/{s.fields.length}</span>}
        {!readOnly && onAutofill && fill && <FillButton fill={fill} onClick={() => void onAutofill().then((got) => { if (got && editing) setDraft((d) => ({ ...d, ...got })); })} />}
        {!editing && !readOnly && (
          <button type="button" onClick={onEdit}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50"><Pencil size={13} />Edit</button>
        )}
      </header>
      {fill && (fill.note || fill.error) && <div className="px-5 pt-4"><FillNote fill={fill} /></div>}
      <div className={cx("p-5 grid gap-4", fill?.busy && "opacity-50 pointer-events-none", s.wide ? "grid-cols-1 @min-[900px]:grid-cols-2" : s.fields.length > 2 ? "grid-cols-1 @min-[1400px]:grid-cols-2" : "grid-cols-1")}>
        {s.fields.map((f) => (
          <div key={f.k} className={cx("min-w-0", (f.full || (f.kind === "chips" && !s.wide)) && (s.wide ? "@min-[900px]:col-span-2" : "@min-[1400px]:col-span-2"), !editing && "rounded-lg border border-slate-100 bg-slate-50/60 px-4 py-3.5", !editing && f.kind === "choice" && "bg-white border-slate-200")}>
            <p className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">{f.label}{(f.k === "overview" || f.k === "sellsTo") && editing && <span className="text-rose-500 ml-0.5">*</span>}</span>
              {editing && f.hint && <span className="text-[12px] text-slate-400">{f.hint}</span>}
            </p>
            {editing ? <FieldEdit f={f} value={draft[f.k]} onChange={(v) => { setDraft({ ...draft, [f.k]: v }); if ((f.k === "overview" || f.k === "sellsTo") && v.trim()) setError(""); }} error={f.k === "overview" && error.startsWith("Say") ? error : f.k === "sellsTo" && !error.startsWith("Say") ? error : ""} /> : <ValueView f={f} value={value[f.k]} />}
          </div>
        ))}
      </div>
      {editing && (
        <footer className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-100">
          <button type="button" onClick={onCancel} className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" disabled={busy} onClick={() => { if (!draft.overview.trim()) { setError("Say what this company does."); return; } if (s.fields.some((f) => f.k === "sellsTo") && !sellsToOf(draft.sellsTo)) { setError("Select who the customers are."); return; } onSave(draft); }}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E] disabled:opacity-60">
            {busy && <Loader2 size={14} className="animate-spin" />}Save
          </button>
        </footer>
      )}
    </section>
  );
}

type Fill = { busy: boolean; note: string; error: string };
const NO_FILL: Fill = { busy: false, note: "", error: "" };
const cleanDomain = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
const validDomain = (d: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(cleanDomain(d));

function useAutofill(actor: string) {
  const [fill, setFill] = useState<Fill>(NO_FILL);
  async function run(domain: string, profileId: string): Promise<Partial<CompanyCtx> | null> {
    setFill({ busy: true, note: "", error: "" });
    const r = await post(actor, { action: "autofillContext", domain: cleanDomain(domain), profileId });
    if (!r.ok) { setFill({ busy: false, note: "", error: String(r.json.error || "Couldn't read the website. Fill in the details yourself.") }); return null; }
    const from = String(r.json.domain || domain);
    setFill({ busy: false, error: "", note: `Filled in from ${r.json.source === "website" ? from : `what we know about ${from}`}. Check it and change anything that's off, then save.` });
    const out: Partial<CompanyCtx> = {};
    for (const k of ["overview", "products", "sellsTo"] as const) if (String(r.json[k] || "").trim()) out[k] = String(r.json[k]);
    return out;
  }
  return { fill, run, reset: () => setFill(NO_FILL) };
}

function FillButton({ fill, onClick }: { fill: Fill; onClick: () => void }) {
  return (
    <ProgressButton type="button" onClick={onClick} busy={fill.busy} title={fill.busy ? "Reading website…" : undefined}
      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:border-[#8B2E3A]/40 hover:text-[#8B2E3A]">
      <Sparkles size={13} />Fill from website
    </ProgressButton>
  );
}

function FillNote({ fill }: { fill: Fill }) {
  if (fill.note) return <p className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-800">{fill.note}</p>;
  if (fill.error) return <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">{fill.error}</p>;
  return null;
}

function Ring({ value }: { value: CompanyCtx }) {
  const n = filledOf(value);
  const r = 22, c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3">
      <svg width="56" height="56" viewBox="0 0 56 56" className="-rotate-90 shrink-0" aria-hidden>
        <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="5" className="text-slate-100" />
        <circle cx="28" cy="28" r={r} fill="none" stroke="#8B2E3A" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - n / SCORED.length)} className="transition-[stroke-dashoffset] duration-500" />
      </svg>
      <div>
        <p className="text-[15px] font-semibold text-slate-900 tabular-nums">{n} of {SCORED.length}</p>
        <p className="text-[12px] text-slate-500">{n === SCORED.length ? "Profile complete" : "details filled"}</p>
      </div>
    </div>
  );
}

function Switcher({ list, sel, head, onPick, onAdd }: { list: CompanyProfileRow[]; sel: string; head: boolean; onPick: (id: string) => void; onAdd: () => void }) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 -mb-1 mb-5" role="tablist" aria-label="Company profiles">
      {list.map((p) => {
        const on = p.id === sel;
        return (
          <button key={p.id} type="button" role="tab" aria-selected={on} onClick={() => onPick(p.id)}
            className={cx("shrink-0 inline-flex items-center gap-2.5 h-11 pl-1.5 pr-4 rounded-xl border text-[13.5px] font-medium transition-colors",
              on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300")}>
            <Logo domain={p.domain} name={p.name} size={30} rounded="rounded-lg" />
            <span className="max-w-[180px] truncate">{p.name}</span>
            {p.own && <span className={cx("text-[11px] font-semibold", on ? "text-white/60" : "text-[#8B2E3A]")}>You</span>}
          </button>
        );
      })}
      {head && (
        <button type="button" onClick={onAdd}
          className={cx("shrink-0 inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-dashed text-[13.5px] font-medium transition-colors",
            sel === "new" ? "border-[#8B2E3A] text-[#8B2E3A] bg-[#8B2E3A]/5" : "border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900")}>
          <Plus size={15} />Add a company profile
        </button>
      )}
    </div>
  );
}

function Identity({ ctx, p, head, companyName, onSaved, onDeleted }: { ctx: Ctx; p: CompanyProfileRow; head: boolean; companyName: string; onSaved: () => void; onDeleted: () => void }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(p.name);
  const [domain, setDomain] = useState(p.domain);
  const [busy, setBusy] = useState<"" | "save" | "delete">("");
  const [confirmDel, setConfirmDel] = useState(false);
  const title = p.own ? companyName || p.name : p.name;
  async function save() {
    if (!name.trim()) { ctx.say(false, "Enter a company name."); return; }
    setBusy("save");
    const r = await post(ctx.actor, { action: "saveContext", profileId: p.id, name, domain, context: p.context });
    setBusy("");
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) { setEdit(false); onSaved(); }
  }
  async function remove() {
    setBusy("delete");
    const r = await post(ctx.actor, { action: "deleteCompanyProfile", profileId: p.id });
    setBusy("");
    setConfirmDel(false);
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) onDeleted();
  }
  const site = p.domain ? `https://${p.domain}` : "";
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white mb-5">
      <div aria-hidden className="absolute inset-x-0 top-0 h-16 bg-[linear-gradient(90deg,rgba(139, 46, 58,0.10),rgba(139, 46, 58,0.02)_60%,transparent)]" />
      <div className="relative flex flex-wrap items-center gap-x-6 gap-y-4 px-6 pt-6 pb-5">
        <div className="rounded-2xl ring-4 ring-white bg-white"><Logo domain={p.domain} name={title} size={64} rounded="rounded-2xl" /></div>
        <div className="min-w-0 flex-1">
          {edit ? (
            <div className="flex flex-wrap items-center gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" aria-label="Company name" className={cx(fieldCls, "h-9 py-0 w-56 border-slate-200")} />
              <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="acme.com" aria-label="Website" className={cx(fieldCls, "h-9 py-0 w-48 border-slate-200")} />
              <button type="button" onClick={() => { setEdit(false); setName(p.name); setDomain(p.domain); }} className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={() => void save()} disabled={busy === "save"} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E] disabled:opacity-60">{busy === "save" && <Loader2 size={13} className="animate-spin" />}Save</button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[22px] font-semibold tracking-tight text-slate-900 truncate">{title}</h2>
                <span className={cx("shrink-0 px-2 py-0.5 rounded-md text-[11.5px] font-medium", p.own ? "bg-[#8B2E3A]/10 text-[#8B2E3A]" : "bg-slate-100 text-slate-600")}>{p.own ? "Your company" : "Client"}</span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-500">
                {site ? <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-slate-900"><Globe size={13} />{p.domain}</a> : <span>No website added</span>}
                {p.updatedAt && <span>Updated {fmtAgo(p.updatedAt)}</span>}
                {!p.own && p.createdBy && <span>Added by {p.createdBy}</span>}
              </p>
            </>
          )}
        </div>
        <Ring value={p.context} />
        {!p.own && head && !edit && (
          <div className="flex items-center gap-1.5">
            {confirmDel ? (
              <>
                <span className="text-[12.5px] text-slate-600 mr-1">Delete this profile?</span>
                <button type="button" onClick={() => setConfirmDel(false)} className="h-8 px-3 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">Keep</button>
                <button type="button" onClick={() => void remove()} disabled={busy === "delete"} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-rose-600 text-white text-[12.5px] font-semibold hover:bg-rose-700 disabled:opacity-60">{busy === "delete" && <Loader2 size={13} className="animate-spin" />}Delete</button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setEdit(true)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50"><Pencil size={13} />Rename</button>
                <button type="button" onClick={() => setConfirmDel(true)} title="Delete this company profile" aria-label="Delete this company profile" className="grid place-items-center w-8 h-8 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function NewCompany({ ctx, onSaved, onCancel }: { ctx: Ctx; onSaved: (id: string) => void; onCancel: () => void }) {
  const name = "";
  const [domain, setDomain] = useState("");
  const [context, setContext] = useState<CompanyCtx>({ ...EMPTY_CTX });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const af = useAutofill(ctx.actor);
  const tried = useRef("");
  async function autofill(force = false) {
    const d = cleanDomain(domain);
    if (!validDomain(d)) { setError("name"); return; }
    if (!force && (tried.current === d || context.overview.trim())) return;
    tried.current = d;
    const got = await af.run(d, "new");
    if (got) { setContext((c) => ({ ...c, ...got })); setError(""); }
  }
  async function save() {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(domain.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0])) { setError("name"); return; }
    if (!context.overview.trim()) { setError("overview"); return; }
    if (!sellsToOf(context.sellsTo)) { setError("sellsTo"); return; }
    setBusy(true);
    const r = await post(ctx.actor, { action: "saveContext", profileId: "new", name, domain, context });
    setBusy(false);
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) onSaved(String(r.json.id || ""));
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-5 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-5 mb-5">
        <span className="grid place-items-center w-16 h-16 rounded-2xl bg-slate-100 text-slate-400"><Building size={26} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[19px] font-semibold tracking-tight text-slate-900">Add a company profile</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">Enter the client&apos;s domain and Harvin fills in what the business does from their website.</p>
        </div>
        <div className="w-full @min-[1100px]:w-auto">
          <input value={domain} onChange={(e) => { setDomain(e.target.value); if (error === "name") setError(""); }} onBlur={() => { if (validDomain(domain)) void autofill(); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void autofill(true); } }} placeholder="Company domain, e.g. acme.com" aria-label="Company domain" className={cx(fieldCls, "h-10 py-0 w-full @min-[1100px]:w-72", error === "name" ? "border-rose-300" : "border-slate-200")} />
          {error === "name" && <p className="text-[12px] text-rose-600 mt-1">Enter the company&apos;s domain, such as acme.com. Company names can match many companies.</p>}
        </div>
      </div>
      <CompanyFields value={context} own={false} companyName={domain.trim()} fill={af.fill} onAutofill={validDomain(domain) ? () => void autofill(true) : undefined} onChange={(c) => { setContext(c); if ((error === "overview" && c.overview.trim()) || (error === "sellsTo" && sellsToOf(c.sellsTo))) setError(""); }} error={error === "overview" ? "Say what this company does." : ""} sellsToError={error === "sellsTo" ? "Select who this company's customers are." : ""} />
      <div className="sticky bottom-4 z-10 mt-6 flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-5 py-3 shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
        <span className="text-[13px] text-slate-500">New client company</span>
        <span className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={busy} className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E] disabled:opacity-60">{busy && <Loader2 size={14} className="animate-spin" />}Add company</button>
        </span>
      </div>
    </div>
  );
}

function ProfilesWorkspace({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const [v, setV] = useState(0);
  const { data, profiles, ready } = useCompanyContext(ctx.actor, v);
  const [sel, setSel] = useState("own");
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Record<string, CompanyCtx>>({});
  const [prefill, setPrefill] = useState<Partial<CompanyCtx> | null>(null);
  const af = useAutofill(ctx.actor);
  const head = !!data?.head;
  const p = profiles.find((x) => x.id === sel) || null;

  if (!ready) {
    return <div className="space-y-4" aria-busy><div className="h-11 w-80 rounded-xl skln" /><div className="h-28 rounded-xl skln" /><div className="grid grid-cols-1 @min-[1100px]:grid-cols-2 gap-4"><div className="h-48 rounded-xl skln @min-[1100px]:col-span-2" /><div className="h-64 rounded-xl skln" /><div className="h-64 rounded-xl skln" /></div></div>;
  }
  const pick = (id: string) => { setSel(id); setEditing(""); setPrefill(null); af.reset(); };
  const refresh = () => { setV((x) => x + 1); onDone(); };
  const value: CompanyCtx | null = p ? { ...EMPTY_CTX, ...p.context, ...(saved[p.id] || {}) } : null;

  async function saveSection(next: CompanyCtx) {
    if (!p) return;
    setBusy(true);
    const r = await post(ctx.actor, { action: "saveContext", profileId: p.id, name: p.name, domain: p.domain, context: next });
    setBusy(false);
    if (!r.ok) { ctx.say(false, String(r.json.error || "Couldn't save your changes. Try again.")); return; }
    ctx.say(true, String(r.json.message || "Changes saved."));
    setSaved((m) => ({ ...m, [p.id]: next }));
    setEditing("");
    setPrefill(null);
    af.reset();
    refresh();
  }

  return (
    <div className="max-w-[1320px]">
      <Switcher list={profiles} sel={sel} head={head} onPick={pick} onAdd={() => pick("new")} />
      {sel === "new" ? (
        <NewCompany ctx={ctx} onCancel={() => pick("own")} onSaved={(id) => { refresh(); pick(id || "own"); }} />
      ) : p && value ? (
        <>
          <Identity key={`${p.id}|${p.name}|${p.domain}`} ctx={ctx} p={{ ...p, context: value }} head={head} companyName={data?.company.name || ""} onSaved={refresh} onDeleted={() => { pick("own"); refresh(); }} />
          {!p.own && !head && <p className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] text-slate-600">Only an admin can change this company profile. You can still pick it when you create a list.</p>}
          {!value.overview.trim() && !editing && (
            <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5">
              <p className="flex-1 min-w-[220px] text-[13.5px] text-amber-800">Harvin needs to know what {p.own ? "your company" : p.name} does before it can build lists for it.</p>
              {(p.own || head) && <button type="button" onClick={() => { if (validDomain(p.domain)) void af.run(p.domain, p.id).then((got) => { setPrefill(got); setEditing("business"); }); else setEditing("business"); }} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 text-white text-[12.5px] font-semibold hover:bg-amber-700">{af.fill.busy ? <Loader2 size={13} className="animate-spin" /> : validDomain(p.domain) ? <Sparkles size={13} /> : null}{validDomain(p.domain) ? "Fill from website" : "Complete profile"}</button>}
            </div>
          )}
          {(() => {
            const card = (key: string) => {
              const sec = SECTIONS.find((x) => x.key === key)!;
              const biz = key === "business" && validDomain(p.domain);
              return <SectionCard key={`${p.id}|${key}|${editing === key ? "edit" : "view"}`} s={sec} value={value} editing={editing === key} readOnly={!p.own && !head} busy={busy && editing === key}
                onEdit={() => setEditing(key)} onCancel={() => { setEditing(""); setPrefill(null); af.reset(); }} onSave={(next) => void saveSection(next)}
                fill={biz ? af.fill : undefined} prefill={key === "business" ? prefill : null}
                onAutofill={biz ? async () => { const got = await af.run(p.domain, p.id); if (got && editing !== key) { setPrefill(got); setEditing(key); } return got; } : undefined} />;
            };
            return (
              <div className="space-y-4">
                {card("business")}
                <div className="grid grid-cols-1 @min-[1100px]:grid-cols-2 gap-4 items-start">
                  {card("deals")}
                  {card("never")}
                </div>
              </div>
            );
          })()}
        </>
      ) : null}
    </div>
  );
}

export default function CompanyProfile({ ctx, first, embedded, onDone, onBack }: { ctx: Ctx; first?: boolean; embedded?: boolean; onDone: () => void; onBack: () => void }) {
  const { data, context, ready } = useCompanyContext(ctx.actor);
  const [draft, setDraft] = useState<CompanyCtx | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const af = useAutofill(ctx.actor);
  const auto = useRef(false);
  if (ready && !draft) setDraft(context);
  const domain = data?.company.domain || "";
  const runFill = () => void af.run(domain, "own").then((got) => { if (got) { setDraft((d) => ({ ...(d || EMPTY_CTX), ...got })); setError(""); } });

  useEffect(() => {
    if (embedded && !first) return;
    if (!draft || auto.current || draft.overview.trim() || !validDomain(domain)) return;
    auto.current = true;
    runFill();
  });

  if (embedded && !first) return <ProfilesWorkspace ctx={ctx} onDone={onDone} />;

  async function save() {
    if (!draft) return;
    if (!draft.overview.trim()) { setError("Tell us what your company does."); return; }
    if (!sellsToOf(draft.sellsTo)) { setError("sellsTo"); return; }
    setBusy(true);
    const r = await post(ctx.actor, { action: "saveContext", profileId: "own", context: draft });
    setBusy(false);
    if (!r.ok) { ctx.say(false, String(r.json.error || "Couldn't save your Company Profile. Try again.")); return; }
    ctx.say(true, "Company Profile saved.");
    onDone();
  }

  return (
    <div className="max-w-[1180px]">
      <div className="flex items-center justify-between gap-4 mb-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Data Building</button>
        <HeadCorner />
      </div>
      <h1 className="text-[26px] leading-tight font-semibold text-slate-900">{first ? "First, tell Harvin about your company" : "Company Profile"}</h1>
      <p className="text-[14px] text-slate-500 mt-1 mb-7">{first ? "Complete this once. Harvin uses it to shape every list you build." : "Your business and the buyers you sell to. Harvin applies it to every new list you build."}</p>
      {!draft ? <div className="h-96 rounded-xl skln" /> : (
        <>
          <CompanyFields value={draft} fill={af.fill} onAutofill={validDomain(domain) ? runFill : undefined} onChange={(v) => { setDraft(v); if (error === "sellsTo" ? sellsToOf(v.sellsTo) : v.overview.trim()) setError(""); }} companyName={data?.company.name} error={error === "sellsTo" ? "" : error} sellsToError={error === "sellsTo" ? "Select who your customers are." : ""} />
          <div className="sticky bottom-4 z-10 mt-6 flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
            <button type="button" onClick={onBack} className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => void save()} disabled={busy}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E] disabled:opacity-60">
              {busy && <Loader2 size={14} className="animate-spin" />}{first ? "Save and continue" : "Save Company Profile"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
