"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { canUsePayroll } from "@/components/payroll/access";
import PayrollShell from "@/components/payroll/shell";

export default function PayrollGate({ children }: { children: React.ReactNode }) {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = canUsePayroll(user);
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <PayrollShell>{children}</PayrollShell>;
}
