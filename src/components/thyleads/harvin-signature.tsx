"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Code2, RotateCcw } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { BLANK_HARVIN_SIGNATURE, renderHarvinSignature, type HarvinSignatureFields } from "@/lib/harvin-signature";

const STORE_KEY = "harvin-signature:v1";

const INPUT = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]";

const FIELDS: Array<{ key: Exclude<keyof HarvinSignatureFields, "disclaimer">; label: string; placeholder: string; type?: string }> = [
  { key: "name", label: "Full name", placeholder: "Your name" },
  { key: "title", label: "Job title", placeholder: "Growth Lead" },
  { key: "email", label: "Email", placeholder: "you@harvin.ai", type: "email" },
  { key: "phone", label: "Phone", placeholder: "+91 98765 43210", type: "tel" },
  { key: "linkedInUrl", label: "LinkedIn URL", placeholder: "linkedin.com/in/your-profile" },
  { key: "meetingUrl", label: "Meeting link (optional)", placeholder: "cal.com/you/30min" },
  { key: "website", label: "Website", placeholder: "harvin.ai" },
];

function readSaved(): Partial<HarvinSignatureFields> | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Partial<HarvinSignatureFields>) : null;
  } catch {
    return null;
  }
}

async function copyRich(html: string, plain: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
    await navigator.clipboard.writeText(html);
    return true;
  } catch {
    return false;
  }
}

export default function HarvinSignature() {
  const { user } = useAuth();
  const [edits, setEdits] = useState<Partial<HarvinSignatureFields>>(() => readSaved() || {});
  const [copied, setCopied] = useState<"" | "rich" | "html">("");

  const form = useMemo<HarvinSignatureFields>(
    () => ({ ...BLANK_HARVIN_SIGNATURE, name: user?.name || "", email: user?.email || "", ...edits }),
    [edits, user?.name, user?.email],
  );

  function setForm(next: HarvinSignatureFields) {
    const changed: Partial<HarvinSignatureFields> = { ...next };
    setEdits(changed);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(changed)); } catch {}
  }

  const html = useMemo(() => renderHarvinSignature(form), [form]);
  const plain = useMemo(
    () => [form.name, [form.title, "HarvinAI"].filter(Boolean).join(" | "), form.phone, form.email, form.website].filter(Boolean).join("\n"),
    [form],
  );

  async function copy(kind: "rich" | "html") {
    const ok = kind === "rich" ? await copyRich(html, plain) : await navigator.clipboard.writeText(html).then(() => true, () => false);
    if (!ok) return;
    setCopied(kind);
    setTimeout(() => setCopied(""), 1800);
  }

  function reset() {
    setEdits({});
    try { localStorage.removeItem(STORE_KEY); } catch {}
  }

  return (
    <div className="px-4 sm:px-8 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-sm font-medium text-[#C94C1E] tracking-wide uppercase mb-1">Harvin Signature</p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Your Harvin email signature</h1>
          <p className="text-sm text-slate-500 mt-1">Fill in your details, copy the signature, and paste it into Gmail or Outlook.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => copy("html")} className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors">
            {copied === "html" ? <Check size={15} /> : <Code2 size={15} />}
            {copied === "html" ? "HTML copied" : "Copy HTML"}
          </button>
          <button onClick={() => copy("rich")} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#C94C1E] hover:bg-[#b3431a] text-white text-sm font-semibold rounded-lg transition-colors">
            {copied === "rich" ? <Check size={15} /> : <Copy size={15} />}
            {copied === "rich" ? "Copied" : "Copy signature"}
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 h-fit">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Details</h2>
            <button onClick={reset} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
              <RotateCcw size={12} /> Reset
            </button>
          </div>
          <div className="space-y-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="block">
                <span className="block text-xs font-medium text-slate-600 mb-1">{f.label}</span>
                <input
                  type={f.type || "text"}
                  value={form[f.key]}
                  placeholder={f.placeholder}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  className={INPUT}
                />
              </label>
            ))}
            <label className="flex items-center gap-2 pt-1 text-sm text-slate-700">
              <input type="checkbox" checked={form.disclaimer} onChange={(e) => setForm({ ...form, disclaimer: e.target.checked })} className="accent-[#C94C1E]" />
              Include confidentiality note
            </label>
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 text-xs font-medium text-slate-500">Preview</div>
            <div className="px-5 sm:px-8 py-8 overflow-x-auto">
              <p className="text-sm text-slate-700 mb-1">Best regards,</p>
              <div className="h-4" />
              <div dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-sm text-slate-600">
            <h3 className="font-semibold text-slate-900 mb-2">How to add it</h3>
            <ol className="list-decimal pl-5 space-y-1">
              <li><b>Gmail:</b> Settings → See all settings → General → Signature → Create new, paste, then Save changes at the bottom.</li>
              <li><b>Outlook:</b> Settings → Mail → Compose and reply → Email signature, paste, then Save.</li>
              <li>Use <b>Copy signature</b> for pasting; <b>Copy HTML</b> is for tools that ask for signature code.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
