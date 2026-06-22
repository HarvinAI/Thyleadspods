"use client";

import { useState } from "react";

export default function CompanyAvatar({ domain, company, size = 22 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const letter = (company || domain || "?").trim().charAt(0).toUpperCase() || "?";
  if (errored || !domain) {
    return (
      <span className="inline-flex items-center justify-center rounded-md bg-[#f0e6ff] text-[#6800FF] font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42 }}>{letter}</span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`https://logo.clearbit.com/${domain}`} alt="" width={size} height={size} className="rounded-md object-contain bg-white border border-slate-100 shrink-0" onError={() => setErrored(true)} />
  );
}
