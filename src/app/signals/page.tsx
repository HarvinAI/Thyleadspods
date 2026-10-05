"use client";

import HeadOnly from "@/components/head/accounts/head-only";
import HeadLiveSignals from "@/components/head/accounts/live-signals";

export default function SignalsRoute() {
  return <HeadOnly><HeadLiveSignals /></HeadOnly>;
}
