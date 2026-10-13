"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";

export default function RoleRoute({ head, sdr }: { head?: ReactNode; sdr?: ReactNode }) {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const node = isSdrUser(user) ? sdr : isHeadUser(user) ? head : undefined;
  useEffect(() => {
    if (hydrated && user && node === undefined) router.replace("/");
  }, [hydrated, user, node, router]);
  if (node === undefined) return null;
  return <Suspense fallback={null}>{node}</Suspense>;
}
