"use client";

import { useState } from "react";

export default function CompanyAvatar({ domain, company, size = 22 }: { domain: string; company?: string; size?: number }) {
  const [step, setStep] = useState(0);
  const letter = (company || domain || "?").trim().charAt(0).toUpperCase() || "?";
  if (!domain || step >= 2) {
    return (
      <span className="inline-flex items-center justify-center rounded-md bg-[#FEF3EE] text-[#C94C1E] font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42 }}>{letter}</span>
    );
  }
  const src = step === 0
    ? `https://logo.clearbit.com/${domain}`
    : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} onError={() => setStep((s) => s + 1)} className="rounded-md object-contain bg-white border border-slate-100 shrink-0" style={{ width: size, height: size }} />
  );
}
