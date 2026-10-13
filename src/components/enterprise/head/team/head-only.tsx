"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/enterprise/head/head-shell";

export default function HeadOnly({ children }: { children: ReactNode }) {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const ok = isHeadUser(user);
  useEffect(() => { if (hydrated && user && !ok) router.replace("/"); }, [hydrated, user, ok, router]);
  return ok ? <>{children}</> : null;
}
