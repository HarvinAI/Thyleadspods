"use client";

import { Suspense } from "react";
import SdrDialer from "@/components/enterprise/sdr/dialer/sdr-dialer";
import NumberRequestCard from "@/components/enterprise/ae/dialer/number-request";
import { CompanyNumbersCard } from "@/components/enterprise/head/dialer/company-dialer";
import { useAeActor } from "@/components/enterprise/ae/ae-ui";

export default function Page() {
  const actor = useAeActor();
  return (
    <Suspense fallback={null}>
      <SdrDialer accountsBase="/ae/accounts" analyticsHref={null} rightExtra={<><NumberRequestCard />{actor && <CompanyNumbersCard actorEmail={actor} />}</>}
        subtitle="Make calls, manage your numbers and keep track of your conversations — all in one place." />
    </Suspense>
  );
}
