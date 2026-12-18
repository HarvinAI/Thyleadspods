"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, RotateCcw, Wand2, Mail, Info } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { inr, firstName } from "@/lib/hr-letters/format";
import { CATEGORY_NOTE, DOC_KINDS, blankFields, salaryCategory, splitCtc, type DocKind, type Fields } from "./model";
import { DocumentPages, isLandscape, type Assets } from "./documents";
import { onboardingEmail, onboardingSubject } from "./email";
import ContractWorkspace from "./contract-workspace";

const STORE_KEY = "hr-letters:v1";
const INPUT = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]";

type Def =
  | { key: keyof Fields; label: string; type: "text" | "date" | "textarea"; placeholder?: string; hint?: string }
  | { key: keyof Fields; label: string; type: "select"; options: Array<[string, string]>; hint?: string }
  | { key: keyof Fields; label: string; type: "check"; hint?: string }
  | { key: "pay"; label: string; type: "pay"; variable: boolean };

const SIGNER: Def[] = [
  { key: "signer", label: "Signed by", type: "text", placeholder: "Rahul Dev" },
  { key: "signerTitle", label: "Signatory title", type: "text", placeholder: "Co-Founder" },
];
const NAME: Def = { key: "name", label: "Full name", type: "text", placeholder: "Kaveri K A" };
const HI: Def = { key: "salutation", label: "Addressed as (optional)", type: "text", placeholder: "First name", hint: "Used after “Dear”. Left blank, the first word of the name is used." };
const DATE: Def = { key: "date", label: "Letter date", type: "date" };
const EMP_ID: Def = { key: "empId", label: "Employee ID", type: "text", placeholder: "TPL023" };

const FORMS: Record<DocKind, Def[]> = {
  offer: [
    DATE, NAME, HI,
    { key: "address", label: "Candidate city", type: "text", placeholder: "Bengaluru, KA, IN" },
    { key: "designation", label: "Role", type: "text", placeholder: "Business Development Executive" },
    { key: "workLocation", label: "Work location", type: "text", placeholder: "Bangalore, India" },
    { key: "joinBy", label: "Join on or before", type: "date", hint: "The offer lapses if they haven't joined by this date." },
    { key: "pay", label: "Salary (Annexure A)", type: "pay", variable: true },
    ...SIGNER,
  ],
  email: [
    NAME, HI,
    { key: "designation", label: "Role", type: "text", placeholder: "Business Development Executive" },
    { key: "workMode", label: "Work mode", type: "select", options: [["Remote", "Remote"], ["Work from office", "Work from office"], ["Hybrid", "Hybrid"], ["", "Don't mention"]] },
    { key: "joiningDate", label: "Joining date", type: "date" },
    { key: "signBy", label: "Return the signed offer by", type: "date" },
    { key: "sender", label: "Sent by", type: "text", placeholder: "Kunal Singh" },
  ],
  promotion: [
    DATE, NAME, HI, EMP_ID,
    { key: "designation", label: "Current designation", type: "text", placeholder: "Business Development Executive" },
    { key: "newDesignation", label: "New designation", type: "text", placeholder: "Project Manager" },
    { key: "effectiveDate", label: "Effective from", type: "date" },
    { key: "pay", label: "New salary (Annexure A)", type: "pay", variable: true },
    { key: "incentiveNote", label: "Incentive note (optional)", type: "textarea", placeholder: "Each successfully conducted meeting (inbound or outbound) is eligible for an incentive of ₹500, up to ₹1,80,000 a year." },
    ...SIGNER,
  ],
  revision: [
    DATE, NAME, HI, EMP_ID,
    { key: "designation", label: "Designation", type: "text", placeholder: "GTM Engineer" },
    { key: "confirm", label: "Also confirm employment (probation completed)", type: "check" },
    { key: "effectiveDate", label: "Effective from", type: "date" },
    { key: "pay", label: "Revised salary (Annexure A)", type: "pay", variable: true },
    { key: "revisionTerms", label: "Extra condition (optional)", type: "textarea", placeholder: "The revised salary is paid once the target of 36 meetings for VWO is met before 31st October 2026." },
    ...SIGNER,
  ],
  relieving: [
    DATE, NAME, HI, EMP_ID,
    { key: "designation", label: "Designation", type: "text", placeholder: "Business Development Executive" },
    { key: "joinedOn", label: "Date of joining", type: "date" },
    { key: "lastDay", label: "Last working day", type: "date" },
    { key: "remark", label: "We found them to be…", type: "text", placeholder: "sincere and hardworking" },
    ...SIGNER,
  ],
  experience: [
    DATE,
    { key: "honorific", label: "Title", type: "select", options: [["Ms.", "Ms."], ["Mr.", "Mr."], ["Mx.", "Mx."], ["", "None"]] },
    { key: "pronoun", label: "Pronoun in the text", type: "select", options: [["she", "She / her"], ["he", "He / him"], ["they", "They / them"]] },
    NAME, EMP_ID,
    { key: "designation", label: "Designation", type: "text", placeholder: "Business Development Executive" },
    { key: "joinedOn", label: "Date of joining", type: "date" },
    { key: "lastDay", label: "Last working day", type: "date" },
    { key: "duties", label: "Responsibilities (optional)", type: "textarea", placeholder: "researching target accounts, running outbound campaigns and booking qualified meetings for clients" },
    { key: "expRemark", label: "We found them to be…", type: "text", placeholder: "sincere, hardworking and dependable" },
    ...SIGNER,
  ],
  contract: [],
  internship: [
    { key: "honorific", label: "Title", type: "select", options: [["Ms.", "Ms."], ["Mr.", "Mr."], ["Mx.", "Mx."], ["", "None"]] },
    { key: "pronoun", label: "Pronoun in the text", type: "select", options: [["she", "She / her"], ["he", "He / him"], ["they", "They / them"]] },
    { key: "name", label: "Intern name", type: "text", placeholder: "Navya N" },
    { key: "program", label: "Internship role", type: "text", placeholder: "Data Analyst" },
    { key: "fromDate", label: "From", type: "date" },
    { key: "toDate", label: "To", type: "date" },
    { key: "qualities", label: "We found them to be…", type: "text", placeholder: "punctual, hardworking and inquisitive" },
    { key: "date", label: "Date of issue", type: "date" },
    { key: "certNo", label: "Certificate no. (optional)", type: "text", placeholder: "TPL/INT/2026/014" },
    ...SIGNER,
  ],
};

