"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import BillingAdmin from "@/components/thyleads/billing-admin";

export default function BillingAdminPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = user?.role === "superadmin";
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <BillingAdmin />;
}
