"use client";

import { Suspense } from "react";
import SdrDialer from "@/components/enterprise/sdr/dialer/sdr-dialer";
import NumberRequestCard from "@/components/enterprise/ae/dialer/number-request";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SdrDialer accountsBase="/ae/accounts" analyticsHref={null} rightExtra={<NumberRequestCard />}
        subtitle="Make calls, manage your numbers and keep track of your conversations — all in one place." />
    </Suspense>
  );
}
