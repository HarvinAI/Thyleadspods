"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import CallingConsole from "@/components/telephony/calling-console";

export default function CallingPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = !!user && user.accountType !== "enterprise" && hasTabAccess(user.role, user.accessTabs, "twilio");
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <CallingConsole scope="agency" />;
}
