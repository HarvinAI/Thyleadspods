"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import HarvinSignature from "@/components/thyleads/harvin-signature";

export default function HarvinSignaturePage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = !!user && hasTabAccess(user.role, user.accessTabs, "harvin-signature");
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <HarvinSignature />;
}