function readSaved(): Partial<Fields> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Fields>) : null;
  } catch {
    return null;
  }
}

async function toDataUrl(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve(undefined);
      r.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

const PRINT_CSS = (landscape: boolean) => `
.hr-blank{background:#FFF1B8;color:#8a5a00;border-radius:2px;padding:0 2px}
.hr-sheet{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hr-print-root{display:none}
@media print{
  @page{size:A4 ${landscape ? "landscape" : "portrait"};margin:0}
  html,body{background:#fff!important;margin:0!important;padding:0!important;height:auto!important;overflow:visible!important;display:block!important}
  body>*:not(.hr-print-root){display:none!important}
  .hr-print-root{display:block}
  .hr-print-root .hr-sheet{break-after:page;page-break-after:always}
  .hr-print-root .hr-sheet:last-child{break-after:auto;page-break-after:auto}
  .hr-blank{background:none!important;color:inherit!important}
}`;

export default function HrLetters() {
  const { user } = useAuth();
  const [kind, setKind] = useState<DocKind>(() => {
    const k = (readSaved() as { kind?: DocKind } | null)?.kind;
    return k && DOC_KINDS.some((d) => d.key === k) ? k : "offer";
  });
  const [f, setF] = useState<Fields>(() => ({ ...blankFields(), ...(readSaved() || {}) }));
  const [assets, setAssets] = useState<Assets>({});
  const [withSign, setWithSign] = useState(true);
  const [ctcInput, setCtcInput] = useState("");
  const [copied, setCopied] = useState("");
  const mounted = typeof document !== "undefined";
  const previewRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.6);

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...f, kind })); } catch {}
  }, [f, kind]);

  useEffect(() => {
    if (!user?.email) return;
    const q = (name: string) => `/api/hr-letters/asset?name=${name}&actor=${encodeURIComponent(user.email)}`;
    let off = false;
    Promise.all([toDataUrl(q("signature")), toDataUrl(q("stamp"))]).then(([signature, stamp]) => {
      if (!off) setAssets({ signature, stamp });
    });
    return () => { off = true; };
  }, [user?.email]);

  const landscape = isLandscape(kind);
  useLayoutEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const pagePx = landscape ? 1123 : 794;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 48) / pagePx));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [landscape, kind]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setF((prev) => {
    const next = { ...prev, [key]: value };
    if (key === "honorific") next.pronoun = value === "Ms." ? "she" : value === "Mr." ? "he" : "they";
    return next;
  });

  const a: Assets = withSign ? assets : {};
  const email = useMemo(() => onboardingEmail(f), [f]);
  const meta = DOC_KINDS.find((d) => d.key === kind)!;

  const missing = useMemo(() => FORMS[kind].filter((d) => {
    if (d.type === "pay") return !f.pay.some((r) => r.annual > 0);
    if (d.type === "check" || d.type === "select") return false;
    if (/optional/i.test(d.label)) return false;
    return !String(f[d.key] ?? "").trim();
  }).map((d) => d.label), [f, kind]);

  function download() {
    const prev = document.title;
    const who = f.name.trim();
    document.title = who ? `${who} - ${meta.file}` : meta.file;
    const restore = () => { document.title = prev; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
  }

  async function copyEmail(mode: "rich" | "subject") {
    try {
      if (mode === "subject") {
        await navigator.clipboard.writeText(onboardingSubject(f));
      } else if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([email.html], { type: "text/html" }),
          "text/plain": new Blob([email.text], { type: "text/plain" }),
        })]);
      } else {
        await navigator.clipboard.writeText(email.text);
      }
      setCopied(mode);
      setTimeout(() => setCopied(""), 1800);
    } catch {}
  }

  function reset() {
    const keep = { signer: f.signer, signerTitle: f.signerTitle, sender: f.sender };
    setF({ ...blankFields(), ...keep });
    setCtcInput("");
  }

  const fixedTotal = f.pay.reduce((s, r) => s + (r.annual || 0), 0);

  return (
    <div className="px-4 sm:px-8 py-8">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Poppins:wght@300;400;500;600;700&display=swap" />
      <style>{PRINT_CSS(landscape)}</style>

      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <p className="text-sm font-medium text-[#8B2E3A] tracking-wide uppercase mb-1">HR Letters</p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{kind === "contract" ? "Client service agreements" : "Offer, promotion, revision and exit letters"}</h1>
          <p className="text-sm text-slate-500 mt-1">{kind === "contract" ? "Start from a template or upload a contract, edit any clause, then download it as a PDF or Word file." : "Fill in the blanks on the left. The letter updates as you type, and you can download it as a PDF."}</p>
        </div>
        <div className="flex items-center gap-2">
          {kind === "contract" ? null : kind === "email" ? (
            <>
              <button onClick={() => copyEmail("subject")} className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors">
                {copied === "subject" ? <Check size={15} /> : <Copy size={15} />}
                {copied === "subject" ? "Subject copied" : "Copy subject"}
              </button>
              <button onClick={() => copyEmail("rich")} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#70232E] hover:bg-[#561C24] text-white text-sm font-semibold rounded-lg transition-colors">
                {copied === "rich" ? <Check size={15} /> : <Mail size={15} />}
                {copied === "rich" ? "Email copied" : "Copy email"}
              </button>
            </>
          ) : (
            <button onClick={download} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#70232E] hover:bg-[#561C24] text-white text-sm font-semibold rounded-lg transition-colors">
              <Download size={15} /> Download PDF
            </button>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Document" className="mb-6 flex flex-wrap gap-1.5">
        {DOC_KINDS.map((d) => (
          <button
            key={d.key}
            role="tab"
            aria-selected={kind === d.key}
            onClick={() => setKind(d.key)}
            className={`px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors ${kind === d.key ? "bg-[#70232E] border-[#70232E] text-white" : "bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300"}`}
          >
            {d.label}
          </button>
        ))}
      </div>

      {kind === "contract" ? <ContractWorkspace assets={assets} /> : (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 h-fit lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Details</h2>
            <button onClick={reset} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
              <RotateCcw size={12} /> Clear
            </button>
          </div>

          <div className="space-y-3">
            {FORMS[kind].map((def) => {
              if (def.type === "pay") {
                return (
                  <div key={`pay-${kind}`} className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                    <p className="text-xs font-semibold text-slate-700">{def.label}</p>
                    <div className="flex gap-2">
                      <input
                        inputMode="numeric"
                        value={ctcInput}
                        onChange={(e) => setCtcInput(e.target.value.replace(/[^\d]/g, ""))}
                        placeholder="Fixed CTC a year, e.g. 450000"
                        aria-label="Fixed CTC a year"
                        className={INPUT}
                      />
                      <button
                        type="button"
                        onClick={() => { const n = Number(ctcInput); if (n > 0) set("pay", splitCtc(n)); }}
                        className="inline-flex shrink-0 items-center gap-1 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                        title="Uses the A / B / C salary structure from the Salary Breakdown dashboard"
                      >
                        <Wand2 size={13} /> Split
                      </button>
                    </div>
                    {Number(ctcInput) > 0 && (
                      <p className="text-[11px] leading-snug text-slate-500">{CATEGORY_NOTE[salaryCategory(Math.round(Number(ctcInput) / 12))]}</p>
                    )}
                    <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-x-2 gap-y-1.5 items-center">
                      <span className="text-[11px] text-slate-400">Component</span>
                      <span className="text-[11px] text-slate-400 text-right">Per year (₹)</span>
                      {f.pay.map((r, i) => (
                        <div key={i} className="contents">
                          <input
                            value={r.label}
                            onChange={(e) => set("pay", f.pay.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                            className={`${INPUT} !py-1.5`}
                          />
                          <input
                            inputMode="numeric"
                            value={r.annual ? String(r.annual) : ""}
                            placeholder="0"
                            onChange={(e) => set("pay", f.pay.map((x, j) => (j === i ? { ...x, annual: Number(e.target.value.replace(/[^\d]/g, "")) || 0 } : x)))}
                            className={`${INPUT} !py-1.5 text-right tabular-nums`}
                          />
                        </div>
                      ))}
                      {def.variable && (
                        <>
                          <span className="text-sm text-slate-600 pl-1">Variable (PLI) <span className="text-slate-400 text-xs">optional</span></span>
                          <input
                            inputMode="numeric"
                            value={f.variableAnnual ? String(f.variableAnnual) : ""}
                            placeholder="0"
                            onChange={(e) => set("variableAnnual", Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
                            className={`${INPUT} !py-1.5 text-right tabular-nums`}
                          />
                        </>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Total CTC <b className="text-slate-800 tabular-nums">₹{inr(fixedTotal + (def.variable ? f.variableAnnual : 0))}</b> a year · monthly figures are worked out for you.
                    </p>
                  </div>
                );
              }
              if (def.type === "check") {
                return (
                  <label key={def.key} className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={Boolean(f[def.key])} onChange={(e) => set(def.key, e.target.checked as never)} className="accent-[var(--select)]" />
                    {def.label}
                  </label>
                );
              }
              const val = String(f[def.key] ?? "");
              const hiPlaceholder = def.key === "salutation" && firstName(f.name) ? firstName(f.name) : undefined;
              return (
                <label key={def.key} className="block">
                  <span className="block text-xs font-medium text-slate-600 mb-1">{def.label}</span>
                  {def.type === "select" ? (
                    <select value={val} onChange={(e) => set(def.key, e.target.value as never)} className={INPUT}>
                      {def.options.map(([v, l]) => <option key={l} value={v}>{l}</option>)}
                    </select>
                  ) : def.type === "textarea" ? (
                    <textarea value={val} rows={3} placeholder={def.placeholder} onChange={(e) => set(def.key, e.target.value as never)} className={`${INPUT} resize-y`} />
                  ) : (
                    <input type={def.type} value={val} placeholder={hiPlaceholder || def.placeholder} onChange={(e) => set(def.key, e.target.value as never)} className={INPUT} />
                  )}
                  {def.hint && <span className="block text-[11px] text-slate-400 mt-1">{def.hint}</span>}
                </label>
              );
            })}

            {kind !== "email" && (
              <label className="flex items-center gap-2 pt-1 text-sm text-slate-700">
                <input type="checkbox" checked={withSign} onChange={(e) => setWithSign(e.target.checked)} className="accent-[var(--select)]" />
                Add signature and company seal
              </label>
            )}
            {kind !== "email" && withSign && !assets.signature && (
              <p className="text-[11px] text-slate-400">Loading signature…</p>
            )}
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          {missing.length > 0 && (
            <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <Info size={16} className="mt-0.5 shrink-0" />
              <p><b>Still to fill:</b> {missing.join(", ")}. Blanks are highlighted in the {kind === "email" ? "email" : "letter"}.</p>
            </div>
          )}

          {kind === "email" ? (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100 text-sm">
                <span className="text-slate-400">Subject:</span> <span className="font-medium text-slate-800">{onboardingSubject(f)}</span>
              </div>
              <div className="theme-static bg-[#ffffff] px-6 sm:px-8 py-7 overflow-x-auto" dangerouslySetInnerHTML={{ __html: email.html }} />
              <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
                Attach the offer letter PDF from the <button onClick={() => setKind("offer")} className="font-semibold text-[#8B2E3A] hover:underline">Offer letter</button> tab before sending.
              </div>
            </div>
          ) : (
            <div ref={previewRef} className="rounded-2xl border border-slate-200 bg-slate-100 py-6 overflow-hidden">
              <div className="flex flex-col items-center gap-6" style={{ zoom }}>
                {mounted && <PreviewPages kind={kind} f={f} a={a} />}
              </div>
            </div>
          )}
        </div>
      </div>

      )}

      {mounted && kind !== "email" && kind !== "contract" && createPortal(
        <div className="hr-print-root"><DocumentPages kind={kind} f={f} a={a} /></div>,
        document.body,
      )}
    </div>
  );
}

function PreviewPages({ kind, f, a }: { kind: DocKind; f: Fields; a: Assets }) {
  return (
    <div className="flex flex-col items-center gap-6 [&_.hr-sheet]:shadow-[0_4px_24px_rgba(0,0,0,0.12)]">
      <DocumentPages kind={kind} f={f} a={a} />
    </div>
  );
}
