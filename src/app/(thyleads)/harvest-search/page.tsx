"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import HarvestSearch from "@/components/thyleads/harvest-search";

export default function HarvestSearchPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = user?.role === "superadmin";
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <HarvestSearch />;
}
