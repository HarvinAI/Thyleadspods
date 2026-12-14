"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import HrLetters from "@/components/thyleads/hr-letters/hr-letters";

export default function HrLettersPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = !!user && user.accountType !== "enterprise"
    && (user.role === "superadmin" || (Array.isArray(user.accessTabs) && user.accessTabs.includes("hr-letters")));
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <HrLetters />;
}
