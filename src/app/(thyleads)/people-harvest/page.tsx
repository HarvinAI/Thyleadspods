"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import PeopleHarvest from "@/components/thyleads/people-harvest";

export default function PeopleHarvestPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = user?.role === "superadmin";
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <PeopleHarvest />;
}
