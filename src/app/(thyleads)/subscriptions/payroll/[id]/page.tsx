"use client";

import { use } from "react";
import PayrollGate from "@/components/payroll/gate";
import Profile from "@/components/payroll/profile";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PayrollGate><Profile id={id} /></PayrollGate>;
}
