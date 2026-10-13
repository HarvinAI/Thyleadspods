"use client";

import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import SdrIntelligence from "@/components/enterprise/sdr/intelligence/sdr-intelligence";

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() || "/ae/signals";
  const domain = params.get("domain") || "";
  const company = params.get("company") || "";
  return (
    <SdrIntelligence key={`${domain}|${company}`} variant="ae" filter={{ domain, company }}
      onClearFilter={() => router.replace(pathname, { scroll: false })} />
  );
}

export default function AeSignals() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
