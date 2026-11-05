"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import DataHarvest from "@/components/thyleads/data-harvest";

export default function DataHarvestPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = user?.role === "superadmin";
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <DataHarvest />;
}
